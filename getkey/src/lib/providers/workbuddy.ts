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

const WORKBUDDY_CN_DEFAULT_BASE_URL =
  process.env.WORKBUDDY_DEFAULT_BASE_URL || 'https://copilot.tencent.com/v2';
const WORKBUDDY_CN_OAUTH_URL =
  process.env.WORKBUDDY_OAUTH_URL || 'https://copilot.tencent.com/login';
const WORKBUDDY_CN_REDIRECT_URI =
  'http://localhost:17890/workbuddy/cn/callback';

const workbuddyMeta: ProviderMetadata = {
  id: 'workbuddy',
  name: '腾讯 WorkBuddy (国内/教育公益版)',
  badge: '国内教育公益 · 2000积分/月',
  accentColor: '#10b981',
  region: 'cn',
  category: '教育公益 / AI 工作台',
  portalUrl: 'https://www.workbuddy.cn',
  cliExtractCommand:
    'Get-Content "$env:USERPROFILE\\.workbuddy\\*.json","$env:USERPROFILE\\.codebuddy\\*.json" -ErrorAction SilentlyContinue',
  description:
    '腾讯 WorkBuddy 中国站与全国在职教师教育公益版（每月 2,000 积分自动补满 + 混元系列免费兜底），支持中国站 copilot.tencent.com / workbuddy.cn 微信扫码、手机号与教师身份凭证、本地客户端 .workbuddy / .codebuddy 提取及腾讯云模型路由 CMR。',
  defaultModels: [
    'hunyuan-turbos-latest',
    'hunyuan-t1-latest',
    'hunyuan-a13b',
    'deepseek-v3.1',
    'deepseek-r1',
    'glm-5',
    'kimi-k2.5',
    'minimax-m2.5',
    'qwen3-coder-plus',
    'ModelRouter/auto',
  ],
  docsTip:
    '支持全国在职教师教育公益版（微信扫码/手机号登录认证享每月 2,000 积分 + 混元免费），可一键复制命令提取本地 .workbuddy / .codebuddy 登录凭证或粘贴 DevTools cURL 绑定。',
  supportedAuthMethods: [
    {
      method: 'oauth_callback',
      label: '微信扫码 / 教师教育公益版授权',
      description:
        '打开腾讯 WorkBuddy 中国站 (workbuddy.cn / copilot.tencent.com) 使用微信扫码或教师手机号完成登录，粘贴回调 URL 或客户端授权凭证绑定。',
      supportsOAuthUrl: true,
      fields: [
        {
          key: 'accessToken',
          label: 'WorkBuddy 国内版 Access Token',
          placeholder: 'wb_cn_... 或 eyJhbGci...',
          secret: true,
        },
        {
          key: 'refreshToken',
          label: 'Refresh Token (可选)',
          placeholder: 'wb_rt_...',
          secret: true,
        },
        {
          key: 'organizationId',
          label: '学校 / 教师公益工作区 ID (可选)',
          placeholder: 'edu_... 或腾讯云账号 UIN',
        },
        {
          key: 'baseUrl',
          label: '国内网关 / 腾讯云 CMR 地址 (默认 copilot.tencent.com/v2)',
          placeholder:
            'https://copilot.tencent.com/v2 或 https://cmr.ccs.tencentyun.com/v1',
        },
      ],
    },
    {
      method: 'session_token',
      label: '本地客户端 .workbuddy 凭证 / CMR 密钥',
      description:
        '从本地 ~/.workbuddy 或 ~/.codebuddy 目录提取客户端登录 JSON / Bearer Token，或填写腾讯云模型路由 CMR 密钥。',
      fields: [
        {
          key: 'accessToken',
          label: '客户端 Bearer Token / CMR API Key',
          placeholder: 'eyJhbGci... 或 sk-cmr-...',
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
          label: '教师公益认证 / 企业组织 ID (可选)',
          placeholder: 'edu_workspace_...',
        },
        {
          key: 'baseUrl',
          label: '上游端点 Base URL',
          placeholder:
            'https://copilot.tencent.com/v2 或 https://www.workbuddy.cn/api/v1',
        },
      ],
    },
    {
      method: 'cookie_import',
      label: '中国站网页 cURL / Cookie 导入',
      description:
        '从浏览器 workbuddy.cn 或 copilot.tencent.com 复制任意对话请求 cURL 或 Cookie，自动保留国内站点签名请求头。',
      fields: [
        {
          key: 'sessionCookie',
          label: 'WorkBuddy 中国站 Cookie',
          placeholder: 'wb_token=...; login_uin=...',
          secret: true,
          multiline: true,
        },
        {
          key: 'accessToken',
          label: 'Authorization Token (可选)',
          placeholder: 'Bearer ...',
          secret: true,
        },
        {
          key: 'baseUrl',
          label: '国内站接口地址',
          placeholder: 'https://copilot.tencent.com/v2',
        },
      ],
    },
  ],
};

function buildWorkBuddyCnHeaders(
  creds: SubscriptionCredentials,
  reqExtraHeaders?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent':
      'WorkBuddy-CN/2.6.0 (TencentCloud; EducationPublicWelfare; Windows)',
    Origin: 'https://www.workbuddy.cn',
    Referer: 'https://www.workbuddy.cn/',
    'X-Product': 'WorkBuddy-CN',
    'X-Site-Region': 'cn',
    'X-Edition': 'education-public-welfare',
    ...(creds.extraHeaders || {}),
    ...(reqExtraHeaders || {}),
  };

  const token = creds.accessToken || creds.apiKey;
  if (token) {
    headers['Authorization'] = token.startsWith('Bearer ')
      ? token
      : `Bearer ${token}`;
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

function resolveWorkBuddyCnChatEndpoint(rawBaseUrl?: string): string {
  const base = (rawBaseUrl || WORKBUDDY_CN_DEFAULT_BASE_URL).replace(
    /\/+$/,
    ''
  );
  if (
    base.endsWith('/chat/completions') ||
    base.endsWith('/chat') ||
    base.endsWith('/completions')
  ) {
    return base;
  }
  if (base.endsWith('/v1') || base.endsWith('/v2')) {
    return `${base}/chat/completions`;
  }
  return `${base}/v1/chat/completions`;
}

function resolveWorkBuddyCnModelsEndpoint(rawBaseUrl?: string): string {
  const chatUrl = resolveWorkBuddyCnChatEndpoint(rawBaseUrl);
  return chatUrl.replace(/\/chat\/completions$/i, '/models');
}

export const workbuddyProviderAdapter: SubscriptionProviderAdapter = {
  meta: workbuddyMeta,

  async buildOAuthUrl(params) {
    const state = params?.state || generateOAuthState('wbcn');
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const redirectUri = params?.redirectUri || WORKBUDDY_CN_REDIRECT_URI;

    const url = new URL(WORKBUDDY_CN_OAUTH_URL);
    url.searchParams.set('client_type', 'workbuddy-cn');
    url.searchParams.set('channel', 'education');
    url.searchParams.set('site', 'cn');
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
        '1. 点击打开腾讯 WorkBuddy 中国站 (copilot.tencent.com / workbuddy.cn)，使用微信扫码或教师认证手机号登录（享每月 2,000 教育公益积分 + 混元免费）；2. 登录成功后复制浏览器回调 URL（?code=... 或 ?token=...），或运行弹窗内的本地客户端提取命令导入 ~/.workbuddy 登录 JSON。',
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
        planTier:
          parsed.planTier || '教师教育公益版 (2000积分/月 + 混元免费)',
      };
    }

    const code = parsed.oauthCode || raw;
    if (code.startsWith('mock_')) {
      return {
        accessToken: 'wb_cn_edu_mock_access_token',
        refreshToken: 'wb_cn_edu_mock_refresh_token',
        baseUrl: 'mock://workbuddy',
        raw: 'mock',
        expiresAt: Date.now() + 24 * 3600 * 1000,
        accountEmail: 'teacher-edu@workbuddy.cn',
        planTier: '教师教育公益版 (2000积分/月 + 混元免费)',
      };
    }

    const tokenEndpoint =
      process.env.WORKBUDDY_TOKEN_URL ||
      'https://copilot.tencent.com/api/oauth/token';

    const res = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://www.workbuddy.cn',
        'User-Agent': 'WorkBuddy-CN/2.6.0',
      },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code,
        site: 'cn',
        code_verifier: input.codeVerifier,
        redirect_uri: input.redirectUri || WORKBUDDY_CN_REDIRECT_URI,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        `腾讯 WorkBuddy 国内站授权换取失败 (HTTP ${res.status}): ${errBody.slice(0, 200)}。提示：建议直接在「智能导入」粘贴本地 .workbuddy JSON 或网页 DevTools cURL。`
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
        typeof data.plan === 'string'
          ? data.plan
          : '教师教育公益版 (2000积分/月 + 混元免费)',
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
      throw new Error('当前腾讯 WorkBuddy 账号未配置 refresh_token');
    }

    const base = (
      account.credentials.baseUrl || WORKBUDDY_CN_DEFAULT_BASE_URL
    ).replace(/\/v[12]\/?$/, '');
    const res = await fetch(`${base}/api/oauth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://www.workbuddy.cn',
        'User-Agent': 'WorkBuddy-CN/2.6.0',
      },
      body: JSON.stringify({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `腾讯 WorkBuddy Token 刷新失败 (HTTP ${res.status}): ${errText.slice(0, 200)}`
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
        planTier:
          account.planTier || '教师教育公益版 (2000积分/月 + 混元免费)',
      };
    }

    const started = Date.now();
    const creds = account.credentials;
    const headers = buildWorkBuddyCnHeaders(creds);

    try {
      const modelsUrl = resolveWorkBuddyCnModelsEndpoint(creds.baseUrl);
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
          message: `腾讯 WorkBuddy 国内/教育公益版网关连通正常 (${latencyMs}ms)`,
          detectedModels:
            detectedModels.length > 0 ? detectedModels : undefined,
          planTier:
            account.planTier || '教师教育公益版 (2000积分/月 + 混元免费)',
        };
      }

      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          latencyMs,
          message: `腾讯 WorkBuddy 国内版凭证鉴权失败 (HTTP ${res.status})，请检查 Token 或 Cookie`,
        };
      }

      const probeRes = await fetch(
        resolveWorkBuddyCnChatEndpoint(creds.baseUrl),
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: account.models[0] || 'hunyuan-turbos-latest',
            messages: [{ role: 'user', content: 'ping' }],
            max_tokens: 4,
            stream: false,
          }),
        }
      );

      const totalLatency = Date.now() - started;
      if (!probeRes.ok) {
        const errBody = await probeRes.text().catch(() => '');
        return {
          ok: false,
          latencyMs: totalLatency,
          message: `腾讯 WorkBuddy 上游探测返回 HTTP ${probeRes.status}: ${errBody.slice(0, 160)}`,
        };
      }

      return {
        ok: true,
        latencyMs: totalLatency,
        message: `腾讯 WorkBuddy 国内/教育公益版对话验证通过 (${totalLatency}ms)`,
        planTier:
          account.planTier || '教师教育公益版 (2000积分/月 + 混元免费)',
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: `腾讯 WorkBuddy 连通异常: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },

  async chat(
    account: SubscriptionAccount,
    req: UnifiedChatRequest
  ): Promise<UnifiedChatResponse> {
    if (isMockSubscription(account)) {
      return buildMockChatResponse(
        account,
        req,
        '腾讯 WorkBuddy (国内教育公益版)'
      );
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
      yield* streamMockChatChunks(
        account,
        req,
        '腾讯 WorkBuddy (国内教育公益版)'
      );
      return;
    }

    const creds = account.credentials;
    const endpoint = resolveWorkBuddyCnChatEndpoint(creds.baseUrl);
    const headers = buildWorkBuddyCnHeaders(creds, req.extraHeaders);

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
        `腾讯 WorkBuddy 国内版上游请求失败 (HTTP ${res.status}): ${errText.slice(0, 320)}`
      );
    }

    const contentType = res.headers.get('content-type') || '';
    const streamId = `wbcn_${Date.now().toString(36)}`;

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
        // Ignore heartbeat frames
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
