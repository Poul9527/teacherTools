import { NextResponse } from 'next/server';
import type {
  ApiKeyRecord,
  PluginConfig,
  ProviderId,
  RequestLog,
  SubscriptionAccount,
  SubscriptionCredentials,
  UnifiedChatRequest,
  UnifiedChatResponse,
  UnifiedStreamChunk,
} from '@/types';
import { getStore } from '@/lib/storage';
import { generateId, maskSecret } from '@/lib/crypto';
import { authenticateGatewayKey, verifyAdminRequest } from '@/lib/auth';
import { selectAccountsForModel } from '@/lib/balancer';
import { applyRequestPlugins, notifyAfterRequestPlugins } from '@/lib/plugins';
import { ensureFreshAccount, getProviderAdapter } from '@/lib/providers';

export type RelayProtocol = 'openai' | 'anthropic' | 'gemini';

export const RELAY_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-API-Key, x-api-key, anthropic-version, anthropic-beta, anthropic-dangerous-direct-browser-access, x-goog-api-key, OpenAI-Beta, OpenAI-Organization, X-Requested-With',
  'Access-Control-Expose-Headers':
    'X-GetKey-Provider, X-GetKey-Account, X-GetKey-Upstream-Model, X-GetKey-Latency-Ms',
  'Access-Control-Max-Age': '86400',
};

export const RELAY_SSE_HEADERS: Record<string, string> = {
  ...RELAY_CORS_HEADERS,
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  'X-Accel-Buffering': 'no',
};

export function corsOptionsResponse(): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: RELAY_CORS_HEADERS,
  });
}

export function corsJsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: {
      ...RELAY_CORS_HEADERS,
      ...(extraHeaders || {}),
    },
  });
}

export function protocolErrorResponse(
  protocol: RelayProtocol,
  message: string,
  status = 500
): NextResponse {
  if (protocol === 'anthropic') {
    const errType =
      status === 401 || status === 403
        ? 'authentication_error'
        : status === 429
          ? 'rate_limit_error'
          : status >= 400 && status < 500
            ? 'invalid_request_error'
            : 'api_error';
    return corsJsonResponse(
      {
        type: 'error',
        error: {
          type: errType,
          message,
        },
      },
      status
    );
  }

  if (protocol === 'gemini') {
    const geminiStatus =
      status === 401
        ? 'UNAUTHENTICATED'
        : status === 403
          ? 'PERMISSION_DENIED'
          : status === 429
            ? 'RESOURCE_EXHAUSTED'
            : status >= 400 && status < 500
              ? 'INVALID_ARGUMENT'
              : 'INTERNAL';
    return corsJsonResponse(
      {
        error: {
          code: status,
          message,
          status: geminiStatus,
        },
      },
      status
    );
  }

  const openAiType =
    status === 401 || status === 403
      ? 'authentication_error'
      : status === 429
        ? 'rate_limit_error'
        : status >= 400 && status < 500
          ? 'invalid_request_error'
          : 'upstream_error';

  return corsJsonResponse(
    {
      error: {
        message,
        type: openAiType,
        param: null,
        code: String(status),
      },
    },
    status
  );
}

export async function parseJsonBody(
  req: Request
): Promise<
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; error: string }
> {
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Request JSON body must be an object' };
    }
    return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, error: 'Invalid JSON payload in request body' };
  }
}

function estimateTextTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

function estimatePromptTokens(req: UnifiedChatRequest): number {
  let chars = req.system ? req.system.length : 0;
  for (const msg of req.messages || []) {
    if (typeof msg.content === 'string') {
      chars += msg.content.length;
    } else if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part.text) chars += part.text.length;
      }
    }
  }
  return Math.max(1, Math.ceil(chars / 4));
}

function extractUpstreamStatus(err: unknown): number {
  if (err && typeof err === 'object') {
    const maybeStatus = (err as { status?: unknown; statusCode?: unknown }).status ??
      (err as { statusCode?: unknown }).statusCode;
    if (typeof maybeStatus === 'number' && maybeStatus >= 400 && maybeStatus <= 599) {
      return maybeStatus;
    }
  }
  const msg = err instanceof Error ? err.message : String(err);
  const match = msg.match(/\b(400|401|403|404|408|409|422|429|500|502|503|504)\b/);
  if (match) {
    return Number(match[1]);
  }
  return 502;
}

export interface ExecuteRelayOptions {
  req: Request;
  protocol: RelayProtocol;
  requestedModel: string;
  unifiedRequest: UnifiedChatRequest;
  stream: boolean;
  formatResponse: (res: UnifiedChatResponse) => Record<string, unknown>;
  createSSEStream: (
    gen: AsyncGenerator<UnifiedStreamChunk, void, unknown>,
    model: string,
    onUsage?: (u: {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
    }) => void
  ) => ReadableStream<Uint8Array>;
}

export async function executeRelayChat(
  options: ExecuteRelayOptions
): Promise<Response> {
  const {
    req,
    protocol,
    requestedModel,
    unifiedRequest,
    stream,
    formatResponse,
    createSSEStream,
  } = options;

  const startedAt = Date.now();
  const store = getStore();

  const authResult = await authenticateGatewayKey(req, requestedModel);
  if (!authResult.ok) {
    return protocolErrorResponse(protocol, authResult.error, authResult.status);
  }

  const { apiKey, resolvedModel, clientIp } = authResult;

  const [settings, accounts, plugins, customProviders] = await Promise.all([
    store.getSettings(),
    store.listAccounts(),
    store.listPlugins(),
    store.listCustomProviders(),
  ]);

  const candidates = selectAccountsForModel({
    model: resolvedModel,
    accounts,
    apiKey,
    strategy: settings.balanceStrategy,
  });

  if (candidates.length === 0) {
    const errMsg = `未找到支持模型 "${resolvedModel}" (请求模型: "${requestedModel}") 的可用活跃订阅账号。请在控制台添加或启用对应的订阅渠道。`;
    const latencyMs = Date.now() - startedAt;
    const noAccountLog: RequestLog = {
      id: generateId('log'),
      timestamp: Date.now(),
      apiKeyId: apiKey.id,
      apiKeyName: apiKey.name,
      accountId: 'none',
      accountName: '无可用订阅渠道',
      provider: 'custom',
      requestedModel,
      upstreamModel: resolvedModel,
      protocol,
      stream,
      status: 503,
      latencyMs,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      errorMessage: errMsg,
      clientIp,
    };
    await store.appendLog(noAccountLog);
    void notifyAfterRequestPlugins(noAccountLog, plugins).catch(() => {});
    return protocolErrorResponse(protocol, errMsg, 503);
  }

  const maxAttempts = Math.min(
    candidates.length,
    Math.max(1, (settings.retryCount ?? 2) + 1)
  );
  const attemptCandidates = candidates.slice(0, maxAttempts);

  let lastErrorMsg = 'Upstream subscription request failed';
  let lastStatus = 502;
  let lastAccount: SubscriptionAccount = attemptCandidates[0];

  for (let idx = 0; idx < attemptCandidates.length; idx++) {
    const candidate = attemptCandidates[idx];
    lastAccount = candidate;
    const adapter = getProviderAdapter(candidate.provider, customProviders);

    let activeAccount = candidate;
    if (settings.autoRefreshTokens) {
      try {
        const fresh = await ensureFreshAccount(candidate, adapter);
        activeAccount = fresh.account;
        if (fresh.refreshed) {
          await store.saveAccount(activeAccount);
        }
      } catch {
        // Keep existing credentials if proactive refresh fails
      }
    }

    const baseReq: UnifiedChatRequest = {
      ...unifiedRequest,
      model: resolvedModel,
      stream,
    };

    const pluginOut = await applyRequestPlugins(baseReq, plugins, {
      provider: activeAccount.provider,
      apiKey,
    });

    if (pluginOut.blockedReason) {
      const latencyMs = Date.now() - startedAt;
      const blockedLog: RequestLog = {
        id: generateId('log'),
        timestamp: Date.now(),
        apiKeyId: apiKey.id,
        apiKeyName: apiKey.name,
        accountId: activeAccount.id,
        accountName: activeAccount.name,
        provider: activeAccount.provider,
        requestedModel,
        upstreamModel: resolvedModel,
        protocol,
        stream,
        status: 400,
        latencyMs,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        errorMessage: pluginOut.blockedReason,
        clientIp,
      };
      await store.appendLog(blockedLog);
      void notifyAfterRequestPlugins(blockedLog, plugins).catch(() => {});
      return protocolErrorResponse(protocol, pluginOut.blockedReason, 400);
    }

    const mergedExtraHeaders = {
      ...(activeAccount.credentials.extraHeaders || {}),
      ...(pluginOut.request.extraHeaders || {}),
      ...(pluginOut.extraHeaders || {}),
    };

    const effectiveAccount: SubscriptionAccount =
      Object.keys(mergedExtraHeaders).length > 0
        ? {
            ...activeAccount,
            credentials: {
              ...activeAccount.credentials,
              extraHeaders: mergedExtraHeaders,
            },
          }
        : activeAccount;

    const effectiveRequest: UnifiedChatRequest = {
      ...pluginOut.request,
      extraHeaders:
        Object.keys(mergedExtraHeaders).length > 0
          ? mergedExtraHeaders
          : pluginOut.request.extraHeaders,
    };

    try {
      if (!stream) {
        const res = await adapter.chat(effectiveAccount, effectiveRequest);
        const latencyMs = Date.now() - startedAt;
        const promptTokens =
          res.usage?.promptTokens ?? estimatePromptTokens(effectiveRequest);
        const completionTokens =
          res.usage?.completionTokens ?? estimateTextTokens(res.content);
        const totalTokens =
          res.usage?.totalTokens ?? promptTokens + completionTokens;

        await finalizeSuccessMetrics({
          apiKey,
          account: activeAccount,
          provider: activeAccount.provider,
          requestedModel,
          upstreamModel: res.model || resolvedModel,
          protocol,
          stream: false,
          latencyMs,
          promptTokens,
          completionTokens,
          totalTokens,
          clientIp,
          plugins,
        });

        const payload = formatResponse({
          ...res,
          model: res.model || resolvedModel,
          usage: { promptTokens, completionTokens, totalTokens },
        });

        return corsJsonResponse(payload, 200, {
          'X-GetKey-Provider': String(activeAccount.provider),
          'X-GetKey-Account': activeAccount.id,
          'X-GetKey-Upstream-Model': res.model || resolvedModel,
          'X-GetKey-Latency-Ms': String(latencyMs),
        });
      }

      // Stream mode: pre-flight the first chunk so upstream connection/auth/429 errors fail over cleanly
      const rawGen = adapter.chatStream(effectiveAccount, effectiveRequest);
      const firstStep = await rawGen.next();

      let observedUsage:
        | { promptTokens: number; completionTokens: number; totalTokens: number }
        | undefined;
      let accumulatedText = '';
      let finalized = false;

      const observeChunk = (chunk: UnifiedStreamChunk) => {
        if (chunk.deltaContent) accumulatedText += chunk.deltaContent;
        if (chunk.deltaReasoning) accumulatedText += chunk.deltaReasoning;
        if (chunk.usage && chunk.usage.totalTokens > 0) {
          observedUsage = chunk.usage;
        }
      };

      const recordOnce = async (streamErr?: unknown) => {
        if (finalized) return;
        finalized = true;
        const latencyMs = Date.now() - startedAt;
        const promptTokens =
          observedUsage?.promptTokens ?? estimatePromptTokens(effectiveRequest);
        const completionTokens =
          observedUsage?.completionTokens ?? estimateTextTokens(accumulatedText);
        const totalTokens =
          observedUsage?.totalTokens ?? promptTokens + completionTokens;

        if (streamErr) {
          const errMessage =
            streamErr instanceof Error ? streamErr.message : String(streamErr);
          await finalizeFailureMetrics({
            apiKey,
            account: activeAccount,
            requestedModel,
            upstreamModel: resolvedModel,
            protocol,
            stream: true,
            status: extractUpstreamStatus(streamErr),
            latencyMs,
            errorMessage: errMessage,
            cooldownSeconds: settings.cooldownSeconds,
            clientIp,
            plugins,
            logEntry: true,
          });
        } else {
          await finalizeSuccessMetrics({
            apiKey,
            account: activeAccount,
            provider: activeAccount.provider,
            requestedModel,
            upstreamModel: resolvedModel,
            protocol,
            stream: true,
            latencyMs,
            promptTokens,
            completionTokens,
            totalTokens,
            clientIp,
            plugins,
          });
        }
      };

      async function* replayGenerator(): AsyncGenerator<
        UnifiedStreamChunk,
        void,
        unknown
      > {
        try {
          if (!firstStep.done) {
            observeChunk(firstStep.value);
            yield firstStep.value;
            for await (const chunk of rawGen) {
              observeChunk(chunk);
              yield chunk;
            }
          }
          await recordOnce();
        } catch (streamErr) {
          await recordOnce(streamErr);
          throw streamErr;
        }
      }

      const sseReadable = createSSEStream(
        replayGenerator(),
        resolvedModel,
        (u) => {
          if (u && u.totalTokens > 0) {
            observedUsage = u;
          }
        }
      );

      return new Response(sseReadable, {
        status: 200,
        headers: {
          ...RELAY_SSE_HEADERS,
          'X-GetKey-Provider': String(activeAccount.provider),
          'X-GetKey-Account': activeAccount.id,
          'X-GetKey-Upstream-Model': resolvedModel,
        },
      });
    } catch (err) {
      lastErrorMsg = err instanceof Error ? err.message : String(err);
      lastStatus = extractUpstreamStatus(err);
      const isLastAttempt = idx === attemptCandidates.length - 1;

      await finalizeFailureMetrics({
        apiKey,
        account: activeAccount,
        requestedModel,
        upstreamModel: resolvedModel,
        protocol,
        stream,
        status: lastStatus,
        latencyMs: Date.now() - startedAt,
        errorMessage: lastErrorMsg,
        cooldownSeconds: settings.cooldownSeconds,
        clientIp,
        plugins,
        logEntry: isLastAttempt,
      });
    }
  }

  return protocolErrorResponse(
    protocol,
    `上游订阅渠道 (${lastAccount.name}) 请求失败: ${lastErrorMsg}`,
    lastStatus
  );
}

async function finalizeSuccessMetrics(params: {
  apiKey: ApiKeyRecord;
  account: SubscriptionAccount;
  provider: ProviderId;
  requestedModel: string;
  upstreamModel: string;
  protocol: RelayProtocol;
  stream: boolean;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  clientIp: string;
  plugins: PluginConfig[];
}): Promise<void> {
  const store = getStore();
  const log: RequestLog = {
    id: generateId('log'),
    timestamp: Date.now(),
    apiKeyId: params.apiKey.id,
    apiKeyName: params.apiKey.name,
    accountId: params.account.id,
    accountName: params.account.name,
    provider: params.provider,
    requestedModel: params.requestedModel,
    upstreamModel: params.upstreamModel,
    protocol: params.protocol,
    stream: params.stream,
    status: 200,
    latencyMs: params.latencyMs,
    promptTokens: params.promptTokens,
    completionTokens: params.completionTokens,
    totalTokens: params.totalTokens,
    clientIp: params.clientIp,
  };

  await Promise.all([
    store.recordAccountUsage(params.account.id, {
      success: true,
      tokens: params.totalTokens,
    }),
    store.recordApiKeyUsage(params.apiKey.id, params.totalTokens),
    store.appendLog(log),
  ]);

  void notifyAfterRequestPlugins(log, params.plugins).catch(() => {});
}

async function finalizeFailureMetrics(params: {
  apiKey: ApiKeyRecord;
  account: SubscriptionAccount;
  requestedModel: string;
  upstreamModel: string;
  protocol: RelayProtocol;
  stream: boolean;
  status: number;
  latencyMs: number;
  errorMessage: string;
  cooldownSeconds: number;
  clientIp: string;
  plugins: PluginConfig[];
  logEntry: boolean;
}): Promise<void> {
  const store = getStore();
  const shouldCooldown = params.status === 429 || params.status >= 500;

  await store.recordAccountUsage(params.account.id, {
    success: false,
    tokens: 0,
    error: params.errorMessage,
    cooldownSeconds: shouldCooldown ? params.cooldownSeconds : 0,
  });

  if (params.logEntry) {
    const log: RequestLog = {
      id: generateId('log'),
      timestamp: Date.now(),
      apiKeyId: params.apiKey.id,
      apiKeyName: params.apiKey.name,
      accountId: params.account.id,
      accountName: params.account.name,
      provider: params.account.provider,
      requestedModel: params.requestedModel,
      upstreamModel: params.upstreamModel,
      protocol: params.protocol,
      stream: params.stream,
      status: params.status,
      latencyMs: params.latencyMs,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      errorMessage: params.errorMessage,
      clientIp: params.clientIp,
    };
    await Promise.all([
      store.recordApiKeyUsage(params.apiKey.id, 0),
      store.appendLog(log),
    ]);
    void notifyAfterRequestPlugins(log, params.plugins).catch(() => {});
  }
}

// ---------------- Admin Helpers ----------------

export function requireAdminAuth(req: Request): NextResponse | null {
  const result = verifyAdminRequest(req);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error || '未登录或管理员会话已失效' },
      { status: 401 }
    );
  }
  return null;
}

const SECRET_CREDENTIAL_KEYS: Array<
  'accessToken' | 'refreshToken' | 'sessionCookie' | 'apiKey' | 'raw'
> = ['accessToken', 'refreshToken', 'sessionCookie', 'apiKey', 'raw'];

export function isMaskedPlaceholder(
  value: string,
  original?: string
): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('***') ||
    trimmed.includes('••') ||
    trimmed.includes('****')
  ) {
    return true;
  }
  if (original && trimmed === maskSecret(original)) {
    return true;
  }
  return false;
}

export function sanitizeAccountForClient(
  account: SubscriptionAccount
): SubscriptionAccount & { maskedSummary: string } {
  const creds = account.credentials || {};
  const maskedCreds: SubscriptionCredentials = {
    ...creds,
  };

  for (const key of SECRET_CREDENTIAL_KEYS) {
    const val = creds[key];
    if (typeof val === 'string' && val.length > 0 && val !== 'mock') {
      maskedCreds[key] = maskSecret(val);
    }
  }

  const primarySecret =
    creds.accessToken ||
    creds.apiKey ||
    creds.sessionCookie ||
    creds.refreshToken ||
    '';

  const maskedSummary = creds.baseUrl?.startsWith('mock://')
    ? `沙箱模拟 (${creds.baseUrl})`
    : primarySecret
      ? maskSecret(primarySecret)
      : creds.baseUrl || '未配置密钥';

  return {
    ...account,
    credentials: maskedCreds,
    maskedSummary,
  };
}

export function mergeCredentialsPreservingSecrets(
  existing: SubscriptionCredentials,
  incoming?: Partial<SubscriptionCredentials>
): SubscriptionCredentials {
  if (!incoming || typeof incoming !== 'object') {
    return { ...existing };
  }

  const merged: SubscriptionCredentials = {
    ...existing,
  };

  for (const key of SECRET_CREDENTIAL_KEYS) {
    if (!(key in incoming) || incoming[key] === undefined) {
      continue;
    }
    const nextVal = incoming[key];
    if (typeof nextVal !== 'string') {
      continue;
    }
    if (nextVal === '') {
      delete merged[key];
      continue;
    }
    if (isMaskedPlaceholder(nextVal, existing[key])) {
      // Preserve existing stored secret when client sends back masked placeholder
      continue;
    }
    merged[key] = nextVal.trim();
  }

  if ('baseUrl' in incoming) {
    merged.baseUrl = incoming.baseUrl?.trim() || undefined;
  }
  if ('projectId' in incoming) {
    merged.projectId = incoming.projectId?.trim() || undefined;
  }
  if ('organizationId' in incoming) {
    merged.organizationId = incoming.organizationId?.trim() || undefined;
  }
  if ('extraHeaders' in incoming) {
    merged.extraHeaders =
      incoming.extraHeaders && typeof incoming.extraHeaders === 'object'
        ? incoming.extraHeaders
        : undefined;
  }
  if ('expiresAt' in incoming) {
    merged.expiresAt =
      typeof incoming.expiresAt === 'number' && Number.isFinite(incoming.expiresAt)
        ? incoming.expiresAt
        : undefined;
  }

  return merged;
}
