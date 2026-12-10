'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyRound,
  Plus,
  Eye,
  EyeOff,
  Terminal,
  Play,
  RotateCcw,
  Power,
  Edit3,
  Trash2,
  RefreshCw,
  ArrowRight,
  Sparkles,
  Code2,
  X,
  Shield,
  BookOpen,
} from 'lucide-react';
import type { ApiKeyRecord, ProviderId } from '@/types';
import {
  CopyButton,
  KeyStatusBadge,
  Modal,
  PROVIDER_INFO,
  ProviderBadge,
  formatDateTime,
  formatTokens,
  useOrigin,
  useToast,
} from './ui';
import type { ConsoleTabId, NavigateTabOptions } from './console-types';

interface AvailableModelItem {
  id: string;
  provider: ProviderId;
  owned_by: string;
  activeAccounts: number;
}

interface SimpleAccountItem {
  id: string;
  name: string;
  provider: ProviderId;
  status: string;
}

interface AliasPair {
  from: string;
  to: string;
}

type AgentSnippetTab = 'claude_code' | 'codex_cli' | 'ide_clients' | 'sdk_curl';

const PROVIDER_OPTIONS = Object.values(PROVIDER_INFO).map((p) => ({
  id: p.id,
  label: p.shortLabel,
  region: p.region,
}));

export default function KeysTab({
  onNavigateTab,
  onDataChanged,
}: {
  onNavigateTab: (tab: ConsoleTabId, opts?: NavigateTabOptions) => void;
  onDataChanged: () => void;
}) {
  const origin = useOrigin();
  const { toast } = useToast();

  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [availableModels, setAvailableModels] = useState<AvailableModelItem[]>([]);
  const [accounts, setAccounts] = useState<SimpleAccountItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  // Create / Edit Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<ApiKeyRecord | null>(null);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [expiryDays, setExpiryDays] = useState<string>('0');
  const [quotaLimit, setQuotaLimit] = useState<string>('');
  const [rpmLimit, setRpmLimit] = useState<string>('60');
  const [allowedProviders, setAllowedProviders] = useState<string[]>([]);
  const [allowedModels, setAllowedModels] = useState<string[]>([]);
  const [modelInput, setModelInput] = useState('');
  const [aliasPairs, setAliasPairs] = useState<AliasPair[]>([]);
  const [boundAccountId, setBoundAccountId] = useState<string>('');
  const [ipAllowlistText, setIpAllowlistText] = useState('');
  const [saving, setSaving] = useState(false);

  // Agent Integration Config Modal state
  const [agentModalKey, setAgentModalKey] = useState<ApiKeyRecord | null>(null);
  const [agentTab, setAgentTab] = useState<AgentSnippetTab>('claude_code');
  const [selectedSnippetModel, setSelectedSnippetModel] = useState<string>(
    'deepseek-v4.1-flash'
  );

  const loadKeysData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/keys', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        setKeys(Array.isArray(json.keys) ? json.keys : []);
        const models: AvailableModelItem[] = Array.isArray(json.availableModels)
          ? json.availableModels
          : [];
        setAvailableModels(models);
        if (models.length > 0) {
          setSelectedSnippetModel((prev) =>
            models.some((m) => m.id === prev) ? prev : models[0].id
          );
        }
        if (Array.isArray(json.accounts)) {
          setAccounts(json.accounts);
        }
      }
    } catch {
      toast('加载 API Key 列表失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadKeysData();
  }, [loadKeysData]);

  const openCreateModal = () => {
    setEditingKey(null);
    setName('');
    setNote('');
    setExpiryDays('0');
    setQuotaLimit('');
    setRpmLimit('60');
    setAllowedProviders([]);
    setAllowedModels([]);
    setModelInput('');
    setAliasPairs([]);
    setBoundAccountId('');
    setIpAllowlistText('');
    setModalOpen(true);
  };

  const openEditModal = (record: ApiKeyRecord) => {
    setEditingKey(record);
    setName(record.name);
    setNote(record.note || '');
    if (record.expiresAt && record.expiresAt > Date.now()) {
      const remainDays = Math.max(
        1,
        Math.round((record.expiresAt - Date.now()) / 86_400_000)
      );
      setExpiryDays(String(remainDays));
    } else {
      setExpiryDays('0');
    }
    setQuotaLimit(
      record.quotaLimitTokens ? String(record.quotaLimitTokens) : ''
    );
    setRpmLimit(record.rpmLimit ? String(record.rpmLimit) : '');
    setAllowedProviders([...(record.allowedProviders || [])]);
    setAllowedModels([...(record.allowedModels || [])]);
    setModelInput('');
    const pairs = Object.entries(record.modelMappings || {}).map(
      ([from, to]) => ({ from, to })
    );
    setAliasPairs(pairs);
    setBoundAccountId(record.boundAccountId || '');
    setIpAllowlistText((record.ipAllowlist || []).join(', '));
    setModalOpen(true);
  };

  const toggleAllowedProvider = (pid: string) => {
    setAllowedProviders((prev) =>
      prev.includes(pid) ? prev.filter((p) => p !== pid) : [...prev, pid]
    );
  };

  const addAllowedModel = (mid: string) => {
    const cleaned = mid.trim();
    if (!cleaned) return;
    setAllowedModels((prev) =>
      prev.includes(cleaned) ? prev : [...prev, cleaned]
    );
    setModelInput('');
  };

  const addAliasPreset = (from: string, to: string) => {
    setAliasPairs((prev) => {
      const filtered = prev.filter((p) => p.from !== from);
      return [...filtered, { from, to }];
    });
  };

  const handleSaveKey = async () => {
    const modelMappings: Record<string, string> = {};
    for (const pair of aliasPairs) {
      const from = pair.from.trim();
      const to = pair.to.trim();
      if (from && to) {
        modelMappings[from] = to;
      }
    }

    const daysNum = Number(expiryDays);
    const payload = {
      name: name.trim() || 'Agent 业务接入密钥',
      note: note.trim() || undefined,
      expiresInDays: Number.isFinite(daysNum) && daysNum > 0 ? daysNum : 0,
      quotaLimitTokens: quotaLimit.trim() ? Number(quotaLimit.trim()) : null,
      rpmLimit: rpmLimit.trim() ? Number(rpmLimit.trim()) : null,
      allowedProviders,
      allowedModels,
      modelMappings,
      boundAccountId: boundAccountId || null,
      ipAllowlist: ipAllowlistText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    };

    setSaving(true);
    try {
      const url = editingKey
        ? `/api/admin/keys/${editingKey.id}`
        : '/api/admin/keys';
      const method = editingKey ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        toast(json?.error || '保存 API Key 失败', 'error');
        return;
      }
      const created: ApiKeyRecord | undefined = json.key || json.apiKey;
      if (!editingKey && created?.id) {
        setRevealedIds((prev) => ({ ...prev, [created.id]: true }));
      }
      toast(
        editingKey ? 'API Key 策略已更新' : '新 API Key 已签发并生效！',
        'success'
      );
      setModalOpen(false);
      await loadKeysData();
      onDataChanged();
    } catch {
      toast('保存 API Key 请求异常', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetUsage = async (record: ApiKeyRecord) => {
    try {
      const res = await fetch(`/api/admin/keys/${record.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetUsage: true }),
      });
      if (res.ok) {
        toast(`已清零 ${record.name} 的累计 Token 用量`, 'success');
        await loadKeysData();
        onDataChanged();
      }
    } catch {
      toast('重置用量失败', 'error');
    }
  };

  const handleToggleKeyStatus = async (record: ApiKeyRecord) => {
    const nextStatus = record.status === 'disabled' ? 'active' : 'disabled';
    try {
      const res = await fetch(`/api/admin/keys/${record.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        toast(
          nextStatus === 'active'
            ? `已启用密钥 ${record.name}`
            : `已禁用密钥 ${record.name}`,
          'info'
        );
        await loadKeysData();
        onDataChanged();
      }
    } catch {
      toast('切换密钥状态失败', 'error');
    }
  };

  const handleDeleteKey = async (record: ApiKeyRecord) => {
    try {
      const res = await fetch(`/api/admin/keys/${record.id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        toast(`已吊销并删除密钥 ${record.name}`, 'info');
        await loadKeysData();
        onDataChanged();
      }
    } catch {
      toast('删除密钥失败', 'error');
    }
  };

  /* ==================== Agent Snippets Builder ==================== */

  const snippetModelOptions = useMemo(() => {
    const aliasKeys = agentModalKey
      ? Object.keys(agentModalKey.modelMappings || {})
      : [];
    const ids = Array.from(
      new Set([
        ...aliasKeys,
        ...availableModels.map((m) => m.id),
        'hunyuan-turbos-latest',
        'deepseek-v3.1',
        'kimi-k2.5',
        'glm-5',
        'gemini-2.5-pro',
        'gpt-4o',
      ])
    );
    return ids;
  }, [agentModalKey, availableModels]);

  const activeSecret = agentModalKey?.key || 'sk-gk-your-api-key';

  const claudeCodeEnvSnippet = `# Bash / Zsh (macOS & Linux)
export ANTHROPIC_BASE_URL="${origin}"
export ANTHROPIC_API_KEY="${activeSecret}"
export ANTHROPIC_MODEL="${selectedSnippetModel}"
claude

# Windows PowerShell
$env:ANTHROPIC_BASE_URL="${origin}"
$env:ANTHROPIC_API_KEY="${activeSecret}"
$env:ANTHROPIC_MODEL="${selectedSnippetModel}"
claude`;

  const claudeSettingsJsonSnippet = `{
  "env": {
    "ANTHROPIC_BASE_URL": "${origin}",
    "ANTHROPIC_API_KEY": "${activeSecret}",
    "ANTHROPIC_DEFAULT_SONNET_MODEL": "${selectedSnippetModel}"
  }
}`;

  const codexSnippet = `# 1) 环境变量快速启动 OpenAI Codex CLI
export OPENAI_BASE_URL="${origin}/v1"
export OPENAI_API_KEY="${activeSecret}"
codex --model "${selectedSnippetModel}"

# 2) 或直接调用 /v1/responses 协议端点
curl ${origin}/v1/responses \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${activeSecret}" \\
  -d '{
    "model": "${selectedSnippetModel}",
    "stream": true,
    "input": "分析当前项目性能瓶颈并给出优化补丁"
  }'`;

  const sdkAndCurlSnippet = `# 1) 标准 OpenAI Chat Completions cURL
curl ${origin}/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${activeSecret}" \\
  -d '{
    "model": "${selectedSnippetModel}",
    "stream": true,
    "messages": [{"role": "user", "content": "你好，请汇报你当前连接的上游模型"}]
  }'

# 2) Python OpenAI SDK
from openai import OpenAI

client = OpenAI(
    base_url="${origin}/v1",
    api_key="${activeSecret}",
)
resp = client.chat.completions.create(
    model="${selectedSnippetModel}",
    messages=[{"role": "user", "content": "Hello from GetKey Gateway!"}],
)
print(resp.choices[0].message.content)

# 3) TypeScript / Node.js OpenAI SDK
import OpenAI from 'openai';

const openai = new OpenAI({
  baseURL: '${origin}/v1',
  apiKey: '${activeSecret}',
});`;

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="glass-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">
            统一分发 API Key 令牌治理 ({keys.length})
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            签发标准 <code className="text-cyan-300">sk-gk-...</code> 密钥，支持配额上限、RPM 限流、专属账号绑定、模型别名透明路由与 Agent 一键配置导出
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigateTab('guide')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 px-3 py-2 text-xs font-medium text-cyan-200 transition-colors"
          >
            <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
            查看完整 Agent 接入教程
          </button>
          <button
            type="button"
            onClick={loadKeysData}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 px-3 py-2 text-xs text-slate-300"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-cyan-500/20"
          >
            <Plus className="w-4 h-4" />
            签发新 API Key
          </button>
        </div>
      </div>

      {/* Empty State */}
      {!loading && keys.length === 0 ? (
        <div className="glass-card rounded-2xl p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center mx-auto">
            <KeyRound className="w-5 h-5 text-indigo-400" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h4 className="text-base font-bold text-white">尚未签发 API Key 令牌</h4>
            <p className="text-xs text-slate-400">
              点击下方按钮立即生成首枚 <code className="text-cyan-300">sk-gk-...</code> 聚合令牌，一键接入 Claude Code、Codex CLI 或 Cursor。
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-5 py-2.5 text-xs font-semibold text-white"
          >
            <Plus className="w-4 h-4" />
            立即签发 API Key
          </button>
        </div>
      ) : (
        /* Key Cards */
        <div className="space-y-3.5">
          {keys.map((item) => {
            const revealed = Boolean(revealedIds[item.id]);
            const mappingEntries = Object.entries(item.modelMappings || {});
            const boundAcc = item.boundAccountId
              ? accounts.find((a) => a.id === item.boundAccountId)
              : null;
            const quotaPct =
              item.quotaLimitTokens && item.quotaLimitTokens > 0
                ? Math.min(
                    100,
                    Math.round((item.usedTokens / item.quotaLimitTokens) * 100)
                  )
                : 0;

            return (
              <div
                key={item.id}
                className="glass-card glass-card-hover rounded-2xl p-5 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Left Info */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-base font-bold text-white">{item.name}</h4>
                      <KeyStatusBadge status={item.status} />
                      {item.rpmLimit && (
                        <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-mono text-indigo-300">
                          {item.rpmLimit} RPM
                        </span>
                      )}
                      {boundAcc && (
                        <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] text-cyan-300">
                          固定绑定: {boundAcc.name}
                        </span>
                      )}
                      {item.expiresAt ? (
                        <span className="text-[11px] text-slate-400 font-mono">
                          过期: {formatDateTime(item.expiresAt)}
                        </span>
                      ) : (
                        <span className="text-[11px] text-emerald-400/90">
                          永不过期
                        </span>
                      )}
                    </div>

                    {/* Secret Key Bar */}
                    <div className="inline-flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/85 px-3 py-1.5">
                      <code className="text-xs sm:text-[13px] font-mono text-cyan-300 break-all">
                        {revealed ? item.key : item.keyPrefix}
                      </code>
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedIds((prev) => ({
                            ...prev,
                            [item.id]: !prev[item.id],
                          }))
                        }
                        className="text-slate-400 hover:text-slate-200 p-1"
                        title={revealed ? '隐藏完整密钥' : '显示完整密钥'}
                      >
                        {revealed ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <CopyButton
                        text={item.key}
                        label="复制密钥"
                        toastMessage={`已复制密钥 (${item.name})`}
                        size="xs"
                      />
                    </div>

                    {item.note && (
                      <p className="text-xs text-slate-400">{item.note}</p>
                    )}
                  </div>

                  {/* Right Primary Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setAgentModalKey(item);
                        const firstAlias = Object.keys(
                          item.modelMappings || {}
                        )[0];
                        if (firstAlias) setSelectedSnippetModel(firstAlias);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500/20 to-indigo-500/20 hover:from-cyan-500/30 hover:to-indigo-500/30 border border-cyan-500/40 px-3.5 py-2 text-xs font-semibold text-cyan-200 transition-all"
                    >
                      <Terminal className="w-3.5 h-3.5 text-cyan-400" />
                      Agent 一键接入配置
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onNavigateTab('playground', { apiKey: item.key })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-2 text-xs font-medium text-emerald-300 transition-colors"
                    >
                      <Play className="w-3.5 h-3.5" />
                      去测试台
                    </button>

                    <button
                      type="button"
                      onClick={() => handleResetUsage(item)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-2 text-xs text-slate-300"
                      title="重置已消耗 Token 额度"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      重置用量
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleKeyStatus(item)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-2 text-xs text-slate-300"
                    >
                      <Power className="w-3.5 h-3.5" />
                      {item.status === 'disabled' ? '启用' : '禁用'}
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-2 text-xs text-slate-300"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      编辑
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteKey(item)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-2 text-xs text-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Quota Bar & Governance Pills */}
                <div className="pt-3 border-t border-slate-800/80 grid grid-cols-1 lg:grid-cols-3 gap-4 items-center">
                  {/* Quota progress */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400">
                        Token 配额使用 ({item.totalRequests} 次请求)
                      </span>
                      <span className="font-mono text-slate-200">
                        {formatTokens(item.usedTokens)} /{' '}
                        {item.quotaLimitTokens
                          ? formatTokens(item.quotaLimitTokens)
                          : '无上限'}
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          quotaPct >= 90
                            ? 'bg-rose-500'
                            : 'bg-gradient-to-r from-cyan-500 to-emerald-400'
                        }`}
                        style={{
                          width: item.quotaLimitTokens
                            ? `${quotaPct}%`
                            : item.usedTokens > 0
                              ? '25%'
                              : '0%',
                        }}
                      />
                    </div>
                  </div>

                  {/* Allowed Providers / Models */}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-slate-500">限定渠道:</span>
                    {item.allowedProviders?.length > 0 ? (
                      item.allowedProviders.map((p) => (
                        <ProviderBadge key={p} provider={p} short />
                      ))
                    ) : (
                      <span className="text-slate-300">全部订阅池通用</span>
                    )}
                    {item.allowedModels?.length > 0 && (
                      <span className="text-slate-400 ml-1">
                        · 白名单 {item.allowedModels.length} 个模型
                      </span>
                    )}
                  </div>

                  {/* Model Alias Mappings */}
                  <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
                    {mappingEntries.length > 0 ? (
                      mappingEntries.map(([from, to]) => (
                        <span
                          key={from}
                          className="inline-flex items-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-mono text-indigo-200"
                        >
                          {from} <ArrowRight className="w-3 h-3 text-cyan-400" />{' '}
                          {to}
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] text-slate-500">
                        未设专属模型别名（直通上游模型 ID）
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ==================== Create / Edit API Key Modal ==================== */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingKey ? `编辑令牌策略 · ${editingKey.name}` : '签发新 API Key 聚合令牌'}
        subtitle="精细控制访问有效期、Token 额度、RPM 速率、渠道范围与模型别名重定向"
        maxWidth="max-w-3xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs text-slate-300"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSaveKey}
              disabled={saving}
              className="rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white shadow-lg shadow-cyan-500/20"
            >
              {saving
                ? '正在保存...'
                : editingKey
                  ? '保存策略修改'
                  : '立即生成 sk-gk-... 密钥'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">令牌名称</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如: Claude Code 主力开发令牌"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">
              有效期 (天数，0 表示永不过期)
            </label>
            <div className="flex gap-1.5">
              <input
                type="number"
                min={0}
                value={expiryDays}
                onChange={(e) => setExpiryDays(e.target.value)}
                className="w-24 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
              />
              {[
                { label: '永久', val: '0' },
                { label: '7天', val: '7' },
                { label: '30天', val: '30' },
                { label: '90天', val: '90' },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setExpiryDays(opt.val)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                    expiryDays === opt.val
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">
              Token 总额度上限 (留空为无限制)
            </label>
            <div className="space-y-1.5">
              <input
                type="number"
                min={0}
                value={quotaLimit}
                onChange={(e) => setQuotaLimit(e.target.value)}
                placeholder="无限制 (例如填 5000000 = 5M Tokens)"
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <div className="flex gap-1.5">
                {[
                  { label: '不限额度', val: '' },
                  { label: '1M', val: '1000000' },
                  { label: '10M', val: '10000000' },
                  { label: '50M', val: '50000000' },
                ].map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setQuotaLimit(p.val)}
                    className="rounded border border-slate-800 bg-slate-900 hover:bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400 hover:text-slate-200"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">
              每分钟请求速率限制 RPM (留空为不限速)
            </label>
            <div className="space-y-1.5">
              <input
                type="number"
                min={0}
                value={rpmLimit}
                onChange={(e) => setRpmLimit(e.target.value)}
                placeholder="例如 60 (次/分钟)"
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <div className="flex gap-1.5">
                {[
                  { label: '不限速', val: '' },
                  { label: '30 RPM', val: '30' },
                  { label: '60 RPM', val: '60' },
                  { label: '180 RPM', val: '180' },
                ].map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setRpmLimit(p.val)}
                    className="rounded border border-slate-800 bg-slate-900 hover:bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400 hover:text-slate-200"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Allowed Providers & Pin Account */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">
              允许访问的订阅渠道 (不勾选默认允许全部)
            </label>
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
              {PROVIDER_OPTIONS.map((opt) => {
                const checked = allowedProviders.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleAllowedProvider(opt.id)}
                    className={`rounded-lg border px-2 py-1 text-[11px] transition-all ${
                      checked
                        ? 'border-cyan-500 bg-cyan-500/15 text-cyan-200'
                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {checked ? '✓ ' : ''}
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">
              固定绑定特定订阅账号 (可选，默认按负载均衡池调度)
            </label>
            <select
              value={boundAccountId}
              onChange={(e) => setBoundAccountId(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              <option value="">自动跨号池负载均衡 (推荐默认)</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  [{acc.provider}] {acc.name} ({acc.status})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Model Alias Mapper */}
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/15 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-indigo-200 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                模型别名路由映射器 (Model Alias Rewrite)
              </h4>
              <p className="text-[11px] text-slate-400 mt-0.5">
                无需修改客户端写死的模型名，网关自动将其重写为实际订阅渠道模型（如将 gpt-4o 映射至 workbuddy-claude-3.7-sonnet）
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setAliasPairs((prev) => [...prev, { from: '', to: '' }])
              }
              className="rounded-lg border border-indigo-500/40 bg-indigo-500/20 hover:bg-indigo-500/30 px-2.5 py-1 text-xs font-medium text-indigo-200"
            >
              + 新增映射规则
            </button>
          </div>

          {/* Preset Quick Buttons */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() =>
                addAliasPreset(
                  'claude-3-7-sonnet-20250219',
                  'deepseek-v3.1'
                )
              }
              className="rounded-md border border-slate-800 bg-slate-900/90 hover:border-cyan-500/40 px-2 py-1 text-[11px] font-mono text-slate-300"
            >
              + Claude Code → WorkBuddy DeepSeek-V3.1
            </button>
            <button
              type="button"
              onClick={() =>
                addAliasPreset('gpt-4o', 'hunyuan-turbos-latest')
              }
              className="rounded-md border border-slate-800 bg-slate-900/90 hover:border-cyan-500/40 px-2 py-1 text-[11px] font-mono text-slate-300"
            >
              + gpt-4o → WorkBuddy 混元免费兜底
            </button>
            <button
              type="button"
              onClick={() =>
                addAliasPreset('claude-sonnet-4-20250514', 'kimi-k2.5')
              }
              className="rounded-md border border-slate-800 bg-slate-900/90 hover:border-cyan-500/40 px-2 py-1 text-[11px] font-mono text-slate-300"
            >
              + Claude 4 → Kimi K2.5
            </button>
          </div>

          {aliasPairs.length > 0 && (
            <div className="space-y-2">
              {aliasPairs.map((pair, idx) => (
                <div
                  key={idx}
                  className="flex flex-col sm:flex-row sm:items-center gap-2"
                >
                  <input
                    type="text"
                    value={pair.from}
                    onChange={(e) =>
                      setAliasPairs((prev) =>
                        prev.map((p, i) =>
                          i === idx ? { ...p, from: e.target.value } : p
                        )
                      )
                    }
                    placeholder="客户端请求模型 (如 gpt-4o)"
                    className="flex-1 rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
                  />
                  <ArrowRight className="w-4 h-4 text-cyan-400 hidden sm:block shrink-0" />
                  <input
                    type="text"
                    list="available-upstream-models"
                    value={pair.to}
                    onChange={(e) =>
                      setAliasPairs((prev) =>
                        prev.map((p, i) =>
                          i === idx ? { ...p, to: e.target.value } : p
                        )
                      )
                    }
                    placeholder="实际路由上游模型 (如 gemini-2.5-pro)"
                    className="flex-1 rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs font-mono text-cyan-300 focus:border-cyan-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setAliasPairs((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 self-end sm:self-auto"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <datalist id="available-upstream-models">
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id} />
                ))}
              </datalist>
            </div>
          )}
        </div>

        {/* Allowed Models Filter & IP Allowlist / Note */}
        <div className="space-y-2">
          <label className="text-xs font-medium text-slate-300">
            模型访问白名单 (留空允许访问所有可用模型)
          </label>
          {allowedModels.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {allowedModels.map((m) => (
                <span
                  key={m}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-mono text-slate-200"
                >
                  {m}
                  <button
                    type="button"
                    onClick={() =>
                      setAllowedModels((prev) => prev.filter((x) => x !== m))
                    }
                    className="text-slate-400 hover:text-rose-400"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input
              type="text"
              list="available-upstream-models"
              value={modelInput}
              onChange={(e) => setModelInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addAllowedModel(modelInput);
                }
              }}
              placeholder="留空不限制；输入或选择模型 ID 回车加入白名单"
              className="flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => addAllowedModel(modelInput)}
              className="rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs text-slate-200"
            >
              添加
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300 flex items-center gap-1">
              <Shield className="w-3.5 h-3.5 text-slate-400" />
              IP 白名单 (逗号分隔，留空允许所有 IP)
            </label>
            <input
              type="text"
              value={ipAllowlistText}
              onChange={(e) => setIpAllowlistText(e.target.value)}
              placeholder="例如: 127.0.0.1, 203.0.113.10"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">备注说明</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="研发团队 / 个人笔记本客户端专用"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </div>
      </Modal>

      {/* ==================== Agent One-Click Integration Modal ==================== */}
      <Modal
        open={Boolean(agentModalKey)}
        onClose={() => setAgentModalKey(null)}
        title={`Agent 一键接入配置 · ${agentModalKey?.name || ''}`}
        subtitle="已自动预填当前站点网关 URL 与您选中的 sk-gk-... 密钥，复制即用"
        maxWidth="max-w-3xl"
        footer={
          <div className="flex items-center justify-between w-full gap-2">
            <button
              type="button"
              onClick={() => {
                setAgentModalKey(null);
                onNavigateTab('guide');
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 px-3.5 py-2 text-xs font-medium text-cyan-200"
            >
              <BookOpen className="w-3.5 h-3.5" />
              打开 8 大类 Agent 完整图文接入教程
            </button>
            <button
              type="button"
              onClick={() => setAgentModalKey(null)}
              className="rounded-xl bg-slate-800 hover:bg-slate-700 px-5 py-2 text-xs font-semibold text-white"
            >
              完成并关闭
            </button>
          </div>
        }
      >
        {/* Target Model Picker */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/80 p-3">
          <span className="text-xs text-slate-300">
            选择配置模板默认调用的模型 (支持直接选您配置的模型别名):
          </span>
          <select
            value={selectedSnippetModel}
            onChange={(e) => setSelectedSnippetModel(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-mono text-cyan-300 focus:border-cyan-500 focus:outline-none"
          >
            {snippetModelOptions.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        {/* Protocol Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(
            [
              { id: 'claude_code', label: 'Claude Code CLI' },
              { id: 'codex_cli', label: 'OpenAI Codex CLI' },
              { id: 'ide_clients', label: 'Cursor / Cline / Cherry' },
              { id: 'sdk_curl', label: 'Python / TS SDK & cURL' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setAgentTab(t.id)}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-all ${
                agentTab === t.id
                  ? 'border-cyan-500 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {agentTab === 'claude_code' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800 bg-slate-900/70">
                <span className="text-xs font-mono text-slate-300 flex items-center gap-1.5">
                  <Code2 className="w-3.5 h-3.5 text-amber-400" />
                  方式一：终端环境变量启动 Claude Code
                </span>
                <CopyButton text={claudeCodeEnvSnippet} label="复制命令" size="xs" />
              </div>
              <pre className="p-3.5 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                <code>{claudeCodeEnvSnippet}</code>
              </pre>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800 bg-slate-900/70">
                <span className="text-xs font-mono text-slate-300">
                  方式二：写入 ~/.claude/settings.json 永久生效
                </span>
                <CopyButton
                  text={claudeSettingsJsonSnippet}
                  label="复制 settings.json"
                  size="xs"
                />
              </div>
              <pre className="p-3.5 text-xs font-mono text-emerald-300 overflow-x-auto leading-relaxed">
                <code>{claudeSettingsJsonSnippet}</code>
              </pre>
            </div>
          </div>
        )}

        {agentTab === 'codex_cli' && (
          <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800 bg-slate-900/70">
              <span className="text-xs font-mono text-slate-300">
                OpenAI Codex CLI &amp; /v1/responses 协议接入
              </span>
              <CopyButton text={codexSnippet} label="复制配置" size="xs" />
            </div>
            <pre className="p-3.5 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
              <code>{codexSnippet}</code>
            </pre>
          </div>
        )}

        {agentTab === 'ide_clients' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-400">
              在 Cursor、Cline、Roo Code、Cherry Studio、NextChat 或 Dify 中选择「OpenAI Compatible」或「Anthropic」，填入以下三项即可：
            </p>
            {[
              {
                label: 'OpenAI 兼容 Base URL (推荐大多数客户端)',
                val: `${origin}/v1`,
              },
              {
                label: 'Anthropic 兼容 Base URL (Cline / Claude 模式)',
                val: origin,
              },
              {
                label: 'API Key 密钥',
                val: activeSecret,
              },
              {
                label: '自定义模型名称 (Model ID)',
                val: selectedSnippetModel,
              },
            ].map((row) => (
              <div
                key={row.label}
                className="rounded-xl border border-slate-800 bg-slate-950/90 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <div className="text-[11px] text-slate-400">{row.label}</div>
                  <code className="text-xs font-mono text-cyan-300 break-all">
                    {row.val}
                  </code>
                </div>
                <CopyButton text={row.val} label="复制" size="xs" />
              </div>
            ))}
          </div>
        )}

        {agentTab === 'sdk_curl' && (
          <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800 bg-slate-900/70">
              <span className="text-xs font-mono text-slate-300">
                cURL / Python OpenAI SDK / TypeScript SDK
              </span>
              <CopyButton text={sdkAndCurlSnippet} label="复制全部代码" size="xs" />
            </div>
            <pre className="p-3.5 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
              <code>{sdkAndCurlSnippet}</code>
            </pre>
          </div>
        )}
      </Modal>
    </div>
  );
}
