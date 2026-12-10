import { NextResponse } from 'next/server';
import type { SubscriptionAccount } from '@/types';
import { getStore } from '@/lib/storage';
import { getProviderAdapter } from '@/lib/providers';
import {
  requireAdminAuth,
  sanitizeAccountForClient,
} from '@/app/api/_utils/relay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const unauthorized = requireAdminAuth(req);
  if (unauthorized) return unauthorized;

  const { id } = await context.params;
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await req.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    // Allow empty body on health check POST
  }

  const store = getStore();
  let account = await store.getAccount(id);
  if (!account) {
    return NextResponse.json(
      { ok: false, error: '订阅账号不存在' },
      { status: 404 }
    );
  }

  const customProviders = await store.listCustomProviders();
  const adapter = getProviderAdapter(account.provider, customProviders);

  let refreshError: string | undefined;
  if (body.refresh === true && adapter.refreshCredentials) {
    try {
      const refreshedCreds = await adapter.refreshCredentials(account);
      account = {
        ...account,
        credentials: {
          ...account.credentials,
          ...refreshedCreds,
        },
        updatedAt: Date.now(),
      };
      await store.saveAccount(account);
    } catch (err) {
      refreshError = err instanceof Error ? err.message : String(err);
    }
  }

  const health = await adapter.checkHealth(account);

  const mergedModels = Array.from(
    new Set([...(account.models || []), ...(health.detectedModels || [])])
  );

  const nextStatus =
    account.status === 'disabled'
      ? 'disabled'
      : health.ok
        ? 'active'
        : 'error';

  const message = refreshError
    ? `凭证刷新提示 (${refreshError}); 连通测试: ${health.message}`
    : health.message;

  const updatedAccount: SubscriptionAccount = {
    ...account,
    status: nextStatus,
    cooldownUntil: health.ok ? undefined : account.cooldownUntil,
    planTier: health.planTier || account.planTier,
    models: mergedModels,
    stats: {
      ...account.stats,
      lastError: health.ok ? undefined : message,
    },
    updatedAt: Date.now(),
  };

  await store.saveAccount(updatedAccount);

  return NextResponse.json({
    ok: health.ok,
    latencyMs: health.latencyMs,
    message,
    detectedModels: health.detectedModels || mergedModels,
    planTier: updatedAccount.planTier,
    account: sanitizeAccountForClient(updatedAccount),
  });
}
