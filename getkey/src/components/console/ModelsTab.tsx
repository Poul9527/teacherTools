'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  Cpu,
  Play,
  RefreshCw,
  ArrowRight,
  Layers,
  Sparkles,
} from 'lucide-react';
import type { ProviderId } from '@/types';
import { CopyButton, ProviderBadge, useToast } from './ui';
import type { ConsoleTabId, NavigateTabOptions } from './console-types';

interface AvailableModelItem {
  id: string;
  provider: ProviderId;
  owned_by: string;
  activeAccounts: number;
}

const PROVIDER_FILTERS = [
  { id: 'all', label: '全部模型' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'workbuddy', label: 'WorkBuddy' },
  { id: 'chatgpt', label: 'ChatGPT / Codex' },
  { id: 'claude', label: 'Claude' },
  { id: 'custom', label: '自定义渠道' },
];

export default function ModelsTab({
  onNavigateTab,
}: {
  onNavigateTab: (tab: ConsoleTabId, opts?: NavigateTabOptions) => void;
}) {
  const { toast } = useToast();

  const [models, setModels] = useState<AvailableModelItem[]>([]);
  const [globalAliases, setGlobalAliases] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('all');

  const loadModels = useCallback(async () => {
    setLoading(true);
    try {
      const [keysRes, extRes] = await Promise.all([
        fetch('/api/admin/keys', { cache: 'no-store' }),
        fetch('/api/admin/extensions', { cache: 'no-store' }),
      ]);
      if (keysRes.ok) {
        const json = await keysRes.json();
        setModels(
          Array.isArray(json.availableModels) ? json.availableModels : []
        );
      }
      if (extRes.ok) {
        const extJson = await extRes.json();
        setGlobalAliases(extJson?.settings?.globalModelMappings || {});
      }
    } catch {
      toast('获取可用模型广场数据失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadModels();
  }, [loadModels]);

  const filteredModels = useMemo(() => {
    return models.filter((m) => {
      if (providerFilter !== 'all') {
        if (providerFilter === 'custom') {
          const builtIn = ['gemini', 'workbuddy', 'chatgpt', 'claude'].includes(
            m.provider
          );
          if (builtIn && m.provider !== 'custom') return false;
        } else if (m.provider !== providerFilter) {
          return false;
        }
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          m.id.toLowerCase().includes(q) ||
          String(m.provider).toLowerCase().includes(q) ||
          (m.owned_by || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [models, providerFilter, search]);

  const aliasEntries = Object.entries(globalAliases);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="glass-card rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {PROVIDER_FILTERS.map((f) => {
            const active = providerFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setProviderFilter(f.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium transition-all ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                    : 'bg-slate-900/70 text-slate-400 border border-slate-800 hover:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索模型 ID 或渠道..."
              className="w-full rounded-xl border border-slate-800 bg-slate-950/90 pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={loadModels}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs text-slate-300"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>
      </div>

      {/* Global Model Aliases Banner if configured */}
      {aliasEntries.length > 0 && (
        <div className="rounded-2xl border border-indigo-500/30 bg-indigo-950/20 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-indigo-200 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              全局模型别名路由规则 (对所有 API Key 生效)
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab('extensions')}
              className="text-xs text-cyan-300 hover:text-cyan-200"
            >
              编辑路由表 →
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {aliasEntries.map(([from, to]) => (
              <div
                key={from}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-slate-950/80 px-2.5 py-1 text-xs font-mono text-slate-200"
              >
                <span>{from}</span>
                <ArrowRight className="w-3 h-3 text-cyan-400" />
                <span className="text-cyan-300">{to}</span>
                <CopyButton text={from} size="xs" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Models Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {filteredModels.map((item) => {
          const online = item.activeAccounts > 0;
          return (
            <div
              key={`${item.provider}-${item.id}`}
              className="glass-card glass-card-hover rounded-2xl p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <ProviderBadge provider={item.provider} />
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                      online
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-slate-700 bg-slate-800/70 text-slate-400'
                    }`}
                  >
                    <Layers className="w-3 h-3" />
                    {online ? `${item.activeAccounts} 活跃通道` : '待绑定订阅'}
                  </span>
                </div>

                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Cpu className="w-4 h-4 text-cyan-400 shrink-0" />
                      <h4 className="text-sm font-bold font-mono text-white truncate">
                        {item.id}
                      </h4>
                    </div>
                    <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                      owned_by: {item.owned_by}
                    </p>
                  </div>
                  <CopyButton
                    text={item.id}
                    label="复制"
                    toastMessage={`已复制模型 ID: ${item.id}`}
                    size="xs"
                  />
                </div>

                <div className="flex flex-wrap gap-1 pt-1">
                  {['OpenAI /v1', 'Anthropic /v1/messages', 'Codex /v1/responses', 'Gemini /v1beta'].map(
                    (proto) => (
                      <span
                        key={proto}
                        className="rounded bg-slate-900/90 border border-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-400"
                      >
                        {proto}
                      </span>
                    )
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between">
                <span className="text-[11px] text-slate-400">
                  GET /v1/models 标准暴露
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onNavigateTab('playground', { model: item.id })
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-cyan-200 transition-colors"
                >
                  <Play className="w-3.5 h-3.5 text-emerald-400" />
                  在测试台调用
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {!loading && filteredModels.length === 0 && (
        <div className="glass-card rounded-2xl p-10 text-center text-xs text-slate-400">
          未找到匹配的模型。您可以在「订阅账号池」为账号补充模型标签，或在「扩展与设置」注册新的自定义渠道。
        </div>
      )}
    </div>
  );
}
