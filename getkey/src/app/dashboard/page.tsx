'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  KeyRound,
  BarChart3,
  Layers,
  Terminal,
  Cpu,
  Activity,
  Sliders,
  LogOut,
  RefreshCw,
  Globe,
  Menu,
  X,
  Database,
  ExternalLink,
  BookOpen,
} from 'lucide-react';
import { CopyButton, useOrigin, useToast } from '@/components/console/ui';
import type {
  ConsoleTabId,
  NavigateTabOptions,
  OverviewResponse,
} from '@/components/console/console-types';
import OverviewTab from '@/components/console/OverviewTab';
import AccountsTab from '@/components/console/AccountsTab';
import KeysTab from '@/components/console/KeysTab';
import PlaygroundTab from '@/components/console/PlaygroundTab';
import ModelsTab from '@/components/console/ModelsTab';
import LogsTab from '@/components/console/LogsTab';
import ExtensionsTab from '@/components/console/ExtensionsTab';
import GuideTab from '@/components/console/GuideTab';

const VALID_TABS: ConsoleTabId[] = [
  'overview',
  'accounts',
  'keys',
  'playground',
  'models',
  'logs',
  'extensions',
  'guide',
];

const NAV_ITEMS: Array<{
  id: ConsoleTabId;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'overview',
    label: '总览仪表盘',
    subtitle: '网关实时遥测指标、沙箱快速初始化与多平台号池矩阵',
    icon: BarChart3,
  },
  {
    id: 'accounts',
    label: '订阅账号池',
    subtitle: '绑定管理腾讯 WorkBuddy 国内教育公益版、DeepSeek、Kimi、Gemini、ChatGPT 等 22+ 平台订阅',
    icon: Layers,
  },
  {
    id: 'keys',
    label: 'API Key 令牌',
    subtitle: '签发治理 sk-gk-... 聚合密钥、模型别名透明路由与 Agent 一键接入配置',
    icon: KeyRound,
  },
  {
    id: 'playground',
    label: '在线测试台',
    subtitle: '实盘测试 OpenAI Chat、Anthropic Messages、Codex Responses 与 Gemini 流式对话',
    icon: Terminal,
  },
  {
    id: 'models',
    label: '模型广场与路由',
    subtitle: '检索所有聚合暴露的可用模型、在线订阅通道计数与全局路由映射',
    icon: Cpu,
  },
  {
    id: 'logs',
    label: '调用日志与审计',
    subtitle: '追踪每次代理转发的命中账号、模型重写路径、TTFT 耗时与 Token 消耗明细',
    icon: Activity,
  },
  {
    id: 'extensions',
    label: '扩展插件与设置',
    subtitle: '配置负载均衡算法、中间件插件中心、零代码自定义订阅渠道与全量快照备份',
    icon: Sliders,
  },
  {
    id: 'guide',
    label: '使用教程与接入',
    subtitle: '22+ 国内外订阅绑号全攻略与 Claude Code / Codex / Cursor 等 8 大类 Agent 保姆级接入',
    icon: BookOpen,
  },
];

function DashboardShell() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const origin = useOrigin();
  const { toast } = useToast();

  const tabParam = searchParams.get('tab') as ConsoleTabId | null;
  const initialTab: ConsoleTabId =
    tabParam && VALID_TABS.includes(tabParam) ? tabParam : 'overview';

  const [activeTab, setActiveTab] = useState<ConsoleTabId>(initialTab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [authChecked, setAuthChecked] = useState(false);
  const [overviewData, setOverviewData] = useState<OverviewResponse | null>(
    null
  );
  const [loadingOverview, setLoadingOverview] = useState(true);

  // Cross-tab handoff parameters
  const [playgroundModel, setPlaygroundModel] = useState<string | undefined>(
    () => searchParams.get('model') || undefined
  );
  const [playgroundApiKey, setPlaygroundApiKey] = useState<string | undefined>(
    undefined
  );
  const [openAddAccountModal, setOpenAddAccountModal] = useState(false);

  useEffect(() => {
    const nextTab = searchParams.get('tab') as ConsoleTabId | null;
    if (nextTab && VALID_TABS.includes(nextTab) && nextTab !== activeTab) {
      setActiveTab(nextTab);
    }
  }, [searchParams, activeTab]);

  const fetchOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      if (res.status === 401) {
        router.replace('/login');
        return;
      }
      if (res.ok) {
        const json = await res.json();
        setOverviewData(json);
        setAuthChecked(true);
      } else {
        setAuthChecked(true);
      }
    } catch {
      setAuthChecked(true);
    } finally {
      setLoadingOverview(false);
    }
  }, [router]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const handleNavigateTab = useCallback(
    (tab: ConsoleTabId, opts?: NavigateTabOptions) => {
      setActiveTab(tab);
      setMobileMenuOpen(false);
      if (opts?.model) setPlaygroundModel(opts.model);
      if (opts?.apiKey) setPlaygroundApiKey(opts.apiKey);
      if (opts?.openAddAccount) setOpenAddAccountModal(true);

      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', tab);
        if (opts?.model) {
          url.searchParams.set('model', opts.model);
        } else {
          url.searchParams.delete('model');
        }
        window.history.replaceState({}, '', url.toString());
      }
    },
    []
  );

  const handleLogout = async () => {
    try {
      await fetch('/api/admin/session', { method: 'DELETE' });
      toast('已安全退出管理控制台', 'info');
      router.replace('/login');
    } catch {
      router.replace('/login');
    }
  };

  if (!authChecked && loadingOverview) {
    return (
      <div className="min-h-screen bg-slate-950 bg-cyber-radial flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-slate-300">
          <div className="w-10 h-10 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center animate-pulse">
            <KeyRound className="w-5 h-5 text-cyan-400" />
          </div>
          <span className="text-xs font-mono text-slate-400">
            正在验证会话并加载 GetKey 控制台...
          </span>
        </div>
      </div>
    );
  }

  const currentNavMeta =
    NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
  const activeAccountsCount = overviewData?.stats?.activeAccounts ?? 0;
  const activeKeysCount = overviewData?.stats?.activeKeys ?? 0;

  return (
    <div className="min-h-screen bg-slate-950 bg-cyber-radial flex relative">
      <div className="pointer-events-none fixed inset-0 bg-cyber-grid opacity-35" />

      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/80 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-64 shrink-0 border-r border-slate-800/90 bg-slate-950/95 backdrop-blur-xl flex flex-col justify-between transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Top Brand + Nav */}
        <div className="p-4 space-y-6 overflow-y-auto">
          <div className="flex items-center justify-between px-1">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500 via-indigo-500 to-emerald-500 p-[1px]">
                <div className="w-full h-full rounded-[11px] bg-slate-950 flex items-center justify-center">
                  <KeyRound className="w-4 h-4 text-cyan-400" />
                </div>
              </div>
              <div>
                <div className="font-bold text-sm text-white flex items-center gap-1.5">
                  GetKey
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                </div>
                <div className="text-[10px] font-mono text-slate-400">
                  AI Relay Console
                </div>
              </div>
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden text-slate-400 hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigateTab(item.id)}
                  className={`w-full flex items-center justify-between rounded-xl px-3 py-2.5 text-xs font-medium transition-all ${
                    active
                      ? 'bg-gradient-to-r from-cyan-500/20 to-indigo-500/15 border border-cyan-500/35 text-white shadow'
                      : 'border border-transparent text-slate-400 hover:text-slate-100 hover:bg-slate-900/70'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`w-4 h-4 ${
                        active ? 'text-cyan-400' : 'text-slate-500'
                      }`}
                    />
                    {item.label}
                  </span>
                  {item.id === 'accounts' && (
                    <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-cyan-300">
                      {activeAccountsCount}
                    </span>
                  )}
                  {item.id === 'keys' && (
                    <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-indigo-300">
                      {activeKeysCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Storage & Session Controls */}
        <div className="p-4 border-t border-slate-800/80 space-y-3 bg-slate-950/90">
          <div className="rounded-xl border border-slate-800/90 bg-slate-900/60 p-2.5 space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400 flex items-center gap-1">
                <Database className="w-3 h-3 text-emerald-400" />
                存储驱动
              </span>
              <span className="font-mono text-emerald-300">
                {overviewData?.storage?.driver === 'turso'
                  ? 'Turso SQLite'
                  : overviewData?.storage?.driver === 'vercel-kv'
                    ? 'Vercel KV'
                    : 'JSON Store'}
              </span>
            </div>
            <div className="text-[10px] font-mono text-slate-500 truncate">
              {origin}/v1
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <Link
              href="/"
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 py-2 text-xs text-slate-300 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              网关首页
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl border border-rose-500/25 bg-rose-500/10 hover:bg-rose-500/20 py-2 text-xs text-rose-300 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              退出
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Top Console Bar */}
        <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-xl px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-300"
              aria-label="打开导航菜单"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-white">
                {currentNavMeta.label}
              </h1>
              <p className="text-xs text-slate-400 hidden sm:block">
                {currentNavMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="hidden md:inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-1.5">
              <Globe className="w-3.5 h-3.5 text-cyan-400" />
              <code className="text-xs font-mono text-cyan-300">
                {origin}/v1
              </code>
              <CopyButton
                text={`${origin}/v1`}
                label="复制网关"
                toastMessage="已复制 OpenAI 兼容网关地址"
                size="xs"
              />
            </div>

            <button
              type="button"
              onClick={fetchOverview}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 px-3 py-2 text-xs text-slate-300 transition-colors"
              title="刷新全局状态"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingOverview ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">同步状态</span>
            </button>
          </div>
        </header>

        {/* Active Tab Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewTab
              data={overviewData}
              loading={loadingOverview}
              onRefresh={fetchOverview}
              onNavigateTab={handleNavigateTab}
              onDataChanged={fetchOverview}
            />
          )}

          {activeTab === 'accounts' && (
            <AccountsTab
              initialOpenModal={openAddAccountModal}
              onClearOpenModal={() => setOpenAddAccountModal(false)}
              onNavigateTab={handleNavigateTab}
              onDataChanged={fetchOverview}
            />
          )}

          {activeTab === 'keys' && (
            <KeysTab
              onNavigateTab={handleNavigateTab}
              onDataChanged={fetchOverview}
            />
          )}

          {activeTab === 'playground' && (
            <PlaygroundTab
              initialModel={playgroundModel}
              initialApiKey={playgroundApiKey}
              onClearInitialParams={() => {
                setPlaygroundModel(undefined);
                setPlaygroundApiKey(undefined);
              }}
              onDataChanged={fetchOverview}
            />
          )}

          {activeTab === 'models' && (
            <ModelsTab onNavigateTab={handleNavigateTab} />
          )}

          {activeTab === 'logs' && <LogsTab />}

          {activeTab === 'extensions' && (
            <ExtensionsTab onDataChanged={fetchOverview} />
          )}

          {activeTab === 'guide' && (
            <GuideTab onNavigateTab={handleNavigateTab} />
          )}
        </main>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 flex items-center justify-center text-xs font-mono text-slate-400">
          正在初始化 GetKey 管理控制台...
        </div>
      }
    >
      <DashboardShell />
    </Suspense>
  );
}
