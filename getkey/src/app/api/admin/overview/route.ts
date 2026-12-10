import { NextResponse } from 'next/server';
import { getStore } from '@/lib/storage';
import {
  listAllAvailableModels,
  listProviderMetadata,
} from '@/lib/providers';
import { requireAdminAuth } from '@/app/api/_utils/relay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const unauthorized = requireAdminAuth(req);
  if (unauthorized) return unauthorized;

  const store = getStore();
  const [storage, accounts, keys, logs, customProviders, settings] =
    await Promise.all([
      Promise.resolve(store.getStorageInfo()),
      store.listAccounts(),
      store.listApiKeys(),
      store.listLogs(500),
      store.listCustomProviders(),
      store.getSettings(),
    ]);

  const providersMeta = listProviderMetadata(customProviders);
  const availableModels = listAllAvailableModels(accounts, customProviders);

  const totalAccounts = accounts.length;
  const activeAccounts = accounts.filter((a) => a.status === 'active').length;
  const totalKeys = keys.length;
  const activeKeys = keys.filter((k) => k.status === 'active').length;

  const accTotalReq = accounts.reduce(
    (sum, a) => sum + (a.stats?.totalRequests || 0),
    0
  );
  const accSuccessReq = accounts.reduce(
    (sum, a) => sum + (a.stats?.successRequests || 0),
    0
  );
  const accTotalTokens = accounts.reduce(
    (sum, a) => sum + (a.stats?.totalTokens || 0),
    0
  );

  const logTotalReq = logs.length;
  const logSuccessReq = logs.filter(
    (l) => l.status >= 200 && l.status < 400
  ).length;
  const logTotalTokens = logs.reduce(
    (sum, l) => sum + (l.totalTokens || 0),
    0
  );

  const totalRequests = Math.max(accTotalReq, logTotalReq);
  const totalTokens = Math.max(accTotalTokens, logTotalTokens);
  const successCount =
    accTotalReq >= logTotalReq ? accSuccessReq : logSuccessReq;
  const successRate =
    totalRequests > 0
      ? Math.round((successCount / totalRequests) * 1000) / 10
      : 100;

  const providerBreakdown = providersMeta.map((meta) => {
    const providerAccounts = accounts.filter((a) => a.provider === meta.id);
    const providerActive = providerAccounts.filter(
      (a) => a.status === 'active'
    ).length;
    const providerRequests = providerAccounts.reduce(
      (sum, a) => sum + (a.stats?.totalRequests || 0),
      0
    );
    const providerTokens = providerAccounts.reduce(
      (sum, a) => sum + (a.stats?.totalTokens || 0),
      0
    );
    const providerModels = availableModels.filter(
      (m) => m.provider === meta.id
    ).length;

    return {
      provider: meta.id,
      name: meta.name,
      badge: meta.badge,
      accentColor: meta.accentColor,
      total: providerAccounts.length,
      totalAccounts: providerAccounts.length,
      active: providerActive,
      activeAccounts: providerActive,
      requests: providerRequests,
      totalRequests: providerRequests,
      tokens: providerTokens,
      totalTokens: providerTokens,
      modelsCount: providerModels,
    };
  });

  return NextResponse.json({
    ok: true,
    storage,
    stats: {
      totalAccounts,
      activeAccounts,
      totalKeys,
      activeKeys,
      totalRequests,
      successRate,
      totalTokens,
      providerBreakdown,
    },
    providersMeta,
    availableModels,
    recentLogs: logs.slice(0, 20),
    settings,
  });
}
