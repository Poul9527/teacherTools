import type {
  ProviderMetadata,
  SubscriptionAccount,
  SubscriptionCredentials,
  SubscriptionProviderAdapter,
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
  generatePkcePair,
  isMockSubscription,
  iterSseEvents,
  parseCredentialInput,
  streamMockChatChunks,
} from './curl-parser';

const WORKBUDDY_DEFAULT_BASE_URL =
  process.env.WORKBUDDY_DEFAULT_BASE_URL || 'https://www.codebuddy.ai/v1';
const WORKBUDDY_OAUTH_AUTHORIZE_URL =
  process.env.WORKBUDDY_OAUTH_URL || 'https://www.codebuddy.ai/login';
const WORKBUDDY_DEFAULT_REDIRECT_URI =
  'http://localhost:17890/workbuddy/oauth/callback';

const workbuddyMeta: ProviderMetadata = {
  id: 'workbuddy',
  name: 'WorkBuddy 订阅',
  badge: 'WorkBuddy / CodeBuddy',
  accentColor: '#10b981',
  description:
    '接入 WorkBuddy / CodeBuddy 个人与企业 AI 编码订阅，将内置 Claude Sonnet、DeepSeek-R1/V3、GPT-4o 等多模型会员额度统一转化为标准 API。',
  defaultModels: [
    'workbuddy-auto',
    'workbuddy-claude-3.7-sonnet',
    'workbuddy-claude-4-sonnet',
    'workbuddy-deepseek-r1',
    'workbuddy-deepseek-v3',
    'workbuddy-gpt-4o',
  ],
  docsTip:
    '支持通过 IDE OAuth 授权登录绑定、导入本地客户端 Session Token JSON，或直接从浏览器 DevTools 复制一条 WorkBuddy 请求 cURL 自动解析。',
  supportedAuthMethods: [
    {
      method: 'oauth_callback',
      label: 'WorkBuddy IDE / Web 登录授权',
      description:
        '打开 WorkBuddy / CodeBuddy 官方授权登录页面，登录完成后粘贴回调 URL 或提取的授权 Token 自动绑定。',
      supportsOAuthUrl: true,
      fields: [
        {
          key: 'accessToken',
          label: 'WorkBuddy Access Token',
          placeholder: 'wb_at_... 或 eyJhbGci...',
          secret: true,
        },
        {
          key: 'refreshToken',
          label: 'Refresh Token (可选)',
          placeholder: 'wb_rt_...',
          secret: true,
        },
        {
          key: 'baseUrl',
          label: 'WorkBuddy 网关地址 (可选)',
          placeholder: 'https://www.codebuddy.ai/v1',
        },
      ],
    },
    {
      method: 'session_token',
      label: 'IDE Session Token / JSON',
      description:
        '粘贴 WorkBuddy / CodeBuddy 客户端 Bearer AccessToken、RefreshToken 或本地会话配置 JSON。',
      fields: [
        {
          key: 'accessToken',
          label: 'Bearer Access Token',
          placeholder: 'eyJhbGci... 或 wb_session_...',
          secret: true,
          required: true,
        },
        {
          key: 'refreshToken',
          label: 'Refresh Token (可选)',
          placeholder: 'wb_rt_...',
          secret: true,
        },
        {
          key: 'organizationId',
          label: '企业 / Workspace ID (可选)',
          placeholder: 'ws_xxxxxxxx',
        },
        {
          key: 'baseUrl',
          label: '上游网关 Base URL',
          placeholder:
            'https://www.codebuddy.ai/v1 或 https://copilot.tencent.com/v1',
        },
      ],
    },
    {
      method: 'cookie_import',
      label: '浏览器 DevTools cURL / Cookie',
      description:
        '粘贴浏览器或抓包工具中的 WorkBuddy 对话请求 cURL 或 Cookie 字符串，自动保留工作区签名头与上游端点。',
      fields: [
        {
          key: 'sessionCookie',
          label: 'WorkBuddy 会话 Cookie',
          placeholder: 'wb_session=...; wb_uid=...',
          secret: true,
          multiline: true,
        },
        {
          key: 'accessToken',
          label: 'Authorization Token (可选)',
          placeholder: 'Bearer token...',
          secret: true,
        },
        {
          key: 'baseUrl',
          label: 'WorkBuddy 接口 Base URL',
          placeholder: 'https://www.codebuddy.ai/v1',
        },
      ],
    },
  ],
};

function buildWorkBuddyHeaders(
  creds: SubscriptionCredentials,
  reqExtraHeaders?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'WorkBuddy-IDE/2.4.0 (CodeBuddy; RelayGateway)',
    'X-Product': 'WorkBuddy',
    'X-Client-Type': 'ide-extension',
    ...(creds.extraHeaders || {}),
    ...(reqExtraHeaders || {}),
  };

  const token = creds.accessToken || creds.apiKey;
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (creds.sessionCookie) {
    headers['Cookie'] = creds.sessionCookie;
  }
  if (creds.organizationId) {
    headers['X-Workspace-Id'] = creds.organizationId;
  }
  if (creds.projectId) {
    headers['X-Project-Id'] = creds.projectId;
  }

  return headers;
}

function resolveWorkBuddyChatEndpoint(rawBaseUrl?: string): string {
  const base = (rawBaseUrl || WORKBUDDY_DEFAULT_BASE_URL).replace(/\/+$/, '');
  if (
    base.endsWith('/chat/completions') ||
    base.endsWith('/chat') ||
    base.endsWith('/completions')
  ) {
    return base;
  }
  return `${base}/chat/completions`;
}

function resolveWorkBuddyModelsEndpoint(rawBaseUrl?: string): string {
  const base = (rawBaseUrl || WORKBUDDY_DEFAULT_BASE_URL).replace(/\/+$/, '');
  const stripped = base.replace(/\/chat\/completions$/i, '');
  return `${stripped}/models`;
}

function normalizeWorkBuddyUpstreamModel(model: string): string {
  const mapping: Record<string, string> = {
    'workbuddy-auto': 'auto',
    'workbuddy-claude-3.7-sonnet': 'claude-3-7-sonnet-20250219',
    'workbuddy-claude-4-sonnet': 'claude-sonnet-4-20250514',
    'workbuddy-deepseek-r1': 'deepseek-r1',
    'workbuddy-deepseek-v3': 'deepseek-v3',
    'workbuddy-gpt-4o': 'gpt-4o',
  };
  return mapping[model] || model;
}

export const workbuddyProviderAdapter: SubscriptionProviderAdapter = {
  meta: workbuddyMeta,

  async buildOAuthUrl(params) {
    const state = params?.state || generateOAuthState('wb');
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const redirectUri = params?.redirectUri || WORKBUDDY_DEFAULT_REDIRECT_URI;

    const url = new URL(WORKBUDDY_OAUTH_AUTHORIZE_URL);
    url.searchParams.set('client_type', 'ide');
    url.searchParams.set('product', 'workbuddy');
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');

    return {
      url: url.toString(),
      state,
      codeVerifier,
      instructions:
        '1. 点击打开 WorkBuddy / CodeBuddy 登录授权页完成账号登录；2. 复制浏览器跳转后的回调 URL（含 ?code=... 或 ?token=...）粘贴至下方，或直接从浏览器 DevTools 复制任意带 Authorization/Cookie 的 cURL 导入。',
    };
  },

  async exchangeOAuthCallback(input) {
    const raw = input.callbackUrlOrCode.trim();
    const parsed = parseCredentialInput(raw, 'workbuddy');

    if (
      parsed.credentials.accessToken ||
      parsed.credentials.sessionCookie ||
      parsed.credentials.apiKey
    ) {
      return {
        ...parsed.credentials,
        accountEmail: parsed.accountEmail,
        planTier: parsed.planTier || 'WorkBuddy Pro',
      };
    }

    const code = parsed.oauthCode || raw;
    if (code.startsWith('mock_')) {
      return {
        accessToken: 'wb_mock_oauth_access_token',
        refreshToken: 'wb_mock_oauth_refresh_token',
        baseUrl: 'mock://workbuddy',
        raw: 'mock',
        expiresAt: Date.now() + 24 * 3600 * 1000,
        accountEmail: 'workbuddy-pro@example.com',
        planTier: 'WorkBuddy Pro (Sandbox)',
      };
    }

    const tokenEndpoint =
      process.env.WORKBUDDY_TOKEN_URL ||
      'https://www.codebuddy.ai/api/oauth/token';

    const res = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'WorkBuddy-IDE/2.4.0',
      },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code,
        code_verifier: input.codeVerifier,
        redirect_uri: input.redirectUri || WORKBUDDY_DEFAULT_REDIRECT_URI,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        `WorkBuddy 授权码换取 Token 失败 (HTTP ${res.status}): ${errBody.slice(0, 220)}。提示：您也可直接粘贴 IDE Token 或浏览器 DevTools cURL 导入。`
      );
    }

    const data = (await res.json()) as Record<string, unknown>;
    const accessToken =
      (typeof data.access_token === 'string' && data.access_token) ||
      (typeof data.token === 'string' && data.token) ||
      undefined;
    const refreshToken =
      typeof data.refresh_token === 'string' ? data.refresh_token : undefined;
    const expiresIn =
      typeof data.expires_in === 'number' ? data.expires_in : 86400;

    return {
      accessToken,
      refreshToken,
      expiresAt: Date.now() + expiresIn * 1000,
      accountEmail:
        typeof data.email === 'string' ? data.email : parsed.accountEmail,
      planTier:
        typeof data.plan === 'string' ? data.plan : 'WorkBuddy Pro Subscription',
    };
  },

  parseImportedCredential(rawInput: string) {
    return parseCredentialInput(rawInput, 'workbuddy').credentials;
  },

  async refreshCredentials(account: SubscriptionAccount) {
    if (isMockSubscription(account)) {
      return {
        expiresAt: Date.now() + 24 * 3600 * 1000,
      };
    }

    const refreshToken = account.credentials.refreshToken;
    if (!refreshToken) {
      throw new Error('当前 WorkBuddy 账号未配置 refresh_token');
    }

    const base = (
      account.credentials.baseUrl || WORKBUDDY_DEFAULT_BASE_URL
    ).replace(/\/v1\/?$/, '');
    const res = await fetch(`${base}/api/oauth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'WorkBuddy-IDE/2.4.0',
      },
      body: JSON.stringify({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `WorkBuddy Token 刷新失败 (HTTP ${res.status}): ${errText.slice(0, 200)}`
      );
    }

    const data = (await res.json()) as Record<string, unknown>;
    const expiresIn =
      typeof data.expires_in === 'number' ? data.expires_in : 86400;

    return {
      accessToken:
        typeof data.access_token === 'string'
          ? data.access_token
          : account.credentials.accessToken,
      ...(typeof data.refresh_token === 'string'
        ? { refreshToken: data.refresh_token }
        : {}),
      expiresAt: Date.now() + expiresIn * 1000,
    };
  },

  async checkHealth(account: SubscriptionAccount) {
    if (isMockSubscription(account)) {
      return {
        ok: true,
        latencyMs: 42,
        message: '沙箱订阅通道连通正常 (Mock Mode)',
        detectedModels: workbuddyMeta.defaultModels,
        planTier: account.planTier || 'Pro Subscription',
      };
    }

    const started = Date.now();
    const creds = account.credentials;
    const headers = buildWorkBuddyHeaders(creds);

    try {
      const modelsUrl = resolveWorkBuddyModelsEndpoint(creds.baseUrl);
      const res = await fetch(modelsUrl, {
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
          message: `WorkBuddy 订阅网关连通正常 (${latencyMs}ms)`,
          detectedModels:
            detectedModels.length > 0 ? detectedModels : undefined,
          planTier: account.planTier || 'WorkBuddy Pro',
        };
      }

      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          latencyMs,
          message: `WorkBuddy 订阅凭证鉴权失败 (HTTP ${res.status})，请检查 Token 或 Cookie`,
        };
      }

      // Fallback lightweight chat probe when upstream gateway does not expose GET /models
      const probeRes = await fetch(resolveWorkBuddyChatEndpoint(creds.baseUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: normalizeWorkBuddyUpstreamModel(
            account.models[0] || 'workbuddy-auto'
          ),
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 4,
          stream: false,
        }),
      });

      const totalLatency = Date.now() - started;
      if (!probeRes.ok) {
        const errBody = await probeRes.text().catch(() => '');
        return {
          ok: false,
          latencyMs: totalLatency,
          message: `WorkBuddy 上游探测返回 HTTP ${probeRes.status}: ${errBody.slice(0, 160)}`,
        };
      }

      return {
        ok: true,
        latencyMs: totalLatency,
        message: `WorkBuddy 订阅对话接口验证通过 (${totalLatency}ms)`,
        planTier: account.planTier || 'WorkBuddy Pro',
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: `WorkBuddy 连通异常: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },

  async chat(
    account: SubscriptionAccount,
    req: UnifiedChatRequest
  ): Promise<UnifiedChatResponse> {
    if (isMockSubscription(account)) {
      return buildMockChatResponse(account, req, 'WorkBuddy Pro');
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
      yield* streamMockChatChunks(account, req, 'WorkBuddy Pro');
      return;
    }

    const creds = account.credentials;
    const endpoint = resolveWorkBuddyChatEndpoint(creds.baseUrl);
    const headers = buildWorkBuddyHeaders(creds, req.extraHeaders);

    const messages = req.system
      ? [{ role: 'system' as const, content: req.system }, ...req.messages]
      : req.messages;

    const upstreamModel = creds.baseUrl
      ? req.model
      : normalizeWorkBuddyUpstreamModel(req.model);

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: upstreamModel,
        requested_model: req.model,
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
        `WorkBuddy 上游请求失败 (HTTP ${res.status}): ${errText.slice(0, 320)}`
      );
    }

    const contentType = res.headers.get('content-type') || '';
    const streamId = `wb_${Date.now().toString(36)}`;

    if (contentType.includes('application/json')) {
      const json = (await res.json()) as Record<string, unknown>;
      const choices = Array.isArray(json.choices) ? json.choices : [];
      const first = (choices[0] || {}) as Record<string, unknown>;
      const msg = (first.message || {}) as Record<string, unknown>;
      const text =
        (typeof msg.content === 'string' && msg.content) ||
        (typeof json.answer === 'string' && json.answer) ||
        (typeof json.content === 'string' && json.content) ||
        '';
      const reasoning =
        typeof msg.reasoning_content === 'string'
          ? msg.reasoning_content
          : undefined;
      const usageObj = json.usage as Record<string, number> | undefined;

      yield {
        id: typeof json.id === 'string' ? json.id : streamId,
        model: req.model,
        deltaContent: text,
        ...(reasoning ? { deltaReasoning: reasoning } : {}),
        finishReason: 'stop',
        usage: usageObj
          ? {
              promptTokens: Number(usageObj.prompt_tokens || 0),
              completionTokens: Number(usageObj.completion_tokens || 0),
              totalTokens: Number(usageObj.total_tokens || 0),
            }
          : {
              promptTokens: estimateTokens(
                messages.map((m) => extractMessageText(m.content)).join('\n')
              ),
              completionTokens: estimateTokens(text),
              totalTokens:
                estimateTokens(
                  messages.map((m) => extractMessageText(m.content)).join('\n')
                ) + estimateTokens(text),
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
          (typeof parsed.answer === 'string' && parsed.answer) ||
          undefined;

        const deltaReasoning =
          (typeof delta.reasoning_content === 'string' &&
            delta.reasoning_content) ||
          (typeof delta.reasoning === 'string' && delta.reasoning) ||
          (typeof parsed.reasoning_content === 'string' &&
            parsed.reasoning_content) ||
          (typeof parsed.thought === 'string' && parsed.thought) ||
          undefined;

        const finishReason =
          typeof first.finish_reason === 'string'
            ? first.finish_reason
            : parsed.done === true
              ? 'stop'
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
