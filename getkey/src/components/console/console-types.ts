import type {
  ProviderMetadata,
  RequestLog,
  StorageInfo,
  SystemSettings,
} from '@/types';

export type ConsoleTabId =
  | 'overview'
  | 'accounts'
  | 'keys'
  | 'playground'
  | 'models'
  | 'logs'
  | 'extensions'
  | 'guide';

export interface NavigateTabOptions {
  model?: string;
  apiKey?: string;
  openAddAccount?: boolean;
}

export interface OverviewStats {
  totalAccounts: number;
  activeAccounts: number;
  totalKeys: number;
  activeKeys: number;
  totalRequests: number;
  successRate: number;
  totalTokens: number;
  providerBreakdown?: unknown;
}

export interface OverviewResponse {
  storage: StorageInfo;
  stats: OverviewStats;
  providersMeta?: ProviderMetadata[];
  recentLogs?: RequestLog[];
  settings?: SystemSettings;
}
