import { NextResponse } from 'next/server';
import type {
  AccountStatus,
  AuthMethod,
  ProviderId,
  SubscriptionAccount,
  SubscriptionCredentials,
} from '@/types';
import { getStore } from '@/lib/storage';
import { generateId } from '@/lib/crypto';
import { getProviderAdapter, listProviderMetadata } from '@/lib/providers';
import {
  mergeCredentialsPreservingSecrets,
  parseJsonBody,
  requireAdminAuth,
  sanitizeAccountForClient,
} from '@/app/api/_utils/relay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const unauthorized = requireAdminAuth(req);
  if (unauthorized) return unauthorized;

  const store = getStore();
  const [accounts, customProviders] = await Promise.all([
    store.listAccounts(),
    store.listCustomProviders(),
  ]);

  const providersMeta = listProviderMetadata(customProviders);

  return NextResponse.json({
    ok: true,
    accounts: accounts.map(sanitizeAccountForClient),
    providersMeta,
  });
}

function normalizeModelsInput(
  rawModels: unknown,
  fallback: string[]
): string[] {
  if (Array.isArray(rawModels)) {
    const cleaned = rawModels
      .map((m) => String(m ?? '').trim())
      .filter(Boolean);
    return cleaned.length > 0 ? Array.from(new Set(cleaned)) : [...fallback];
  }
  if (typeof rawModels === 'string' && rawModels.trim()) {
    const cleaned = rawModels
      .split(/[\n,]+/)
      .map((m) => m.trim())
      .filter(Boolean);
    return cleaned.length > 0 ? Array.from(new Set(cleaned)) : [...fallback];
  }
  return [...fallback];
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

  if (body.action === 'seed_demo') {
    const seeded = await store.seedDemoData();
    return NextResponse.json({
      ok: true,
      accountsAdded: seeded.accountsAdded,
      demoApiKey: seeded.demoApiKey,
    });
  }

  const [accounts, customProviders] = await Promise.all([
    store.listAccounts(),
    store.listCustomProviders(),
  ]);

  const provider = (
    typeof body.provider === 'string' && body.provider.trim()
      ? body.provider.trim()
      : 'gemini'
  ) as ProviderId;

  const adapter = getProviderAdapter(provider, customProviders);
  const defaultAuthMethod: AuthMethod =
    adapter.meta.supportedAuthMethods[0]?.method || 'api_key';

  const authMethod = (
    typeof body.authMethod === 'string' && body.authMethod.trim()
      ? body.authMethod.trim()
      : defaultAuthMethod
  ) as AuthMethod;

  const status = (
    typeof body.status === 'string' && body.status.trim()
      ? body.status.trim()
      : 'active'
  ) as AccountStatus;

  const incomingCreds =
    body.credentials && typeof body.credentials === 'object'
      ? (body.credentials as Partial<SubscriptionCredentials>)
      : {};

  const credentials = mergeCredentialsPreservingSecrets({}, incomingCreds);
  const models = normalizeModelsInput(body.models, adapter.meta.defaultModels);

  const now = Date.now();
  const account: SubscriptionAccount = {
    id: generateId('acc'),
    name:
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim()
        : `${adapter.meta.name} #${accounts.length + 1}`,
    provider,
    authMethod,
    status,
    credentials,
    models,
    weight:
      typeof body.weight === 'number' && body.weight > 0
        ? body.weight
        : Number(body.weight) > 0
          ? Number(body.weight)
          : 10,
    priority: Number.isFinite(Number(body.priority))
      ? Number(body.priority)
      : 1,
    stats: {
      totalRequests: 0,
      successRequests: 0,
      failedRequests: 0,
      totalTokens: 0,
    },
    planTier:
      typeof body.planTier === 'string' && body.planTier.trim()
        ? body.planTier.trim()
        : undefined,
    accountEmail:
      typeof body.accountEmail === 'string' && body.accountEmail.trim()
        ? body.accountEmail.trim()
        : undefined,
    createdAt: now,
    updatedAt: now,
  };

  await store.saveAccount(account);

  return NextResponse.json({
    ok: true,
    account: sanitizeAccountForClient(account),
  });
}
