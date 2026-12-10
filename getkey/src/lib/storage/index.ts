import fs from 'node:fs/promises';
import path from 'node:path';
import {
  decryptText,
  encryptText,
  generateApiKeySecret,
  generateId,
} from '@/lib/crypto';
import type {
  AccountStatus,
  ApiKeyRecord,
  CustomProviderSpec,
  PluginConfig,
  RequestLog,
  StorageInfo,
  StoreSnapshot,
  SubscriptionAccount,
  SubscriptionCredentials,
  SystemSettings,
} from '@/types';

const KV_STORE_KEY = 'getkey:store:v1';
const MAX_LOGS = 500;
const TURSO_CREATE_TABLE_SQL =
  'CREATE TABLE IF NOT EXISTS getkey_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL)';

export interface AccountUsageUpdate {
  success?: boolean;
  ok?: boolean;
  tokens?: number;
  totalTokens?: number;
  promptTokens?: number;
  completionTokens?: number;
  error?: string;
  errorMessage?: string;
  lastError?: string;
  cooldownSeconds?: number;
  status?: AccountStatus;
}

export interface ApiKeyUsageUpdate {
  tokens?: number;
  totalTokens?: number;
  promptTokens?: number;
  completionTokens?: number;
  requests?: number;
}

export interface LogFilterOptions {
  limit?: number;
  provider?: string;
  status?: string | number;
  q?: string;
  apiKeyId?: string;
}

function getTursoConfig(): {
  httpUrl: string;
  rawUrl: string;
  token: string;
} | null {
  const rawUrl = (process.env.TURSO_DATABASE_URL || '').trim();
  const token = (process.env.TURSO_AUTH_TOKEN || '').trim();
  if (!rawUrl || !token) return null;

  const httpUrl = rawUrl
    .replace(/^libsql:\/\//i, 'https://')
    .replace(/^wss:\/\//i, 'https://')
    .replace(/^ws:\/\//i, 'http://')
    .replace(/\/+$/, '');

  return { httpUrl, rawUrl, token };
}

function getKvConfig(): { url: string; token: string } | null {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const token = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ''
  ).trim();

  if (url && token) {
    return { url, token };
  }
  return null;
}

function getLocalStorePath(): string {
  if (process.env.VERCEL) {
    return '/tmp/getkey-store.json';
  }
  return path.join(process.cwd(), '.data', 'getkey-store.json');
}

function createDefaultSettings(): SystemSettings {
  return {
    siteName: 'GetKey',
    siteSubtitle: '多订阅 AI 聚合反代与统一 API 网关',
    balanceStrategy: 'weighted_rr',
    autoRefreshTokens: true,
    retryCount: 2,
    cooldownSeconds: 60,
    globalModelMappings: {},
    allowPublicModelsList: true,
  };
}

function createDefaultPlugins(): PluginConfig[] {
  return [
    {
      id: 'system-prompt-injector',
      name: 'System Prompt Injector (全局系统提示词注入)',
      description:
        '在转发请求至上游订阅池前自动前置或追加自定义 System Prompt，统一约束各类 Agent 输出行为。',
      category: 'transform',
      enabled: false,
      config: {
        prompt: 'You are powered by GetKey Unified AI Subscription Gateway.',
        mode: 'prepend',
      },
    },
    {
      id: 'client-header-masquerade',
      name: 'Client Fingerprint Header Masquerade (官方客户端指纹伪装)',
      description:
        '自动注入 Gemini CLI、WorkBuddy IDE、Codex CLI、Claude Code 等官方客户端特征请求头，提升上游订阅通道稳定性。',
      category: 'routing',
      enabled: true,
      config: {
        injectIdeHeaders: true,
        userAgent: 'GetKey-Gateway/1.0 (+https://vercel.com)',
        customHeaders: {},
      },
    },
    {
      id: 'content-guardrail-filter',
      name: 'Content Guardrail Filter (敏感凭证与内容安全护栏)',
      description:
        '扫描并拦截包含 PEM 私钥、云厂商 AK/SK 或自定义违禁词的出站请求，防止核心密钥外泄。',
      category: 'security',
      enabled: false,
      config: {
        blockedKeywords: [
          '-----BEGIN RSA PRIVATE KEY-----',
          '-----BEGIN OPENSSH PRIVATE KEY-----',
        ],
        blockMessage: '请求包含受保护的私钥特征，已被 GetKey 安全护栏拦截',
      },
    },
    {
      id: 'webhook-alert-notifier',
      name: 'Webhook Alert Notifier (渠道异常与限流告警)',
      description:
        '当订阅账号发生 401 Token 过期、429 速率限制冷却或高延迟超时时，自动推送飞书 / 钉钉 / Slack Webhook 通知。',
      category: 'observability',
      enabled: false,
      config: {
        webhookUrl: '',
        notifyOnStatus: [401, 403, 429, 500, 502, 503],
        minLatencyAlertMs: 30000,
      },
    },
  ];
}

function createEmptySnapshot(): StoreSnapshot {
  return {
    version: 1,
    exportedAt: Date.now(),
    settings: createDefaultSettings(),
    accounts: [],
    apiKeys: [],
    customProviders: [],
    plugins: createDefaultPlugins(),
    logs: [],
  };
}

function encryptCredentials(
  creds: SubscriptionCredentials
): SubscriptionCredentials {
  const copy: SubscriptionCredentials = { ...creds };
  if (copy.accessToken) copy.accessToken = encryptText(copy.accessToken);
  if (copy.refreshToken) copy.refreshToken = encryptText(copy.refreshToken);
  if (copy.sessionCookie) copy.sessionCookie = encryptText(copy.sessionCookie);
  if (copy.apiKey) copy.apiKey = encryptText(copy.apiKey);
  return copy;
}

function decryptCredentials(
  creds?: SubscriptionCredentials
): SubscriptionCredentials {
  if (!creds || typeof creds !== 'object') return {};
  const copy: SubscriptionCredentials = { ...creds };
  if (copy.accessToken) copy.accessToken = decryptText(copy.accessToken);
  if (copy.refreshToken) copy.refreshToken = decryptText(copy.refreshToken);
  if (copy.sessionCookie) copy.sessionCookie = decryptText(copy.sessionCookie);
  if (copy.apiKey) copy.apiKey = decryptText(copy.apiKey);
  return copy;
}

function normalizeSnapshot(raw: unknown): StoreSnapshot {
  const base = createEmptySnapshot();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<StoreSnapshot>;

  const defaultPlugins = createDefaultPlugins();
  const rawPlugins = Array.isArray(obj.plugins) ? obj.plugins : [];
  const mergedPluginMap = new Map<string, PluginConfig>();
  for (const dp of defaultPlugins) {
    mergedPluginMap.set(dp.id, dp);
  }
  for (const rp of rawPlugins) {
    if (rp && typeof rp.id === 'string') {
      const existing = mergedPluginMap.get(rp.id);
      mergedPluginMap.set(rp.id, {
        ...(existing || {
          id: rp.id,
          name: rp.name || rp.id,
          description: rp.description || '',
          category: rp.category || 'transform',
          enabled: false,
          config: {},
        }),
        ...rp,
        config: {
          ...(existing?.config || {}),
          ...(rp.config || {}),
        },
      });
    }
  }

  const accounts: SubscriptionAccount[] = Array.isArray(obj.accounts)
    ? obj.accounts.map((acc) => ({
        ...acc,
        credentials: decryptCredentials(acc.credentials),
        models: Array.isArray(acc.models) ? acc.models : [],
        weight: typeof acc.weight === 'number' ? acc.weight : 10,
        priority: typeof acc.priority === 'number' ? acc.priority : 1,
        stats: {
          totalRequests: acc.stats?.totalRequests ?? 0,
          successRequests: acc.stats?.successRequests ?? 0,
          failedRequests: acc.stats?.failedRequests ?? 0,
          totalTokens: acc.stats?.totalTokens ?? 0,
          lastUsedAt: acc.stats?.lastUsedAt,
          lastError: acc.stats?.lastError,
        },
      }))
    : [];

  const apiKeys: ApiKeyRecord[] = Array.isArray(obj.apiKeys)
    ? obj.apiKeys.map((k) => ({
        ...k,
        usedTokens: k.usedTokens ?? 0,
        totalRequests: k.totalRequests ?? 0,
        allowedModels: Array.isArray(k.allowedModels) ? k.allowedModels : [],
        allowedProviders: Array.isArray(k.allowedProviders)
          ? k.allowedProviders
          : [],
        modelMappings:
          k.modelMappings && typeof k.modelMappings === 'object'
            ? k.modelMappings
            : {},
        ipAllowlist: Array.isArray(k.ipAllowlist) ? k.ipAllowlist : [],
      }))
    : [];

  return {
    version: 1,
    exportedAt: Date.now(),
    settings: {
      ...base.settings,
      ...(obj.settings || {}),
      globalModelMappings: {
        ...(base.settings.globalModelMappings || {}),
        ...(obj.settings?.globalModelMappings || {}),
      },
    },
    accounts,
    apiKeys,
    customProviders: Array.isArray(obj.customProviders)
      ? obj.customProviders
      : [],
    plugins: Array.from(mergedPluginMap.values()),
    logs: Array.isArray(obj.logs) ? obj.logs.slice(0, MAX_LOGS) : [],
  };
}

function serializeForStorage(state: StoreSnapshot): string {
  const encryptedAccounts = state.accounts.map((acc) => ({
    ...acc,
    credentials: encryptCredentials(acc.credentials),
  }));
  const payload: StoreSnapshot = {
    ...state,
    exportedAt: Date.now(),
    accounts: encryptedAccounts,
    logs: state.logs.slice(0, MAX_LOGS),
  };
  return JSON.stringify(payload, null, 2);
}

interface TursoStmtArg {
  type: 'text' | 'integer';
  value: string;
}

interface TursoPipelineRequest {
  type: 'execute' | 'close';
  stmt?: {
    sql: string;
    args?: TursoStmtArg[];
  };
}

interface TursoPipelineResponse {
  results?: Array<{
    type: 'ok' | 'error';
    error?: { message?: string; code?: string };
    response?: {
      type: string;
      result?: {
        rows?: Array<Array<{ type: string; value?: string | number | null }>>;
      };
    };
  }>;
}

async function tursoPipeline(
  httpUrl: string,
  token: string,
  requests: TursoPipelineRequest[]
): Promise<TursoPipelineResponse> {
  const res = await fetch(`${httpUrl}/v2/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ requests }),
    cache: 'no-store',
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Turso HTTP pipeline failed (${res.status}): ${errText.slice(0, 200)}`
    );
  }
  const data = (await res.json()) as TursoPipelineResponse;
  for (const item of data.results || []) {
    if (item.type === 'error') {
      throw new Error(
        `Turso SQL error: ${item.error?.message || 'unknown error'}`
      );
    }
  }
  return data;
}

async function tursoGet(
  httpUrl: string,
  token: string,
  ensureSchema: boolean
): Promise<string | null> {
  const requests: TursoPipelineRequest[] = [];
  if (ensureSchema) {
    requests.push({
      type: 'execute',
      stmt: { sql: TURSO_CREATE_TABLE_SQL },
    });
  }
  requests.push({
    type: 'execute',
    stmt: {
      sql: 'SELECT v FROM getkey_kv WHERE k = ?',
      args: [{ type: 'text', value: KV_STORE_KEY }],
    },
  });
  requests.push({ type: 'close' });

  const data = await tursoPipeline(httpUrl, token, requests);
  const selectIdx = ensureSchema ? 1 : 0;
  const cell = data.results?.[selectIdx]?.response?.result?.rows?.[0]?.[0];
  if (cell && cell.type !== 'null' && typeof cell.value === 'string') {
    return cell.value;
  }
  return null;
}

async function tursoSet(
  httpUrl: string,
  token: string,
  value: string,
  ensureSchema: boolean
): Promise<void> {
  const requests: TursoPipelineRequest[] = [];
  if (ensureSchema) {
    requests.push({
      type: 'execute',
      stmt: { sql: TURSO_CREATE_TABLE_SQL },
    });
  }
  requests.push({
    type: 'execute',
    stmt: {
      sql: 'INSERT INTO getkey_kv (k, v, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at',
      args: [
        { type: 'text', value: KV_STORE_KEY },
        { type: 'text', value },
        { type: 'integer', value: String(Date.now()) },
      ],
    },
  });
  requests.push({ type: 'close' });

  await tursoPipeline(httpUrl, token, requests);
}

async function kvGet(url: string, token: string): Promise<string | null> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(['GET', KV_STORE_KEY]),
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Vercel KV GET failed with HTTP ${res.status}`);
  }
  const data = (await res.json()) as { result?: string | null };
  return typeof data.result === 'string' ? data.result : null;
}

async function kvSet(url: string, token: string, value: string): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(['SET', KV_STORE_KEY, value]),
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Vercel KV SET failed with HTTP ${res.status}`);
  }
}

class GetKeyStore {
  private state: StoreSnapshot | null = null;
  private loadedAt = 0;
  private lastFileMtimeMs = 0;
  private loadPromise: Promise<StoreSnapshot> | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private tursoSchemaEnsured = false;
  private tursoFallbackActive = false;
  private kvFallbackActive = false;

  public getStorageInfo(): StorageInfo {
    const turso = getTursoConfig();
    if (turso && !this.tursoFallbackActive) {
      return {
        driver: 'turso',
        persistent: true,
        detail: 'Turso Edge SQLite (libSQL HTTP) 跨实例永久持久化',
      };
    }
    const kv = getKvConfig();
    if (kv && !this.kvFallbackActive) {
      return {
        driver: 'vercel-kv',
        persistent: true,
        detail: `已连接 Vercel KV / Upstash Redis REST 云端持久化存储 (${kv.url})`,
      };
    }
    const filePath = getLocalStorePath();
    if (process.env.VERCEL) {
      return {
        driver: 'file-json',
        persistent: false,
        detail: `当前使用 Vercel Serverless 临时存储 (${filePath})；建议配置 TURSO_DATABASE_URL 或 KV_REST_API_URL 以开启跨实例永久持久化`,
      };
    }
    return {
      driver: 'file-json',
      persistent: true,
      detail: `本地 JSON 文件持久化存储 (${filePath})`,
    };
  }

  private async ensureLoaded(): Promise<StoreSnapshot> {
    const turso = getTursoConfig();
    const kv = getKvConfig();

    if (this.state) {
      // Refresh from Turso periodically in serverless multi-instance setups
      if (turso && !this.tursoFallbackActive) {
        if (Date.now() - this.loadedAt > 5000) {
          try {
            const raw = await tursoGet(
              turso.httpUrl,
              turso.token,
              !this.tursoSchemaEnsured
            );
            this.tursoSchemaEnsured = true;
            if (raw) {
              this.state = normalizeSnapshot(JSON.parse(raw));
              this.loadedAt = Date.now();
            }
          } catch {
            // Keep existing cached state if transient network hiccup
          }
        }
        return this.state;
      }

      // Refresh from KV periodically in serverless multi-instance setups
      if (kv && !this.kvFallbackActive) {
        if (Date.now() - this.loadedAt > 5000) {
          try {
            const raw = await kvGet(kv.url, kv.token);
            if (raw) {
              this.state = normalizeSnapshot(JSON.parse(raw));
              this.loadedAt = Date.now();
            }
          } catch {
            // Keep existing cached state if transient network hiccup
          }
        }
        return this.state;
      }

      // Check local file mtime in case external process updated it
      try {
        const st = await fs.stat(getLocalStorePath());
        if (st.mtimeMs > this.lastFileMtimeMs + 1) {
          const raw = await fs.readFile(getLocalStorePath(), 'utf8');
          this.state = normalizeSnapshot(JSON.parse(raw));
          this.lastFileMtimeMs = st.mtimeMs;
          this.loadedAt = Date.now();
        }
      } catch {
        // File may not exist yet
      }
      return this.state;
    }

    if (this.loadPromise) {
      return this.loadPromise;
    }

    this.loadPromise = (async () => {
      // 1. Try Turso Edge SQLite (libSQL HTTP Pipeline)
      if (turso) {
        try {
          const raw = await tursoGet(
            turso.httpUrl,
            turso.token,
            !this.tursoSchemaEnsured
          );
          this.tursoSchemaEnsured = true;
          if (raw) {
            this.state = normalizeSnapshot(JSON.parse(raw));
            this.loadedAt = Date.now();
            return this.state;
          }
        } catch {
          this.tursoFallbackActive = true;
        }
      }

      // 2. Try Vercel KV / Upstash Redis REST
      if (kv && (!turso || this.tursoFallbackActive)) {
        try {
          const raw = await kvGet(kv.url, kv.token);
          if (raw) {
            this.state = normalizeSnapshot(JSON.parse(raw));
            this.loadedAt = Date.now();
            return this.state;
          }
        } catch {
          this.kvFallbackActive = true;
        }
      }

      // 3. Try local JSON file (only when cloud DB is not active or has no record yet)
      if ((!turso || this.tursoFallbackActive) && (!kv || this.kvFallbackActive)) {
        const filePath = getLocalStorePath();
        try {
          const raw = await fs.readFile(filePath, 'utf8');
          const st = await fs.stat(filePath);
          this.lastFileMtimeMs = st.mtimeMs;
          this.state = normalizeSnapshot(JSON.parse(raw));
          this.loadedAt = Date.now();
          return this.state;
        } catch {
          // Not created yet
        }
      }

      // 4. Try INITIAL_STORE_JSON bootstrap env var
      if (process.env.INITIAL_STORE_JSON) {
        try {
          const parsed = JSON.parse(process.env.INITIAL_STORE_JSON);
          this.state = normalizeSnapshot(parsed);
          this.loadedAt = Date.now();
          await this.persist(this.state);
          return this.state;
        } catch {
          // Ignore malformed INITIAL_STORE_JSON
        }
      }

      // 5. Fresh default store
      this.state = createEmptySnapshot();
      this.loadedAt = Date.now();
      return this.state;
    })();

    try {
      return await this.loadPromise;
    } finally {
      this.loadPromise = null;
    }
  }

  private async persist(snapshot: StoreSnapshot): Promise<void> {
    const serialized = serializeForStorage(snapshot);
    const task = this.writeChain.then(async () => {
      const turso = getTursoConfig();
      if (turso && !this.tursoFallbackActive) {
        try {
          await tursoSet(
            turso.httpUrl,
            turso.token,
            serialized,
            !this.tursoSchemaEnsured
          );
          this.tursoSchemaEnsured = true;
          this.loadedAt = Date.now();
          return;
        } catch {
          this.tursoFallbackActive = true;
        }
      }

      const kv = getKvConfig();
      if (kv && !this.kvFallbackActive) {
        try {
          await kvSet(kv.url, kv.token, serialized);
          this.loadedAt = Date.now();
          return;
        } catch {
          this.kvFallbackActive = true;
        }
      }

      const filePath = getLocalStorePath();
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, serialized, 'utf8');
      try {
        const st = await fs.stat(filePath);
        this.lastFileMtimeMs = st.mtimeMs;
      } catch {
        // ignore
      }
      this.loadedAt = Date.now();
    });

    this.writeChain = task.catch(() => {});
    await task;
  }

  // ==================== Accounts ====================
  public async listAccounts(): Promise<SubscriptionAccount[]> {
    const state = await this.ensureLoaded();
    const now = Date.now();
    // Auto-recover expired cooldowns on read
    for (const acc of state.accounts) {
      if (
        acc.status === 'cooldown' &&
        acc.cooldownUntil &&
        acc.cooldownUntil <= now
      ) {
        acc.status = 'active';
        acc.cooldownUntil = undefined;
      }
    }
    return state.accounts.map((a) => ({
      ...a,
      credentials: { ...a.credentials },
      stats: { ...a.stats },
    }));
  }

  public async getAccount(
    id: string
  ): Promise<SubscriptionAccount | undefined> {
    const accounts = await this.listAccounts();
    return accounts.find((a) => a.id === id);
  }

  public async saveAccount(
    account: SubscriptionAccount
  ): Promise<SubscriptionAccount> {
    const state = await this.ensureLoaded();
    const now = Date.now();
    const normalized: SubscriptionAccount = {
      ...account,
      id: account.id || generateId('acc'),
      name: account.name?.trim() || `${account.provider} 订阅账号`,
      status: account.status || 'active',
      credentials: { ...(account.credentials || {}) },
      models: Array.isArray(account.models)
        ? Array.from(new Set(account.models.map((m) => m.trim()).filter(Boolean)))
        : [],
      weight:
        typeof account.weight === 'number' && account.weight > 0
          ? account.weight
          : 10,
      priority:
        typeof account.priority === 'number' ? account.priority : 1,
      stats: {
        totalRequests: account.stats?.totalRequests ?? 0,
        successRequests: account.stats?.successRequests ?? 0,
        failedRequests: account.stats?.failedRequests ?? 0,
        totalTokens: account.stats?.totalTokens ?? 0,
        lastUsedAt: account.stats?.lastUsedAt,
        lastError: account.stats?.lastError,
      },
      createdAt: account.createdAt || now,
      updatedAt: now,
    };

    const idx = state.accounts.findIndex((a) => a.id === normalized.id);
    if (idx >= 0) {
      normalized.createdAt = state.accounts[idx].createdAt || normalized.createdAt;
      state.accounts[idx] = normalized;
    } else {
      state.accounts.unshift(normalized);
    }

    await this.persist(state);
    return {
      ...normalized,
      credentials: { ...normalized.credentials },
      stats: { ...normalized.stats },
    };
  }

  public async deleteAccount(id: string): Promise<boolean> {
    const state = await this.ensureLoaded();
    const before = state.accounts.length;
    state.accounts = state.accounts.filter((a) => a.id !== id);
    if (state.accounts.length !== before) {
      await this.persist(state);
      return true;
    }
    return false;
  }

  public async recordAccountUsage(
    id: string,
    update: AccountUsageUpdate | number,
    okArg?: boolean,
    errorArg?: string,
    cooldownSecondsArg?: number
  ): Promise<void> {
    const state = await this.ensureLoaded();
    const acc = state.accounts.find((a) => a.id === id);
    if (!acc) return;

    const now = Date.now();
    const parsed: AccountUsageUpdate =
      typeof update === 'number'
        ? {
            tokens: update,
            success: okArg ?? true,
            error: errorArg,
            cooldownSeconds: cooldownSecondsArg,
          }
        : update;

    const isSuccess = parsed.success ?? parsed.ok ?? true;
    const tokenDelta =
      parsed.totalTokens ??
      parsed.tokens ??
      (parsed.promptTokens || 0) + (parsed.completionTokens || 0);
    const errMsg = parsed.error ?? parsed.errorMessage ?? parsed.lastError;

    acc.stats.totalRequests += 1;
    acc.stats.lastUsedAt = now;
    if (isSuccess) {
      acc.stats.successRequests += 1;
      acc.stats.totalTokens += Math.max(0, tokenDelta || 0);
      if (acc.status === 'cooldown') {
        acc.status = 'active';
        acc.cooldownUntil = undefined;
      }
    } else {
      acc.stats.failedRequests += 1;
      if (errMsg) {
        acc.stats.lastError = errMsg;
      }
      if (parsed.status) {
        acc.status = parsed.status;
      } else if (parsed.cooldownSeconds && parsed.cooldownSeconds > 0) {
        acc.status = 'cooldown';
        acc.cooldownUntil = now + parsed.cooldownSeconds * 1000;
      }
    }
    acc.updatedAt = now;
    await this.persist(state);
  }

  // ==================== API Keys ====================
  public async listApiKeys(): Promise<ApiKeyRecord[]> {
    const state = await this.ensureLoaded();
    return state.apiKeys.map((k) => ({
      ...k,
      allowedModels: [...k.allowedModels],
      allowedProviders: [...k.allowedProviders],
      modelMappings: { ...k.modelMappings },
      ipAllowlist: [...k.ipAllowlist],
    }));
  }

  public async getApiKey(id: string): Promise<ApiKeyRecord | undefined> {
    const keys = await this.listApiKeys();
    return keys.find((k) => k.id === id);
  }

  public async getApiKeyBySecret(
    secret: string
  ): Promise<ApiKeyRecord | undefined> {
    if (!secret) return undefined;
    const trimmed = secret.trim();
    const keys = await this.listApiKeys();
    return keys.find((k) => k.key === trimmed);
  }

  public async saveApiKey(apiKey: ApiKeyRecord): Promise<ApiKeyRecord> {
    const state = await this.ensureLoaded();
    const now = Date.now();
    const secret = apiKey.key?.trim() || generateApiKeySecret();
    const normalized: ApiKeyRecord = {
      ...apiKey,
      id: apiKey.id || generateId('key'),
      name: apiKey.name?.trim() || '默认 Agent 令牌',
      key: secret,
      keyPrefix:
        apiKey.keyPrefix ||
        `${secret.slice(0, 10)}...${secret.slice(-4)}`,
      status: apiKey.status || 'active',
      usedTokens: apiKey.usedTokens ?? 0,
      totalRequests: apiKey.totalRequests ?? 0,
      allowedModels: Array.isArray(apiKey.allowedModels)
        ? apiKey.allowedModels.map((s) => s.trim()).filter(Boolean)
        : [],
      allowedProviders: Array.isArray(apiKey.allowedProviders)
        ? apiKey.allowedProviders.map((s) => s.trim()).filter(Boolean)
        : [],
      modelMappings:
        apiKey.modelMappings && typeof apiKey.modelMappings === 'object'
          ? { ...apiKey.modelMappings }
          : {},
      ipAllowlist: Array.isArray(apiKey.ipAllowlist)
        ? apiKey.ipAllowlist.map((s) => s.trim()).filter(Boolean)
        : [],
      createdAt: apiKey.createdAt || now,
    };

    const idx = state.apiKeys.findIndex((k) => k.id === normalized.id);
    if (idx >= 0) {
      normalized.createdAt = state.apiKeys[idx].createdAt || normalized.createdAt;
      state.apiKeys[idx] = normalized;
    } else {
      state.apiKeys.unshift(normalized);
    }

    await this.persist(state);
    return { ...normalized };
  }

  public async deleteApiKey(id: string): Promise<boolean> {
    const state = await this.ensureLoaded();
    const before = state.apiKeys.length;
    state.apiKeys = state.apiKeys.filter((k) => k.id !== id);
    if (state.apiKeys.length !== before) {
      await this.persist(state);
      return true;
    }
    return false;
  }

  public async recordApiKeyUsage(
    id: string,
    update?: ApiKeyUsageUpdate | number
  ): Promise<void> {
    const state = await this.ensureLoaded();
    const keyRec = state.apiKeys.find((k) => k.id === id);
    if (!keyRec) return;

    const tokenDelta =
      typeof update === 'number'
        ? update
        : update?.totalTokens ??
          update?.tokens ??
          (update?.promptTokens || 0) + (update?.completionTokens || 0);
    const reqDelta =
      typeof update === 'object' && typeof update?.requests === 'number'
        ? update.requests
        : 1;

    keyRec.usedTokens += Math.max(0, tokenDelta || 0);
    keyRec.totalRequests += Math.max(0, reqDelta);
    keyRec.lastUsedAt = Date.now();

    if (
      keyRec.quotaLimitTokens &&
      keyRec.quotaLimitTokens > 0 &&
      keyRec.usedTokens >= keyRec.quotaLimitTokens
    ) {
      keyRec.status = 'exhausted';
    }

    await this.persist(state);
  }

  // ==================== Request Logs ====================
  public async listLogs(
    filter?: LogFilterOptions | number
  ): Promise<RequestLog[]> {
    const state = await this.ensureLoaded();
    const opts: LogFilterOptions =
      typeof filter === 'number' ? { limit: filter } : filter || {};

    let list = state.logs;

    if (opts.provider && opts.provider !== 'all') {
      list = list.filter((l) => l.provider === opts.provider);
    }

    if (opts.apiKeyId) {
      list = list.filter((l) => l.apiKeyId === opts.apiKeyId);
    }

    if (opts.status !== undefined && opts.status !== '' && opts.status !== 'all') {
      const s = String(opts.status).toLowerCase();
      if (s === 'success' || s === 'ok' || s === '2xx') {
        list = list.filter((l) => l.status >= 200 && l.status < 300);
      } else if (s === 'error' || s === 'fail' || s === 'failed') {
        list = list.filter((l) => l.status >= 400);
      } else {
        const code = Number(s);
        if (!Number.isNaN(code)) {
          list = list.filter((l) => l.status === code);
        }
      }
    }

    if (opts.q && opts.q.trim()) {
      const q = opts.q.trim().toLowerCase();
      list = list.filter(
        (l) =>
          l.requestedModel.toLowerCase().includes(q) ||
          l.upstreamModel.toLowerCase().includes(q) ||
          l.accountName.toLowerCase().includes(q) ||
          l.apiKeyName.toLowerCase().includes(q) ||
          String(l.provider).toLowerCase().includes(q) ||
          l.protocol.toLowerCase().includes(q) ||
          (l.errorMessage && l.errorMessage.toLowerCase().includes(q))
      );
    }

    const limit =
      typeof opts.limit === 'number' && opts.limit > 0
        ? Math.min(opts.limit, MAX_LOGS)
        : 200;

    return list.slice(0, limit).map((l) => ({ ...l }));
  }

  public async appendLog(
    entry: Omit<RequestLog, 'id' | 'timestamp'> & {
      id?: string;
      timestamp?: number;
    }
  ): Promise<RequestLog> {
    const state = await this.ensureLoaded();
    const full: RequestLog = {
      ...entry,
      id: entry.id || generateId('log'),
      timestamp: entry.timestamp || Date.now(),
    };
    state.logs.unshift(full);
    if (state.logs.length > MAX_LOGS) {
      state.logs.length = MAX_LOGS;
    }
    await this.persist(state);
    return { ...full };
  }

  public async clearLogs(): Promise<void> {
    const state = await this.ensureLoaded();
    state.logs = [];
    await this.persist(state);
  }

  // ==================== Custom Providers ====================
  public async listCustomProviders(): Promise<CustomProviderSpec[]> {
    const state = await this.ensureLoaded();
    return state.customProviders.map((c) => ({
      ...c,
      models: [...c.models],
      defaultHeaders: c.defaultHeaders ? { ...c.defaultHeaders } : undefined,
    }));
  }

  public async saveCustomProvider(
    spec: CustomProviderSpec
  ): Promise<CustomProviderSpec> {
    const state = await this.ensureLoaded();
    const normalized: CustomProviderSpec = {
      ...spec,
      id:
        spec.id?.trim() ||
        `custom-${spec.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || generateId('cp')}`,
      name: spec.name.trim(),
      description: spec.description?.trim() || '自定义 AI 订阅反代渠道',
      baseUrl: spec.baseUrl.trim().replace(/\/+$/, ''),
      authType: spec.authType || 'bearer',
      chatPath: spec.chatPath?.trim() || '/v1/chat/completions',
      models: Array.isArray(spec.models)
        ? spec.models.map((m) => m.trim()).filter(Boolean)
        : [],
      requestTemplate: spec.requestTemplate || 'openai',
      enabled: spec.enabled ?? true,
      createdAt: spec.createdAt || Date.now(),
    };

    const idx = state.customProviders.findIndex((c) => c.id === normalized.id);
    if (idx >= 0) {
      state.customProviders[idx] = normalized;
    } else {
      state.customProviders.push(normalized);
    }

    await this.persist(state);
    return { ...normalized };
  }

  public async deleteCustomProvider(id: string): Promise<boolean> {
    const state = await this.ensureLoaded();
    const before = state.customProviders.length;
    state.customProviders = state.customProviders.filter((c) => c.id !== id);
    if (state.customProviders.length !== before) {
      await this.persist(state);
      return true;
    }
    return false;
  }

  // ==================== Plugins ====================
  public async listPlugins(): Promise<PluginConfig[]> {
    const state = await this.ensureLoaded();
    return state.plugins.map((p) => ({
      ...p,
      config: { ...p.config },
    }));
  }

  public async savePlugin(plugin: PluginConfig): Promise<PluginConfig> {
    const state = await this.ensureLoaded();
    const idx = state.plugins.findIndex((p) => p.id === plugin.id);
    const normalized: PluginConfig = {
      ...(idx >= 0 ? state.plugins[idx] : {}),
      ...plugin,
      config: {
        ...(idx >= 0 ? state.plugins[idx].config : {}),
        ...(plugin.config || {}),
      },
    };

    if (idx >= 0) {
      state.plugins[idx] = normalized;
    } else {
      state.plugins.push(normalized);
    }

    await this.persist(state);
    return { ...normalized, config: { ...normalized.config } };
  }

  // ==================== Settings ====================
  public async getSettings(): Promise<SystemSettings> {
    const state = await this.ensureLoaded();
    return {
      ...state.settings,
      globalModelMappings: { ...state.settings.globalModelMappings },
    };
  }

  public async saveSettings(
    patch: Partial<SystemSettings>
  ): Promise<SystemSettings> {
    const state = await this.ensureLoaded();
    state.settings = {
      ...state.settings,
      ...patch,
      globalModelMappings:
        patch.globalModelMappings !== undefined
          ? { ...patch.globalModelMappings }
          : { ...state.settings.globalModelMappings },
    };
    await this.persist(state);
    return this.getSettings();
  }

  // ==================== Demo Sandbox Seed ====================
  public async seedDemoData(): Promise<{
    accountsAdded: number;
    demoApiKey: string;
  }> {
    const state = await this.ensureLoaded();
    const now = Date.now();

    const cnWorkBuddyModels = [
      'hunyuan-turbos-latest',
      'hunyuan-t1-latest',
      'deepseek-v3.1',
      'deepseek-r1',
      'glm-5',
      'kimi-k2.5',
      'ModelRouter/auto',
    ];

    // Upgrade legacy overseas mock://workbuddy demo account in-place if present
    for (const acc of state.accounts) {
      if (
        acc.provider === 'workbuddy' &&
        acc.credentials?.baseUrl === 'mock://workbuddy' &&
        (acc.models.some((m) => m.startsWith('workbuddy-')) ||
          acc.name.includes('WorkBuddy Pro'))
      ) {
        acc.name = '腾讯 WorkBuddy 教育公益版 #1';
        acc.planTier = '教师教育公益版 (2000积分/月 + 混元免费)';
        acc.accountEmail = 'teacher-edu@workbuddy.cn';
        acc.models = [...cnWorkBuddyModels];
        acc.updatedAt = now;
      }
    }

    const demoSpecs: Array<
      Omit<SubscriptionAccount, 'id' | 'createdAt' | 'updatedAt'>
    > = [
      {
        name: '腾讯 WorkBuddy 教育公益版 #1',
        provider: 'workbuddy',
        authMethod: 'session_token',
        status: 'active',
        credentials: {
          baseUrl: 'mock://workbuddy',
          accessToken: 'wb_cn_edu_mock_teacher_welfare_2000pts_2026',
          raw: 'mock',
        },
        models: cnWorkBuddyModels,
        weight: 15,
        priority: 2,
        stats: {
          totalRequests: 0,
          successRequests: 0,
          failedRequests: 0,
          totalTokens: 0,
        },
        planTier: '教师教育公益版 (2000积分/月 + 混元免费)',
        accountEmail: 'teacher-edu@workbuddy.cn',
      },
      {
        name: 'DeepSeek / 国产旗舰订阅 #1',
        provider: 'deepseek',
        authMethod: 'session_token',
        status: 'active',
        credentials: {
          baseUrl: 'mock://deepseek',
          accessToken: 'ds_sess_mock_cn_flagship_token_2026',
          raw: 'mock',
        },
        models: ['deepseek-chat', 'deepseek-reasoner'],
        weight: 12,
        priority: 1,
        stats: {
          totalRequests: 0,
          successRequests: 0,
          failedRequests: 0,
          totalTokens: 0,
        },
        planTier: 'DeepSeek 订阅通道',
        accountEmail: 'deepseek-cn@getkey.sandbox',
      },
      {
        name: 'Kimi 会员 / Kimi Code #1',
        provider: 'kimi',
        authMethod: 'session_token',
        status: 'active',
        credentials: {
          baseUrl: 'mock://kimi',
          accessToken: 'kimi_sess_mock_vip_subscription_2026',
          refreshToken: 'kimi_rt_mock_vip_2026',
          raw: 'mock',
        },
        models: ['kimi-k2.5', 'kimi-k2-thinking'],
        weight: 10,
        priority: 1,
        stats: {
          totalRequests: 0,
          successRequests: 0,
          failedRequests: 0,
          totalTokens: 0,
        },
        planTier: 'Kimi 会员订阅',
        accountEmail: 'kimi-vip@getkey.sandbox',
      },
      {
        name: 'Google Gemini Advanced #1',
        provider: 'gemini',
        authMethod: 'oauth_callback',
        status: 'active',
        credentials: {
          baseUrl: 'mock://gemini',
          accessToken: 'ya29.mock-gemini-advanced-oauth-subscription-token',
          refreshToken: '1//0g-mock-gemini-oauth-refresh-token',
          raw: 'mock',
        },
        models: [
          'gemini-2.5-pro',
          'gemini-2.5-flash',
          'gemini-2.0-flash',
          'gemini-2.0-flash-thinking-exp',
        ],
        weight: 10,
        priority: 1,
        stats: {
          totalRequests: 0,
          successRequests: 0,
          failedRequests: 0,
          totalTokens: 0,
        },
        planTier: 'Gemini Advanced (Google One AI Premium)',
        accountEmail: 'gemini-pro-01@getkey.sandbox',
      },
      {
        name: 'ChatGPT Plus / Codex #1',
        provider: 'chatgpt',
        authMethod: 'oauth_callback',
        status: 'active',
        credentials: {
          baseUrl: 'mock://chatgpt',
          accessToken: 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.mock-chatgpt-codex',
          refreshToken: 'rt_mock_chatgpt_codex_subscription',
          raw: 'mock',
        },
        models: [
          'gpt-4o',
          'gpt-4.1',
          'gpt-4.1-mini',
          'o3',
          'o4-mini',
          'codex-mini-latest',
        ],
        weight: 10,
        priority: 1,
        stats: {
          totalRequests: 0,
          successRequests: 0,
          failedRequests: 0,
          totalTokens: 0,
        },
        planTier: 'ChatGPT Plus & Codex CLI',
        accountEmail: 'chatgpt-plus@getkey.sandbox',
      },
      {
        name: 'Claude Max / GitHub Copilot #1',
        provider: 'claude',
        authMethod: 'session_token',
        status: 'active',
        credentials: {
          baseUrl: 'mock://claude',
          accessToken: 'sk-ant-oat01-mock-claude-max-subscription-2026',
          raw: 'mock',
        },
        models: [
          'claude-sonnet-4-20250514',
          'claude-3-7-sonnet-20250219',
          'claude-3-5-haiku-20241022',
        ],
        weight: 10,
        priority: 1,
        stats: {
          totalRequests: 0,
          successRequests: 0,
          failedRequests: 0,
          totalTokens: 0,
        },
        planTier: 'Claude Max & Claude Code',
        accountEmail: 'claude-max@getkey.sandbox',
      },
    ];

    let accountsAdded = 0;
    for (const spec of demoSpecs) {
      const exists = state.accounts.some(
        (a) =>
          a.name === spec.name ||
          (a.provider === spec.provider &&
            a.credentials.baseUrl === spec.credentials.baseUrl)
      );
      if (!exists) {
        state.accounts.push({
          ...spec,
          id: generateId(`acc_${spec.provider}`),
          createdAt: now,
          updatedAt: now,
        });
        accountsAdded += 1;
      }
    }

    let demoKeyRecord = state.apiKeys.find(
      (k) => k.status === 'active' && k.key.startsWith('sk-gk-demo')
    );
    if (demoKeyRecord && demoKeyRecord.modelMappings) {
      // Migrate legacy overseas workbuddy-claude-* mappings cleanly
      for (const [alias, target] of Object.entries(
        demoKeyRecord.modelMappings
      )) {
        if (target.startsWith('workbuddy-claude-')) {
          delete demoKeyRecord.modelMappings[alias];
        }
      }
      demoKeyRecord.modelMappings['workbuddy-auto'] = 'hunyuan-turbos-latest';
    }
    if (!demoKeyRecord) {
      demoKeyRecord = state.apiKeys.find((k) => k.status === 'active');
    }
    if (!demoKeyRecord) {
      const secret = generateApiKeySecret('sk-gk-demo').slice(0, 42);
      demoKeyRecord = {
        id: generateId('key_demo'),
        name: '默认沙箱全通测试 Key (Demo Agent Key)',
        key: secret,
        keyPrefix: `${secret.slice(0, 12)}...${secret.slice(-4)}`,
        status: 'active',
        expiresAt: null,
        quotaLimitTokens: null,
        usedTokens: 0,
        totalRequests: 0,
        rpmLimit: null,
        allowedModels: [],
        allowedProviders: [],
        modelMappings: {
          'workbuddy-auto': 'hunyuan-turbos-latest',
        },
        ipAllowlist: [],
        boundAccountId: null,
        note: '由一键沙箱演示自动签发，支持国内 WorkBuddy 教育公益版 / DeepSeek / Kimi 与海外 Gemini / ChatGPT / Claude 全协议测试',
        createdAt: now,
      };
      state.apiKeys.unshift(demoKeyRecord);
    }

    await this.persist(state);
    return {
      accountsAdded,
      demoApiKey: demoKeyRecord.key,
    };
  }

  // ==================== Backup Snapshot ====================
  public async exportSnapshot(): Promise<StoreSnapshot> {
    const state = await this.ensureLoaded();
    return JSON.parse(
      JSON.stringify({
        ...state,
        version: 1,
        exportedAt: Date.now(),
      })
    ) as StoreSnapshot;
  }

  public async importSnapshot(
    rawSnapshot: Partial<StoreSnapshot> | Record<string, unknown>
  ): Promise<{
    ok: boolean;
    accounts: number;
    apiKeys: number;
    customProviders: number;
    plugins: number;
  }> {
    const normalized = normalizeSnapshot(rawSnapshot);
    this.state = normalized;
    await this.persist(normalized);
    return {
      ok: true,
      accounts: normalized.accounts.length,
      apiKeys: normalized.apiKeys.length,
      customProviders: normalized.customProviders.length,
      plugins: normalized.plugins.length,
    };
  }
}

const globalForStore = globalThis as unknown as {
  __GETKEY_STORE_SINGLETON__?: GetKeyStore;
};

export function getStore(): GetKeyStore {
  if (!globalForStore.__GETKEY_STORE_SINGLETON__) {
    globalForStore.__GETKEY_STORE_SINGLETON__ = new GetKeyStore();
  }
  return globalForStore.__GETKEY_STORE_SINGLETON__;
}
