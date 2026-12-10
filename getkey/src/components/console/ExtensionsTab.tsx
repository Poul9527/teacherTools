'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Sliders,
  Puzzle,
  Boxes,
  Download,
  Upload,
  Plus,
  Trash2,
  Save,
  ArrowRight,
  RefreshCw,
  Server,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  BalanceStrategy,
  CustomProviderSpec,
  PluginConfig,
  StorageInfo,
  SystemSettings,
} from '@/types';
import { CopyButton, Modal, useToast } from './ui';

const STRATEGY_CARDS: Array<{
  id: BalanceStrategy;
  title: string;
  desc: string;
}> = [
  {
    id: 'weighted_rr',
    title: '加权轮询 (Weighted RR)',
    desc: '按各订阅账号设置的权重比例均匀分发请求，适合多号高并发分摊配额。',
  },
  {
    id: 'least_used',
    title: '最少负载优先 (Least Used)',
    desc: '优先调度累计调用量或近期消耗最低的订阅账号，最大化延长单号寿命。',
  },
  {
    id: 'priority',
    title: '主备优先级调度 (Priority)',
    desc: '严格优先使用 Priority 数字最小的主力订阅，主力冷却时平滑降级至备选池。',
  },
  {
    id: 'failover',
    title: '顺序故障转移 (Failover)',
    desc: '固定按顺序路由至首个健康通道，遇到 429 或上游异常立即自动切换下一节点。',
  },
];

const CATEGORY_LABELS: Record<
  PluginConfig['category'],
  { label: string; cls: string }
> = {
  routing: {
    label: '指纹与路由',
    cls: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  },
  transform: {
    label: '请求改写',
    cls: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300',
  },
  security: {
    label: '安全护栏',
    cls: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  },
  observability: {
    label: '监控告警',
    cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
};

function randomHexSecret(len = 32): string {
  const chars = 'abcdef0123456789';
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export default function ExtensionsTab({
  onDataChanged,
}: {
  onDataChanged: () => void;
}) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [plugins, setPlugins] = useState<PluginConfig[]>([]);
  const [customProviders, setCustomProviders] = useState<CustomProviderSpec[]>(
    []
  );
  const [storage, setStorage] = useState<StorageInfo | null>(null);

  // Settings form
  const [settings, setSettings] = useState<SystemSettings>({
    siteName: 'GetKey AI Gateway',
    siteSubtitle: 'Multi-Subscription AI Relay Hub',
    balanceStrategy: 'weighted_rr',
    autoRefreshTokens: true,
    retryCount: 2,
    cooldownSeconds: 60,
    globalModelMappings: {},
    allowPublicModelsList: true,
  });
  const [globalAliases, setGlobalAliases] = useState<
    Array<{ from: string; to: string }>
  >([]);
  const [savingSettings, setSavingSettings] = useState(false);

  // Plugin config modal
  const [editingPlugin, setEditingPlugin] = useState<PluginConfig | null>(null);
  const [pluginConfigJson, setPluginConfigJson] = useState('');
  const [savingPlugin, setSavingPlugin] = useState(false);

  // Custom Provider modal
  const [cpModalOpen, setCpModalOpen] = useState(false);
  const [cpName, setCpName] = useState('');
  const [cpDesc, setCpDesc] = useState('');
  const [cpBaseUrl, setCpBaseUrl] = useState('');
  const [cpAuthType, setCpAuthType] =
    useState<CustomProviderSpec['authType']>('bearer');
  const [cpAuthHeaderName, setCpAuthHeaderName] = useState('');
  const [cpChatPath, setCpChatPath] = useState('/v1/chat/completions');
  const [cpTemplate, setCpTemplate] =
    useState<NonNullable<CustomProviderSpec['requestTemplate']>>('openai');
  const [cpModelsText, setCpModelsText] = useState('');
  const [cpHeadersText, setCpHeadersText] = useState('');
  const [savingCp, setSavingCp] = useState(false);

  // Backup & Vercel Env Generator
  const [importJsonText, setImportJsonText] = useState('');
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [envAdminPwd, setEnvAdminPwd] = useState('your-strong-admin-password');
  const [envEncSecret, setEnvEncSecret] = useState(() => randomHexSecret(32));
  const [envUseKv, setEnvUseKv] = useState(true);

  const loadExtensions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/extensions', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      if (Array.isArray(json.plugins)) setPlugins(json.plugins);
      if (Array.isArray(json.customProviders)) {
        setCustomProviders(json.customProviders);
      }
      if (json.storage) setStorage(json.storage);
      if (json.settings) {
        setSettings(json.settings);
        setGlobalAliases(
          Object.entries(json.settings.globalModelMappings || {}).map(
            ([from, to]) => ({ from, to: String(to) })
          )
        );
      }
    } catch {
      toast('加载扩展与系统配置失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadExtensions();
  }, [loadExtensions]);

  /* ==================== Settings ==================== */

  const handleSaveSettings = async () => {
    const mappings: Record<string, string> = {};
    for (const row of globalAliases) {
      const from = row.from.trim();
      const to = row.to.trim();
      if (from && to) mappings[from] = to;
    }

    setSavingSettings(true);
    try {
      const res = await fetch('/api/admin/extensions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'settings',
          payload: {
            ...settings,
            globalModelMappings: mappings,
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok !== false) {
        toast('全局负载均衡、故障转移与路由配置已保存！', 'success');
        onDataChanged();
      } else {
        toast(json?.error || '保存系统设置失败', 'error');
      }
    } catch {
      toast('请求保存设置异常', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  /* ==================== Plugins ==================== */

  const handleTogglePlugin = async (plugin: PluginConfig) => {
    const updated: PluginConfig = { ...plugin, enabled: !plugin.enabled };
    try {
      const res = await fetch('/api/admin/extensions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'plugin',
          payload: updated,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok !== false) {
        setPlugins(
          Array.isArray(json.plugins)
            ? json.plugins
            : plugins.map((p) => (p.id === plugin.id ? updated : p))
        );
        toast(
          `${plugin.name}: ${updated.enabled ? '已启用' : '已停用'}`,
          'success'
        );
      }
    } catch {
      toast('切换插件状态失败', 'error');
    }
  };

  const openPluginEditor = (plugin: PluginConfig) => {
    setEditingPlugin(plugin);
    setPluginConfigJson(JSON.stringify(plugin.config || {}, null, 2));
  };

  const updatePluginConfigField = (key: string, value: unknown) => {
    try {
      const current = pluginConfigJson.trim()
        ? JSON.parse(pluginConfigJson)
        : {};
      const next = { ...current, [key]: value };
      setPluginConfigJson(JSON.stringify(next, null, 2));
    } catch {
      // ignore if invalid raw json while typing
    }
  };

  const handleSavePluginConfig = async () => {
    if (!editingPlugin) return;
    let parsedConfig: Record<string, unknown> = {};
    try {
      parsedConfig = pluginConfigJson.trim()
        ? JSON.parse(pluginConfigJson)
        : {};
    } catch {
      toast('插件配置 JSON 语法有误，请检查括号与引号', 'error');
      return;
    }

    setSavingPlugin(true);
    try {
      const res = await fetch('/api/admin/extensions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'plugin',
          payload: {
            ...editingPlugin,
            config: parsedConfig,
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok !== false) {
        if (Array.isArray(json.plugins)) setPlugins(json.plugins);
        setEditingPlugin(null);
        toast('插件参数配置已保存生效', 'success');
      } else {
        toast(json?.error || '保存插件配置失败', 'error');
      }
    } catch {
      toast('保存插件异常', 'error');
    } finally {
      setSavingPlugin(false);
    }
  };

  /* ==================== Custom Subscription Providers ==================== */

  const handleOpenAddCustomProvider = () => {
    setCpName('');
    setCpDesc('');
    setCpBaseUrl('');
    setCpAuthType('bearer');
    setCpAuthHeaderName('');
    setCpChatPath('/v1/chat/completions');
    setCpTemplate('openai');
    setCpModelsText('');
    setCpHeadersText('');
    setCpModalOpen(true);
  };

  const handleSaveCustomProvider = async () => {
    if (!cpName.trim() || !cpBaseUrl.trim()) {
      toast('请填写自定义渠道名称与上游 Base URL', 'error');
      return;
    }
    let defaultHeaders: Record<string, string> | undefined;
    if (cpHeadersText.trim()) {
      try {
        defaultHeaders = JSON.parse(cpHeadersText.trim());
      } catch {
        toast('默认请求头 JSON 格式有误', 'error');
        return;
      }
    }

    setSavingCp(true);
    try {
      const res = await fetch('/api/admin/extensions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'custom_provider',
          payload: {
            name: cpName.trim(),
            description: cpDesc.trim(),
            baseUrl: cpBaseUrl.trim(),
            authType: cpAuthType,
            authHeaderName:
              cpAuthType === 'header' ? cpAuthHeaderName.trim() : undefined,
            chatPath: cpChatPath.trim() || '/v1/chat/completions',
            requestTemplate: cpTemplate,
            models: cpModelsText
              .split(/[\n,]+/)
              .map((m) => m.trim())
              .filter(Boolean),
            defaultHeaders,
            enabled: true,
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok !== false) {
        if (Array.isArray(json.customProviders)) {
          setCustomProviders(json.customProviders);
        } else {
          await loadExtensions();
        }
        setCpModalOpen(false);
        toast('已注册新自定义 AI 订阅渠道！现在可在订阅账号池直接绑定账号', 'success');
        onDataChanged();
      } else {
        toast(json?.error || '创建自定义渠道失败', 'error');
      }
    } catch {
      toast('创建自定义渠道请求异常', 'error');
    } finally {
      setSavingCp(false);
    }
  };

  const handleDeleteCustomProvider = async (id: string, name: string) => {
    try {
      const res = await fetch('/api/admin/extensions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'delete_custom_provider',
          payload: { id },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok !== false) {
        setCustomProviders(
          Array.isArray(json.customProviders)
            ? json.customProviders
            : customProviders.filter((c) => c.id !== id)
        );
        toast(`已删除自定义订阅渠道 ${name}`, 'info');
        onDataChanged();
      }
    } catch {
      toast('删除自定义渠道失败', 'error');
    }
  };

  /* ==================== Backup Export / Import ==================== */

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
        toast('导出备份失败', 'error');
        return;
      }
      const snapshot = json.snapshot ?? json;
      const content = JSON.stringify(snapshot, null, 2);
      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `getkey-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast('已下载完整 JSON 备份快照', 'success');
    } catch {
      toast('导出快照异常', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleImportSnapshotObj = async (rawText: string) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      toast('导入内容不是合法的 JSON 格式', 'error');
      return;
    }

    setImporting(true);
    try {
      const res = await fetch('/api/admin/extensions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'import_backup',
          payload: parsed,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok !== false) {
        toast('全量数据快照恢复成功！', 'success');
        setImportJsonText('');
        await loadExtensions();
        onDataChanged();
      } else {
        toast(json?.error || '导入快照失败', 'error');
      }
    } catch {
      toast('导入请求失败', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setImportJsonText(text);
    await handleImportSnapshotObj(text);
    e.target.value = '';
  };

  const vercelEnvTemplate = `# GetKey · Vercel 生产环境推荐配置 (.env)
ADMIN_PASSWORD="${envAdminPwd}"
ENCRYPTION_SECRET="${envEncSecret}"
${
  envUseKv
    ? `
# Vercel KV / Upstash Redis 持久化存储 (推荐绑定以支持跨 Serverless 实例共享号池与限流)
KV_REST_API_URL="https://your-upstash-instance.upstash.io"
KV_REST_API_TOKEN="AXxxxxYourUpstashRestToken"`
    : `# 未配置 KV 时自动回退至 Serverless /tmp JSON + 内存热缓存模式`
}`;

  let parsedEditingCfg: Record<string, unknown> = {};
  try {
    parsedEditingCfg = pluginConfigJson.trim()
      ? JSON.parse(pluginConfigJson)
      : {};
  } catch {
    parsedEditingCfg = {};
  }

  return (
    <div className="space-y-6">
      {/* 1. Load Balancing, Failover & Global Model Routing */}
      <section className="glass-card rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-4 h-4 text-cyan-400" />
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                负载均衡、高可用故障转移与全局路由策略
              </h3>
              <p className="text-xs text-slate-400">
                控制多订阅号池之间的调度算法、429 自动退避冷却、OAuth 自动续期与全局模型别名
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSaveSettings}
            disabled={savingSettings}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-cyan-500/20"
          >
            <Save className="w-3.5 h-3.5" />
            {savingSettings ? '正在保存...' : '保存全局路由设置'}
          </button>
        </div>

        {/* Strategy Selector Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {STRATEGY_CARDS.map((card) => {
            const active = settings.balanceStrategy === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() =>
                  setSettings((s) => ({ ...s, balanceStrategy: card.id }))
                }
                className={`rounded-xl border p-3.5 text-left transition-all flex flex-col justify-between gap-2 ${
                  active
                    ? 'border-cyan-500 bg-cyan-500/15 text-white shadow'
                    : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-100">
                    {card.title}
                  </span>
                  <span className="text-[10px] font-mono text-cyan-300">
                    {card.id}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {card.desc}
                </p>
              </button>
            );
          })}
        </div>

        {/* Numeric & Toggle Params */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-1">
            <label className="text-xs text-slate-400">
              上游失败自动重试切号次数 (Retry)
            </label>
            <input
              type="number"
              min={0}
              max={10}
              value={settings.retryCount}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  retryCount: Number(e.target.value) || 0,
                }))
              }
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs text-slate-400">
              429 / 5xx 限流节点自动冷却秒数
            </label>
            <input
              type="number"
              min={0}
              max={86400}
              value={settings.cooldownSeconds}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  cooldownSeconds: Number(e.target.value) || 0,
                }))
              }
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <label className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 flex items-center justify-between cursor-pointer">
            <div>
              <div className="text-xs font-medium text-slate-200">
                自动续期 OAuth 凭证
              </div>
              <div className="text-[11px] text-slate-500">
                Token 临期自动调用 refresh_token
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoRefreshTokens}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  autoRefreshTokens: e.target.checked,
                }))
              }
              className="w-4 h-4 accent-cyan-500"
            />
          </label>

          <label className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 flex items-center justify-between cursor-pointer">
            <div>
              <div className="text-xs font-medium text-slate-200">
                公开 /v1/models 模型列表
              </div>
              <div className="text-[11px] text-slate-500">
                允许客户端免鉴权拉取可用模型清单
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.allowPublicModelsList}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  allowPublicModelsList: e.target.checked,
                }))
              }
              className="w-4 h-4 accent-cyan-500"
            />
          </label>
        </div>

        {/* Global Model Alias Editor */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-slate-200">
                全局模型别名映射表 (Global Model Aliases)
              </h4>
              <p className="text-[11px] text-slate-400">
                当 API Key 未定义同名专属映射时生效，统一将外部模型名重写至指定订阅模型
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setGlobalAliases((prev) => [...prev, { from: '', to: '' }])
              }
              className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1 text-xs text-cyan-300"
            >
              + 添加全局别名
            </button>
          </div>

          {globalAliases.length === 0 ? (
            <p className="text-xs text-slate-500">
              暂未配置全局模型别名（可在上方点击「+ 添加全局别名」，例如将 claude-3-5-sonnet-latest 映射至 workbuddy-claude-3.7-sonnet）
            </p>
          ) : (
            <div className="space-y-2">
              {globalAliases.map((row, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={row.from}
                    onChange={(e) =>
                      setGlobalAliases((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, from: e.target.value } : r
                        )
                      )
                    }
                    placeholder="请求模型别名 (如 gpt-4o-mini)"
                    className="flex-1 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
                  />
                  <ArrowRight className="w-4 h-4 text-cyan-400 shrink-0" />
                  <input
                    type="text"
                    value={row.to}
                    onChange={(e) =>
                      setGlobalAliases((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, to: e.target.value } : r
                        )
                      )
                    }
                    placeholder="实际目标模型 (如 gemini-2.5-flash)"
                    className="flex-1 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-mono text-cyan-300 focus:border-cyan-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setGlobalAliases((prev) =>
                        prev.filter((_, i) => i !== idx)
                      )
                    }
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 2. Middleware Plugin Center */}
      <section className="glass-card rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Puzzle className="w-4 h-4 text-indigo-400" />
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                可插拔中间件插件中心 (Middleware Plugins)
              </h3>
              <p className="text-xs text-slate-400">
                在请求转发前后自动执行系统提示词注入、IDE 客户端指纹伪装、敏感词护栏拦截或异常 Webhook 推送
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadExtensions}
            className="text-xs text-slate-400 hover:text-slate-200 inline-flex items-center gap-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {plugins.map((plugin) => {
            const cat =
              CATEGORY_LABELS[plugin.category] || CATEGORY_LABELS.transform;
            return (
              <div
                key={plugin.id}
                className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 flex flex-col justify-between space-y-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${cat.cls}`}
                    >
                      {cat.label}
                    </span>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <span className="text-xs text-slate-300">
                        {plugin.enabled ? '已启用' : '已关闭'}
                      </span>
                      <input
                        type="checkbox"
                        checked={plugin.enabled}
                        onChange={() => handleTogglePlugin(plugin)}
                        className="w-4 h-4 accent-emerald-500"
                      />
                    </label>
                  </div>
                  <h4 className="text-sm font-bold text-white">{plugin.name}</h4>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {plugin.description}
                  </p>
                </div>

                <div className="pt-2.5 border-t border-slate-800/80 flex items-center justify-between">
                  <code className="text-[11px] font-mono text-slate-500 truncate max-w-[200px]">
                    id: {plugin.id}
                  </code>
                  <button
                    type="button"
                    onClick={() => openPluginEditor(plugin)}
                    className="rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1 text-xs font-medium text-cyan-300"
                  >
                    编辑插件参数
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Zero-Code Custom Subscription Provider Extender */}
      <section className="glass-card rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Boxes className="w-4 h-4 text-emerald-400" />
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                自定义 AI 订阅渠道扩展器 (Zero-Code Provider Spec)
              </h3>
              <p className="text-xs text-slate-400">
                无需修改任何后端代码，填写任意新 AI 订阅平台的 BaseURL、Bearer/Cookie/Header 鉴权方式与模型清单即可无缝接入号池！
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenAddCustomProvider}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 px-4 py-2 text-xs font-semibold text-emerald-200 transition-colors"
          >
            <Plus className="w-4 h-4" />
            新增自定义订阅平台
          </button>
        </div>

        {customProviders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/50 py-7 px-4 text-center text-xs text-slate-400">
            当前已内置 Gemini、WorkBuddy、ChatGPT/Codex、Claude 四大主力订阅适配器。如需接入 DeepSeek、Kimi、Perplexity、Cursor 反代或内部私有订阅平台，点击右上角即可动态注册！
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {customProviders.map((cp) => (
              <div
                key={cp.id}
                className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 flex flex-col justify-between space-y-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-white">{cp.name}</span>
                    <span className="rounded-full border border-fuchsia-500/30 bg-fuchsia-500/10 px-2 py-0.5 text-[11px] font-mono text-fuchsia-300">
                      {cp.authType.toUpperCase()} · {cp.requestTemplate || 'openai'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">{cp.description}</p>
                  <div className="text-[11px] font-mono text-cyan-300 break-all">
                    {cp.baseUrl}
                    {cp.chatPath}
                  </div>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {cp.models.map((m) => (
                      <span
                        key={m}
                        className="rounded bg-slate-900 border border-slate-800 px-2 py-0.5 text-[11px] font-mono text-slate-300"
                      >
                        {m}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="pt-2.5 border-t border-slate-800/80 flex items-center justify-between">
                  <span className="text-[11px] font-mono text-slate-500">
                    ID: {cp.id}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomProvider(cp.id, cp.name)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1 text-xs text-rose-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    删除渠道
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Data Backup & Vercel Deployment Env Generator */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Backup Export & Import */}
        <div className="glass-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <Download className="w-4 h-4 text-cyan-400" />
              全量数据快照备份与迁移
            </h3>
            {storage && (
              <span className="text-[11px] font-mono text-slate-400">
                引擎: {storage.driver}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            一键导出所有已绑定订阅账号、API Key 令牌、自定义渠道、插件配置与系统路由策略，便于跨环境迁移或注入{' '}
            <code className="text-cyan-300">INITIAL_STORE_JSON</code>。
          </p>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleExportBackup}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 px-4 py-2 text-xs font-semibold text-cyan-200"
            >
              <Download className="w-3.5 h-3.5" />
              {exporting ? '正在打包...' : '导出 JSON 备份文件'}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200"
            >
              <Upload className="w-3.5 h-3.5 text-emerald-400" />
              上传 JSON 文件恢复
            </button>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <label className="text-[11px] text-slate-400">
              或直接粘贴备份快照 JSON 进行恢复:
            </label>
            <textarea
              rows={3}
              value={importJsonText}
              onChange={(e) => setImportJsonText(e.target.value)}
              placeholder='{"version":1,"settings":{...},"accounts":[...],"apiKeys":[...]}'
              className="w-full rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
            />
            {importJsonText.trim() && (
              <button
                type="button"
                onClick={() => handleImportSnapshotObj(importJsonText.trim())}
                disabled={importing}
                className="rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 px-4 py-1.5 text-xs font-semibold text-emerald-200"
              >
                {importing ? '正在恢复数据...' : '确认导入并覆盖当前配置'}
              </button>
            )}
          </div>
        </div>

        {/* Vercel Env Template Generator */}
        <div className="glass-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <Server className="w-4 h-4 text-emerald-400" />
              Vercel 部署环境变量模板生成器
            </h3>
            <CopyButton
              text={vercelEnvTemplate}
              label="一键复制 .env"
              toastMessage="已复制 Vercel 环境变量配置模板"
              size="xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">
                管理员密码 (ADMIN_PASSWORD)
              </label>
              <input
                type="text"
                value={envAdminPwd}
                onChange={(e) => setEnvAdminPwd(e.target.value)}
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] text-slate-400">
                  加密密钥 (ENCRYPTION_SECRET)
                </label>
                <button
                  type="button"
                  onClick={() => setEnvEncSecret(randomHexSecret(32))}
                  className="text-[11px] text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-0.5"
                >
                  <Sparkles className="w-3 h-3" />
                  重新随机
                </button>
              </div>
              <input
                type="text"
                value={envEncSecret}
                onChange={(e) => setEnvEncSecret(e.target.value)}
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={envUseKv}
              onChange={(e) => setEnvUseKv(e.target.checked)}
              className="accent-cyan-500"
            />
            <span>包含 Vercel KV / Upstash Redis 持久化环境变量</span>
          </label>

          <pre className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs font-mono text-emerald-300 overflow-x-auto leading-relaxed">
            <code>{vercelEnvTemplate}</code>
          </pre>
        </div>
      </section>

      {/* ==================== Plugin Config Editor Modal ==================== */}
      <Modal
        open={Boolean(editingPlugin)}
        onClose={() => setEditingPlugin(null)}
        title={`配置插件参数 · ${editingPlugin?.name || ''}`}
        subtitle={editingPlugin?.description}
        maxWidth="max-w-xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingPlugin(null)}
              className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs text-slate-300"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSavePluginConfig}
              disabled={savingPlugin}
              className="rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-5 py-2 text-xs font-semibold text-white"
            >
              {savingPlugin ? '保存中...' : '保存插件配置'}
            </button>
          </>
        }
      >
        {/* Friendly Quick Fields based on plugin category */}
        {editingPlugin?.category === 'transform' && (
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-300">
              全局注入 System Prompt 文本
            </label>
            <textarea
              rows={2}
              value={String(
                parsedEditingCfg.systemPrompt ?? parsedEditingCfg.prompt ?? ''
              )}
              onChange={(e) =>
                updatePluginConfigField('systemPrompt', e.target.value)
              }
              placeholder="例如: 请始终使用中文回答，代码遵循 TypeScript 严格规范"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        )}

        {editingPlugin?.category === 'observability' && (
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-300">
              异常告警 Webhook URL (支持飞书 / 钉钉 / 企业微信 / Slack)
            </label>
            <input
              type="text"
              value={String(parsedEditingCfg.webhookUrl ?? '')}
              onChange={(e) =>
                updatePluginConfigField('webhookUrl', e.target.value)
              }
              placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        )}

        {editingPlugin?.category === 'routing' && (
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-300">
              自定义伪装 User-Agent (可选)
            </label>
            <input
              type="text"
              value={String(parsedEditingCfg.userAgent ?? '')}
              onChange={(e) =>
                updatePluginConfigField('userAgent', e.target.value)
              }
              placeholder="WorkBuddy-IDE/2.4.0"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-300">
            完整插件配置 JSON
          </label>
          <textarea
            rows={7}
            value={pluginConfigJson}
            onChange={(e) => setPluginConfigJson(e.target.value)}
            className="w-full rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs font-mono text-cyan-200 focus:border-cyan-500 focus:outline-none"
          />
        </div>
      </Modal>

      {/* ==================== Add Custom Subscription Provider Modal ==================== */}
      <Modal
        open={cpModalOpen}
        onClose={() => setCpModalOpen(false)}
        title="注册新自定义 AI 订阅平台"
        subtitle="注册后将自动生成动态适配器，可在「订阅账号池」中直接绑定该平台的账号与令牌"
        maxWidth="max-w-2xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCpModalOpen(false)}
              className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs text-slate-300"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSaveCustomProvider}
              disabled={savingCp}
              className="rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-5 py-2 text-xs font-semibold text-white"
            >
              {savingCp ? '注册中...' : '确认注册自定义渠道'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">
              订阅平台名称 *
            </label>
            <input
              type="text"
              value={cpName}
              onChange={(e) => setCpName(e.target.value)}
              placeholder="例如: DeepSeek / Kimi / Perplexity Pro"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">
              渠道简介说明
            </label>
            <input
              type="text"
              value={cpDesc}
              onChange={(e) => setCpDesc(e.target.value)}
              placeholder="团队共享会员反代通道"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label className="text-xs font-medium text-slate-300">
              上游接口 Base URL * (支持填 mock://custom-demo 测试沙箱)
            </label>
            <input
              type="text"
              value={cpBaseUrl}
              onChange={(e) => setCpBaseUrl(e.target.value)}
              placeholder="例如: https://api.deepseek.com 或 mock://my-provider"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-cyan-300 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">
              上游鉴权注入方式
            </label>
            <select
              value={cpAuthType}
              onChange={(e) =>
                setCpAuthType(e.target.value as CustomProviderSpec['authType'])
              }
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              <option value="bearer">Authorization: Bearer &lt;Token&gt;</option>
              <option value="cookie">Cookie: &lt;SessionCookie&gt;</option>
              <option value="header">自定义 Header 头名称</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">
              对话接口路径 (Chat Path)
            </label>
            <input
              type="text"
              value={cpChatPath}
              onChange={(e) => setCpChatPath(e.target.value)}
              placeholder="/v1/chat/completions"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          {cpAuthType === 'header' && (
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">
                自定义鉴权 Header 名称
              </label>
              <input
                type="text"
                value={cpAuthHeaderName}
                onChange={(e) => setCpAuthHeaderName(e.target.value)}
                placeholder="X-Subscription-Token"
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">
              上游请求报文模板
            </label>
            <select
              value={cpTemplate}
              onChange={(e) =>
                setCpTemplate(
                  e.target.value as NonNullable<
                    CustomProviderSpec['requestTemplate']
                  >
                )
              }
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              <option value="openai">OpenAI Chat 标准报文</option>
              <option value="anthropic">Anthropic Messages 报文</option>
              <option value="gemini">Google Gemini 报文</option>
            </select>
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label className="text-xs font-medium text-slate-300">
              支持的模型 ID 列表 (逗号或换行分隔)
            </label>
            <input
              type="text"
              value={cpModelsText}
              onChange={(e) => setCpModelsText(e.target.value)}
              placeholder="deepseek-chat, deepseek-reasoner"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label className="text-xs font-medium text-slate-300">
              默认附加请求头 JSON (可选)
            </label>
            <input
              type="text"
              value={cpHeadersText}
              onChange={(e) => setCpHeadersText(e.target.value)}
              placeholder='{"X-Platform": "web-pro"}'
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
