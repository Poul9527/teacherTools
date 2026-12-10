export type ProviderId =
  | 'workbuddy'
  | 'deepseek'
  | 'kimi'
  | 'glm'
  | 'qwen'
  | 'doubao'
  | 'minimax'
  | 'ernie'
  | 'spark'
  | 'stepfun'
  | 'yi'
  | 'baichuan'
  | 'gemini'
  | 'chatgpt'
  | 'claude'
  | 'copilot'
  | 'cursor'
  | 'grok'
  | 'perplexity'
  | 'mistral'
  | 'poe'
  | 'codebuddy_global'
  | 'custom'
  | (string & {});

export type AuthMethod =
  | 'oauth_callback'
  | 'session_token'
  | 'cookie_import'
  | 'api_key'
  | 'device_code';

export type AccountStatus =
  | 'active'
  | 'expired'
  | 'cooldown'
  | 'disabled'
  | 'error';

export type BalanceStrategy =
  | 'weighted_rr'
  | 'least_used'
  | 'priority'
  | 'failover';

export interface SubscriptionCredentials {
  accessToken?: string;
  refreshToken?: string;
  sessionCookie?: string;
  apiKey?: string;
  baseUrl?: string;
  projectId?: string;
  organizationId?: string;
  extraHeaders?: Record<string, string>;
  expiresAt?: number;
  raw?: string;
}

export interface SubscriptionAccount {
  id: string;
  name: string;
  provider: ProviderId;
  authMethod: AuthMethod;
  status: AccountStatus;
  credentials: SubscriptionCredentials;
  models: string[];
  weight: number;
  priority: number;
  cooldownUntil?: number;
  stats: {
    totalRequests: number;
    successRequests: number;
    failedRequests: number;
    totalTokens: number;
    lastUsedAt?: number;
    lastError?: string;
  };
  planTier?: string;
  accountEmail?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  key: string;
  keyPrefix: string;
  status: 'active' | 'disabled' | 'expired' | 'exhausted';
  expiresAt?: number | null;
  quotaLimitTokens?: number | null;
  usedTokens: number;
  totalRequests: number;
  rpmLimit?: number | null;
  allowedModels: string[];
  allowedProviders: string[];
  modelMappings: Record<string, string>;
  ipAllowlist: string[];
  boundAccountId?: string | null;
  note?: string;
  lastUsedAt?: number;
  createdAt: number;
}

export interface RequestLog {
  id: string;
  timestamp: number;
  apiKeyId: string;
  apiKeyName: string;
  accountId: string;
  accountName: string;
  provider: ProviderId;
  requestedModel: string;
  upstreamModel: string;
  protocol: 'openai' | 'anthropic' | 'gemini';
  stream: boolean;
  status: number;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  errorMessage?: string;
  clientIp?: string;
}

export interface CustomProviderSpec {
  id: string;
  name: string;
  description: string;
  baseUrl: string;
  authType: 'bearer' | 'cookie' | 'header';
  authHeaderName?: string;
  chatPath: string;
  models: string[];
  defaultHeaders?: Record<string, string>;
  requestTemplate?: 'openai' | 'anthropic' | 'gemini';
  enabled: boolean;
  createdAt: number;
}

export interface PluginConfig {
  id: string;
  name: string;
  description: string;
  category: 'routing' | 'security' | 'transform' | 'observability';
  enabled: boolean;
  config: Record<string, unknown>;
}

export interface SystemSettings {
  siteName: string;
  siteSubtitle: string;
  balanceStrategy: BalanceStrategy;
  autoRefreshTokens: boolean;
  retryCount: number;
  cooldownSeconds: number;
  globalModelMappings: Record<string, string>;
  allowPublicModelsList: boolean;
}

export interface StorageInfo {
  driver: 'turso' | 'vercel-kv' | 'file-json';
  persistent: boolean;
  detail: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content:
    | string
    | Array<{
        type: string;
        text?: string;
        image_url?: { url: string };
      }>;
  name?: string;
  tool_calls?: unknown[];
  tool_call_id?: string;
}

export interface UnifiedChatRequest {
  model: string;
  messages: ChatMessage[];
  stream?: boolean;
  temperature?: number;
  top_p?: number;
  max_tokens?: number;
  tools?: unknown[];
  stop?: string | string[];
  system?: string;
  extraHeaders?: Record<string, string>;
  rawBody?: Record<string, unknown>;
}

export interface UnifiedStreamChunk {
  id: string;
  model: string;
  deltaContent?: string;
  deltaReasoning?: string;
  finishReason?: string | null;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface UnifiedChatResponse {
  id: string;
  model: string;
  content: string;
  reasoning?: string;
  finishReason: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface AuthFieldSpec {
  key: string;
  label: string;
  placeholder: string;
  secret?: boolean;
  multiline?: boolean;
  required?: boolean;
}

export interface SupportedAuthMethodSpec {
  method: AuthMethod;
  label: string;
  description: string;
  fields: AuthFieldSpec[];
  supportsOAuthUrl?: boolean;
}

export interface ProviderMetadata {
  id: ProviderId;
  name: string;
  badge: string;
  accentColor: string;
  description: string;
  supportedAuthMethods: SupportedAuthMethodSpec[];
  defaultModels: string[];
  docsTip: string;
  region?: 'cn' | 'global' | 'custom';
  category?: string;
  portalUrl?: string;
  cliExtractCommand?: string;
}

export interface SubscriptionProviderAdapter {
  meta: ProviderMetadata;
  buildOAuthUrl?(params?: {
    redirectUri?: string;
    state?: string;
  }): Promise<{
    url: string;
    state: string;
    codeVerifier?: string;
    instructions: string;
  }>;
  exchangeOAuthCallback?(input: {
    callbackUrlOrCode: string;
    codeVerifier?: string;
    redirectUri?: string;
  }): Promise<
    Partial<SubscriptionCredentials> & {
      accountEmail?: string;
      planTier?: string;
    }
  >;
  parseImportedCredential?(rawInput: string): Partial<SubscriptionCredentials>;
  refreshCredentials?(
    account: SubscriptionAccount
  ): Promise<Partial<SubscriptionCredentials>>;
  checkHealth(account: SubscriptionAccount): Promise<{
    ok: boolean;
    latencyMs: number;
    message: string;
    detectedModels?: string[];
    planTier?: string;
  }>;
  chat(
    account: SubscriptionAccount,
    req: UnifiedChatRequest
  ): Promise<UnifiedChatResponse>;
  chatStream(
    account: SubscriptionAccount,
    req: UnifiedChatRequest
  ): AsyncGenerator<UnifiedStreamChunk, void, unknown>;
}

export interface StoreSnapshot {
  version: number;
  exportedAt: number;
  settings: SystemSettings;
  accounts: SubscriptionAccount[];
  apiKeys: ApiKeyRecord[];
  customProviders: CustomProviderSpec[];
  plugins: PluginConfig[];
  logs: RequestLog[];
}
