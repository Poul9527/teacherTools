import { getStore } from '@/lib/storage';
import { authenticateGatewayKey } from '@/lib/auth';
import { listAllAvailableModels } from '@/lib/providers';
import {
  corsJsonResponse,
  corsOptionsResponse,
  protocolErrorResponse,
} from '@/app/api/_utils/relay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function OPTIONS() {
  return corsOptionsResponse();
}

function hasCredentialInRequest(req: Request): boolean {
  const url = new URL(req.url);
  return Boolean(
    req.headers.get('authorization') ||
      req.headers.get('x-api-key') ||
      req.headers.get('x-goog-api-key') ||
      url.searchParams.get('key')
  );
}

export async function GET(req: Request) {
  const store = getStore();
  const settings = await store.getSettings();

  let keyMappings: Record<string, string> = {};
  let allowedModels: string[] = [];
  let allowedProviders: string[] = [];

  if (!settings.allowPublicModelsList || hasCredentialInRequest(req)) {
    const auth = await authenticateGatewayKey(req);
    if (!auth.ok) {
      if (!settings.allowPublicModelsList) {
        return protocolErrorResponse('openai', auth.error, auth.status);
      }
    } else {
      keyMappings = auth.apiKey.modelMappings || {};
      allowedModels = auth.apiKey.allowedModels || [];
      allowedProviders = auth.apiKey.allowedProviders || [];
    }
  }

  const [accounts, customProviders] = await Promise.all([
    store.listAccounts(),
    store.listCustomProviders(),
  ]);

  const rawModels = listAllAvailableModels(accounts, customProviders);
  const createdTs = 1735689600;

  const modelMap = new Map<
    string,
    {
      id: string;
      object: 'model';
      created: number;
      owned_by: string;
      provider: string;
      active_channels: number;
    }
  >();

  for (const item of rawModels) {
    if (
      allowedProviders.length > 0 &&
      !allowedProviders.includes(String(item.provider))
    ) {
      continue;
    }
    if (allowedModels.length > 0 && !allowedModels.includes(item.id)) {
      continue;
    }
    modelMap.set(item.id, {
      id: item.id,
      object: 'model',
      created: createdTs,
      owned_by: item.owned_by,
      provider: String(item.provider),
      active_channels: item.activeAccounts,
    });
  }

  const combinedAliases: Record<string, string> = {
    ...(settings.globalModelMappings || {}),
    ...keyMappings,
  };

  for (const [aliasName, targetModel] of Object.entries(combinedAliases)) {
    const cleanAlias = aliasName.trim();
    const cleanTarget = String(targetModel || '').trim();
    if (!cleanAlias || !cleanTarget) continue;
    if (allowedModels.length > 0 && !allowedModels.includes(cleanAlias) && !allowedModels.includes(cleanTarget)) {
      continue;
    }
    const targetInfo = rawModels.find((m) => m.id === cleanTarget);
    if (!modelMap.has(cleanAlias)) {
      modelMap.set(cleanAlias, {
        id: cleanAlias,
        object: 'model',
        created: createdTs,
        owned_by: targetInfo ? `${targetInfo.owned_by} (alias -> ${cleanTarget})` : `getkey-alias (-> ${cleanTarget})`,
        provider: targetInfo ? String(targetInfo.provider) : 'alias',
        active_channels: targetInfo ? targetInfo.activeAccounts : 1,
      });
    }
  }

  return corsJsonResponse({
    object: 'list',
    data: Array.from(modelMap.values()),
  });
}
