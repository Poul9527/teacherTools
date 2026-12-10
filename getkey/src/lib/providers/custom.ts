import type {
  CustomProviderSpec,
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
  isMockSubscription,
  iterSseEvents,
  parseCredentialInput,
  streamMockChatChunks,
} from './curl-parser';

function buildAuthMethodSpecsForCustom(
  spec?: CustomProviderSpec
): SupportedAuthMethodSpec[] {
  if (!spec) {
    return [
      {
        method: 'session_token',
        label: 'Bearer Token / 订阅网关凭证',
        description:
          '适用于任意兼容 OpenAI / Anthropic 接口规范的第三方 AI 订阅反代或企业内部网关。',
        fields: [
          {
            key: 'baseUrl',
            label: '上游 Base URL',
            placeholder: 'https://your-gateway.example.com/v1',
            required: true,
          },
          {
            key: 'accessToken',
            label: 'Bearer Token / API Key',
            placeholder: 'sk-... 或 eyJ...',
            secret: true,
          },
          {
            key: 'sessionCookie',
            label: '附加 Cookie (可选)',
            placeholder: 'session=...',
            secret: true,
            multiline: true,
          },
        ],
      },
      {
        method: 'cookie_import',
        label: 'DevTools cURL / Cookie 导入',
        description: '配置自定义上游端点与浏览器 Cookie / 自定义请求头。',
        fields: [
          {
            key: 'baseUrl',
            label: '上游接口地址',
            placeholder: 'https://your-service.example.com/v1',
            required: true,
          },
          {
            key: 'sessionCookie',
            label: 'Session Cookie',
            placeholder: 'token=...; uid=...',
            secret: true,
            multiline: true,
            required: true,
          },
        ],
      },
      {
        method: 'api_key',
        label: '标准 API Key',
        description: '使用自定义端点与标准 API Key 接入。',
        fields: [
          {
            key: 'baseUrl',
            label: 'Base URL',
            placeholder: 'https://api.example.com/v1',
            required: true,
          },
          {
            key: 'apiKey',
            label: 'API Key',
            placeholder: 'sk-...',
            secret: true,
            required: true,
          },
        ],
      },
    ];
  }

  if (spec.authType === 'cookie') {
    return [
      {
        method: 'cookie_import',
        label: `${spec.name} Cookie 会话凭证`,
        description: `使用浏览器 Cookie 接入 ${spec.name} (${spec.baseUrl})`,
        fields: [
          {
            key: 'sessionCookie',
            label: '会话 Cookie',
            placeholder: 'session=...; auth_token=...',
            secret: true,
            multiline: true,
            required: true,
          },
          {
            key: 'baseUrl',
            label: '覆盖上游地址 (可选)',
            placeholder: spec.baseUrl,
          },
        ],
      },
    ];
  }

  if (spec.authType === 'header') {
    const headerLabel = spec.authHeaderName || 'X-API-Key';
    return [
      {
        method: 'api_key',
        label: `${headerLabel} 头部鉴权`,
        description: `通过自定义请求头 ${headerLabel} 接入 ${spec.name}`,
        fields: [
          {
            key: 'apiKey',
            label: `${headerLabel} 值`,
            placeholder: '输入鉴权密钥或令牌...',
            secret: true,
            required: true,
          },
          {
            key: 'baseUrl',
            label: '覆盖上游地址 (可选)',
            placeholder: spec.baseUrl,
          },
        ],
      },
    ];
  }

  return [
    {
      method: 'session_token',
      label: 'Bearer 订阅令牌',
      description: `使用 Authorization: Bearer 接入 ${spec.name}`,
      fields: [
        {
          key: 'accessToken',
          label: 'Bearer Access Token / Key',
          placeholder: '输入订阅令牌或 API Key...',
          secret: true,
          required: true,
        },
        {
          key: 'baseUrl',
          label: '覆盖上游地址 (可选)',
          placeholder: spec.baseUrl,
        },
      ],
    },
    {
      method: 'api_key',
      label: 'API Key 鉴权',
      description: `使用 API Key 接入 ${spec.name}`,
      fields: [
        {
          key: 'apiKey',
          label: 'API Key',
          placeholder: 'sk-...',
          secret: true,
          required: true,
        },
        {
          key: 'baseUrl',
          label: '覆盖上游地址 (可选)',
          placeholder: spec.baseUrl,
        },
      ],
    },
  ];
}

function joinUrlAndPath(baseUrl: string, chatPath?: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  if (!chatPath) {
    if (
      cleanBase.endsWith('/chat/completions') ||
      cleanBase.endsWith('/messages')
    ) {
      return cleanBase;
    }
    return `${cleanBase}/chat/completions`;
  }
  const normalizedPath = chatPath.startsWith('/') ? chatPath : `/${chatPath}`;
  // Avoid duplicating /v1 if baseUrl ends with /v1 and chatPath starts with /v1/
  if (cleanBase.endsWith('/v1') && normalizedPath.startsWith('/v1/')) {
    return `${cleanBase}${normalizedPath.slice(3)}`;
  }
  return `${cleanBase}${normalizedPath}`;
}

function buildCustomHeaders(
  creds: SubscriptionCredentials,
  spec?: CustomProviderSpec,
  reqExtraHeaders?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(spec?.defaultHeaders || {}),
    ...(creds.extraHeaders || {}),
    ...(reqExtraHeaders || {}),
  };

  const secret = creds.accessToken || creds.apiKey || '';

  if (spec?.authType === 'cookie') {
    const cookieVal = creds.sessionCookie || secret;
    if (cookieVal) headers['Cookie'] = cookieVal;
  } else if (spec?.authType === 'header') {
    const headerName = spec.authHeaderName || 'X-API-Key';
    if (secret) headers[headerName] = secret;
    if (creds.sessionCookie) headers['Cookie'] = creds.sessionCookie;
  } else {
    if (secret) {
      headers['Authorization'] = secret.startsWith('Bearer ')
        ? secret
        : `Bearer ${secret}`;
    }
    if (creds.sessionCookie) {
      headers['Cookie'] = creds.sessionCookie;
    }
  }

  if (spec?.requestTemplate === 'anthropic' && !headers['anthropic-version']) {
    headers['anthropic-version'] = '2023-06-01';
  }

  return headers;
}

export function createCustomProviderAdapter(
  spec?: CustomProviderSpec
): SubscriptionProviderAdapter {
  const providerLabel = spec?.name || 'Custom AI Subscription';
  const meta: ProviderMetadata = {
    id: spec?.id || 'custom',
    name: spec?.name || '自定义订阅渠道',
    badge: spec ? '自定义扩展渠道' : '通用兼容接入',
    accentColor: '#06b6d4',
    region: 'custom',
    category: '自定义扩展渠道',
    description:
      spec?.description ||
      '接入任意支持 Bearer Token、Cookie 或自定义 Header 的第三方 AI 订阅网关与私有反代节点。',
    defaultModels:
      spec && spec.models.length > 0
        ? spec.models
        : ['custom-gpt-4o', 'custom-claude-sonnet', 'custom-deepseek-r1'],
    docsTip: spec
      ? `上游端点: ${spec.baseUrl} (${spec.chatPath || '/v1/chat/completions'})`
      : '可在「扩展插件与系统设置」中注册任意新的 AI 订阅平台，无需修改一行代码即可扩展。',
    supportedAuthMethods: buildAuthMethodSpecsForCustom(spec),
  };

  return {
    meta,

    parseImportedCredential(rawInput: string) {
      return parseCredentialInput(rawInput, meta.id).credentials;
    },

    async checkHealth(account: SubscriptionAccount) {
      if (isMockSubscription(account, spec?.baseUrl)) {
        return {
          ok: true,
          latencyMs: 42,
          message: '沙箱订阅通道连通正常 (Mock Mode)',
          detectedModels: meta.defaultModels,
          planTier: account.planTier || 'Pro Subscription',
        };
      }

      const started = Date.now();
      const baseUrl = account.credentials.baseUrl || spec?.baseUrl;
      if (!baseUrl) {
        return {
          ok: false,
          latencyMs: 0,
          message: '未配置自定义渠道上游 Base URL',
        };
      }

      const headers = buildCustomHeaders(account.credentials, spec);

      try {
        const cleanBase = baseUrl.replace(/\/+$/, '');
        const modelsEndpoint = cleanBase.endsWith('/v1')
          ? `${cleanBase}/models`
          : `${cleanBase}/v1/models`;

        const res = await fetch(modelsEndpoint, {
          method: 'GET',
          headers,
        });

        const latencyMs = Date.now() - started;
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as Record<
            string,
            unknown
          >;
          const detectedModels: string[] = [];
          if (Array.isArray(data.data)) {
            for (const m of data.data) {
              if (m && typeof m === 'object') {
                const id = (m as Record<string, unknown>).id;
                if (typeof id === 'string') detectedModels.push(id);
              }
            }
          }
          return {
            ok: true,
            latencyMs,
            message: `${providerLabel} 通道连通正常 (${latencyMs}ms)`,
            detectedModels:
              detectedModels.length > 0 ? detectedModels : undefined,
            planTier: account.planTier || providerLabel,
          };
        }

        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            latencyMs,
            message: `${providerLabel} 鉴权失败 (HTTP ${res.status})`,
          };
        }

        // Probe chat endpoint if /models is unsupported
        const chatUrl = joinUrlAndPath(baseUrl, spec?.chatPath);
        const probeRes = await fetch(chatUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: account.models[0] || meta.defaultModels[0] || 'gpt-4o',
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
            message: `${providerLabel} 返回 HTTP ${probeRes.status}: ${errText.slice(0, 160)}`,
          };
        }

        return {
          ok: true,
          latencyMs: totalLatency,
          message: `${providerLabel} 对话端点探测通过 (${totalLatency}ms)`,
          planTier: account.planTier || providerLabel,
        };
      } catch (err) {
        return {
          ok: false,
          latencyMs: Date.now() - started,
          message: `${providerLabel} 连通异常: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    },

    async chat(
      account: SubscriptionAccount,
      req: UnifiedChatRequest
    ): Promise<UnifiedChatResponse> {
      if (isMockSubscription(account, spec?.baseUrl)) {
        return buildMockChatResponse(account, req, providerLabel);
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
      if (isMockSubscription(account, spec?.baseUrl)) {
        yield* streamMockChatChunks(account, req, providerLabel);
        return;
      }

      const baseUrl = account.credentials.baseUrl || spec?.baseUrl;
      if (!baseUrl) {
        throw new Error(`自定义渠道 (${providerLabel}) 未配置上游 Base URL`);
      }

      const endpoint = joinUrlAndPath(baseUrl, spec?.chatPath);
      const headers = buildCustomHeaders(
        account.credentials,
        spec,
        req.extraHeaders
      );

      const template = spec?.requestTemplate || 'openai';
      let bodyPayload: Record<string, unknown>;

      if (template === 'anthropic') {
        const sys = [
          req.system || '',
          ...req.messages
            .filter((m) => m.role === 'system')
            .map((m) => extractMessageText(m.content)),
        ]
          .filter(Boolean)
          .join('\n\n');

        bodyPayload = {
          model: req.model,
          ...(sys ? { system: sys } : {}),
          messages: req.messages
            .filter((m) => m.role !== 'system')
            .map((m) => ({
              role: m.role === 'assistant' ? 'assistant' : 'user',
              content: extractMessageText(m.content),
            })),
          max_tokens: req.max_tokens || 4096,
          stream: true,
        };
      } else {
        const messages = req.system
          ? [{ role: 'system' as const, content: req.system }, ...req.messages]
          : req.messages;
        bodyPayload = {
          model: req.model,
          messages,
          stream: true,
          temperature: req.temperature,
          top_p: req.top_p,
          max_tokens: req.max_tokens,
          ...(req.tools ? { tools: req.tools } : {}),
          ...(req.stop ? { stop: req.stop } : {}),
        };
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyPayload),
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => '');
        throw new Error(
          `${providerLabel} 上游调用失败 (HTTP ${res.status}): ${errText.slice(0, 320)}`
        );
      }

      const contentType = res.headers.get('content-type') || '';
      const streamId = `custom_${Date.now().toString(36)}`;

      if (contentType.includes('application/json')) {
        const json = (await res.json()) as Record<string, unknown>;
        const choices = Array.isArray(json.choices) ? json.choices : [];
        const first = (choices[0] || {}) as Record<string, unknown>;
        const msg = (first.message || {}) as Record<string, unknown>;
        const text =
          (typeof msg.content === 'string' && msg.content) ||
          (typeof json.output_text === 'string' && json.output_text) ||
          (typeof json.content === 'string' && json.content) ||
          '';

        const promptTokens = estimateTokens(
          req.messages.map((m) => extractMessageText(m.content)).join('\n')
        );
        const completionTokens = estimateTokens(text);

        yield {
          id: typeof json.id === 'string' ? json.id : streamId,
          model: req.model,
          deltaContent: text,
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

          // Support both OpenAI & Anthropic SSE deltas
          if (parsed.type === 'content_block_delta') {
            const d = (parsed.delta || {}) as Record<string, unknown>;
            if (typeof d.text === 'string') {
              generated += d.text;
              yield {
                id: streamId,
                model: req.model,
                deltaContent: d.text,
                finishReason: null,
              };
            }
            continue;
          }

          const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
          const first = (choices[0] || {}) as Record<string, unknown>;
          const delta = (first.delta || {}) as Record<string, unknown>;

          const deltaContent =
            (typeof delta.content === 'string' && delta.content) ||
            (typeof parsed.delta === 'string' && parsed.delta) ||
            undefined;
          const deltaReasoning =
            typeof delta.reasoning_content === 'string'
              ? delta.reasoning_content
              : undefined;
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
          // Ignore malformed SSE comment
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
    },
  };
}

export const customProviderAdapter: SubscriptionProviderAdapter =
  createCustomProviderAdapter();
