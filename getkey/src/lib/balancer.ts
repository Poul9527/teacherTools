import type {
  ApiKeyRecord,
  BalanceStrategy,
  ProviderId,
  SubscriptionAccount,
} from '@/types';

const globalForBalancer = globalThis as unknown as {
  __GETKEY_RR_CURSOR__?: number;
};

function nextRrCursor(): number {
  const current = globalForBalancer.__GETKEY_RR_CURSOR__ ?? 0;
  globalForBalancer.__GETKEY_RR_CURSOR__ = (current + 1) % 1_000_000;
  return current;
}

function matchesProviderPrefixHeuristic(
  provider: ProviderId,
  normalizedModel: string
): boolean {
  if (!normalizedModel) return false;

  switch (provider) {
    case 'workbuddy':
      return (
        normalizedModel.startsWith('hunyuan-') ||
        normalizedModel.startsWith('modelrouter/') ||
        normalizedModel.startsWith('workbuddy-')
      );
    case 'deepseek':
      return normalizedModel.startsWith('deepseek-');
    case 'kimi':
      return (
        normalizedModel.startsWith('kimi-') ||
        normalizedModel.startsWith('moonshot-')
      );
    case 'glm':
      return (
        normalizedModel.startsWith('glm-') ||
        normalizedModel.startsWith('autoglm-') ||
        normalizedModel.startsWith('chatglm-')
      );
    case 'qwen':
      return (
        normalizedModel.startsWith('qwen') ||
        normalizedModel.startsWith('qwq-')
      );
    case 'doubao':
      return (
        normalizedModel.startsWith('doubao-') ||
        normalizedModel.startsWith('trae-cn-')
      );
    case 'minimax':
      return (
        normalizedModel.startsWith('minimax-') ||
        normalizedModel.startsWith('abab')
      );
    case 'ernie':
      return normalizedModel.startsWith('ernie-');
    case 'spark':
      return normalizedModel.startsWith('spark-');
    case 'stepfun':
      return normalizedModel.startsWith('step-');
    case 'yi':
      return (
        normalizedModel.startsWith('yi-') ||
        normalizedModel.startsWith('pro/deepseek-ai/')
      );
    case 'baichuan':
      return (
        normalizedModel.startsWith('yuanbao-') ||
        normalizedModel.startsWith('baichuan')
      );
    case 'gemini':
      return (
        normalizedModel.startsWith('gemini-') ||
        normalizedModel.startsWith('gemma-') ||
        normalizedModel.startsWith('learnlm-')
      );
    case 'chatgpt':
      return (
        normalizedModel.startsWith('gpt-') ||
        normalizedModel.startsWith('chatgpt-') ||
        normalizedModel.startsWith('codex-') ||
        /^o[134](-|$)/.test(normalizedModel)
      );
    case 'claude':
      return normalizedModel.startsWith('claude-');
    case 'copilot':
      return normalizedModel.startsWith('copilot-');
    case 'cursor':
      return (
        normalizedModel.startsWith('cursor-') ||
        normalizedModel.startsWith('windsurf-')
      );
    case 'grok':
      return normalizedModel.startsWith('grok-');
    case 'perplexity':
      return (
        normalizedModel.startsWith('sonar-') ||
        normalizedModel === 'r1-1776'
      );
    case 'mistral':
      return (
        normalizedModel.startsWith('mistral-') ||
        normalizedModel.startsWith('codestral') ||
        normalizedModel.startsWith('magistral')
      );
    case 'codebuddy_global':
      return normalizedModel.startsWith('codebuddy-');
    default:
      return normalizedModel.startsWith(`${String(provider).toLowerCase()}-`);
  }
}

function sortGroupByStrategy(
  candidates: SubscriptionAccount[],
  strategy: BalanceStrategy
): SubscriptionAccount[] {
  if (candidates.length <= 1) return [...candidates];
  const list = [...candidates];

  if (strategy === 'least_used') {
    return list.sort((a, b) => {
      const reqDiff =
        (a.stats?.totalRequests ?? 0) - (b.stats?.totalRequests ?? 0);
      if (reqDiff !== 0) return reqDiff;
      const lastDiff = (a.stats?.lastUsedAt ?? 0) - (b.stats?.lastUsedAt ?? 0);
      if (lastDiff !== 0) return lastDiff;
      return (b.weight || 1) - (a.weight || 1);
    });
  }

  if (strategy === 'priority') {
    const cursor = nextRrCursor();
    return list.sort((a, b) => {
      const prioDiff = (b.priority ?? 1) - (a.priority ?? 1);
      if (prioDiff !== 0) return prioDiff;
      const weightDiff = (b.weight || 1) - (a.weight || 1);
      if (weightDiff !== 0) return weightDiff;
      // Rotate among equal priority & weight channels
      const idxA = (candidates.indexOf(a) + cursor) % candidates.length;
      const idxB = (candidates.indexOf(b) + cursor) % candidates.length;
      return idxA - idxB;
    });
  }

  if (strategy === 'failover') {
    // Sticky primary -> secondary order; only moves to #2 if #1 fails/cools down
    return list.sort((a, b) => {
      const prioDiff = (b.priority ?? 1) - (a.priority ?? 1);
      if (prioDiff !== 0) return prioDiff;
      const weightDiff = (b.weight || 1) - (a.weight || 1);
      if (weightDiff !== 0) return weightDiff;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
  }

  // Default: 'weighted_rr' — build a weighted ring and pick starting slot via rotating cursor
  const cursor = nextRrCursor();
  const ring: SubscriptionAccount[] = [];
  for (const acc of list) {
    const slots = Math.max(1, Math.min(20, Math.round(acc.weight || 1)));
    for (let i = 0; i < slots; i++) {
      ring.push(acc);
    }
  }

  const startIdx = cursor % ring.length;
  const ordered: SubscriptionAccount[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < ring.length && ordered.length < list.length; i++) {
    const candidate = ring[(startIdx + i) % ring.length];
    if (!seen.has(candidate.id)) {
      seen.add(candidate.id);
      ordered.push(candidate);
    }
  }

  return ordered;
}

export function selectAccountsForModel(params: {
  model: string;
  accounts: SubscriptionAccount[];
  apiKey: ApiKeyRecord;
  strategy: BalanceStrategy;
}): SubscriptionAccount[] {
  const { model, accounts, apiKey, strategy } = params;
  const now = Date.now();
  const normalizedModel = (model || '').trim().toLowerCase();

  // 1. Filter active & non-cooldown accounts
  let eligible = (accounts || []).filter((acc) => {
    if (!acc) return false;
    if (
      acc.status === 'disabled' ||
      acc.status === 'expired' ||
      acc.status === 'error'
    ) {
      return false;
    }
    if (acc.cooldownUntil && acc.cooldownUntil > now) {
      return false;
    }
    return acc.status === 'active' || acc.status === 'cooldown';
  });

  // 2. Enforce boundAccountId if API Key is pinned to a single subscription account
  if (apiKey.boundAccountId && apiKey.boundAccountId.trim()) {
    const boundId = apiKey.boundAccountId.trim();
    eligible = eligible.filter((acc) => acc.id === boundId);
    // If pinned explicitly to an account, return it directly if active
    if (eligible.length > 0) {
      return eligible;
    }
    return [];
  }

  // 3. Enforce API Key allowedProviders filter
  const allowedProviders = (apiKey.allowedProviders || [])
    .map((p) => p.trim())
    .filter(Boolean);
  if (allowedProviders.length > 0 && !allowedProviders.includes('*')) {
    eligible = eligible.filter((acc) =>
      allowedProviders.includes(acc.provider)
    );
  }

  // 4. Match model explicitly, via '*', or via provider prefix heuristic
  const explicitMatches: SubscriptionAccount[] = [];
  const heuristicMatches: SubscriptionAccount[] = [];

  for (const acc of eligible) {
    const models = (acc.models || []).map((m) => m.trim().toLowerCase());
    if (
      !normalizedModel ||
      models.includes(normalizedModel) ||
      models.includes('*')
    ) {
      explicitMatches.push(acc);
    } else if (matchesProviderPrefixHeuristic(acc.provider, normalizedModel)) {
      heuristicMatches.push(acc);
    }
  }

  return [
    ...sortGroupByStrategy(explicitMatches, strategy),
    ...sortGroupByStrategy(heuristicMatches, strategy),
  ];
}
