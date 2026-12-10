'use client';

import React, { useMemo, useState } from 'react';
import {
  Layers,
  KeyRound,
  Activity,
  Cpu,
  Sparkles,
  Play,
  Database,
  Download,
  Globe,
  ArrowRight,
  CheckCircle2,
  Plus,
  RefreshCw,
  Clock,
  BookOpen,
} from 'lucide-react';
import {
  CopyButton,
  ExtendedProviderMetadata,
  PROVIDER_INFO,
  ProtocolBadge,
  ProviderBadge,
  RegionBadge,
  formatDateTime,
  formatTokens,
  getProviderVisual,
  getStorageDriverLabel,
  inferProviderRegion,
  useOrigin,
  useToast,
} from './ui';
import type {
  ConsoleTabId,
  NavigateTabOptions,
  OverviewResponse,
} from './console-types';

interface NormalizedProviderStat {
  provider: string;
  total: number;
  active: number;
  requests: number;
  tokens: number;
}

type MatrixFilter = 'cn' | 'global' | 'active' | 'all';

function normalizeProviderBreakdown(
  raw: unknown,
  providersMeta?: ExtendedProviderMetadata[]
): NormalizedProviderStat[] {
  const map: Record<string, NormalizedProviderStat> = {};

  const orderedIds =
    providersMeta && providersMeta.length > 0
      ? providersMeta.map((m) => m.id)
      : Object.keys(PROVIDER_INFO);

  for (const pid of orderedIds) {
    map[pid] = { provider: pid, total: 0, active: 0, requests: 0, tokens: 0 };
  }

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const pid = String(obj.provider || obj.id || 'custom');
      const total = Number(obj.total ?? obj.count ?? obj.accounts ?? 0);
      const active = Number(obj.active ?? obj.activeAccounts ?? total);
      const requests = Number(obj.requests ?? obj.totalRequests ?? 0);
      const tokens = Number(obj.tokens ?? obj.totalTokens ?? 0);
      map[pid] = { provider: pid, total, active, requests, tokens };
    }
  } else if (raw && typeof raw === 'object') {
    for (const [pid, val] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof val === 'number') {
        map[pid] = {
          provider: pid,
          total: val,
          active: val,
          requests: 0,
          tokens: 0,
        };
      } else if (val && typeof val === 'object') {
        const obj = val as Record<string, unknown>;
        const total = Number(obj.total ?? obj.count ?? obj.accounts ?? 0);
        const active = Number(obj.active ?? obj.activeAccounts ?? total);
        const requests = Number(obj.requests ?? obj.totalRequests ?? 0);
        const tokens = Number(obj.tokens ?? obj.totalTokens ?? 0);
        map[pid] = { provider: pid, total, active, requests, tokens };
      }
    }
  }

  return Object.values(map);
}

export default function OverviewTab({
  data,
  loading,
  onRefresh,
  onNavigateTab,
  onDataChanged,
}: {
  data: OverviewResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onNavigateTab: (tab: ConsoleTabId, opts?: NavigateTabOptions) => void;
  onDataChanged: () => void;
}) {
  const origin = useOrigin();
  const { toast } = useToast();

  const [seeding, setSeeding] = useState(false);
  const [seededResult, setSeededResult] = useState<{
    accountsAdded: number;
    demoApiKey: string;
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [matrixFilter, setMatrixFilter] = useState<MatrixFilter>('cn');

  const stats = data?.stats || {
    totalAccounts: 0,
    activeAccounts: 0,
    totalKeys: 0,
    activeKeys: 0,
    totalRequests: 0,
    successRate: 100,
    totalTokens: 0,
  };

  const providersMeta = (data?.providersMeta || []) as ExtendedProviderMetadata[];
  const metaMap = useMemo(() => {
    const m: Record<string, ExtendedProviderMetadata> = {};
    for (const item of providersMeta) {
      m[item.id] = item;
    }
    return m;
  }, [providersMeta]);

  const breakdownList = useMemo(
    () => normalizeProviderBreakdown(stats.providerBreakdown, providersMeta),
    [stats.providerBreakdown, providersMeta]
  );

  const filteredMatrix = useMemo(() => {
    return breakdownList.filter((item) => {
      const reg = inferProviderRegion(item.provider, metaMap[item.provider]);
      if (matrixFilter === 'cn') return reg === 'cn';
      if (matrixFilter === 'global') return reg === 'global';
      if (matrixFilter === 'active') return item.total > 0;
      return true;
    });
  }, [breakdownList, matrixFilter, metaMap]);

  const storage = data?.storage;
  const recentLogs = data?.recentLogs || [];

  const handleSeedDemo = async () => {
    setSeeding(true);
    try {
      const res = await fetch('/api/admin/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'seed_demo' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        toast(json?.error || '初始化演示数据失败', 'error');
        return;
      }
      setSeededResult({
        accountsAdded: Number(json.accountsAdded ?? 0),
        demoApiKey: String(json.demoApiKey || ''),
      });
      toast('腾讯 WorkBuddy 教育公益版与国内外沙箱渠道已就绪！', 'success');
      onDataChanged();
    } catch {
      toast('网络请求失败，请重试', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleExportBackup = async () => {
    setExporting(true);
    try {
      const res = await fetch('/api/admin/extensions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'export_backup' }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) {
        toast('导出快照失败', 'error');
        return;
      }
      const snapshot = json.snapshot ?? json.backup ?? json.data ?? json;
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `getkey-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast('已导出全量配置备份 JSON', 'success');
    } catch {
      toast('导出快照异常', 'error');
    } finally {
      setExporting(false);
    }
  };

  const successRateDisplay =
    typeof stats.successRate === 'number'
      ? Number(stats.successRate).toFixed(stats.successRate % 1 === 0 ? 0 : 1)
      : '100';

  return (
    <div className="space-y-6">
      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div
          onClick={() => onNavigateTab('accounts')}
          className="glass-card glass-card-hover cursor-pointer rounded-2xl p-5 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">活跃订阅号池</span>
            <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center">
              <Layers className="w-4 h-4 text-cyan-400" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold font-mono text-white">
              {loading ? '...' : stats.activeAccounts}
            </span>
            <span className="text-xs text-slate-400">
              / {stats.totalAccounts} 个已绑定账号
            </span>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-xs">
            <span className="text-emerald-400">22+ 国内外平台统一池化</span>
            <span className="text-cyan-300">管理 →</span>
          </div>
        </div>

        <div
          onClick={() => onNavigateTab('keys')}
          className="glass-card glass-card-hover cursor-pointer rounded-2xl p-5 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">有效 API 令牌</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-center">
              <KeyRound className="w-4 h-4 text-indigo-400" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold font-mono text-white">
              {loading ? '...' : stats.activeKeys}
            </span>
            <span className="text-xs text-slate-400">
              / {stats.totalKeys} 枚分发密钥
            </span>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-xs">
            <span className="text-slate-400">含额度、RPM 与别名路由</span>
            <span className="text-indigo-300">签发 →</span>
          </div>
        </div>

        <div
          onClick={() => onNavigateTab('logs')}
          className="glass-card glass-card-hover cursor-pointer rounded-2xl p-5 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">
              累计代理请求 &amp; 成功率
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center">
              <Activity className="w-4 h-4 text-emerald-400" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1.5">
              <span className="text-3xl font-bold font-mono text-white">
                {loading ? '...' : stats.totalRequests}
              </span>
              <span className="text-xs text-slate-400">次</span>
            </div>
            <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-xs font-mono font-semibold text-emerald-300">
              {successRateDisplay}% 成功
            </span>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-800/80">
            <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all"
                style={{
                  width: `${Math.min(100, Math.max(0, Number(stats.successRate || 100)))}%`,
                }}
              />
            </div>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">累计消耗 Tokens</span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center">
              <Cpu className="w-4 h-4 text-amber-400" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold font-mono text-white">
              {loading ? '...' : formatTokens(stats.totalTokens)}
            </span>
            <span className="text-xs text-slate-400">Tokens</span>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
            <span>
              均次消耗:{' '}
              {stats.totalRequests > 0
                ? formatTokens(Math.round(stats.totalTokens / stats.totalRequests))
                : '0'}
            </span>
            <span className="font-mono text-amber-300">实时计量</span>
          </div>
        </div>
      </div>

      {/* One-Click Quick Experience Card */}
      <div className="rounded-2xl border border-emerald-500/35 bg-gradient-to-r from-emerald-950/50 via-slate-900/90 to-indigo-950/50 p-5 sm:p-6 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300">
              <Sparkles className="w-4 h-4 text-emerald-400" />
              零配置一键快速体验沙箱 (CN WorkBuddy 教育公益版 + 国内外全栈演示)
            </div>
            <h3 className="text-base sm:text-lg font-bold text-white">
              1 秒注入「腾讯 WorkBuddy 教育公益版 + DeepSeek + Kimi + Gemini + ChatGPT + Claude」演示号池与测试 Key
            </h3>
            <p className="text-xs sm:text-sm text-slate-300/90 leading-relaxed">
              即刻体验国内教师教育公益版模型（<code className="text-emerald-300">hy4flash-free</code> 零积分免费、
              <code className="text-emerald-300">deepseek-v4.1-flash</code>、
              <code className="text-cyan-300">glm-5.4</code>、
              <code className="text-cyan-300">kimi-k2.5</code>）及海外旗舰模型在四大 Agent 协议下的 SSE 流式转发！
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleSeedDemo}
              disabled={seeding}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-600 hover:from-emerald-400 hover:to-cyan-500 disabled:opacity-50 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-emerald-500/20 transition-all"
            >
              <Sparkles className="w-4 h-4" />
              {seeding
                ? '正在初始化沙箱...'
                : '一键初始化演示沙箱渠道与测试 Key'}
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('accounts', { openAddAccount: true })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 hover:bg-slate-800 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-slate-200 transition-all"
            >
              <Plus className="w-4 h-4 text-emerald-400" />
              绑定真实订阅
            </button>
          </div>
        </div>

        {seededResult && (
          <div className="mt-4 pt-4 border-t border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-slate-950/75 border border-emerald-500/30 p-3.5">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-emerald-200 font-medium">
                沙箱已就绪（同步/新增 {seededResult.accountsAdded} 个渠道），测试 API Key:
              </span>
              <code className="rounded bg-slate-900 border border-slate-700 px-2 py-1 font-mono text-cyan-300">
                {seededResult.demoApiKey}
              </code>
              <CopyButton
                text={seededResult.demoApiKey}
                label="复制 Key"
                toastMessage="已复制测试 API Key"
                size="xs"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                onNavigateTab('playground', { apiKey: seededResult.demoApiKey })
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition-all shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              立即前往在线测试台体验流式对话
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Gateway Multi-Protocol Base URL Quick-Copy Bar */}
      <div className="glass-card rounded-2xl p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-white">
              网关多协议接入端点速查 (一键复制挂载至 Agent)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('guide')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 px-3 py-1 text-xs font-semibold text-cyan-200 transition-colors"
          >
            <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
            查看绑号与 8 大 Agent 接入完整教程 →
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {[
            {
              title: 'OpenAI / Cursor / Cherry Studio',
              url: `${origin}/v1`,
              tag: 'OPENAI_BASE_URL',
            },
            {
              title: 'Claude Code CLI / Anthropic SDK',
              url: origin,
              tag: 'ANTHROPIC_BASE_URL',
            },
            {
              title: 'OpenAI Codex CLI / Responses',
              url: `${origin}/v1/responses`,
              tag: 'POST /v1/responses',
            },
            {
              title: 'Google Gemini Native SDK',
              url: `${origin}/v1beta`,
              tag: 'GEMINI_BASE_URL',
            },
          ].map((ep) => (
            <div
              key={ep.tag}
              className="rounded-xl border border-slate-800/90 bg-slate-950/70 p-3 flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-300 truncate">
                  {ep.title}
                </span>
                <span className="text-[10px] font-mono text-indigo-300 bg-indigo-500/10 border border-indigo-500/20 rounded px-1.5 py-0.5 shrink-0">
                  {ep.tag}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <code className="text-xs font-mono text-cyan-300 truncate">
                  {ep.url}
                </code>
                <CopyButton
                  text={ep.url}
                  label="复制"
                  toastMessage={`已复制 ${ep.tag}`}
                  size="xs"
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Provider Distribution Matrix & Storage Engine */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Provider Matrix (2 cols) */}
        <div className="lg:col-span-2 glass-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">
                国内外 22+ 订阅平台分布矩阵
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                按国内主流 (CN) 与海外主流 (Global) 分区查看号池节点与默认覆盖模型
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'cn', label: '国内订阅 (12)' },
                  { id: 'global', label: '海外订阅 (10)' },
                  { id: 'active', label: '仅已绑定' },
                  { id: 'all', label: '全部' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMatrixFilter(tab.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                    matrixFilter === tab.id
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                      : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[420px] overflow-y-auto pr-1">
            {filteredMatrix.map((item) => {
              const meta = metaMap[item.provider];
              const vis = getProviderVisual(item.provider, meta);
              const models = vis.defaultModels;
              return (
                <div
                  key={item.provider}
                  className="rounded-xl border border-slate-800/90 bg-slate-950/65 p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <ProviderBadge provider={item.provider} meta={meta} short />
                      <RegionBadge region={vis.region} />
                    </div>
                    <span className="text-xs font-mono text-slate-300 shrink-0">
                      <strong className="text-emerald-400">{item.active}</strong> /{' '}
                      {item.total} 在线
                    </span>
                  </div>

                  {models.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {models.slice(0, 3).map((m) => (
                        <span
                          key={m}
                          className="rounded bg-slate-900 border border-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-400"
                        >
                          {m}
                        </span>
                      ))}
                      {models.length > 3 && (
                        <span className="text-[10px] text-slate-500 px-1">
                          +{models.length - 3}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-800/70 flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      请求: <strong className="text-slate-200">{item.requests}</strong> ·
                      Tokens:{' '}
                      <strong className="text-slate-200">
                        {formatTokens(item.tokens)}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('accounts')}
                      className="text-cyan-400 hover:text-cyan-300"
                    >
                      绑定 →
                    </button>
                  </div>
                </div>
              );
            })}
            {filteredMatrix.length === 0 && (
              <div className="sm:col-span-2 py-8 text-center text-xs text-slate-400">
                当前尚未绑定任何活跃订阅，可点击上方「一键初始化演示沙箱」或「绑定真实订阅」。
              </div>
            )}
          </div>
        </div>

        {/* Storage Engine & System Strategy Card (1 col) */}
        <div className="glass-card rounded-2xl p-5 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-emerald-400 shrink-0" />
                <h3 className="text-sm font-semibold text-white">存储与路由引擎</h3>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                  storage?.persistent
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    : 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300'
                }`}
              >
                {getStorageDriverLabel(storage?.driver)}
              </span>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">当前驱动模式</span>
                <span className="font-mono text-slate-200">
                  {storage?.driver || 'file-json'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">跨冷启动持久化</span>
                <span
                  className={
                    storage?.persistent ? 'text-emerald-400' : 'text-amber-300'
                  }
                >
                  {storage?.persistent
                    ? '已开启云端永久持久化'
                    : '临时文件 (/tmp) + 内存缓存'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">负载均衡策略</span>
                <span className="font-mono text-cyan-300">
                  {data?.settings?.balanceStrategy || 'weighted_rr'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">OAuth 自动续期</span>
                <span className="text-emerald-400">
                  {data?.settings?.autoRefreshTokens !== false ? '已启用' : '已关闭'}
                </span>
              </div>
              {storage?.detail && (
                <p className="pt-2 border-t border-slate-800/80 text-[11px] text-slate-400 leading-relaxed break-all">
                  {storage.detail}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleExportBackup}
              disabled={exporting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 hover:border-cyan-500/40 px-4 py-2.5 text-xs font-medium text-slate-200 transition-all"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              {exporting ? '正在打包快照...' : '一键导出配置与密钥备份 JSON'}
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('extensions')}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/60 hover:bg-slate-900 px-4 py-2 text-xs text-slate-400 hover:text-slate-200 transition-all"
            >
              配置负载均衡、插件与环境变量 →
            </button>
          </div>
        </div>
      </div>

      {/* Recent Relay Logs Preview */}
      <div className="glass-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-white">最近代理转发活动</h3>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              刷新
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('logs')}
              className="text-xs text-cyan-300 hover:text-cyan-200 font-medium"
            >
              全部审计日志 →
            </button>
          </div>
        </div>

        {recentLogs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 py-8 text-center space-y-2">
            <p className="text-xs text-slate-400">
              暂无代理调用记录。点击上方「一键初始化演示沙箱」或前往在线测试台发送首条请求！
            </p>
            <button
              type="button"
              onClick={() => onNavigateTab('playground')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs text-cyan-300 transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              打开多协议测试台
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2.5 pr-3 font-medium">时间</th>
                  <th className="py-2.5 px-3 font-medium">协议</th>
                  <th className="py-2.5 px-3 font-medium">模型路由</th>
                  <th className="py-2.5 px-3 font-medium">命中订阅通道</th>
                  <th className="py-2.5 px-3 font-medium">耗时</th>
                  <th className="py-2.5 px-3 font-medium">Tokens</th>
                  <th className="py-2.5 pl-3 font-medium text-right">状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {recentLogs.slice(0, 6).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-900/40">
                    <td className="py-2.5 pr-3 font-mono text-slate-400 whitespace-nowrap">
                      {formatDateTime(log.timestamp)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <ProtocolBadge protocol={log.protocol} />
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-200 whitespace-nowrap">
                      <span>{log.requestedModel}</span>
                      {log.upstreamModel &&
                        log.upstreamModel !== log.requestedModel && (
                          <span className="text-cyan-400">
                            {' '}
                            → {log.upstreamModel}
                          </span>
                        )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <ProviderBadge
                          provider={log.provider}
                          meta={metaMap[log.provider]}
                          short
                        />
                        <span className="text-slate-300 truncate max-w-[140px]">
                          {log.accountName}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-300 whitespace-nowrap">
                      {log.latencyMs}ms
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-300 whitespace-nowrap">
                      {formatTokens(log.totalTokens)}
                    </td>
                    <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 font-mono text-[11px] ${
                          log.status >= 200 && log.status < 300
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
