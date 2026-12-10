import type {
  CustomProviderSpec,
  ProviderId,
  ProviderMetadata,
  SubscriptionAccount,
  SubscriptionCredentials,
  SubscriptionProviderAdapter,
} from '@/types';
import { chatgptProviderAdapter } from './chatgpt';
import { claudeProviderAdapter } from './claude';
import {
  CN_EXTRA_ADAPTERS,
  baichuanProviderAdapter,
  createStandardSubscriptionAdapter,
  deepseekProviderAdapter,
  doubaoProviderAdapter,
  ernieProviderAdapter,
  glmProviderAdapter,
  kimiProviderAdapter,
  minimaxProviderAdapter,
  qwenProviderAdapter,
  sparkProviderAdapter,
  stepfunProviderAdapter,
  yiProviderAdapter,
} from './cn-providers';
import {
  inspectJwt,
  isMockSubscription,
  parseCredentialInput,
  parseCurlCommand,
} from './curl-parser';
import {
  createCustomProviderAdapter,
  customProviderAdapter,
} from './custom';
import { geminiProviderAdapter } from './gemini';
import {
  GLOBAL_EXTRA_ADAPTERS,
  codebuddyGlobalProviderAdapter,
  copilotProviderAdapter,
  cursorProviderAdapter,
  grokProviderAdapter,
  mistralProviderAdapter,
  perplexityProviderAdapter,
  poeProviderAdapter,
} from './global-providers';
import { workbuddyProviderAdapter } from './workbuddy';

// Ordered catalog: 12 CN domestic subscriptions -> 10 Global overseas subscriptions -> Custom
const ORDERED_BUILTIN_ADAPTERS: SubscriptionProviderAdapter[] = [
  // 12 Domestic (CN) Subscriptions — WorkBuddy CN Education Edition first!
  workbuddyProviderAdapter,
  ...CN_EXTRA_ADAPTERS,
  // 10 Overseas (Global) Subscriptions
  geminiProviderAdapter,
  chatgptProviderAdapter,
  claudeProviderAdapter,
  ...GLOBAL_EXTRA_ADAPTERS,
  // Generic Custom Adapter
  customProviderAdapter,
];

const BUILTIN_ADAPTERS: Record<string, SubscriptionProviderAdapter> =
  Object.fromEntries(
    ORDERED_BUILTIN_ADAPTERS.map((adapter) => [adapter.meta.id, adapter])
  );

const PROVIDER_OWNER_LABELS: Record<string, string> = {
  workbuddy: 'tencent-workbuddy-cn-education',
  deepseek: 'deepseek-cn-subscription',
  kimi: 'moonshot-kimi-subscription',
  glm: 'zhipu-glm-coding-subscription',
  qwen: 'alibaba-qwen-subscription',
  doubao: 'bytedance-doubao-trae-cn',
  minimax: 'minimax-hailuo-subscription',
  ernie: 'baidu-ernie-subscription',
  spark: 'iflytek-spark-subscription',
  stepfun: 'stepfun-yuewen-subscription',
  yi: 'siliconflow-yi-subscription',
  baichuan: 'tencent-yuanbao-baichuan',
  gemini: 'google-gemini-subscription',
  chatgpt: 'openai-chatgpt-subscription',
  claude: 'anthropic-claude-subscription',
  copilot: 'github-copilot-subscription',
  cursor: 'cursor-pro-subscription',
  grok: 'xai-supergrok-subscription',
  perplexity: 'perplexity-pro-subscription',
  mistral: 'mistral-codestral-subscription',
  poe: 'poe-points-subscription',
  codebuddy_global: 'codebuddy-global-subscription',
  custom: 'custom-subscription',
};

export function getProviderAdapter(
  provider: ProviderId,
  customSpecs?: CustomProviderSpec[]
): SubscriptionProviderAdapter {
  if (customSpecs && customSpecs.length > 0) {
    const matchedSpec = customSpecs.find((s) => s.id === provider);
    if (matchedSpec) {
      return createCustomProviderAdapter(matchedSpec);
    }
  }

  return BUILTIN_ADAPTERS[provider] || customProviderAdapter;
}

export function listProviderMetadata(
  customSpecs?: CustomProviderSpec[]
): ProviderMetadata[] {
  const builtinList: ProviderMetadata[] = ORDERED_BUILTIN_ADAPTERS.map(
    (a) => a.meta
  );

  if (!customSpecs || customSpecs.length === 0) {
    return builtinList;
  }

  const builtinIds = new Set(builtinList.map((m) => m.id));
  const dynamicMeta = customSpecs
    .filter((spec) => spec.enabled && !builtinIds.has(spec.id))
    .map((spec) => createCustomProviderAdapter(spec).meta);

  return [...builtinList, ...dynamicMeta];
}

export function listAllAvailableModels(
  accounts: SubscriptionAccount[],
  customSpecs?: CustomProviderSpec[]
): Array<{
  id: string;
  provider: ProviderId;
  owned_by: string;
  activeAccounts: number;
}> {
  const now = Date.now();
  const modelMap = new Map<
    string,
    {
      id: string;
      provider: ProviderId;
      owned_by: string;
      activeAccountIds: Set<string>;
    }
  >();

  const registerModel = (
    modelId: string,
    provider: ProviderId,
    customOwner?: string
  ) => {
    const trimmed = modelId.trim();
    if (!trimmed || trimmed === '*') return undefined;
    let entry = modelMap.get(trimmed);
    if (!entry) {
      entry = {
        id: trimmed,
        provider,
        owned_by:
          customOwner ||
          PROVIDER_OWNER_LABELS[provider] ||
          `${provider}-subscription`,
        activeAccountIds: new Set<string>(),
      };
      modelMap.set(trimmed, entry);
    }
    return entry;
  };

  // 1. Register models from all 22 built-in CN & Global providers
  for (const adapter of ORDERED_BUILTIN_ADAPTERS) {
    if (adapter.meta.id === 'custom') continue;
    for (const m of adapter.meta.defaultModels) {
      registerModel(m, adapter.meta.id);
    }
  }

  // 2. Register models from enabled CustomProviderSpec extensions
  if (customSpecs) {
    for (const spec of customSpecs) {
      if (!spec.enabled) continue;
      for (const m of spec.models) {
        registerModel(m, spec.id, spec.name);
      }
    }
  }

  // 3. Register & count active subscription accounts
  for (const acct of accounts) {
    const isActive =
      acct.status === 'active' &&
      (!acct.cooldownUntil || acct.cooldownUntil <= now);
    const customSpec = customSpecs?.find((s) => s.id === acct.provider);

    if (acct.models.includes('*')) {
      const adapter = getProviderAdapter(acct.provider, customSpecs);
      for (const defaultModel of adapter.meta.defaultModels) {
        const entry = registerModel(
          defaultModel,
          acct.provider,
          customSpec?.name
        );
        if (entry && isActive) {
          entry.activeAccountIds.add(acct.id);
        }
      }
    }

    for (const m of acct.models) {
      const entry = registerModel(m, acct.provider, customSpec?.name);
      if (entry && isActive) {
        entry.activeAccountIds.add(acct.id);
      }
    }
  }

  const providerRank: Record<string, number> = Object.fromEntries(
    ORDERED_BUILTIN_ADAPTERS.map((a, idx) => [a.meta.id, idx + 1])
  );

  return Array.from(modelMap.values())
    .map((entry) => ({
      id: entry.id,
      provider: entry.provider,
      owned_by: entry.owned_by,
      activeAccounts: entry.activeAccountIds.size,
    }))
    .sort((a, b) => {
      if (b.activeAccounts !== a.activeAccounts) {
        return b.activeAccounts - a.activeAccounts;
      }
      const rankA = providerRank[a.provider] ?? 99;
      const rankB = providerRank[b.provider] ?? 99;
      if (rankA !== rankB) return rankA - rankB;
      return a.id.localeCompare(b.id);
    });
}

export function parseAnyCredentialInput(
  rawInput: string,
  providerHint?: ProviderId
): {
  credentials: Partial<SubscriptionCredentials>;
  detectedProvider?: ProviderId;
  accountEmail?: string;
  planTier?: string;
  summary: string;
} {
  const parsed = parseCredentialInput(rawInput, providerHint);
  const targetProvider = parsed.detectedProvider || providerHint;

  if (targetProvider) {
    const adapter = BUILTIN_ADAPTERS[targetProvider];
    if (adapter?.parseImportedCredential) {
      const adapterCreds = adapter.parseImportedCredential(rawInput);
      parsed.credentials = {
        ...adapterCreds,
        ...parsed.credentials,
      };
    }
  }

  return {
    credentials: parsed.credentials,
    detectedProvider: parsed.detectedProvider,
    ...(parsed.accountEmail ? { accountEmail: parsed.accountEmail } : {}),
    ...(parsed.planTier ? { planTier: parsed.planTier } : {}),
    summary: parsed.summary,
  };
}

export async function ensureFreshAccount(
  account: SubscriptionAccount,
  adapter: SubscriptionProviderAdapter
): Promise<{ account: SubscriptionAccount; refreshed: boolean }> {
  if (isMockSubscription(account) || !adapter.refreshCredentials) {
    return { account, refreshed: false };
  }

  const creds = account.credentials;
  const now = Date.now();
  // WorkBuddy mints 28-day access tokens with 30-day refresh tokens: renew when <= 10 days remain so the 30-day refresh token never lapses first
  const refreshWindowMs =
    account.provider === 'workbuddy'
      ? 10 * 24 * 60 * 60 * 1000
      : 5 * 60 * 1000;

  const expiringSoon =
    typeof creds.expiresAt === 'number' &&
    creds.expiresAt > 0 &&
    creds.expiresAt - now < refreshWindowMs &&
    Boolean(creds.refreshToken || creds.sessionCookie);

  const needsSessionExchange =
    account.provider === 'chatgpt' &&
    !creds.accessToken &&
    !creds.apiKey &&
    Boolean(creds.sessionCookie);

  if (!expiringSoon && !needsSessionExchange) {
    return { account, refreshed: false };
  }

  try {
    const refreshedPatch = await adapter.refreshCredentials(account);
    const updatedAccount: SubscriptionAccount = {
      ...account,
      status: 'active',
      credentials: {
        ...account.credentials,
        ...refreshedPatch,
      },
      updatedAt: Date.now(),
    };
    return { account: updatedAccount, refreshed: true };
  } catch {
    return { account, refreshed: false };
  }
}

export {
  baichuanProviderAdapter,
  chatgptProviderAdapter,
  claudeProviderAdapter,
  codebuddyGlobalProviderAdapter,
  copilotProviderAdapter,
  createCustomProviderAdapter,
  createStandardSubscriptionAdapter,
  cursorProviderAdapter,
  customProviderAdapter,
  deepseekProviderAdapter,
  doubaoProviderAdapter,
  ernieProviderAdapter,
  geminiProviderAdapter,
  glmProviderAdapter,
  grokProviderAdapter,
  inspectJwt,
  kimiProviderAdapter,
  minimaxProviderAdapter,
  mistralProviderAdapter,
  parseCredentialInput,
  parseCurlCommand,
  perplexityProviderAdapter,
  poeProviderAdapter,
  qwenProviderAdapter,
  sparkProviderAdapter,
  stepfunProviderAdapter,
  workbuddyProviderAdapter,
  yiProviderAdapter,
};
