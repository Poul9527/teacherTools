import type {
  ProviderId,
  ProviderMetadata,
  SubscriptionAccount,
  SubscriptionCredentials,
  SubscriptionProviderAdapter,
  SupportedAuthMethodSpec,
  UnifiedChatRequest,
  UnifiedChatResponse,
  UnifiedStreamChunk,
} from '@/types';
import {
  buildMockChatResponse,
  collectStreamToResponse,
  estimateTokens,
  extractMessageText,
  generateOAuthState,
  isMockSubscription,
  iterSseEvents,
  parseCredentialInput,
  streamMockChatChunks,
} from './curl-parser';

export interface StandardAdapterConfig {
  id: ProviderId;
  name: string;
  mockLabel: string;
  badge: string;
  accentColor: string;
  region: 'cn' | 'global';
  category: string;
  portalUrl: string;
  cliExtractCommand?: string;
  description: string;
  docsTip: string;
  defaultBaseUrl: string;
  chatPath?: string;
  modelsPath?: string;
  defaultModels: string[];
  defaultHeaders?: Record<string, string>;
  oauthAuthorizeUrl?: string;
  oauthInstructions?: string;
  cookiePlaceholder?: string;
  tokenPlaceholder?: string;
  supportedAuthMethods?: SupportedAuthMethodSpec[];
  prepareAuth?: (
    account: SubscriptionAccount
  ) => Promise<{
    endpoint?: string;
    headers?: Record<string, string>;
    token?: string;
  }>;
  refreshHandler?: (
    account: SubscriptionAccount
  ) => Promise<Partial<SubscriptionCredentials>>;
}

function resolveEndpointUrl(
  baseUrl: string,
  defaultPath: string
): string {
  const clean = baseUrl.replace(/\/+$/, '');
  if (
    clean.endsWith('/chat/completions') ||
    clean.endsWith('/completions') ||
    clean.endsWith('/messages')
  ) {
    return clean;
  }
  const rel = defaultPath.startsWith('/') ? defaultPath : `/${defaultPath}`;
  return `${clean}${rel}`;
}

export function createStandardSubscriptionAdapter(
  cfg: StandardAdapterConfig
): SubscriptionProviderAdapter {
  const authMethods: SupportedAuthMethodSpec[] = cfg.supportedAuthMethods || [
    ...(cfg.oauthAuthorizeUrl
      ? [
          {
            method: 'oauth_callback' as const,
            label: `${cfg.mockLabel} 登录授权 / CLI 导入`,
            description: `打开 ${cfg.portalUrl} 完成会员登录，粘贴回调链接、客户端凭证或提取的 Token 绑定。`,
            supportsOAuthUrl: true,
            fields: [
              {
                key: 'accessToken',
                label: 'Access Token / 订阅令牌',
                placeholder: cfg.tokenPlaceholder || 'eyJhbGci... 或 sk-...',
                secret: true,
              },
              {
                key: 'refreshToken',
                label: 'Refresh Token (可选)',
                placeholder: '用于自动续期的 refresh_token...',
                secret: true,
              },
              {
                key: 'baseUrl',
                label: `上游端点 (默认 ${cfg.defaultBaseUrl})`,
                placeholder: cfg.defaultBaseUrl,
              },
            ],
          },
        ]
      : []),
    {
      method: 'session_token',
      label: '会员会话 Token / 订阅套餐密钥',
      description: `填写 ${cfg.mockLabel} 订阅会话 Bearer Token、Refresh Token 或 Coding 包月套餐密钥。`,
      fields: [
        {
          key: 'accessToken',
          label: 'Bearer Token / 订阅密钥',
          placeholder: cfg.tokenPlaceholder || '输入 Token 或套餐 Key...',
          secret: true,
          required: true,
        },
        {
          key: 'refreshToken',
          label: 'Refresh Token (可选)',
          placeholder: '可选，支持会话自动刷新',
          secret: true,
        },
        {
          key: 'baseUrl',
          label: `上游网关地址 (默认 ${cfg.defaultBaseUrl})`,
          placeholder: cfg.defaultBaseUrl,
        },
      ],
    },
    {
      method: 'cookie_import',
      label: '网页端 DevTools cURL / Cookie',
      description: `从浏览器 ${cfg.portalUrl} 复制一条对话请求 cURL 或 Cookie 字符串一键解析接入。`,
      fields: [
        {
          key: 'sessionCookie',
          label: '网页会话 Cookie',
          placeholder:
            cfg.cookiePlaceholder || '粘贴浏览器 Cookie 或使用智能导入解析 cURL...',
          secret: true,
          multiline: true,
          required: true,
        },
        {
          key: 'baseUrl',
          label: '网页会话反代桥接地址 / 上游 Base URL',
          placeholder: cfg.defaultBaseUrl,
        },
      ],
    },
    {
      method: 'api_key',
      label: '官方 API / 兼容反代网关',
      description: `使用 ${cfg.mockLabel} 官方开放平台 Key 或任意兼容 OpenAI 接口的订阅桥接地址。`,
      fields: [
        {
          key: 'apiKey',
          label: 'API Key',
          placeholder: cfg.tokenPlaceholder || 'sk-...',
          secret: true,
          required: true,
        },
        {
          key: 'baseUrl',
          label: `Base URL (默认 ${cfg.defaultBaseUrl})`,
          placeholder: cfg.defaultBaseUrl,
        },
      ],
    },
  ];

  const meta: ProviderMetadata = {
    id: cfg.id,
    name: cfg.name,
    badge: cfg.badge,
    accentColor: cfg.accentColor,
    region: cfg.region,
    category: cfg.category,
    portalUrl: cfg.portalUrl,
    ...(cfg.cliExtractCommand
      ? { cliExtractCommand: cfg.cliExtractCommand }
      : {}),
    description: cfg.description,
    defaultModels: cfg.defaultModels,
    docsTip: cfg.docsTip,
    supportedAuthMethods: authMethods,
  };

  const buildHeaders = async (
    account: SubscriptionAccount,
    reqExtraHeaders?: Record<string, string>
  ): Promise<{ endpoint: string; modelsEndpoint: string; headers: Record<string, string> }> => {
    const creds = account.credentials;
    const base = (creds.baseUrl || cfg.defaultBaseUrl).replace(/\/+$/, '');
    let endpoint = resolveEndpointUrl(base, cfg.chatPath || '/chat/completions');
    const modelsEndpoint = resolveEndpointUrl(
      base,
      cfg.modelsPath || '/models'
    );

    let token = creds.accessToken || creds.apiKey || '';
    let dynamicHeaders: Record<string, string> = {};

    if (cfg.prepareAuth) {
      const prepared = await cfg.prepareAuth(account);
      if (prepared.endpoint) endpoint = prepared.endpoint;
      if (prepared.token) token = prepared.token;
      if (prepared.headers) dynamicHeaders = prepared.headers;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(cfg.defaultHeaders || {}),
      ...dynamicHeaders,
      ...(creds.extraHeaders || {}),
      ...(reqExtraHeaders || {}),
    };

    if (token && !headers['Authorization']) {
      headers['Authorization'] = token.startsWith('Bearer ')
        ? token
        : `Bearer ${token}`;
    }
    if (creds.sessionCookie && !headers['Cookie']) {
      headers['Cookie'] = creds.sessionCookie;
    }

    return { endpoint, modelsEndpoint, headers };
  };

  return {
    meta,

    ...(cfg.oauthAuthorizeUrl
      ? {
          async buildOAuthUrl(params?: { redirectUri?: string; state?: string }) {
            const state = params?.state || generateOAuthState(String(cfg.id));
            const url = new URL(cfg.oauthAuthorizeUrl!);
            url.searchParams.set('state', state);
            if (params?.redirectUri) {
              url.searchParams.set('redirect_uri', params.redirectUri);
            }
            return {
              url: url.toString(),
              state,
              instructions:
                cfg.oauthInstructions ||
                `1. 点击打开 ${cfg.mockLabel} 官方页面 (${cfg.portalUrl}) 完成账号登录；2. 复制授权回调 URL、客户端凭证 JSON 或浏览器 DevTools 中的 Token/cURL 粘贴到下方即可完成绑定。`,
            };
          },

          async exchangeOAuthCallback(input: {
            callbackUrlOrCode: string;
            codeVerifier?: string;
            redirectUri?: string;
          }) {
            const raw = input.callbackUrlOrCode.trim();
            if (raw.startsWith('mock_')) {
              return {
                accessToken: `${cfg.id}_mock_oauth_token`,
                baseUrl: `mock://${cfg.id}`,
                raw: 'mock',
                expiresAt: Date.now() + 24 * 3600 * 1000,
                accountEmail: `${cfg.id}-pro@example.com`,
                planTier: `${cfg.mockLabel} (Sandbox)`,
              };
            }
            const parsed = parseCredentialInput(raw, cfg.id);
            if (
              parsed.credentials.accessToken ||
              parsed.credentials.apiKey ||
              parsed.credentials.sessionCookie ||
              parsed.credentials.refreshToken
            ) {
              return {
                ...parsed.credentials,
                accountEmail: parsed.accountEmail,
                planTier: parsed.planTier || cfg.badge,
              };
            }
            return {
              accessToken: parsed.oauthCode || raw,
              planTier: cfg.badge,
            };
          },
        }
      : {}),

    parseImportedCredential(rawInput: string) {
      return parseCredentialInput(rawInput, cfg.id).credentials;
    },

    ...(cfg.refreshHandler
      ? {
          async refreshCredentials(account: SubscriptionAccount) {
            if (isMockSubscription(account)) {
              return { expiresAt: Date.now() + 24 * 3600 * 1000 };
            }
            return cfg.refreshHandler!(account);
          },
        }
      : {}),

    async checkHealth(account: SubscriptionAccount) {
      if (isMockSubscription(account)) {
        return {
          ok: true,
          latencyMs: 42,
          message: '沙箱订阅通道连通正常 (Mock Mode)',
          detectedModels: cfg.defaultModels,
          planTier: account.planTier || cfg.badge || 'Pro Subscription',
        };
      }

      const started = Date.now();
      try {
        const { endpoint, modelsEndpoint, headers } = await buildHeaders(account);
        const res = await fetch(modelsEndpoint, {
          method: 'GET',
          headers,
        });

        const latencyMs = Date.now() - started;
        if (res.ok) {
          const json = (await res.json().catch(() => ({}))) as Record<
            string,
            unknown
          >;
          const detectedModels: string[] = [];
          if (Array.isArray(json.data)) {
            for (const item of json.data) {
              if (item && typeof item === 'object') {
                const id = (item as Record<string, unknown>).id;
                if (typeof id === 'string') detectedModels.push(id);
              }
            }
          }
          return {
            ok: true,
            latencyMs,
            message: `${cfg.mockLabel} 通道连通正常 (${latencyMs}ms)`,
            detectedModels:
              detectedModels.length > 0
                ? detectedModels.slice(0, 25)
                : undefined,
            planTier: account.planTier || cfg.badge,
          };
        }

        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            latencyMs,
            message: `${cfg.mockLabel} 凭证鉴权失败 (HTTP ${res.status})`,
          };
        }

        const probeRes = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: account.models[0] || cfg.defaultModels[0],
            messages: [{ role: 'user', content: 'ping' }],
            max_tokens: 4,
            stream: false,
          }),
        });

        const totalLatency = Date.now() - started;
        if (!probeRes.ok) {
          const errText = await probeRes.text().catch(() => '');
          return {
            ok: false,
            latencyMs: totalLatency,
            message: `${cfg.mockLabel} 返回 HTTP ${probeRes.status}: ${errText.slice(0, 160)}`,
          };
        }

        return {
          ok: true,
          latencyMs: totalLatency,
          message: `${cfg.mockLabel} 对话接口连通正常 (${totalLatency}ms)`,
          planTier: account.planTier || cfg.badge,
        };
      } catch (err) {
        return {
          ok: false,
          latencyMs: Date.now() - started,
          message: `${cfg.mockLabel} 连通异常: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    },

    async chat(
      account: SubscriptionAccount,
      req: UnifiedChatRequest
    ): Promise<UnifiedChatResponse> {
      if (isMockSubscription(account)) {
        return buildMockChatResponse(account, req, cfg.mockLabel);
      }

      const promptText = [
        req.system || '',
        ...req.messages.map((m) => extractMessageText(m.content)),
      ].join('\n');

      return collectStreamToResponse(
        this.chatStream(account, req),
        req.model,
        promptText
      );
    },

    async *chatStream(
      account: SubscriptionAccount,
      req: UnifiedChatRequest
    ): AsyncGenerator<UnifiedStreamChunk, void, unknown> {
      if (isMockSubscription(account)) {
        yield* streamMockChatChunks(account, req, cfg.mockLabel);
        return;
      }

      const { endpoint, headers } = await buildHeaders(account, req.extraHeaders);
      const messages = req.system
        ? [{ role: 'system' as const, content: req.system }, ...req.messages]
        : req.messages;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: req.model,
          messages,
          stream: true,
          temperature: req.temperature,
          top_p: req.top_p,
          max_tokens: req.max_tokens,
          ...(req.tools ? { tools: req.tools } : {}),
          ...(req.stop ? { stop: req.stop } : {}),
        }),
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => '');
        throw new Error(
          `${cfg.mockLabel} 上游请求失败 (HTTP ${res.status}): ${errText.slice(0, 320)}`
        );
      }

      const contentType = res.headers.get('content-type') || '';
      const streamId = `${cfg.id}_${Date.now().toString(36)}`;

      if (contentType.includes('application/json')) {
        const json = (await res.json()) as Record<string, unknown>;
        const choices = Array.isArray(json.choices) ? json.choices : [];
        const first = (choices[0] || {}) as Record<string, unknown>;
        const msg = (first.message || {}) as Record<string, unknown>;
        const text =
          (typeof msg.content === 'string' && msg.content) ||
          (typeof json.content === 'string' && json.content) ||
          '';
        const reasoning =
          typeof msg.reasoning_content === 'string'
            ? msg.reasoning_content
            : undefined;
        const usageObj = json.usage as Record<string, number> | undefined;

        const promptTokens = usageObj
          ? Number(usageObj.prompt_tokens || 0)
          : estimateTokens(
              messages.map((m) => extractMessageText(m.content)).join('\n')
            );
        const completionTokens = usageObj
          ? Number(usageObj.completion_tokens || 0)
          : estimateTokens(text);

        yield {
          id: typeof json.id === 'string' ? json.id : streamId,
          model: req.model,
          deltaContent: text,
          ...(reasoning ? { deltaReasoning: reasoning } : {}),
          finishReason: 'stop',
          usage: {
            promptTokens,
            completionTokens,
            totalTokens: promptTokens + completionTokens,
          },
        };
        return;
      }

      let generated = '';
      let gotUsage = false;

      for await (const evt of iterSseEvents(res.body)) {
        if (evt.data === '[DONE]') break;
        try {
          const parsed = JSON.parse(evt.data) as Record<string, unknown>;
          const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
          const first = (choices[0] || {}) as Record<string, unknown>;
          const delta = (first.delta || {}) as Record<string, unknown>;

          const deltaContent =
            (typeof delta.content === 'string' && delta.content) ||
            (typeof parsed.delta === 'string' && parsed.delta) ||
            (typeof parsed.content === 'string' && parsed.content) ||
            undefined;

          const deltaReasoning =
            (typeof delta.reasoning_content === 'string' &&
              delta.reasoning_content) ||
            (typeof delta.reasoning === 'string' && delta.reasoning) ||
            (typeof parsed.reasoning_content === 'string' &&
              parsed.reasoning_content) ||
            undefined;

          const finishReason =
            typeof first.finish_reason === 'string'
              ? first.finish_reason
              : null;

          const usageObj = parsed.usage as Record<string, number> | undefined;
          const usage = usageObj
            ? {
                promptTokens: Number(
                  usageObj.prompt_tokens || usageObj.input_tokens || 0
                ),
                completionTokens: Number(
                  usageObj.completion_tokens || usageObj.output_tokens || 0
                ),
                totalTokens: Number(
                  usageObj.total_tokens ||
                    (usageObj.prompt_tokens || 0) +
                      (usageObj.completion_tokens || 0)
                ),
              }
            : undefined;

          if (deltaContent) generated += deltaContent;
          if (usage) gotUsage = true;

          if (deltaContent || deltaReasoning || finishReason || usage) {
            yield {
              id: typeof parsed.id === 'string' ? parsed.id : streamId,
              model: req.model,
              ...(deltaContent ? { deltaContent } : {}),
              ...(deltaReasoning ? { deltaReasoning } : {}),
              finishReason,
              ...(usage ? { usage } : {}),
            };
          }
        } catch {
          // Ignore non-JSON heartbeat lines
        }
      }

      if (!gotUsage) {
        const promptTokens = estimateTokens(
          messages.map((m) => extractMessageText(m.content)).join('\n')
        );
        const completionTokens = estimateTokens(generated);
        yield {
          id: streamId,
          model: req.model,
          finishReason: 'stop',
          usage: {
            promptTokens,
            completionTokens,
            totalTokens: promptTokens + completionTokens,
          },
        };
      }
    },
  };
}

// ============================================================================
// Domestic (CN) Mainstream AI Subscription Providers
// ============================================================================

export const deepseekProviderAdapter = createStandardSubscriptionAdapter({
  id: 'deepseek',
  name: 'DeepSeek 深度求索',
  mockLabel: 'DeepSeek 深度求索',
  badge: 'DeepSeek V3 / R1 推理',
  accentColor: '#4f46e5',
  region: 'cn',
  category: '国产基座 / 深度推理',
  portalUrl: 'https://chat.deepseek.com',
  description:
    '接入 DeepSeek 网页端 userToken 会话代理 (deepseek-free-api 兼容) 或官方 api.deepseek.com 开放平台账号，支持 V3 与 R1 深度思考流式输出。',
  docsTip:
    '支持 chat.deepseek.com 网页端 userToken 结合桥接网关调用，或直接填入 DeepSeek API Key (sk-...)。',
  defaultBaseUrl: 'https://api.deepseek.com/v1',
  defaultModels: [
    'deepseek-chat',
    'deepseek-reasoner',
    'deepseek-v3',
    'deepseek-r1',
  ],
  tokenPlaceholder: 'sk-... 或 chat.deepseek.com userToken',
});

export const kimiProviderAdapter = createStandardSubscriptionAdapter({
  id: 'kimi',
  name: 'Kimi 月之暗面 (会员 / Kimi Code)',
  mockLabel: 'Kimi 月之暗面会员',
  badge: 'Kimi 会员 / K2.5',
  accentColor: '#0ea5e9',
  region: 'cn',
  category: '长文本 / AI 编程会员',
  portalUrl: 'https://www.kimi.com',
  oauthAuthorizeUrl: 'https://www.kimi.com',
  description:
    '接入 Kimi 网页会员/打赏订阅 (kimi.com refresh_token 自动续期)、Kimi Code 编程会员套餐或 Moonshot 官方开放平台。',
  docsTip:
    '支持导入浏览器 localStorage 中的 refresh_token 实现自动刷新续期，或填入 api.moonshot.cn 密钥与 Kimi Code 订阅令牌。',
  defaultBaseUrl: 'https://api.moonshot.cn/v1',
  defaultModels: [
    'kimi-k2.5',
    'kimi-k2-thinking',
    'kimi-latest',
    'moonshot-v1-128k',
  ],
  tokenPlaceholder: 'sk-... 或 Kimi 网页 eyJ... / refresh_token',
  async refreshHandler(account) {
    const rt = account.credentials.refreshToken;
    if (!rt) throw new Error('未配置 Kimi refresh_token');
    const res = await fetch('https://www.kimi.com/api/auth/token/refresh', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${rt}`,
        Origin: 'https://www.kimi.com',
      },
    });
    if (!res.ok) {
      throw new Error(`Kimi Token 刷新失败 (HTTP ${res.status})`);
    }
    const data = (await res.json()) as Record<string, unknown>;
    return {
      accessToken:
        typeof data.access_token === 'string'
          ? data.access_token
          : account.credentials.accessToken,
      ...(typeof data.refresh_token === 'string'
        ? { refreshToken: data.refresh_token }
        : {}),
      expiresAt: Date.now() + 3600 * 1000,
    };
  },
});

export const glmProviderAdapter = createStandardSubscriptionAdapter({
  id: 'glm',
  name: '智谱清言 / GLM Coding Plan',
  mockLabel: '智谱 GLM Coding 订阅',
  badge: 'GLM-5 / Coding 包月',
  accentColor: '#2563eb',
  region: 'cn',
  category: 'AI 编程包月 / Agent',
  portalUrl: 'https://chatglm.cn',
  description:
    '支持智谱 BigModel GLM Coding Plan 编程包月订阅套餐 (open.bigmodel.cn/api/paas/v4) 及智谱清言 chatglm_refresh_token 会员会话自动刷新。',
  docsTip:
    'GLM Coding 包月会员可直接填入 BigModel API Key，无缝供给 Claude Code / Cursor 高频编码调用。',
  defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
  defaultModels: [
    'glm-5',
    'glm-4.7',
    'glm-4-plus',
    'glm-z1-air',
    'autoglm-phone',
  ],
  cookiePlaceholder: 'chatglm_refresh_token=...; chatglm_token=...',
  async refreshHandler(account) {
    const rt = account.credentials.refreshToken;
    if (!rt) throw new Error('未配置 chatglm_refresh_token');
    const res = await fetch(
      'https://chatglm.cn/chatglm/user-api/user/refresh',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${rt}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      }
    );
    if (!res.ok) {
      throw new Error(`智谱清言会话刷新失败 (HTTP ${res.status})`);
    }
    const data = (await res.json()) as Record<string, unknown>;
    const result = (data.result || {}) as Record<string, unknown>;
    return {
      accessToken:
        typeof result.accessToken === 'string'
          ? result.accessToken
          : account.credentials.accessToken,
      ...(typeof result.refreshToken === 'string'
        ? { refreshToken: result.refreshToken }
        : {}),
      expiresAt: Date.now() + 3600 * 1000,
    };
  },
});

export const qwenProviderAdapter = createStandardSubscriptionAdapter({
  id: 'qwen',
  name: '阿里通义千问 / Qwen Code',
  mockLabel: '阿里通义千问订阅',
  badge: 'Qwen CLI / 百炼 Coding',
  accentColor: '#7c3aed',
  region: 'cn',
  category: 'CLI 免费额度 / 编程套餐',
  portalUrl: 'https://tongyi.aliyun.com',
  oauthAuthorizeUrl: 'https://tongyi.aliyun.com',
  cliExtractCommand:
    'Get-Content "$env:USERPROFILE\\.qwen\\oauth_creds.json" -ErrorAction SilentlyContinue',
  description:
    '接入 Qwen Code CLI 本地 OAuth 免费订阅凭证 (~/.qwen/oauth_creds.json)、阿里云百炼 Coding 包月套餐或通义千问网页 tongyi_sso_ticket 会话。',
  docsTip:
    '已安装 Qwen Code CLI 的用户可一键复制提取命令读取 ~/.qwen/oauth_creds.json，或填入百炼 dashscope 密钥。',
  defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  defaultModels: [
    'qwen3-max',
    'qwen3-coder-plus',
    'qwen-max-latest',
    'qwq-plus',
    'qwen-vl-max',
  ],
  cookiePlaceholder: 'tongyi_sso_ticket=...',
});

export const doubaoProviderAdapter = createStandardSubscriptionAdapter({
  id: 'doubao',
  name: '字节豆包 / Trae 国内版',
  mockLabel: '字节豆包 / Trae CN',
  badge: '豆包 Seed / Trae CN',
  accentColor: '#0284c7',
  region: 'cn',
  category: 'AI IDE / 火山方舟套餐',
  portalUrl: 'https://www.doubao.com',
  description:
    '接入字节跳动豆包网页端 sessionid 会话、Trae 国内版 (trae.com.cn) 免费 AI IDE 凭证及火山方舟 Coding 套餐 (ark.cn-beijing.volces.com)。',
  docsTip:
    '支持火山方舟 API Key / Endpoint ID 接入，或配合 doubao-free-api 桥接豆包网页 sessionid Cookie。',
  defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
  defaultModels: [
    'doubao-seed-1.6',
    'doubao-seed-1.6-thinking',
    'doubao-1.5-pro-256k',
    'trae-cn-deepseek-r1',
  ],
  cookiePlaceholder: 'sessionid=...; ttwid=...',
});

export const minimaxProviderAdapter = createStandardSubscriptionAdapter({
  id: 'minimax',
  name: 'MiniMax 海螺 AI',
  mockLabel: 'MiniMax 海螺订阅',
  badge: 'MiniMax-M2.5 / 海螺会员',
  accentColor: '#ec4899',
  region: 'cn',
  category: '国产多模态 / Coding 套餐',
  portalUrl: 'https://hailuoai.com',
  description:
    '支持 MiniMax Coding Plan 编程订阅套餐 (api.minimax.chat/v1) 与海螺 AI 网页端 _token 会员会话反代接入。',
  docsTip:
    '填入 MiniMax 订阅密钥或海螺 AI 网页端 DevTools cURL 即可在全生态 Agent 中调用 MiniMax-M2.5。',
  defaultBaseUrl: 'https://api.minimax.chat/v1',
  defaultModels: ['MiniMax-M2.5', 'MiniMax-Text-01', 'abab6.5s-chat'],
  cookiePlaceholder: '_token=...',
});

export const ernieProviderAdapter = createStandardSubscriptionAdapter({
  id: 'ernie',
  name: '百度文心一言',
  mockLabel: '百度文心一言会员',
  badge: 'ERNIE 4.5 / X1',
  accentColor: '#2563eb',
  region: 'cn',
  category: '国内会员 / 千帆大模型',
  portalUrl: 'https://yiyan.baidu.com',
  description:
    '接入百度文心一言网页会员会话 (BDUSS) 及百度智能云千帆 V2 OpenAI 兼容网关 (qianfan.baidubce.com/v2)。',
  docsTip:
    '支持千帆 V2 Bearer API Key (bce-v3/ALTAK-...) 直连或文心网页端 Cookie 桥接网关。',
  defaultBaseUrl: 'https://qianfan.baidubce.com/v2',
  defaultModels: ['ernie-4.5-turbo-128k', 'ernie-x1-turbo-32k'],
  cookiePlaceholder: 'BDUSS=...; BAIDUID=...',
});

export const sparkProviderAdapter = createStandardSubscriptionAdapter({
  id: 'spark',
  name: '讯飞星火认知大模型',
  mockLabel: '讯飞星火订阅',
  badge: 'Spark 4.0 Ultra / X1',
  accentColor: '#06b6d4',
  region: 'cn',
  category: '教育办公 / 深度推理',
  portalUrl: 'https://xinghuo.xfyun.cn',
  description:
    '支持讯飞星火网页会员会话与星火 OpenAI 兼容接口 (spark-api-open.xf-yun.com/v1)，覆盖 Spark 4.0 Ultra 与 X1 推理模型。',
  docsTip: '可在讯飞开放平台获取 APIPassword 作为 Bearer Token 直接填入。',
  defaultBaseUrl: 'https://spark-api-open.xf-yun.com/v1',
  defaultModels: ['spark-4.0-ultra', 'spark-x1'],
});

export const stepfunProviderAdapter = createStandardSubscriptionAdapter({
  id: 'stepfun',
  name: '阶跃星辰 · 跃问',
  mockLabel: '阶跃星辰跃问',
  badge: 'Step-2 / Step-R1',
  accentColor: '#8b5cf6',
  region: 'cn',
  category: '多模态 / 推理订阅',
  portalUrl: 'https://www.yuewen.cn',
  description:
    '接入阶跃星辰跃问网页端 (yuewen.cn) 会话代理或官方 OpenAI 兼容端点 (api.stepfun.com/v1)。',
  docsTip:
    '支持 Step-2 万亿参数旗舰与 Step-R1 视觉推理模型统一中转。',
  defaultBaseUrl: 'https://api.stepfun.com/v1',
  defaultModels: ['step-2-16k', 'step-r1-v-mini', 'step-1o-turbo-vision'],
});

export const yiProviderAdapter = createStandardSubscriptionAdapter({
  id: 'yi',
  name: '硅基流动 / 零一万物套餐',
  mockLabel: '硅基流动 SiliconFlow Pro',
  badge: 'SiliconFlow Pro / Yi',
  accentColor: '#6366f1',
  region: 'cn',
  category: '国产算力聚合 / Pro 通道',
  portalUrl: 'https://cloud.siliconflow.cn',
  description:
    '接入硅基流动 SiliconFlow Pro 会员高速通道 (满血 DeepSeek-R1/V3、Qwen3) 及零一万物 Yi-Lightning 接口。',
  docsTip:
    '默认连接 api.siliconflow.cn/v1，亦可将 Base URL 切换至 api.lingyiwanwu.com/v1 调用零一万物。',
  defaultBaseUrl: 'https://api.siliconflow.cn/v1',
  defaultModels: [
    'Pro/deepseek-ai/DeepSeek-R1',
    'Pro/deepseek-ai/DeepSeek-V3',
    'Qwen/Qwen3-235B-A22B',
    'yi-lightning',
  ],
});

export const baichuanProviderAdapter = createStandardSubscriptionAdapter({
  id: 'baichuan',
  name: '腾讯元宝 / 百川智能',
  mockLabel: '腾讯元宝 / 百川订阅',
  badge: '元宝混元+R1 / Baichuan4',
  accentColor: '#14b8a6',
  region: 'cn',
  category: '腾讯生态 / 医疗搜索增强',
  portalUrl: 'https://yuanbao.tencent.com',
  description:
    '支持腾讯元宝网页端 (yuanbao.tencent.com hy_token 混元 T1 + 满血 DeepSeek-R1 免费会话桥接) 及百川智能 Baichuan4-Turbo 接口。',
  docsTip:
    '可导入腾讯元宝网页端 DevTools cURL 配合元宝桥接网关，或直接使用 api.baichuan-ai.com/v1 密钥。',
  defaultBaseUrl: 'https://api.baichuan-ai.com/v1',
  defaultModels: [
    'yuanbao-deepseek-r1',
    'yuanbao-hunyuan-t1',
    'Baichuan4-Turbo',
  ],
  cookiePlaceholder: 'hy_token=...; hy_user=...',
});

export const CN_EXTRA_ADAPTERS: SubscriptionProviderAdapter[] = [
  deepseekProviderAdapter,
  kimiProviderAdapter,
  glmProviderAdapter,
  qwenProviderAdapter,
  doubaoProviderAdapter,
  minimaxProviderAdapter,
  ernieProviderAdapter,
  sparkProviderAdapter,
  stepfunProviderAdapter,
  yiProviderAdapter,
  baichuanProviderAdapter,
];
