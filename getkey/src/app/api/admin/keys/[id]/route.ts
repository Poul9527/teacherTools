import { NextResponse } from 'next/server';
import type { ApiKeyRecord } from '@/types';
import { getStore } from '@/lib/storage';
import { parseJsonBody, requireAdminAuth } from '@/app/api/_utils/relay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(raw.map((item) => String(item ?? '').trim()).filter(Boolean))
    );
  }
  if (typeof raw === 'string') {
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
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const from = k.trim();
    const to = String(v ?? '').trim();
    if (from && to) out[from] = to;
  }
  return out;
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const unauthorized = requireAdminAuth(req);
  if (unauthorized) return unauthorized;

  const { id } = await context.params;
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: 400 }
    );
  }

  const store = getStore();
  const existing = await store.getApiKey(id);
  if (!existing) {
    return NextResponse.json(
      { ok: false, error: 'API Key 不存在' },
      { status: 404 }
    );
  }

  const body = parsed.body;
  const resetUsage = body.resetUsage === true;

  let nextStatus = existing.status;
  if (
    typeof body.status === 'string' &&
    ['active', 'disabled', 'expired', 'exhausted'].includes(body.status)
  ) {
    nextStatus = body.status as ApiKeyRecord['status'];
  } else if (resetUsage && existing.status === 'exhausted') {
    nextStatus = 'active';
  }

  let nextExpiresAt = existing.expiresAt;
  if ('expiresAt' in body) {
    nextExpiresAt =
      typeof body.expiresAt === 'number' &&
      Number.isFinite(body.expiresAt) &&
      body.expiresAt > 0
        ? body.expiresAt
        : null;
  } else if ('expiresInDays' in body || 'expiryDays' in body) {
    const days = Number(body.expiresInDays ?? body.expiryDays ?? 0);
    nextExpiresAt =
      Number.isFinite(days) && days > 0
        ? Date.now() + Math.round(days * 86_400_000)
        : null;
  }

  let nextQuotaLimit = existing.quotaLimitTokens;
  if ('quotaLimitTokens' in body) {
    const q = Number(body.quotaLimitTokens);
    nextQuotaLimit =
      body.quotaLimitTokens !== null &&
      body.quotaLimitTokens !== '' &&
      Number.isFinite(q) &&
      q > 0
        ? Math.round(q)
        : null;
  }

  let nextRpmLimit = existing.rpmLimit;
  if ('rpmLimit' in body) {
    const r = Number(body.rpmLimit);
    nextRpmLimit =
      body.rpmLimit !== null &&
      body.rpmLimit !== '' &&
      Number.isFinite(r) &&
      r > 0
        ? Math.round(r)
        : null;
  }

  const updated: ApiKeyRecord = {
    ...existing,
    name:
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim()
        : existing.name,
    status: nextStatus,
    expiresAt: nextExpiresAt,
    quotaLimitTokens: nextQuotaLimit,
    usedTokens: resetUsage ? 0 : existing.usedTokens,
    rpmLimit: nextRpmLimit,
    allowedModels:
      'allowedModels' in body
        ? parseStringArray(body.allowedModels)
        : existing.allowedModels,
    allowedProviders:
      'allowedProviders' in body
        ? parseStringArray(body.allowedProviders)
        : existing.allowedProviders,
    modelMappings:
      'modelMappings' in body
        ? parseModelMappings(body.modelMappings)
        : existing.modelMappings,
    ipAllowlist:
      'ipAllowlist' in body
        ? parseStringArray(body.ipAllowlist)
        : existing.ipAllowlist,
    boundAccountId:
      'boundAccountId' in body
        ? typeof body.boundAccountId === 'string' && body.boundAccountId.trim()
          ? body.boundAccountId.trim()
          : null
        : existing.boundAccountId,
    note:
      'note' in body
        ? typeof body.note === 'string' && body.note.trim()
          ? body.note.trim()
          : undefined
        : existing.note,
  };

  await store.saveApiKey(updated);

  return NextResponse.json({
    ok: true,
    key: updated,
    apiKey: updated,
    secret: updated.key,
  });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const unauthorized = requireAdminAuth(req);
  if (unauthorized) return unauthorized;

  const { id } = await context.params;
  const store = getStore();
  await store.deleteApiKey(id);

  return NextResponse.json({ ok: true });
}
