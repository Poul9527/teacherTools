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
  isMockSubscription,
  iterSseEvents,
  parseCredentialInput,
  streamMockChatChunks,
} from './curl-parser';

const ANTHROPIC_DEFAULT_BASE_URL = 'https://api.anthropic.com';
const CLAUDE_CODE_CLIENT_ID =
  process.env.CLAUDE_OAUTH_CLIENT_ID ||
  '9d1c250a-e61b-44d9-88ed-5944d1962f5e';
const CLAUDE_CODE_REDIRECT_URI =
  'https://console.anthropic.com/oauth/code/callback';

const claudeMeta: ProviderMetadata = {
  id: 'claude',
  name: 'Claude Pro / Max 订阅',
  badge: 'Claude Code / Max',
  accentColor: '#d97706',
  region: 'global',
  category: 'AI 编程与推理旗舰',
  portalUrl: 'https://claude.ai',
  cliExtractCommand:
    'Get-Content "$env:USERPROFILE\\.claude\\.credentials.json" -ErrorAction SilentlyContinue',
  description:
    '接入 Anthropic Claude Pro / Max 会员 OAuth 凭证 (Claude Code 授权令牌)、Web sessionKey 桥接网关或官方 /v1/messages API。',
  defaultModels: [
    'claude-sonnet-4-20250514',
    'claude-3-7-sonnet-20250219',
    'claude-3-5-haiku-20241022',
  ],
  docsTip:
    '支持 Claude Code OAuth PKCE 授权码换取 sk-ant-oat01-* 订阅令牌（支持自动续期），也可直接配置 Anthropic API Key 或兼容网关。',
  supportedAuthMethods: [
    {
      method: 'oauth_callback',
      label: 'Claude Code OAuth 订阅授权',
      description:
        '使用 Anthropic 官方 OAuth PKCE 流程登录 Claude Pro / Max 订阅账号，获取 sk-ant-oat01-* 订阅令牌与 Refresh Token。',
      supportsOAuthUrl: true,
      fields: [
        {
          key: 'accessToken',
          label: 'Claude OAuth Access Token',
          placeholder: 'sk-ant-oat01-...',
          secret: true,
        },
        {
          key: 'refreshToken',
          label: 'Claude OAuth Refresh Token',
          placeholder: 'sk-ant-ort01-...',
          secret: true,
        },
        {
          key: 'baseUrl',
          label: '上游地址 (默认 https://api.anthropic.com)',
          placeholder: 'https://api.anthropic.com',
        },
      ],
    },
    {
      method: 'session_token',
      label: 'SessionKey / 订阅桥接凭证',
      description:
        '使用 Claude Web 订阅 sessionKey (sk-ant-sid01-...) 或 Bearer 订阅代理凭证。',
      fields: [
        {
          key: 'sessionCookie',
          label: 'SessionKey / Cookie',
          placeholder: 'sessionKey=sk-ant-sid01-...',
          secret: true,
          multiline: true,
        },
        {
          key: 'accessToken',
          label: 'Bearer Token (可选)',
          placeholder: 'sk-ant-oat01-... 或自定义网关 Token',
          secret: true,
        },
        {
          key: 'baseUrl',
          label: '上游网关 Base URL',
          placeholder: 'https://api.anthropic.com',
        },
      ],
    },
    {
      method: 'api_key',
      label: 'Anthropic API Key',
      description:
        '配置标准 Anthropic API Key (sk-ant-api03-...) 或任意兼容 /v1/messages 协议的中转服务。',
      fields: [
        {
          key: 'apiKey',
          label: 'Anthropic API Key',
          placeholder: 'sk-ant-api03-...',
          secret: true,
          required: true,
        },
        {
          key: 'baseUrl',
          label: 'Base URL (默认 https://api.anthropic.com)',
          placeholder: 'https://api.anthropic.com',
        },
      ],
    },
  ],
};

function resolveAnthropicMessagesUrl(rawBaseUrl?: string): string {
  const base = (rawBaseUrl || ANTHROPIC_DEFAULT_BASE_URL).replace(/\/+$/, '');
  if (base.endsWith('/v1/messages') || base.endsWith('/messages')) {
    return base;
  }
  if (base.endsWith('/v1')) {
    return `${base}/messages`;
  }
  return `${base}/v1/messages`;
}

function buildClaudeHeaders(
  creds: SubscriptionCredentials,
  reqExtraHeaders?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
    ...(creds.extraHeaders || {}),
    ...(reqExtraHeaders || {}),
  };

  if (creds.accessToken) {
    headers['Authorization'] = `Bearer ${creds.accessToken}`;
    if (creds.accessToken.startsWith('sk-ant-oat')) {
      headers['anthropic-beta'] = 'oauth-2025-04-20';
    }
  } else if (creds.apiKey) {
    headers['x-api-key'] = creds.apiKey;
  }

  if (creds.sessionCookie) {
    headers['Cookie'] = creds.sessionCookie.includes('=')
      ? creds.sessionCookie
      : `sessionKey=${creds.sessionCookie}`;
  }

  return headers;
}

function convertContentToAnthropicBlocks(
  content: ChatMessage['content']
): string | Array<Record<string, unknown>> {
  if (typeof content === 'string') {
    return content || ' ';
  }
  if (Array.isArray(content)) {
    const blocks: Array<Record<string, unknown>> = [];
    for (const part of content) {
      if (typeof part.text === 'string' && part.text) {
        blocks.push({ type: 'text', text: part.text });
      } else if (part.image_url?.url) {
        const dataMatch = part.image_url.url.match(
          /^data:([^;]+);base64,(.+)$/
        );
        if (dataMatch) {
          blocks.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: dataMatch[1],
              data: dataMatch[2],
            },
          });
        } else {
          blocks.push({
            type: 'image',
            source: {
              type: 'url',
              url: part.image_url.url,
            },
          });
        }
      }
    }
    return blocks.length > 0 ? blocks : ' ';
  }
  return ' ';
}

function buildAnthropicPayload(
  req: UnifiedChatRequest,
  stream: boolean
): Record<string, unknown> {
  const systemParts: string[] = [];
  if (req.system) systemParts.push(req.system);

  const messages: Array<{
    role: 'user' | 'assistant';
    content: string | Array<Record<string, unknown>>;
  }> = [];

  for (const msg of req.messages) {
    if (msg.role === 'system') {
      const txt = extractMessageText(msg.content).trim();
      if (txt) systemParts.push(txt);
      continue;
    }

    const role: 'user' | 'assistant' =
      msg.role === 'assistant' ? 'assistant' : 'user';
    const converted = convertContentToAnthropicBlocks(msg.content);

    const prev = messages[messages.length - 1];
    if (prev && prev.role === role) {
      const prevText =
        typeof prev.content === 'string'
          ? prev.content
          : extractMessageText(msg.content);
      const currText = extractMessageText(msg.content);
      prev.content = `${prevText}\n\n${currText}`;
    } else {
      messages.push({ role, content: converted });
    }
  }

  if (messages.length === 0) {
    messages.push({ role: 'user', content: 'Hello' });
  } else if (messages[0].role !== 'user') {
    messages.unshift({ role: 'user', content: 'Continue' });
  }

  const payload: Record<string, unknown> = {
    model: req.model,
    messages,
    max_tokens: req.max_tokens || 4096,
    stream,
  };

  if (systemParts.length > 0) {
    payload.system = systemParts.join('\n\n');
  }
  if (typeof req.temperature === 'number') {
    payload.temperature = req.temperature;
  }
  if (typeof req.top_p === 'number') {
    payload.top_p = req.top_p;
  }
  if (req.stop) {
    payload.stop_sequences = Array.isArray(req.stop) ? req.stop : [req.stop];
  }

  return payload;
}

function mapAnthropicStopReason(reason?: string | null): string | null {
  if (!reason) return null;
  if (reason === 'end_turn' || reason === 'stop_sequence') return 'stop';
  if (reason === 'max_tokens') return 'length';
  if (reason === 'tool_use') return 'tool_calls';
  return 'stop';
}

export const claudeProviderAdapter: SubscriptionProviderAdapter = {
  meta: claudeMeta,

  async buildOAuthUrl(params) {
    const state = params?.state || generateOAuthState('claude');
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const redirectUri = params?.redirectUri || CLAUDE_CODE_REDIRECT_URI;

    const url = new URL('https://claude.ai/oauth/authorize');
    url.searchParams.set('code', 'true');
    url.searchParams.set('client_id', CLAUDE_CODE_CLIENT_ID);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set(
      'scope',
      'org:create_api_key user:profile user:inference'
    );
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('state', state);

    return {
      url: url.toString(),
      state,
      codeVerifier,
      instructions:
        '1. 点击打开 Claude.ai 授权页面登录您的 Claude Pro / Max 订阅账号；2. 点击授权后页面将展示形如 code#state 的授权码（或回调 URL）；3. 复制该授权码粘贴到下方换取 Claude OAuth 令牌。',
    };
  },

  async exchangeOAuthCallback(input) {
    const raw = input.callbackUrlOrCode.trim();
    const parsed = parseCredentialInput(raw, 'claude');

    if (
      parsed.credentials.accessToken ||
      parsed.credentials.apiKey ||
      parsed.credentials.sessionCookie
    ) {
      return {
        ...parsed.credentials,
        accountEmail: parsed.accountEmail,
        planTier: parsed.planTier || 'Claude Max',
      };
    }

    let code = parsed.oauthCode || raw;
    let state: string | undefined = parsed.oauthState;
    if (!parsed.oauthCode && raw.includes('#') && !raw.startsWith('http')) {
      const [codePart, statePart] = raw.split('#');
      code = codePart.trim();
      state = statePart?.trim();
    }

    if (code.startsWith('mock_')) {
      return {
        accessToken: 'sk-ant-oat01-mock-claude-subscription-token',
        refreshToken: 'sk-ant-ort01-mock-claude-refresh-token',
        baseUrl: 'mock://claude',
        raw: 'mock',
        expiresAt: Date.now() + 8 * 3600 * 1000,
        accountEmail: 'claude-max@example.com',
        planTier: 'Claude Max (Sandbox)',
      };
    }

    const res = await fetch('https://console.anthropic.com/v1/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: CLAUDE_CODE_CLIENT_ID,
        code,
        ...(state ? { state } : {}),
        redirect_uri: input.redirectUri || CLAUDE_CODE_REDIRECT_URI,
        code_verifier: input.codeVerifier,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `Claude OAuth Token 换取失败 (HTTP ${res.status}): ${errText.slice(0, 240)}`
      );
    }

    const data = (await res.json()) as Record<string, unknown>;
    const expiresIn =
      typeof data.expires_in === 'number' ? data.expires_in : 28800;
    const acctObj =
      data.account && typeof data.account === 'object'
        ? (data.account as Record<string, unknown>)
        : undefined;

    return {
      accessToken:
        typeof data.access_token === 'string' ? data.access_token : undefined,
      refreshToken:
        typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
      expiresAt: Date.now() + expiresIn * 1000,
      accountEmail:
        acctObj && typeof acctObj.email_address === 'string'
          ? acctObj.email_address
          : undefined,
      planTier: 'Claude Pro / Max (OAuth)',
    };
  },

  parseImportedCredential(rawInput: string) {
    return parseCredentialInput(rawInput, 'claude').credentials;
  },

  async refreshCredentials(account: SubscriptionAccount) {
    if (isMockSubscription(account)) {
      return {
        expiresAt: Date.now() + 8 * 3600 * 1000,
      };
    }

    const refreshToken = account.credentials.refreshToken;
    if (!refreshToken) {
      throw new Error('当前 Claude 账号未保存 refresh_token');
    }

    const res = await fetch('https://console.anthropic.com/v1/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'refresh_token',
        client_id: CLAUDE_CODE_CLIENT_ID,
        refresh_token: refreshToken,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `Claude OAuth 刷新失败 (HTTP ${res.status}): ${errText.slice(0, 220)}`
      );
    }

    const data = (await res.json()) as Record<string, unknown>;
    const expiresIn =
      typeof data.expires_in === 'number' ? data.expires_in : 28800;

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
        detectedModels: claudeMeta.defaultModels,
        planTier: account.planTier || 'Pro Subscription',
      };
    }

    const started = Date.now();
    const creds = account.credentials;
    const endpoint = resolveAnthropicMessagesUrl(creds.baseUrl);
    const headers = buildClaudeHeaders(creds);

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: account.models[0] || 'claude-3-5-haiku-20241022',
          max_tokens: 4,
          messages: [{ role: 'user', content: 'ping' }],
        }),
      });

      const latencyMs = Date.now() - started;
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          ok: false,
          latencyMs,
          message: `Claude 上游返回 HTTP ${res.status}: ${errBody.slice(0, 180)}`,
        };
      }

      return {
        ok: true,
        latencyMs,
        message: `Claude 订阅通道连通正常 (${latencyMs}ms)`,
        planTier: account.planTier || 'Claude Max',
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: `Claude 连通测试失败: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },

  async chat(
    account: SubscriptionAccount,
    req: UnifiedChatRequest
  ): Promise<UnifiedChatResponse> {
    if (isMockSubscription(account)) {
      return buildMockChatResponse(account, req, 'Claude Max');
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
      yield* streamMockChatChunks(account, req, 'Claude Max');
      return;
    }

    const creds = account.credentials;
    const endpoint = resolveAnthropicMessagesUrl(creds.baseUrl);
    const headers = buildClaudeHeaders(creds, req.extraHeaders);
    const payload = buildAnthropicPayload(req, true);

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `Claude 上游调用失败 (HTTP ${res.status}): ${errText.slice(0, 320)}`
      );
    }

    let messageId = `msg_${Date.now().toString(36)}`;
    let inputTokens = 0;
    let outputTokens = 0;
    let generated = '';
    let emittedFinalUsage = false;

    for await (const evt of iterSseEvents(res.body)) {
      if (evt.data === '[DONE]') break;
      try {
        const obj = JSON.parse(evt.data) as Record<string, unknown>;
        const type =
          (typeof obj.type === 'string' && obj.type) || evt.event || '';

        if (type === 'message_start') {
          const msg = (obj.message || {}) as Record<string, unknown>;
          if (typeof msg.id === 'string') messageId = msg.id;
          const usage = msg.usage as Record<string, number> | undefined;
          if (usage && typeof usage.input_tokens === 'number') {
            inputTokens = usage.input_tokens;
          }
        } else if (type === 'content_block_delta') {
          const delta = (obj.delta || {}) as Record<string, unknown>;
          if (delta.type === 'text_delta' && typeof delta.text === 'string') {
            generated += delta.text;
            yield {
              id: messageId,
              model: req.model,
              deltaContent: delta.text,
              finishReason: null,
            };
          } else if (
            delta.type === 'thinking_delta' &&
            typeof delta.thinking === 'string'
          ) {
            yield {
              id: messageId,
              model: req.model,
              deltaReasoning: delta.thinking,
              finishReason: null,
            };
          }
        } else if (type === 'message_delta') {
          const delta = (obj.delta || {}) as Record<string, unknown>;
          const usage = obj.usage as Record<string, number> | undefined;
          if (usage && typeof usage.output_tokens === 'number') {
            outputTokens = usage.output_tokens;
          }
          const stopReason = mapAnthropicStopReason(
            typeof delta.stop_reason === 'string' ? delta.stop_reason : 'end_turn'
          );
          emittedFinalUsage = true;
          yield {
            id: messageId,
            model: req.model,
            finishReason: stopReason || 'stop',
            usage: {
              promptTokens: inputTokens,
              completionTokens: outputTokens || estimateTokens(generated),
              totalTokens:
                inputTokens + (outputTokens || estimateTokens(generated)),
            },
          };
        }
      } catch {
        // Ignore malformed SSE lines
      }
    }

    if (!emittedFinalUsage) {
      const promptTokens =
        inputTokens ||
        estimateTokens(
          req.messages.map((m) => extractMessageText(m.content)).join('\n')
        );
      const completionTokens = outputTokens || estimateTokens(generated);
      yield {
        id: messageId,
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
