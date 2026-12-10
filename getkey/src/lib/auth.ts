import crypto from 'node:crypto';
import { verifyAdminSessionToken } from '@/lib/crypto';
import { getStore } from '@/lib/storage';
import type { ApiKeyRecord } from '@/types';

export const ADMIN_COOKIE_NAME = 'gk_admin_session';

const globalForRateLimit = globalThis as unknown as {
  __GETKEY_RPM_BUCKETS__?: Map<string, number[]>;
};

function getRpmBuckets(): Map<string, number[]> {
  if (!globalForRateLimit.__GETKEY_RPM_BUCKETS__) {
    globalForRateLimit.__GETKEY_RPM_BUCKETS__ = new Map<string, number[]>();
  }
  return globalForRateLimit.__GETKEY_RPM_BUCKETS__;
}

export function checkAdminPassword(password: string): boolean {
  if (typeof password !== 'string' || !password) return false;
  const expected = process.env.ADMIN_PASSWORD || 'admin123';
  const hashA = crypto.createHash('sha256').update(password).digest();
  const hashB = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const segment of cookieHeader.split(';')) {
    const eqIdx = segment.indexOf('=');
    if (eqIdx === -1) continue;
    const key = segment.slice(0, eqIdx).trim();
    const rawVal = segment.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export function verifyAdminRequest(req: Request): {
  ok: boolean;
  error?: string;
} {
  const cookies = parseCookies(req.headers.get('cookie'));
  const sessionCookie = cookies[ADMIN_COOKIE_NAME];
  if (sessionCookie && verifyAdminSessionToken(sessionCookie)) {
    return { ok: true };
  }

  const authHeader = req.headers.get('authorization');
  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (verifyAdminSessionToken(token) || checkAdminPassword(token)) {
      return { ok: true };
    }
  }

  const adminHeader = req.headers.get('x-admin-password');
  if (adminHeader && checkAdminPassword(adminHeader)) {
    return { ok: true };
  }

  return {
    ok: false,
    error: '未登录或管理员会话已失效，请前往登录页验证密码',
  };
}

function extractClientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return '127.0.0.1';
}

function extractGatewaySecret(req: Request): string | null {
  const authHeader = req.headers.get('authorization')?.trim();
  if (authHeader) {
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) return token;
    } else if (authHeader.startsWith('sk-')) {
      return authHeader;
    }
  }

  const xApiKey = req.headers.get('x-api-key')?.trim();
  if (xApiKey) return xApiKey;

  const xGoogApiKey = req.headers.get('x-goog-api-key')?.trim();
  if (xGoogApiKey) return xGoogApiKey;

  try {
    const url = new URL(req.url);
    const queryKey =
      url.searchParams.get('key')?.trim() ||
      url.searchParams.get('api_key')?.trim();
    if (queryKey) return queryKey;
  } catch {
    // ignore invalid URL
  }

  return null;
}

function isIpAllowed(clientIp: string, allowlist: string[]): boolean {
  const cleaned = (allowlist || []).map((s) => s.trim()).filter(Boolean);
  if (cleaned.length === 0 || cleaned.includes('*')) return true;

  const loopbackSet = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1', 'localhost']);
  if (
    loopbackSet.has(clientIp) &&
    cleaned.some((entry) => loopbackSet.has(entry))
  ) {
    return true;
  }

  return cleaned.includes(clientIp);
}

function checkSlidingWindowRpm(keyId: string, rpmLimit: number): boolean {
  const now = Date.now();
  const windowStart = now - 60_000;
  const buckets = getRpmBuckets();
  const existing = buckets.get(keyId) || [];
  const active = existing.filter((ts) => ts > windowStart);

  if (active.length >= rpmLimit) {
    buckets.set(keyId, active);
    return false;
  }

  active.push(now);
  buckets.set(keyId, active);
  return true;
}

export async function authenticateGatewayKey(
  req: Request,
  requestedModel?: string
): Promise<
  | {
      ok: true;
      apiKey: ApiKeyRecord;
      resolvedModel: string;
      clientIp: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
    }
> {
  const clientIp = extractClientIp(req);
  const secret = extractGatewaySecret(req);

  if (!secret) {
    return {
      ok: false,
      status: 401,
      error:
        '缺少 API Key 凭证，请在 Authorization: Bearer sk-gk-...、x-api-key、x-goog-api-key 或 ?key= 参数中提供令牌',
    };
  }

  const store = getStore();
  const apiKey = await store.getApiKeyBySecret(secret);
  if (!apiKey) {
    return {
      ok: false,
      status: 401,
      error: '无效的 GetKey API Key 令牌，请检查密钥是否正确或已被吊销',
    };
  }

  if (apiKey.status === 'disabled') {
    return {
      ok: false,
      status: 403,
      error: `API Key "${apiKey.name}" 已被禁用`,
    };
  }

  if (apiKey.expiresAt && apiKey.expiresAt > 0 && Date.now() > apiKey.expiresAt) {
    if (apiKey.status !== 'expired') {
      await store.saveApiKey({ ...apiKey, status: 'expired' });
    }
    return {
      ok: false,
      status: 403,
      error: `API Key "${apiKey.name}" 已于 ${new Date(
        apiKey.expiresAt
      ).toISOString()} 过期`,
    };
  }

  if (apiKey.status === 'expired') {
    return {
      ok: false,
      status: 403,
      error: `API Key "${apiKey.name}" 已过期`,
    };
  }

  if (
    apiKey.status === 'exhausted' ||
    (apiKey.quotaLimitTokens &&
      apiKey.quotaLimitTokens > 0 &&
      apiKey.usedTokens >= apiKey.quotaLimitTokens)
  ) {
    if (apiKey.status !== 'exhausted') {
      await store.saveApiKey({ ...apiKey, status: 'exhausted' });
    }
    return {
      ok: false,
      status: 429,
      error: `API Key "${apiKey.name}" 的 Token 额度已耗尽 (${apiKey.usedTokens}/${apiKey.quotaLimitTokens})`,
    };
  }

  if (!isIpAllowed(clientIp, apiKey.ipAllowlist)) {
    return {
      ok: false,
      status: 403,
      error: `客户端 IP (${clientIp}) 不在此 API Key 的白名单允许范围内`,
    };
  }

  if (
    requestedModel !== undefined &&
    apiKey.rpmLimit &&
    apiKey.rpmLimit > 0 &&
    !checkSlidingWindowRpm(apiKey.id, apiKey.rpmLimit)
  ) {
    return {
      ok: false,
      status: 429,
      error: `触发 API Key 速率限制：每分钟最多允许 ${apiKey.rpmLimit} 次请求 (RPM Limit)`,
    };
  }

  const settings = await store.getSettings();
  const rawModel = (requestedModel || '').trim();
  let resolvedModel = rawModel;

  if (rawModel) {
    if (apiKey.modelMappings && apiKey.modelMappings[rawModel]) {
      resolvedModel = apiKey.modelMappings[rawModel].trim();
      // Support chaining key alias -> global alias if configured
      if (
        settings.globalModelMappings &&
        settings.globalModelMappings[resolvedModel]
      ) {
        resolvedModel = settings.globalModelMappings[resolvedModel].trim();
      }
    } else if (
      settings.globalModelMappings &&
      settings.globalModelMappings[rawModel]
    ) {
      resolvedModel = settings.globalModelMappings[rawModel].trim();
    }

    const allowedModels = (apiKey.allowedModels || [])
      .map((m) => m.trim())
      .filter(Boolean);
    if (
      allowedModels.length > 0 &&
      !allowedModels.includes('*') &&
      !allowedModels.includes(rawModel) &&
      !allowedModels.includes(resolvedModel)
    ) {
      return {
        ok: false,
        status: 403,
        error: `当前 API Key 无权调用模型 "${rawModel}" (允许列表: ${allowedModels.join(
          ', '
        )})`,
      };
    }
  }

  return {
    ok: true,
    apiKey,
    resolvedModel,
    clientIp,
  };
}
