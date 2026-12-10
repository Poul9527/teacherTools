import { NextResponse } from 'next/server';
import type {
  AccountStatus,
  AuthMethod,
  ProviderId,
  SubscriptionAccount,
  SubscriptionCredentials,
} from '@/types';
import { getStore } from '@/lib/storage';
import {
  mergeCredentialsPreservingSecrets,
  parseJsonBody,
  requireAdminAuth,
  sanitizeAccountForClient,
} from '@/app/api/_utils/relay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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
  const existing = await store.getAccount(id);
  if (!existing) {
    return NextResponse.json(
      { ok: false, error: '订阅账号不存在' },
      { status: 404 }
    );
  }

  const body = parsed.body;

  let nextModels = existing.models;
  if (Array.isArray(body.models)) {
    nextModels = Array.from(
      new Set(body.models.map((m) => String(m ?? '').trim()).filter(Boolean))
    );
  } else if (typeof body.models === 'string') {
    nextModels = Array.from(
      new Set(
        body.models
          .split(/[\n,]+/)
          .map((m) => m.trim())
          .filter(Boolean)
      )
    );
  }

  const nextStatus: AccountStatus =
    typeof body.status === 'string' && body.status.trim()
      ? (body.status.trim() as AccountStatus)
      : existing.status;

  const mergedCredentials = mergeCredentialsPreservingSecrets(
    existing.credentials,
    body.credentials && typeof body.credentials === 'object'
      ? (body.credentials as Partial<SubscriptionCredentials>)
      : undefined
  );

  const updated: SubscriptionAccount = {
    ...existing,
    name:
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim()
        : existing.name,
    provider:
      typeof body.provider === 'string' && body.provider.trim()
        ? (body.provider.trim() as ProviderId)
        : existing.provider,
    authMethod:
      typeof body.authMethod === 'string' && body.authMethod.trim()
        ? (body.authMethod.trim() as AuthMethod)
        : existing.authMethod,
    status: nextStatus,
    credentials: mergedCredentials,
    models: nextModels,
    weight:
      body.weight !== undefined && Number(body.weight) > 0
        ? Number(body.weight)
        : existing.weight,
    priority:
      body.priority !== undefined && Number.isFinite(Number(body.priority))
        ? Number(body.priority)
        : existing.priority,
    cooldownUntil:
      nextStatus === 'active'
        ? undefined
        : typeof body.cooldownUntil === 'number'
          ? body.cooldownUntil
          : existing.cooldownUntil,
    planTier:
      body.planTier !== undefined
        ? String(body.planTier || '').trim() || undefined
        : existing.planTier,
    accountEmail:
      body.accountEmail !== undefined
        ? String(body.accountEmail || '').trim() || undefined
        : existing.accountEmail,
    updatedAt: Date.now(),
  };

  await store.saveAccount(updated);

  return NextResponse.json({
    ok: true,
    account: sanitizeAccountForClient(updated),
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
  await store.deleteAccount(id);

  return NextResponse.json({ ok: true });
}
