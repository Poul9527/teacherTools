import type {
  ChatMessage,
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

const GEMINI_DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com';
const GEMINI_OAUTH_CLIENT_ID =
  process.env.GEMINI_OAUTH_CLIENT_ID ||
  'gemini-oauth-client-id-via-env';
const GEMINI_OAUTH_CLIENT_SECRET =
  process.env.GEMINI_OAUTH_CLIENT_SECRET || '';
const GEMINI_DEFAULT_REDIRECT_URI = 'http://localhost:8085/oauth2callback';

const geminiMeta: ProviderMetadata = {
  id: 'gemini',
  name: 'Google Gemini 订阅',
  badge: 'Gemini Advanced / CLI',
  accentColor: '#3b82f6',
  region: 'global',
  category: '海外旗舰订阅 / CLI',
  portalUrl: 'https://gemini.google.com',
  cliExtractCommand:
    'Get-Content "$env:USERPROFILE\\.gemini\\oauth_creds.json" -ErrorAction SilentlyContinue',
  description:
    '接入 Google AI Pro / Gemini Advanced 个人订阅、Gemini CLI / Code Assist OAuth 凭证或 AI Studio API 通道，支持 Refresh Token 自动续期。',
  defaultModels: [
    'gemini-2.5-pro',
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-2.0-flash-thinking-exp',
  ],
  docsTip:
    '支持一键生成 Google OAuth2 PKCE 授权链接并粘贴回调 URL，或直接导入本地 ~/.gemini/oauth_creds.json 与浏览器 Cookie。',
  supportedAuthMethods: [
    {
      method: 'oauth_callback',
      label: 'Google OAuth / Gemini CLI 授权',
      description:
        '通过 Google OAuth2 PKCE 授权回调或导入 ~/.gemini/oauth_creds.json 绑定 Gemini Advanced / Code Assist 订阅，支持自动刷新 Token。',
      supportsOAuthUrl: true,
      fields: [
        {
          key: 'accessToken',
          label: 'OAuth Access Token',
          placeholder: 'ya29.a0AfB_by...',
          secret: true,
        },
        {
          key: 'refreshToken',
          label: 'OAuth Refresh Token',
          placeholder: '1//0g...',
          secret: true,
        },
        {
          key: 'projectId',
          label: 'GCP / Code Assist Project ID (可选)',
          placeholder: 'gen-lang-client-xxxxxx',
        },
        {
          key: 'baseUrl',
          label: '自定义上游端点 (可选)',
          placeholder: 'https://generativelanguage.googleapis.com',
        },
      ],
    },
    {
      method: 'cookie_import',
      label: 'Web Cookie / cURL 导入',
      description:
        '导入浏览器 Gemini Advanced 网页会话 (__Secure-1PSID / __Secure-1PSIDTS) 或配套 Web Session 反代上游地址。',
      fields: [
        {
          key: 'sessionCookie',
          label: 'Gemini 会话 Cookie',
          placeholder: '__Secure-1PSID=...; __Secure-1PSIDTS=...',
          secret: true,
          multiline: true,
          required: true,
        },
        {
          key: 'baseUrl',
          label: 'Web Cookie 桥接网关 Base URL (可选)',
          placeholder: 'https://your-gemini-web-bridge.example.com/v1',
        },
      ],
    },
    {
      method: 'api_key',
      label: 'AI Studio Key / Gemini 代理',
      description:
        '使用 Google AI Studio API Key (AIza...) 或兼容 Gemini / OpenAI 协议的上游代理地址。',
      fields: [
        {
          key: 'apiKey',
          label: 'Gemini API Key',
          placeholder: 'AIzaSy...',
          secret: true,
          required: true,
        },
        {
          key: 'baseUrl',
          label: '自定义 Base URL (可选)',
          placeholder: 'https://generativelanguage.googleapis.com',
        },
      ],
    },
  ],
};

function buildGeminiAuthHeaders(
  creds: SubscriptionCredentials,
  reqExtraHeaders?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(creds.extraHeaders || {}),
    ...(reqExtraHeaders || {}),
  };

  if (creds.accessToken) {
    headers['Authorization'] = `Bearer ${creds.accessToken}`;
  }
  if (creds.apiKey) {
    if (!creds.accessToken) {
      headers['x-goog-api-key'] = creds.apiKey;
    }
  }
  if (creds.projectId) {
    headers['x-goog-user-project'] = creds.projectId;
  }
  if (creds.sessionCookie) {
    headers['Cookie'] = creds.sessionCookie;
  }

  return headers;
}

function isOpenAICompatGeminiProxy(baseUrl?: string): boolean {
  if (!baseUrl) return false;
  const clean = baseUrl.replace(/\/+$/, '').toLowerCase();
  if (clean.includes('googleapis.com')) return false;
  return clean.endsWith('/v1') || clean.endsWith('/openai');
}

function convertMessagePartsToGemini(
  content: ChatMessage['content']
): Array<Record<string, unknown>> {
  if (typeof content === 'string') {
    return [{ text: content || ' ' }];
  }
  if (Array.isArray(content)) {
    const parts: Array<Record<string, unknown>> = [];
    for (const item of content) {
      if (typeof item.text === 'string' && item.text.length > 0) {
        parts.push({ text: item.text });
      } else if (item.image_url?.url) {
        const dataMatch = item.image_url.url.match(
          /^data:([^;]+);base64,(.+)$/
        );
        if (dataMatch) {
          parts.push({
            inlineData: {
              mimeType: dataMatch[1],
              data: dataMatch[2],
            },
          });
        } else {
          parts.push({
            fileData: {
              mimeType: 'image/jpeg',
              fileUri: item.image_url.url,
            },
          });
        }
      }
    }
    return parts.length > 0 ? parts : [{ text: ' ' }];
  }
  return [{ text: ' ' }];
}

function buildGeminiNativePayload(req: UnifiedChatRequest): Record<string, unknown> {
  const systemChunks: string[] = [];
  if (req.system) systemChunks.push(req.system);

  const contents: Array<{
    role: 'user' | 'model';
    parts: Array<Record<string, unknown>>;
  }> = [];

  for (const msg of req.messages) {
    if (msg.role === 'system') {
      const txt = extractMessageText(msg.content).trim();
      if (txt) systemChunks.push(txt);
      continue;
    }

    const geminiRole: 'user' | 'model' =
      msg.role === 'assistant' ? 'model' : 'user';
    const parts = convertMessagePartsToGemini(msg.content);

    const prev = contents[contents.length - 1];
    if (prev && prev.role === geminiRole) {
      prev.parts.push(...parts);
    } else {
      contents.push({ role: geminiRole, parts });
    }
  }

  if (contents.length === 0) {
    contents.push({ role: 'user', parts: [{ text: 'Hello' }] });
  }

  const generationConfig: Record<string, unknown> = {};
  if (typeof req.temperature === 'number') {
    generationConfig.temperature = req.temperature;
  }
  if (typeof req.top_p === 'number') {
    generationConfig.topP = req.top_p;
  }
  if (typeof req.max_tokens === 'number') {
    generationConfig.maxOutputTokens = req.max_tokens;
  }
  if (req.stop) {
    generationConfig.stopSequences = Array.isArray(req.stop)
      ? req.stop
      : [req.stop];
  }

  const payload: Record<string, unknown> = {
    contents,
  };

  if (systemChunks.length > 0) {
    payload.systemInstruction = {
      parts: [{ text: systemChunks.join('\n\n') }],
    };
  }
  if (Object.keys(generationConfig).length > 0) {
    payload.generationConfig = generationConfig;
  }

  return payload;
}

function mapGeminiFinishReason(reason?: string): string | null {
  if (!reason) return null;
  switch (reason.toUpperCase()) {
    case 'STOP':
      return 'stop';
    case 'MAX_TOKENS':
      return 'length';
    case 'SAFETY':
    case 'RECITATION':
      return 'content_filter';
    default:
      return 'stop';
  }
}

async function* streamOpenAICompatGemini(
  baseUrl: string,
  headers: Record<string, string>,
  req: UnifiedChatRequest
): AsyncGenerator<UnifiedStreamChunk, void, unknown> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  if (headers['x-goog-api-key'] && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${headers['x-goog-api-key']}`;
  }

  const messages = req.system
    ? [{ role: 'system', content: req.system }, ...req.messages]
    : req.messages;

  const res = await fetch(`${cleanBase}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: req.model,
      messages,
      stream: true,
      temperature: req.temperature,
      top_p: req.top_p,
      max_tokens: req.max_tokens,
    }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Gemini 兼容上游返回 HTTP ${res.status}: ${errText.slice(0, 300)}`
    );
  }

  const streamId = `gemini_${Date.now().toString(36)}`;
  for await (const evt of iterSseEvents(res.body)) {
    if (evt.data === '[DONE]') break;
    try {
      const parsed = JSON.parse(evt.data) as Record<string, unknown>;
      const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
      const first = (choices[0] || {}) as Record<string, unknown>;
      const delta = (first.delta || {}) as Record<string, unknown>;
      const usageObj = parsed.usage as Record<string, number> | undefined;

      yield {
        id: typeof parsed.id === 'string' ? parsed.id : streamId,
        model: typeof parsed.model === 'string' ? parsed.model : req.model,
        deltaContent:
          typeof delta.content === 'string' ? delta.content : undefined,
        deltaReasoning:
          typeof delta.reasoning_content === 'string'
            ? delta.reasoning_content
            : undefined,
        finishReason:
          typeof first.finish_reason === 'string' ? first.finish_reason : null,
        usage: usageObj
          ? {
              promptTokens: Number(usageObj.prompt_tokens || 0),
              completionTokens: Number(usageObj.completion_tokens || 0),
              totalTokens: Number(usageObj.total_tokens || 0),
            }
          : undefined,
      };
    } catch {
      // Ignore malformed SSE comment/chunk
    }
  }
}

export const geminiProviderAdapter: SubscriptionProviderAdapter = {
  meta: geminiMeta,

  async buildOAuthUrl(params) {
    const state = params?.state || generateOAuthState('gemini');
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const redirectUri = params?.redirectUri || GEMINI_DEFAULT_REDIRECT_URI;

    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', GEMINI_OAUTH_CLIENT_ID);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set(
      'scope',
      [
        'https://www.googleapis.com/auth/cloud-platform',
        'https://www.googleapis.com/auth/generative-language.retriever',
        'https://www.googleapis.com/auth/userinfo.email',
        'openid',
      ].join(' ')
    );
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');

    return {
      url: url.toString(),
      state,
      codeVerifier,
      instructions:
        '1. 点击打开 Google 官方授权页登录您的 Gemini 订阅账号；2. 授权完成后浏览器会跳转至 localhost:8085（即使显示无法访问页面也属正常）；3. 复制浏览器地址栏完整的回调 URL（含 ?code=...）粘贴到下方即可完成绑定。',
    };
  },

  async exchangeOAuthCallback(input) {
    const raw = input.callbackUrlOrCode.trim();
    const parsed = parseCredentialInput(raw, 'gemini');

    if (
      parsed.credentials.accessToken ||
      parsed.credentials.refreshToken ||
      parsed.credentials.apiKey
    ) {
      return {
        ...parsed.credentials,
        accountEmail: parsed.accountEmail,
        planTier: parsed.planTier || 'Gemini Advanced (OAuth)',
      };
    }

    const code = parsed.oauthCode || raw;
    if (code.startsWith('mock_')) {
      return {
        accessToken: 'ya29.mock_gemini_oauth_access_token',
        refreshToken: '1//mock_gemini_oauth_refresh_token',
        baseUrl: 'mock://gemini',
        raw: 'mock',
        expiresAt: Date.now() + 3600 * 1000,
        accountEmail: 'gemini-pro@example.com',
        planTier: 'Gemini Advanced (Sandbox)',
      };
    }

    const redirectUri = input.redirectUri || GEMINI_DEFAULT_REDIRECT_URI;
    const body = new URLSearchParams({
      code,
      client_id: GEMINI_OAUTH_CLIENT_ID,
      client_secret: GEMINI_OAUTH_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });
    if (input.codeVerifier) {
      body.set('code_verifier', input.codeVerifier);
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!tokenRes.ok) {
      const errBody = await tokenRes.text().catch(() => '');
      throw new Error(
        `Google OAuth Token 换取失败 (HTTP ${tokenRes.status}): ${errBody.slice(0, 240)}`
      );
    }

    const tokenJson = (await tokenRes.json()) as Record<string, unknown>;
    const accessToken =
      typeof tokenJson.access_token === 'string'
        ? tokenJson.access_token
        : undefined;
    const refreshToken =
      typeof tokenJson.refresh_token === 'string'
        ? tokenJson.refresh_token
        : undefined;
    const expiresIn =
      typeof tokenJson.expires_in === 'number' ? tokenJson.expires_in : 3600;

    let accountEmail: string | undefined;
    if (typeof tokenJson.id_token === 'string') {
      accountEmail = inspectJwt(tokenJson.id_token).email;
    }

    if (!accountEmail && accessToken) {
      try {
        const infoRes = await fetch(
          'https://www.googleapis.com/oauth2/v2/userinfo',
          {
            headers: { Authorization: `Bearer ${accessToken}` },
          }
        );
        if (infoRes.ok) {
          const info = (await infoRes.json()) as Record<string, unknown>;
          if (typeof info.email === 'string') accountEmail = info.email;
        }
      } catch {
        // Optional email enrichment
      }
    }

    return {
      accessToken,
      refreshToken,
      expiresAt: Date.now() + expiresIn * 1000,
      accountEmail,
      planTier: 'Gemini Advanced / Code Assist',
    };
  },

  parseImportedCredential(rawInput: string) {
    return parseCredentialInput(rawInput, 'gemini').credentials;
  },

  async refreshCredentials(account: SubscriptionAccount) {
    if (isMockSubscription(account)) {
      return {
        expiresAt: Date.now() + 3600 * 1000,
      };
    }

    const refreshToken = account.credentials.refreshToken;
    if (!refreshToken) {
      throw new Error('当前 Gemini 账号未保存 refresh_token，无法自动续期');
    }

    const body = new URLSearchParams({
      client_id: GEMINI_OAUTH_CLIENT_ID,
      client_secret: GEMINI_OAUTH_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `Gemini OAuth 刷新失败 (HTTP ${res.status}): ${errText.slice(0, 240)}`
      );
    }

    const data = (await res.json()) as Record<string, unknown>;
    const expiresIn =
      typeof data.expires_in === 'number' ? data.expires_in : 3600;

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
        detectedModels: geminiMeta.defaultModels,
        planTier: account.planTier || 'Pro Subscription',
      };
    }

    const started = Date.now();
    const creds = account.credentials;
    const baseUrl = (creds.baseUrl || GEMINI_DEFAULT_BASE_URL).replace(
      /\/+$/,
      ''
    );

    try {
      const headers = buildGeminiAuthHeaders(creds);
      const checkUrl = isOpenAICompatGeminiProxy(baseUrl)
        ? `${baseUrl}/models`
        : `${baseUrl}/v1beta/models?pageSize=50`;

      if (isOpenAICompatGeminiProxy(baseUrl) && creds.apiKey && !creds.accessToken) {
        headers['Authorization'] = `Bearer ${creds.apiKey}`;
      }

      const res = await fetch(checkUrl, {
        method: 'GET',
        headers,
      });

      const latencyMs = Date.now() - started;
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return {
          ok: false,
          latencyMs,
          message: `上游响应异常 HTTP ${res.status}: ${errText.slice(0, 160)}`,
        };
      }

      const data = (await res.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const detectedModels: string[] = [];

      if (Array.isArray(data.models)) {
        for (const item of data.models) {
          if (item && typeof item === 'object') {
            const name = (item as Record<string, unknown>).name;
            if (typeof name === 'string' && name.includes('gemini')) {
              detectedModels.push(name.replace(/^models\//, ''));
            }
          }
        }
      } else if (Array.isArray(data.data)) {
        for (const item of data.data) {
          if (item && typeof item === 'object') {
            const id = (item as Record<string, unknown>).id;
            if (typeof id === 'string') detectedModels.push(id);
          }
        }
      }

      return {
        ok: true,
        latencyMs,
        message: `Gemini 订阅通道连通正常 (${latencyMs}ms)`,
        detectedModels:
          detectedModels.length > 0 ? detectedModels.slice(0, 20) : undefined,
        planTier:
          account.planTier ||
          (creds.accessToken ? 'Gemini Advanced (OAuth)' : 'Gemini API'),
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: `Gemini 连通测试失败: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },

  async chat(
    account: SubscriptionAccount,
    req: UnifiedChatRequest
  ): Promise<UnifiedChatResponse> {
    if (isMockSubscription(account)) {
      return buildMockChatResponse(account, req, 'Gemini Advanced');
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
      yield* streamMockChatChunks(account, req, 'Gemini Advanced');
      return;
    }

    const creds = account.credentials;
    const baseUrl = (creds.baseUrl || GEMINI_DEFAULT_BASE_URL).replace(
      /\/+$/,
      ''
    );
    const headers = buildGeminiAuthHeaders(creds, req.extraHeaders);

    if (isOpenAICompatGeminiProxy(baseUrl)) {
      yield* streamOpenAICompatGemini(baseUrl, headers, req);
      return;
    }

    const cleanModel = req.model.replace(/^models\//, '');
    const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse`;
    const payload = buildGeminiNativePayload(req);

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `Gemini 上游调用失败 (HTTP ${res.status}): ${errText.slice(0, 320)}`
      );
    }

    const contentType = res.headers.get('content-type') || '';
    const streamId = `gemini_${Date.now().toString(36)}`;

    const parseGeminiObject = (
      obj: Record<string, unknown>
    ): UnifiedStreamChunk | null => {
      const candidates = Array.isArray(obj.candidates) ? obj.candidates : [];
      const first = (candidates[0] || {}) as Record<string, unknown>;
      const content = (first.content || {}) as Record<string, unknown>;
      const parts = Array.isArray(content.parts) ? content.parts : [];

      let deltaContent = '';
      let deltaReasoning = '';

      for (const p of parts) {
        if (p && typeof p === 'object') {
          const partObj = p as Record<string, unknown>;
          const txt = typeof partObj.text === 'string' ? partObj.text : '';
          if (partObj.thought === true) {
            deltaReasoning += txt;
          } else {
            deltaContent += txt;
          }
        }
      }

      const usageMeta = obj.usageMetadata as Record<string, number> | undefined;
      const usage = usageMeta
        ? {
            promptTokens: Number(usageMeta.promptTokenCount || 0),
            completionTokens: Number(usageMeta.candidatesTokenCount || 0),
            totalTokens: Number(
              usageMeta.totalTokenCount ||
                (usageMeta.promptTokenCount || 0) +
                  (usageMeta.candidatesTokenCount || 0)
            ),
          }
        : undefined;

      const finishReason = mapGeminiFinishReason(
        typeof first.finishReason === 'string' ? first.finishReason : undefined
      );

      if (!deltaContent && !deltaReasoning && !finishReason && !usage) {
        return null;
      }

      return {
        id: typeof obj.responseId === 'string' ? obj.responseId : streamId,
        model:
          typeof obj.modelVersion === 'string' ? obj.modelVersion : cleanModel,
        ...(deltaContent ? { deltaContent } : {}),
        ...(deltaReasoning ? { deltaReasoning } : {}),
        finishReason,
        ...(usage ? { usage } : {}),
      };
    };

    if (contentType.includes('application/json')) {
      const rawJson: unknown = await res.json();
      const items = Array.isArray(rawJson) ? rawJson : [rawJson];
      for (const item of items) {
        if (item && typeof item === 'object') {
          const chunk = parseGeminiObject(item as Record<string, unknown>);
          if (chunk) yield chunk;
        }
      }
      return;
    }

    let totalGenerated = '';
    let gotUsage = false;

    for await (const evt of iterSseEvents(res.body)) {
      if (evt.data === '[DONE]') break;
      try {
        const obj = JSON.parse(evt.data) as Record<string, unknown>;
        const chunk = parseGeminiObject(obj);
        if (chunk) {
          if (chunk.deltaContent) totalGenerated += chunk.deltaContent;
          if (chunk.usage) gotUsage = true;
          yield chunk;
        }
      } catch {
        // Ignore partial non-JSON lines
      }
    }

    if (!gotUsage && totalGenerated) {
      const promptTokens = estimateTokens(
        req.messages.map((m) => extractMessageText(m.content)).join('\n')
      );
      const completionTokens = estimateTokens(totalGenerated);
      yield {
        id: streamId,
        model: cleanModel,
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
