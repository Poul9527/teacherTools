import { getStore } from '@/lib/storage';
import { listAllAvailableModels } from '@/lib/providers';
import { corsJsonResponse, corsOptionsResponse } from '@/app/api/_utils/relay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return corsOptionsResponse();
}

export async function GET() {
  const store = getStore();
  const [storage, accounts, customProviders, settings] = await Promise.all([
    Promise.resolve(store.getStorageInfo()),
    store.listAccounts(),
    store.listCustomProviders(),
    store.getSettings(),
  ]);

  const activeAccounts = accounts.filter((a) => a.status === 'active').length;
  const totalModels = listAllAvailableModels(accounts, customProviders).length;

  return corsJsonResponse({
    ok: true,
    version: '1.0.0',
    storage,
    activeAccounts,
    totalAccounts: accounts.length,
    totalModels,
    siteName: settings.siteName,
    siteSubtitle: settings.siteSubtitle,
    region: process.env.VERCEL_REGION || 'local',
  });
}
