import { NextResponse } from 'next/server';
import type { ApiKeyRecord } from '@/types';
import { getStore } from '@/lib/storage';
import { generateApiKeySecret, generateId } from '@/lib/crypto';
import { listAllAvailableModels } from '@/lib/providers';
import { parseJsonBody, requireAdminAuth } from '@/app/api/_utils/relay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(raw.map((item) => String(item ?? '').trim()).filter(Boolean))
    );
  }
  if (typeof raw === 'string' && raw.trim()) {
    return Array.from(
      new Set(
        raw
          .split(/[\n,]+/)
          .map((item) => item.trim())
          .filter(Boolean)
      )
    );
  }
  return [];
}

function parseModelMappings(raw: unknown): Record<string, string> {
  if (!raw) return {};
  let obj: unknown = raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      obj = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const from = k.trim();
    const to = String(v ?? '').trim();
    if (from && to) {
      out[from] = to;
    }
  }
  return out;
}

export async function GET(req: Request) {
  const unauthorized = requireAdminAuth(req);
  if (unauthorized) return unauthorized;

  const store = getStore();
  const [keys, accounts, customProviders] = await Promise.all([
    store.listApiKeys(),
    store.listAccounts(),
    store.listCustomProviders(),
  ]);

  const availableModels = listAllAvailableModels(accounts, customProviders);

  return NextResponse.json({
    ok: true,
    keys,
    availableModels,
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      provider: a.provider,
      status: a.status,
    })),
  });
}

export async function POST(req: Request) {
  const unauthorized = requireAdminAuth(req);
  if (unauthorized) return unauthorized;

  const parsed = await parseJsonBody(req);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: 400 }
    );
  }

  const body = parsed.body;
  const store = getStore();
  const secret = generateApiKeySecret();

  let expiresAt: number | null = null;
  if (typeof body.expiresAt === 'number' && Number.isFinite(body.expiresAt) && body.expiresAt > 0) {
    expiresAt = body.expiresAt;
  } else {
    const days = Number(body.expiresInDays ?? body.expiryDays ?? 0);
    if (Number.isFinite(days) && days > 0) {
      expiresAt = Date.now() + Math.round(days * 86_400_000);
    }
  }

  const quotaNum = Number(body.quotaLimitTokens);
  const quotaLimitTokens =
    body.quotaLimitTokens !== null &&
    body.quotaLimitTokens !== undefined &&
    body.quotaLimitTokens !== '' &&
    Number.isFinite(quotaNum) &&
    quotaNum > 0
      ? Math.round(quotaNum)
      : null;

  const rpmNum = Number(body.rpmLimit);
  const rpmLimit =
    body.rpmLimit !== null &&
    body.rpmLimit !== undefined &&
    body.rpmLimit !== '' &&
    Number.isFinite(rpmNum) &&
    rpmNum > 0
      ? Math.round(rpmNum)
      : null;

  const record: ApiKeyRecord = {
    id: generateId('key'),
    name:
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim()
        : 'Agent 接入密钥',
    key: secret,
    keyPrefix: `${secret.slice(0, 10)}...${secret.slice(-4)}`,
    status: 'active',
    expiresAt,
    quotaLimitTokens,
    usedTokens: 0,
    totalRequests: 0,
    rpmLimit,
    allowedModels: parseStringArray(body.allowedModels),
    allowedProviders: parseStringArray(body.allowedProviders),
    modelMappings: parseModelMappings(body.modelMappings),
    ipAllowlist: parseStringArray(body.ipAllowlist),
    boundAccountId:
      typeof body.boundAccountId === 'string' && body.boundAccountId.trim()
        ? body.boundAccountId.trim()
        : null,
    note:
      typeof body.note === 'string' && body.note.trim()
        ? body.note.trim()
        : undefined,
    createdAt: Date.now(),
  };

  await store.saveApiKey(record);

  return NextResponse.json({
    ok: true,
    key: record,
    apiKey: record,
    secret: record.key,
  });
}
