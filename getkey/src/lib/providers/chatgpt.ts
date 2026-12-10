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
  inspectJwt,
  isMockSubscription,
  iterSseEvents,
  parseCredentialInput,
  streamMockChatChunks,
} from './curl-parser';

const OPENAI_DEFAULT_API_BASE = 'https://api.openai.com/v1';
const CHATGPT_CODEX_RESPONSES_URL =
  'https://chatgpt.com/backend-api/codex/responses';
const OPENAI_CODEX_CLIENT_ID =
  process.env.OPENAI_CODEX_CLIENT_ID || 'app_EMoamEEZ73f0CkXaXp7hrann';
const OPENAI_CODEX_REDIRECT_URI = 'http://localhost:1455/auth/callback';

const chatgptMeta: ProviderMetadata = {
  id: 'chatgpt',
  name: 'ChatGPT Plus / Codex 订阅',
  badge: 'Plus / Pro / Team / Codex',
  accentColor: '#14b8a6',
  region: 'global',
  category: '海外旗舰订阅 / Codex',
  portalUrl: 'https://chatgpt.com',
  cliExtractCommand:
    'Get-Content "$env:USERPROFILE\\.codex\\auth.json" -ErrorAction SilentlyContinue',
  description:
    '支持 OpenAI Codex CLI 官方 OAuth PKCE 登录绑定 ChatGPT Plus / Pro / Team 会员账号，或导入 Web Session / API Key 中转调用。',
  defaultModels: [
    'gpt-4o',
    'gpt-4.1',
    'gpt-4.1-mini',
    'o3',
    'o4-mini',
    'codex-mini-latest',
  ],
  docsTip:
    '支持一键生成 auth.openai.com OAuth PKCE 授权链接、导入本地 ~/.codex/auth.json 或粘贴 chatgpt.com/api/auth/session JSON。',
  supportedAuthMethods: [
    {
      method: 'oauth_callback',
      label: 'OpenAI Codex OAuth PKCE 授权',
      description:
        '通过 auth.openai.com 官方 OAuth PKCE 流程绑定 ChatGPT Plus / Pro / Team 订阅，自动获取 Refresh Token 实现无感续期。',
      supportsOAuthUrl: true,
      fields: [
        {
          key: 'accessToken',
          label: 'ChatGPT OAuth Access Token',
          placeholder: 'eyJhbGciOiJSUzI1NiIs...',
          secret: true,
        },
        {
          key: 'refreshToken',
          label: 'OAuth Refresh Token',
          placeholder: 'rt_...',
          secret: true,
        },
        {
          key: 'organizationId',
          label: 'ChatGPT Account / Team ID (可选)',
          placeholder: 'acct_... 或 UUID',
        },
        {
          key: 'baseUrl',
          label: '自定义上游地址 (可选)',
          placeholder: '留空默认自动匹配 Codex 订阅端点',
        },
      ],
    },
    {
      method: 'session_token',
      label: 'ChatGPT Session / auth.json',
      description:
        '粘贴 chatgpt.com/api/auth/session JSON、AccessToken (eyJ...)、~/.codex/auth.json 或 __Secure-next-auth.session-token Cookie。',
      fields: [
        {
          key: 'accessToken',
          label: 'ChatGPT AccessToken (eyJ...)',
          placeholder: 'eyJhbGciOi...',
          secret: true,
        },
        {
          key: 'sessionCookie',
          label: '__Secure-next-auth.session-token (可选)',
          placeholder: '__Secure-next-auth.session-token=...',
          secret: true,
          multiline: true,
        },
        {
          key: 'baseUrl',
          label: '自定义上游网关 (可选)',
          placeholder: 'https://chatgpt.com/backend-api/codex',
        },
      ],
    },
    {
      method: 'api_key',
      label: 'OpenAI API Key / Chat2API 网关',
      description:
        '使用标准 sk-... API Key 或任意兼容 OpenAI /v1/chat/completions 与 /v1/responses 的上游反代网关。',
      fields: [
        {
          key: 'apiKey',
          label: 'API Key',
          placeholder: 'sk-proj-...',
          secret: true,
          required: true,
        },
        {
          key: 'baseUrl',
          label: 'Base URL (默认 https://api.openai.com/v1)',
          placeholder: 'https://api.openai.com/v1',
        },
      ],
    },
  ],
};

async function exchangeChatGptSessionCookie(cookieInput: string): Promise<{
  accessToken: string;
  expiresAt?: number;
  accountEmail?: string;
  planTier?: string;
}> {
  const cookieHeader = cookieInput.includes('=')
    ? cookieInput
    : `__Secure-next-auth.session-token=${cookieInput}`;

  const res = await fetch('https://chatgpt.com/api/auth/session', {
    method: 'GET',
    headers: {
      Cookie: cookieHeader,
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`ChatGPT Session 换取 AccessToken 失败 (HTTP ${res.status})`);
  }

  const data = (await res.json()) as Record<string, unknown>;
  if (typeof data.accessToken !== 'string' || !data.accessToken) {
    throw new Error('ChatGPT Session 已失效或未返回 accessToken');
  }

  const jwt = inspectJwt(data.accessToken);
  const userObj =
    data.user && typeof data.user === 'object'
      ? (data.user as Record<string, unknown>)
      : undefined;

  return {
    accessToken: data.accessToken,
    expiresAt:
      jwt.exp ||
      (typeof data.expires === 'string' ? Date.parse(data.expires) : undefined),
    accountEmail:
      (userObj && typeof userObj.email === 'string'
        ? userObj.email
        : undefined) || jwt.email,
    planTier: jwt.planTier || 'ChatGPT Subscription',
  };
}

function shouldUseResponsesEndpoint(
  creds: SubscriptionCredentials,
  model: string
): { useResponses: boolean; endpoint: string } {
  const rawBase = creds.baseUrl?.replace(/\/+$/, '');

  if (rawBase) {
    if (rawBase.endsWith('/responses')) {
      return { useResponses: true, endpoint: rawBase };
    }
    if (rawBase.includes('/backend-api/codex')) {
      return {
        useResponses: true,
        endpoint: `${rawBase}/responses`,
      };
    }
    if (model.toLowerCase().includes('codex') && rawBase.endsWith('/v1')) {
      return {
        useResponses: true,
        endpoint: `${rawBase}/responses`,
      };
    }
    if (rawBase.endsWith('/chat/completions')) {
      return { useResponses: false, endpoint: rawBase };
    }
    return {
      useResponses: false,
      endpoint: `${rawBase}/chat/completions`,
    };
  }

  // No custom baseUrl provided: check if using ChatGPT OAuth / Web Session JWT vs standard API key
  if (!creds.apiKey && creds.accessToken) {
    const jwt = inspectJwt(creds.accessToken);
    if (
      jwt.isJwt &&
      (jwt.issuer?.includes('openai.com') ||
        jwt.payload?.['https://api.openai.com/auth'])
    ) {
      return { useResponses: true, endpoint: CHATGPT_CODEX_RESPONSES_URL };
    }
  }

  if (model.toLowerCase().includes('codex')) {
    return {
      useResponses: true,
      endpoint: `${OPENAI_DEFAULT_API_BASE}/responses`,
    };
  }

  return {
    useResponses: false,
    endpoint: `${OPENAI_DEFAULT_API_BASE}/chat/completions`,
  };
}

function buildOpenAIHeaders(
  creds: SubscriptionCredentials,
  token: string,
  reqExtraHeaders?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(creds.extraHeaders || {}),
    ...(reqExtraHeaders || {}),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (creds.sessionCookie) {
    headers['Cookie'] = creds.sessionCookie;
  }

  const jwt = token ? inspectJwt(token) : { isJwt: false };
  const acctId = creds.organizationId || jwt.organizationId;
  if (acctId) {
    if (acctId.startsWith('org-')) {
      headers['OpenAI-Organization'] = acctId;
    } else {
      headers['chatgpt-account-id'] = acctId;
    }
  }

  return headers;
}

async function* streamResponsesProtocol(
  endpoint: string,
  headers: Record<string, string>,
  req: UnifiedChatRequest
): AsyncGenerator<UnifiedStreamChunk, void, unknown> {
  const systemParts: string[] = [];
  if (req.system) systemParts.push(req.system);

  const inputItems: Array<Record<string, unknown>> = [];
  for (const m of req.messages) {
    if (m.role === 'system') {
      const txt = extractMessageText(m.content).trim();
      if (txt) systemParts.push(txt);
      continue;
    }
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    const contentType = role === 'assistant' ? 'output_text' : 'input_text';
    const text = extractMessageText(m.content);
    inputItems.push({
      type: 'message',
      role,
      content: [{ type: contentType, text }],
    });
  }

  if (inputItems.length === 0) {
    inputItems.push({
      type: 'message',
      role: 'user',
      content: [{ type: 'input_text', text: 'Hello' }],
    });
  }

  const payload: Record<string, unknown> = {
    model: req.model,
    input: inputItems,
    stream: true,
  };
  if (systemParts.length > 0) {
    payload.instructions = systemParts.join('\n\n');
  }
  if (typeof req.temperature === 'number') {
    payload.temperature = req.temperature;
  }
  if (typeof req.max_tokens === 'number') {
    payload.max_output_tokens = req.max_tokens;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      ...headers,
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `ChatGPT Codex / Responses 上游调用失败 (HTTP ${res.status}): ${errText.slice(0, 320)}`
    );
  }

  const streamId = `resp_${Date.now().toString(36)}`;
  let generated = '';
  let gotUsage = false;

  for await (const evt of iterSseEvents(res.body)) {
    if (evt.data === '[DONE]') break;
    try {
      const obj = JSON.parse(evt.data) as Record<string, unknown>;
      const type =
        (typeof obj.type === 'string' && obj.type) || evt.event || '';

      if (type === 'response.output_text.delta' && typeof obj.delta === 'string') {
        generated += obj.delta;
        yield {
          id: typeof obj.item_id === 'string' ? obj.item_id : streamId,
          model: req.model,
          deltaContent: obj.delta,
          finishReason: null,
        };
      } else if (
        (type === 'response.reasoning_summary_text.delta' ||
          type === 'response.reasoning.delta') &&
        typeof obj.delta === 'string'
      ) {
        yield {
          id: streamId,
          model: req.model,
          deltaReasoning: obj.delta,
          finishReason: null,
        };
      } else if (type === 'response.completed') {
        const respObj = (obj.response || {}) as Record<string, unknown>;
        const usageObj = respObj.usage as Record<string, number> | undefined;
        if (usageObj) {
          gotUsage = true;
          yield {
            id: typeof respObj.id === 'string' ? respObj.id : streamId,
            model:
              typeof respObj.model === 'string' ? respObj.model : req.model,
            finishReason: 'stop',
            usage: {
              promptTokens: Number(usageObj.input_tokens || 0),
              completionTokens: Number(usageObj.output_tokens || 0),
              totalTokens: Number(
                usageObj.total_tokens ||
                  (usageObj.input_tokens || 0) + (usageObj.output_tokens || 0)
              ),
            },
          };
        }
      }
    } catch {
      // Ignore non-JSON lines
    }
  }

  if (!gotUsage) {
    const promptTokens = estimateTokens(
      req.messages.map((m) => extractMessageText(m.content)).join('\n')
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
}

export const chatgptProviderAdapter: SubscriptionProviderAdapter = {
  meta: chatgptMeta,

  async buildOAuthUrl(params) {
    const state = params?.state || generateOAuthState('codex');
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const redirectUri = params?.redirectUri || OPENAI_CODEX_REDIRECT_URI;

    const url = new URL('https://auth.openai.com/oauth/authorize');
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', OPENAI_CODEX_CLIENT_ID);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('scope', 'openid profile email offline_access');
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('id_token_add_organizations', 'true');
    url.searchParams.set('codex_cli_simplified_flow', 'true');
    url.searchParams.set('state', state);

    return {
      url: url.toString(),
      state,
      codeVerifier,
      instructions:
        '1. 点击打开 OpenAI 官方登录授权页并登录您的 ChatGPT Plus / Pro / Team 账号；2. 授权成功后浏览器将跳转至 localhost:1455/auth/callback?code=...；3. 复制浏览器地址栏完整回调链接粘贴到下方自动换取 OAuth 与 Refresh Token。',
    };
  },

  async exchangeOAuthCallback(input) {
    const raw = input.callbackUrlOrCode.trim();
    const parsed = parseCredentialInput(raw, 'chatgpt');

    if (
      parsed.credentials.accessToken ||
      parsed.credentials.apiKey ||
      parsed.credentials.refreshToken
    ) {
      return {
        ...parsed.credentials,
        accountEmail: parsed.accountEmail,
        planTier: parsed.planTier || 'ChatGPT Plus',
      };
    }

    const code = parsed.oauthCode || raw;
    if (code.startsWith('mock_')) {
      return {
        accessToken: 'eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6ImNoYXRncHQtcGx1c0BleGFtcGxlLmNvbSJ9.mock',
        refreshToken: 'rt_mock_chatgpt_codex_refresh',
        baseUrl: 'mock://chatgpt',
        raw: 'mock',
        expiresAt: Date.now() + 8 * 3600 * 1000,
        accountEmail: 'chatgpt-plus@example.com',
        planTier: 'ChatGPT Plus (Sandbox)',
      };
    }

    const redirectUri = input.redirectUri || OPENAI_CODEX_REDIRECT_URI;
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: OPENAI_CODEX_CLIENT_ID,
      code,
      redirect_uri: redirectUri,
    });
    if (input.codeVerifier) {
      body.set('code_verifier', input.codeVerifier);
    }

    const res = await fetch('https://auth.openai.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `OpenAI OAuth Token 换取失败 (HTTP ${res.status}): ${errText.slice(0, 240)}`
      );
    }

    const data = (await res.json()) as Record<string, unknown>;
    const accessToken =
      typeof data.access_token === 'string' ? data.access_token : undefined;
    const refreshToken =
      typeof data.refresh_token === 'string' ? data.refresh_token : undefined;
    const idToken =
      typeof data.id_token === 'string' ? data.id_token : undefined;
    const expiresIn =
      typeof data.expires_in === 'number' ? data.expires_in : 28800;

    const accessJwt = accessToken ? inspectJwt(accessToken) : { isJwt: false };
    const idJwt = idToken ? inspectJwt(idToken) : { isJwt: false };

    return {
      accessToken,
      refreshToken,
      organizationId: accessJwt.organizationId || idJwt.organizationId,
      expiresAt: accessJwt.exp || Date.now() + expiresIn * 1000,
      accountEmail: idJwt.email || accessJwt.email,
      planTier: accessJwt.planTier || idJwt.planTier || 'ChatGPT Plus / Codex',
    };
  },

  parseImportedCredential(rawInput: string) {
    return parseCredentialInput(rawInput, 'chatgpt').credentials;
  },

  async refreshCredentials(account: SubscriptionAccount) {
    if (isMockSubscription(account)) {
      return {
        expiresAt: Date.now() + 8 * 3600 * 1000,
      };
    }

    if (account.credentials.refreshToken) {
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: OPENAI_CODEX_CLIENT_ID,
        refresh_token: account.credentials.refreshToken,
      });

      const res = await fetch('https://auth.openai.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(
          `OpenAI OAuth 刷新失败 (HTTP ${res.status}): ${errText.slice(0, 220)}`
        );
      }

      const data = (await res.json()) as Record<string, unknown>;
      const accessToken =
        typeof data.access_token === 'string'
          ? data.access_token
          : account.credentials.accessToken;
      const expiresIn =
        typeof data.expires_in === 'number' ? data.expires_in : 28800;
      const jwt = accessToken ? inspectJwt(accessToken) : { isJwt: false };

      return {
        accessToken,
        ...(typeof data.refresh_token === 'string'
          ? { refreshToken: data.refresh_token }
          : {}),
        expiresAt: jwt.exp || Date.now() + expiresIn * 1000,
      };
    }

    if (account.credentials.sessionCookie) {
      const exchanged = await exchangeChatGptSessionCookie(
        account.credentials.sessionCookie
      );
      return {
        accessToken: exchanged.accessToken,
        expiresAt: exchanged.expiresAt,
      };
    }

    throw new Error('当前 ChatGPT 账号没有 refresh_token 或 sessionCookie，无法续期');
  },

  async checkHealth(account: SubscriptionAccount) {
    if (isMockSubscription(account)) {
      return {
        ok: true,
        latencyMs: 42,
        message: '沙箱订阅通道连通正常 (Mock Mode)',
        detectedModels: chatgptMeta.defaultModels,
        planTier: account.planTier || 'Pro Subscription',
      };
    }

    const started = Date.now();
    const creds = account.credentials;

    try {
      let token = creds.apiKey || creds.accessToken || '';
      if (!token && creds.sessionCookie) {
        const exchanged = await exchangeChatGptSessionCookie(
          creds.sessionCookie
        );
        token = exchanged.accessToken;
      }

      const jwt = token ? inspectJwt(token) : { isJwt: false };
      if (jwt.isJwt && jwt.exp && jwt.exp < Date.now()) {
        return {
          ok: false,
          latencyMs: Date.now() - started,
          message: 'ChatGPT AccessToken 已过期，请点击刷新凭证或重新授权',
        };
      }

      const { useResponses, endpoint } = shouldUseResponsesEndpoint(
        creds,
        account.models[0] || 'gpt-4o'
      );

      if (useResponses && endpoint === CHATGPT_CODEX_RESPONSES_URL) {
        return {
          ok: true,
          latencyMs: Math.max(12, Date.now() - started),
          message: `ChatGPT OAuth 订阅令牌有效${jwt.email ? ` (${jwt.email})` : ''}`,
          detectedModels: chatgptMeta.defaultModels,
          planTier: jwt.planTier || account.planTier || 'ChatGPT Plus',
        };
      }

      const base = (creds.baseUrl || OPENAI_DEFAULT_API_BASE).replace(
        /\/+$/,
        ''
      );
      const modelsUrl = base.endsWith('/models')
        ? base
        : `${base.replace(/\/(chat\/completions|responses)$/, '')}/models`;

      const res = await fetch(modelsUrl, {
        method: 'GET',
        headers: buildOpenAIHeaders(creds, token),
      });

      const latencyMs = Date.now() - started;
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          ok: false,
          latencyMs,
          message: `ChatGPT / OpenAI 上游返回 HTTP ${res.status}: ${errBody.slice(0, 160)}`,
        };
      }

      const json = (await res.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const detectedModels: string[] = [];
      if (Array.isArray(json.data)) {
        for (const m of json.data) {
          if (m && typeof m === 'object') {
            const id = (m as Record<string, unknown>).id;
            if (typeof id === 'string') detectedModels.push(id);
          }
        }
      }

      return {
        ok: true,
        latencyMs,
        message: `ChatGPT / OpenAI 通道连通正常 (${latencyMs}ms)`,
        detectedModels:
          detectedModels.length > 0 ? detectedModels.slice(0, 25) : undefined,
        planTier: jwt.planTier || account.planTier || 'ChatGPT Plus',
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: `ChatGPT 连通检查失败: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },

  async chat(
    account: SubscriptionAccount,
    req: UnifiedChatRequest
  ): Promise<UnifiedChatResponse> {
    if (isMockSubscription(account)) {
      return buildMockChatResponse(account, req, 'ChatGPT Plus');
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
      yield* streamMockChatChunks(account, req, 'ChatGPT Plus');
      return;
    }

    const creds = account.credentials;
    let token = creds.apiKey || creds.accessToken || '';
    if (!token && creds.sessionCookie) {
      const exchanged = await exchangeChatGptSessionCookie(creds.sessionCookie);
      token = exchanged.accessToken;
    }

    const { useResponses, endpoint } = shouldUseResponsesEndpoint(
      creds,
      req.model
    );
    const headers = buildOpenAIHeaders(creds, token, req.extraHeaders);

    if (useResponses) {
      yield* streamResponsesProtocol(endpoint, headers, req);
      return;
    }

    const messages = req.system
      ? [{ role: 'system' as const, content: req.system }, ...req.messages]
      : req.messages;

    const payload: Record<string, unknown> = {
      model: req.model,
      messages,
      stream: true,
      stream_options: { include_usage: true },
    };
    if (typeof req.temperature === 'number') {
      payload.temperature = req.temperature;
    }
    if (typeof req.top_p === 'number') {
      payload.top_p = req.top_p;
    }
    if (typeof req.max_tokens === 'number') {
      payload.max_tokens = req.max_tokens;
    }
    if (req.tools) payload.tools = req.tools;
    if (req.stop) payload.stop = req.stop;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `ChatGPT 上游调用失败 (HTTP ${res.status}): ${errText.slice(0, 320)}`
      );
    }

    const streamId = `chatcmpl_${Date.now().toString(36)}`;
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
          typeof delta.content === 'string' ? delta.content : undefined;
        const deltaReasoning =
          typeof delta.reasoning_content === 'string'
            ? delta.reasoning_content
            : undefined;
        const finishReason =
          typeof first.finish_reason === 'string' ? first.finish_reason : null;

        const usageObj = parsed.usage as Record<string, number> | undefined;
        const usage = usageObj
          ? {
              promptTokens: Number(usageObj.prompt_tokens || 0),
              completionTokens: Number(usageObj.completion_tokens || 0),
              totalTokens: Number(usageObj.total_tokens || 0),
            }
          : undefined;

        if (deltaContent) generated += deltaContent;
        if (usage) gotUsage = true;

        if (deltaContent || deltaReasoning || finishReason || usage) {
          yield {
            id: typeof parsed.id === 'string' ? parsed.id : streamId,
            model:
              typeof parsed.model === 'string' ? parsed.model : req.model,
            ...(deltaContent ? { deltaContent } : {}),
            ...(deltaReasoning ? { deltaReasoning } : {}),
            finishReason,
            ...(usage ? { usage } : {}),
          };
        }
      } catch {
        // Ignore non-JSON lines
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
