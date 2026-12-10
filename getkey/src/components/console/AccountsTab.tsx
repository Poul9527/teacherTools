'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  RefreshCw,
  ExternalLink,
  Wand2,
  Terminal,
  Sliders,
  Activity,
  RotateCcw,
  Edit3,
  Trash2,
  Power,
  Sparkles,
  Search,
  CheckCircle2,
  AlertTriangle,
  Link2,
  X,
} from 'lucide-react';
import type {
  AuthMethod,
  ProviderId,
  ProviderMetadata,
  SubscriptionAccount,
  SubscriptionCredentials,
} from '@/types';
import {
  AccountStatusBadge,
  CopyButton,
  Modal,
  PROVIDER_INFO,
  ProviderBadge,
  formatDateTime,
  formatTokens,
  getProviderVisual,
  useToast,
} from './ui';

type OnboardingMode = 'oauth' | 'import' | 'manual';

interface SanitizedAccount extends SubscriptionAccount {
  maskedSummary?: string;
}

const FILTER_PILLS: Array<{ id: string; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'gemini', label: 'Gemini 订阅' },
  { id: 'workbuddy', label: 'WorkBuddy 订阅' },
  { id: 'chatgpt', label: 'ChatGPT / Codex 订阅' },
  { id: 'claude', label: 'Claude 订阅' },
  { id: 'custom', label: '自定义渠道' },
];

export default function AccountsTab({
  initialOpenModal = false,
  onClearOpenModal,
  onDataChanged,
}: {
  initialOpenModal?: boolean;
  onClearOpenModal?: () => void;
  onDataChanged: () => void;
}) {
  const { toast } = useToast();

  const [accounts, setAccounts] = useState<SanitizedAccount[]>([]);
  const [providersMeta, setProvidersMeta] = useState<ProviderMetadata[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterProvider, setFilterProvider] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Per-account action loading state
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [checkResults, setCheckResults] = useState<
    Record<string, { ok: boolean; latencyMs: number; message: string }>
  >({});
  const [seeding, setSeeding] = useState(false);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<SanitizedAccount | null>(null);
  const [mode, setMode] = useState<OnboardingMode>('oauth');

  // Form state
  const [provider, setProvider] = useState<ProviderId>('gemini');
  const [authMethod, setAuthMethod] = useState<AuthMethod>('oauth_callback');
  const [name, setName] = useState('');
  const [accountEmail, setAccountEmail] = useState('');
  const [planTier, setPlanTier] = useState('');
  const [weight, setWeight] = useState<number>(10);
  const [priority, setPriority] = useState<number>(1);
  const [models, setModels] = useState<string[]>(PROVIDER_INFO.gemini.defaultModels);
  const [newModelInput, setNewModelInput] = useState('');
  const [credentials, setCredentials] = useState<SubscriptionCredentials>({});
  const [extraHeadersText, setExtraHeadersText] = useState('');
  const [saving, setSaving] = useState(false);

  // OAuth flow state
  const [redirectUri, setRedirectUri] = useState('');
  const [oauthLoading, setOauthLoading] = useState(false);
  const [oauthBuildResult, setOauthBuildResult] = useState<{
    url: string;
    state?: string;
    codeVerifier?: string;
    instructions?: string;
  } | null>(null);
  const [callbackInput, setCallbackInput] = useState('');
  const [exchanging, setExchanging] = useState(false);
  const [oauthSuccessBanner, setOauthSuccessBanner] = useState('');

  // Smart Import flow state
  const [rawImportInput, setRawImportInput] = useState('');
  const [parsingImport, setParsingImport] = useState(false);
  const [importSummary, setImportSummary] = useState('');

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/accounts', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        setAccounts(Array.isArray(json.accounts) ? json.accounts : []);
        if (Array.isArray(json.providersMeta)) {
          setProvidersMeta(json.providersMeta);
        }
      }
    } catch {
      toast('获取订阅账号池列表失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const getDefaultModelsForProvider = useCallback(
    (pid: string): string[] => {
      const found = providersMeta.find((m) => m.id === pid);
      if (found?.defaultModels?.length) return [...found.defaultModels];
      return [...(PROVIDER_INFO[pid]?.defaultModels || ['custom-model-v1'])];
    },
    [providersMeta]
  );

  const openCreateModal = useCallback(
    (defaultProvider: ProviderId = 'gemini') => {
      setEditingAccount(null);
      setProvider(defaultProvider);
      setAuthMethod('oauth_callback');
      setMode(defaultProvider === 'custom' ? 'manual' : 'oauth');
      setName('');
      setAccountEmail('');
      setPlanTier('');
      setWeight(10);
      setPriority(1);
      setModels(getDefaultModelsForProvider(defaultProvider));
      setNewModelInput('');
      setCredentials({});
      setExtraHeadersText('');
      setOauthBuildResult(null);
      setCallbackInput('');
      setOauthSuccessBanner('');
      setRawImportInput('');
      setImportSummary('');
      setModalOpen(true);
    },
    [getDefaultModelsForProvider]
  );

  useEffect(() => {
    if (initialOpenModal) {
      openCreateModal('gemini');
      onClearOpenModal?.();
    }
  }, [initialOpenModal, openCreateModal, onClearOpenModal]);

  const openEditModal = (acc: SanitizedAccount) => {
    setEditingAccount(acc);
    setProvider(acc.provider);
    setAuthMethod(acc.authMethod || 'api_key');
    setMode('manual');
    setName(acc.name);
    setAccountEmail(acc.accountEmail || '');
    setPlanTier(acc.planTier || '');
    setWeight(acc.weight || 10);
    setPriority(acc.priority ?? 1);
    setModels([...(acc.models || [])]);
    setNewModelInput('');
    setCredentials({ ...(acc.credentials || {}) });
    setExtraHeadersText(
      acc.credentials?.extraHeaders &&
        Object.keys(acc.credentials.extraHeaders).length > 0
        ? JSON.stringify(acc.credentials.extraHeaders, null, 2)
        : ''
    );
    setOauthBuildResult(null);
    setCallbackInput('');
    setOauthSuccessBanner('');
    setRawImportInput('');
    setImportSummary('');
    setModalOpen(true);
  };

  const handleSelectProviderInModal = (pid: ProviderId) => {
    setProvider(pid);
    if (!editingAccount) {
      setModels(getDefaultModelsForProvider(pid));
    }
    setOauthBuildResult(null);
    setOauthSuccessBanner('');
  };

  /* ==================== Onboarding Actions ==================== */

  const handleBuildOAuthUrl = async () => {
    setOauthLoading(true);
    setOauthSuccessBanner('');
    try {
      const res = await fetch('/api/admin/oauth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'build_url',
          provider,
          redirectUri: redirectUri.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        toast(json?.error || '生成 OAuth 授权地址失败', 'error');
        return;
      }
      const payload = json.data || json;
      setOauthBuildResult({
        url: String(payload.url || ''),
        state: payload.state ? String(payload.state) : undefined,
        codeVerifier: payload.codeVerifier ? String(payload.codeVerifier) : undefined,
        instructions: payload.instructions ? String(payload.instructions) : undefined,
      });
      toast('已生成官方登录授权链接，请完成第 1 步与第 2 步', 'info');
    } catch {
      toast('请求 OAuth 接口异常', 'error');
    } finally {
      setOauthLoading(false);
    }
  };

  const handleExchangeCallback = async () => {
    if (!callbackInput.trim()) {
      toast('请先粘贴授权回调 URL 或 Authorization Code', 'error');
      return;
    }
    setExchanging(true);
    try {
      const res = await fetch('/api/admin/oauth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'exchange_callback',
          provider,
          callbackUrlOrCode: callbackInput.trim(),
          codeVerifier: oauthBuildResult?.codeVerifier,
          state: oauthBuildResult?.state,
          redirectUri: redirectUri.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        toast(json?.error || '回调解析或令牌交换失败', 'error');
        return;
      }
      const extracted: Partial<SubscriptionCredentials> =
        json.credentials && typeof json.credentials === 'object'
          ? json.credentials
          : {
              accessToken: json.accessToken,
              refreshToken: json.refreshToken,
              sessionCookie: json.sessionCookie,
              apiKey: json.apiKey,
              baseUrl: json.baseUrl,
              expiresAt: json.expiresAt,
            };

      setCredentials((prev) => ({
        ...prev,
        ...Object.fromEntries(
          Object.entries(extracted).filter(([, v]) => v !== undefined && v !== '')
        ),
      }));
      const email = json.accountEmail || json.result?.accountEmail;
      const tier = json.planTier || json.result?.planTier;
      if (email) setAccountEmail(String(email));
      if (tier) setPlanTier(String(tier));
      setAuthMethod('oauth_callback');
      if (!name.trim()) {
        const pLabel = getProviderVisual(provider).shortLabel;
        setName(email ? `${pLabel} (${email})` : `${pLabel} OAuth 订阅账号`);
      }
      setOauthSuccessBanner(
        `授权凭证提取成功${email ? ` · 识别账号 ${email}` : ''}${tier ? ` (${tier})` : ''}，点击下方保存即可入池！`
      );
      toast('OAuth 回调换取凭证成功，已自动填充！', 'success');
    } catch {
      toast('解析授权回调失败', 'error');
    } finally {
      setExchanging(false);
    }
  };

  const handleParseCredential = async () => {
    if (!rawImportInput.trim()) {
      toast('请粘贴 cURL 命令、Cookie 或凭证 JSON', 'error');
      return;
    }
    setParsingImport(true);
    try {
      const res = await fetch('/api/admin/oauth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'parse_credential',
          rawInput: rawImportInput.trim(),
          provider,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        toast(json?.error || '智能解析未识别到有效凭证', 'error');
        return;
      }

      const creds: Partial<SubscriptionCredentials> =
        json.credentials && typeof json.credentials === 'object'
          ? json.credentials
          : {};

      setCredentials((prev) => ({
        ...prev,
        ...creds,
      }));

      if (creds.extraHeaders && Object.keys(creds.extraHeaders).length > 0) {
        setExtraHeadersText(JSON.stringify(creds.extraHeaders, null, 2));
      }

      if (json.detectedProvider && typeof json.detectedProvider === 'string') {
        setProvider(json.detectedProvider as ProviderId);
        if (!editingAccount) {
          setModels(getDefaultModelsForProvider(json.detectedProvider));
        }
      }
      if (json.accountEmail) setAccountEmail(String(json.accountEmail));
      if (json.planTier) setPlanTier(String(json.planTier));

      setAuthMethod(creds.sessionCookie ? 'cookie_import' : 'session_token');
      const summary = String(
        json.summary || '已自动提取 Token / Cookie / BaseURL 等认证信息'
      );
      setImportSummary(summary);
      if (!name.trim()) {
        const targetPid = json.detectedProvider || provider;
        setName(`${getProviderVisual(targetPid).shortLabel} 导入订阅`);
      }
      toast('凭证智能解析完成，字段已自动填充！', 'success');
    } catch {
      toast('调用凭证解析接口异常', 'error');
    } finally {
      setParsingImport(false);
    }
  };

  const handleFillMockSandbox = () => {
    const visual = getProviderVisual(provider);
    setCredentials({
      baseUrl: `mock://${provider}`,
      accessToken: `mock-sandbox-${provider}-token`,
      raw: 'mock',
    });
    setPlanTier('Pro Sandbox (沙箱模拟)');
    setAccountEmail(`sandbox@${provider}.local`);
    if (!name.trim()) {
      setName(`${visual.shortLabel} 沙箱测试通道`);
    }
    if (models.length === 0) {
      setModels(getDefaultModelsForProvider(provider));
    }
    toast(`已填入 mock://${provider} 沙箱凭证，可直接保存并测试流式输出`, 'info');
  };

  /* ==================== Save / Update / Actions ==================== */

  const handleSaveAccount = async () => {
    let parsedHeaders: Record<string, string> | undefined = credentials.extraHeaders;
    if (extraHeadersText.trim()) {
      try {
        const obj = JSON.parse(extraHeadersText.trim());
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          parsedHeaders = obj as Record<string, string>;
        }
      } catch {
        toast('自定义请求头 (Extra Headers) JSON 格式有误', 'error');
        return;
      }
    } else {
      parsedHeaders = undefined;
    }

    const payload = {
      name:
        name.trim() ||
        `${getProviderVisual(provider).shortLabel} 订阅 #${accounts.length + 1}`,
      provider,
      authMethod,
      accountEmail: accountEmail.trim() || undefined,
      planTier: planTier.trim() || undefined,
      weight: Number(weight) > 0 ? Number(weight) : 10,
      priority: Number.isFinite(Number(priority)) ? Number(priority) : 1,
      models:
        models.length > 0 ? models : getDefaultModelsForProvider(provider),
      credentials: {
        ...credentials,
        extraHeaders: parsedHeaders,
      },
    };

    setSaving(true);
    try {
      const url = editingAccount
        ? `/api/admin/accounts/${editingAccount.id}`
        : '/api/admin/accounts';
      const method = editingAccount ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        toast(json?.error || '保存订阅账号失败', 'error');
        return;
      }
      toast(
        editingAccount ? '订阅账号配置已更新' : '新订阅账号已成功绑定入池！',
        'success'
      );
      setModalOpen(false);
      await loadAccounts();
      onDataChanged();
    } catch {
      toast('保存请求异常', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCheckAccount = async (acc: SanitizedAccount, refresh = false) => {
    if (refresh) {
      setRefreshingId(acc.id);
    } else {
      setCheckingId(acc.id);
    }
    try {
      const res = await fetch(`/api/admin/accounts/${acc.id}/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(refresh ? { refresh: true } : {}),
      });
      const json = await res.json().catch(() => ({}));
      setCheckResults((prev) => ({
        ...prev,
        [acc.id]: {
          ok: Boolean(json.ok),
          latencyMs: Number(json.latencyMs ?? 0),
          message: String(json.message || (json.ok ? '连通正常' : '检测失败')),
        },
      }));
      if (json.ok) {
        toast(
          `${acc.name}: ${refresh ? '凭证已刷新 · ' : ''}${json.latencyMs ?? 0}ms (${json.message || '连通正常'})`,
          'success'
        );
      } else {
        toast(`${acc.name}: ${json.message || '连通性检测未通过'}`, 'error');
      }
      await loadAccounts();
      onDataChanged();
    } catch {
      toast('连通测试请求失败', 'error');
    } finally {
      setCheckingId(null);
      setRefreshingId(null);
    }
  };

  const handleToggleAccountStatus = async (acc: SanitizedAccount) => {
    const nextStatus = acc.status === 'disabled' ? 'active' : 'disabled';
    try {
      const res = await fetch(`/api/admin/accounts/${acc.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        toast(
          nextStatus === 'active' ? `已启用 ${acc.name}` : `已停用 ${acc.name}`,
          'info'
        );
        await loadAccounts();
        onDataChanged();
      }
    } catch {
      toast('切换状态失败', 'error');
    }
  };

  const handleDeleteAccount = async (acc: SanitizedAccount) => {
    try {
      const res = await fetch(`/api/admin/accounts/${acc.id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        toast(`已移除订阅账号 ${acc.name}`, 'info');
        await loadAccounts();
        onDataChanged();
      }
    } catch {
      toast('删除账号失败', 'error');
    }
  };

  const handleSeedDemoQuick = async () => {
    setSeeding(true);
    try {
      const res = await fetch('/api/admin/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'seed_demo' }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok !== false) {
        toast(
          `演示沙箱已注入（测试 Key: ${json.demoApiKey || '已生成'}）`,
          'success'
        );
        await loadAccounts();
        onDataChanged();
      }
    } catch {
      toast('初始化演示渠道失败', 'error');
    } finally {
      setSeeding(false);
    }
  };

  /* ==================== Filtered Accounts & Meta ==================== */

  const filteredAccounts = useMemo(() => {
    return accounts.filter((acc) => {
      if (filterProvider !== 'all') {
        if (filterProvider === 'custom') {
          const isBuiltIn = ['gemini', 'workbuddy', 'chatgpt', 'claude'].includes(
            acc.provider
          );
          if (isBuiltIn && acc.provider !== 'custom') return false;
        } else if (acc.provider !== filterProvider) {
          return false;
        }
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hit =
          acc.name.toLowerCase().includes(q) ||
          (acc.accountEmail || '').toLowerCase().includes(q) ||
          acc.provider.toLowerCase().includes(q) ||
          acc.models.some((m) => m.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [accounts, filterProvider, searchQuery]);

  const selectableProviders = useMemo(() => {
    if (providersMeta.length > 0) return providersMeta;
    return (['gemini', 'workbuddy', 'chatgpt', 'claude', 'custom'] as const).map(
      (id) => ({
        id,
        name: PROVIDER_INFO[id].label,
        badge: PROVIDER_INFO[id].shortLabel,
        accentColor: 'cyan',
        description: '',
        supportedAuthMethods: [],
        defaultModels: PROVIDER_INFO[id].defaultModels,
        docsTip: '',
      })
    );
  }, [providersMeta]);

  const currentProviderMeta = useMemo(
    () => selectableProviders.find((p) => p.id === provider),
    [selectableProviders, provider]
  );

  const addModelTag = () => {
    const trimmed = newModelInput.trim();
    if (!trimmed) return;
    if (!models.includes(trimmed)) {
      setModels((prev) => [...prev, trimmed]);
    }
    setNewModelInput('');
  };

  const hasFilledCreds = Boolean(
    credentials.accessToken ||
      credentials.refreshToken ||
      credentials.sessionCookie ||
      credentials.apiKey ||
      credentials.baseUrl
  );

  return (
    <div className="space-y-5">
      {/* Top Filter & Action Toolbar */}
      <div className="glass-card rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        {/* Provider Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_PILLS.map((pill) => {
            const active = filterProvider === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilterProvider(pill.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium transition-all ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 shadow'
                    : 'bg-slate-900/70 text-slate-400 border border-slate-800 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索账号名 / 邮箱 / 模型..."
              className="w-full sm:w-52 rounded-xl border border-slate-800 bg-slate-950/80 pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={loadAccounts}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/80 hover:bg-slate-800 px-3 py-1.5 text-xs text-slate-300 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>

          <button
            type="button"
            onClick={() => openCreateModal(filterProvider === 'all' ? 'gemini' : filterProvider)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-cyan-500/20 transition-all"
          >
            <Plus className="w-4 h-4" />
            登录 / 绑定订阅账号
          </button>
        </div>
      </div>

      {/* Empty State */}
      {!loading && filteredAccounts.length === 0 ? (
        <div className="glass-card rounded-2xl p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center mx-auto">
            <Link2 className="w-5 h-5 text-cyan-400" />
          </div>
          <div className="space-y-1 max-w-lg mx-auto">
            <h3 className="text-base font-bold text-white">
              当前筛选条件下暂无订阅账号
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              支持通过官方 OAuth 回调授权、浏览器 DevTools cURL / Cookie 智能解析或手动录入方式，绑定 Gemini Advanced、WorkBuddy、ChatGPT Plus/Codex 与 Claude Pro 订阅。
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => openCreateModal('gemini')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-cyan-500/20"
            >
              <Plus className="w-4 h-4" />
              立即登录 / 绑定订阅账号
            </button>
            <button
              type="button"
              onClick={handleSeedDemoQuick}
              disabled={seeding}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-xs font-medium text-cyan-300"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {seeding ? '正在注入...' : '一键注入 3 大沙箱演示渠道'}
            </button>
          </div>
        </div>
      ) : (
        /* Account Cards Grid */
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filteredAccounts.map((acc) => {
            const isMock =
              acc.credentials?.baseUrl?.startsWith('mock://') ||
              acc.credentials?.raw === 'mock';
            const totalReq = acc.stats?.totalRequests || 0;
            const okReq = acc.stats?.successRequests || 0;
            const rate =
              totalReq > 0 ? Math.round((okReq / totalReq) * 100) : 100;
            const checkInfo = checkResults[acc.id];

            return (
              <div
                key={acc.id}
                className="glass-card glass-card-hover rounded-2xl p-5 flex flex-col justify-between space-y-4"
              >
                {/* Card Header */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <ProviderBadge provider={acc.provider} />
                        <AccountStatusBadge status={acc.status} />
                        {isMock && (
                          <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-mono text-cyan-300">
                            MOCK 沙箱
                          </span>
                        )}
                        {acc.planTier && (
                          <span className="rounded-full border border-slate-700 bg-slate-800/90 px-2 py-0.5 text-[11px] text-slate-300">
                            {acc.planTier}
                          </span>
                        )}
                      </div>
                      <h4 className="text-base font-bold text-white pt-0.5">
                        {acc.name}
                      </h4>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                        {acc.accountEmail && <span>账号: {acc.accountEmail}</span>}
                        <span className="font-mono">认证: {acc.authMethod}</span>
                        <span className="font-mono">
                          权重 W:{acc.weight} / 优先级 P:{acc.priority}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Masked credential hint */}
                  {(acc.maskedSummary || acc.credentials?.baseUrl) && (
                    <div className="rounded-lg border border-slate-800/90 bg-slate-950/60 px-3 py-1.5 text-[11px] font-mono text-slate-400 flex flex-wrap items-center justify-between gap-2">
                      {acc.credentials?.baseUrl && (
                        <span className="truncate">
                          Endpoint: <span className="text-cyan-300">{acc.credentials.baseUrl}</span>
                        </span>
                      )}
                      {acc.maskedSummary && (
                        <span className="truncate text-slate-500">
                          {acc.maskedSummary}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Model Chips */}
                  <div className="flex flex-wrap gap-1.5">
                    {acc.models.slice(0, 6).map((m) => (
                      <span
                        key={m}
                        className="rounded-md border border-slate-800 bg-slate-900/90 px-2 py-0.5 text-[11px] font-mono text-slate-300"
                      >
                        {m}
                      </span>
                    ))}
                    {acc.models.length > 6 && (
                      <span className="rounded-md bg-slate-800/70 px-2 py-0.5 text-[11px] text-slate-400">
                        +{acc.models.length - 6} 个模型
                      </span>
                    )}
                  </div>

                  {/* Inline Health Check Banner or Error */}
                  {checkInfo && (
                    <div
                      className={`rounded-xl border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
                        checkInfo.ok
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                          : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        {checkInfo.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        )}
                        <span className="truncate">{checkInfo.message}</span>
                      </span>
                      <span className="font-mono shrink-0">
                        {checkInfo.latencyMs}ms
                      </span>
                    </div>
                  )}

                  {!checkInfo && acc.stats?.lastError && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300 truncate">
                      最近错误: {acc.stats.lastError}
                    </div>
                  )}
                </div>

                {/* Stats & Action Footer */}
                <div className="pt-3 border-t border-slate-800/80 space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-lg bg-slate-950/60 px-2.5 py-1.5">
                      <span className="text-slate-500 block text-[11px]">请求 / 成功率</span>
                      <span className="font-mono text-slate-200 font-semibold">
                        {totalReq} 次 ({rate}%)
                      </span>
                    </div>
                    <div className="rounded-lg bg-slate-950/60 px-2.5 py-1.5">
                      <span className="text-slate-500 block text-[11px]">累计 Tokens</span>
                      <span className="font-mono text-slate-200 font-semibold">
                        {formatTokens(acc.stats?.totalTokens || 0)}
                      </span>
                    </div>
                    <div className="rounded-lg bg-slate-950/60 px-2.5 py-1.5">
                      <span className="text-slate-500 block text-[11px]">最近调用</span>
                      <span className="font-mono text-slate-300 text-[11px]">
                        {formatDateTime(acc.stats?.lastUsedAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCheckAccount(acc, false)}
                        disabled={checkingId === acc.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 px-2.5 py-1.5 text-xs font-medium text-emerald-300 transition-colors"
                      >
                        <Activity className="w-3.5 h-3.5" />
                        {checkingId === acc.id ? '检测中...' : '连通测试'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCheckAccount(acc, true)}
                        disabled={refreshingId === acc.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 disabled:opacity-50 px-2.5 py-1.5 text-xs font-medium text-cyan-300 transition-colors"
                      >
                        <RotateCcw
                          className={`w-3.5 h-3.5 ${refreshingId === acc.id ? 'animate-spin' : ''}`}
                        />
                        {refreshingId === acc.id ? '刷新中...' : '刷新凭证'}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleAccountStatus(acc)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 transition-colors"
                        title={acc.status === 'disabled' ? '启用通道' : '停用通道'}
                      >
                        <Power className="w-3.5 h-3.5" />
                        {acc.status === 'disabled' ? '启用' : '停用'}
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditModal(acc)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        编辑
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteAccount(acc)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1.5 text-xs text-rose-300 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ==================== Add / Edit Subscription Account Modal ==================== */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingAccount ? `编辑订阅账号 · ${editingAccount.name}` : '登录 / 绑定多平台 AI 订阅账号'}
        subtitle="支持官方 OAuth 授权登录回调、浏览器 cURL/Cookie/CLI JSON 一键智能解析与沙箱模拟测试"
        maxWidth="max-w-3xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-medium text-slate-300"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSaveAccount}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white shadow-lg shadow-cyan-500/20"
            >
              {saving
                ? '正在加密保存...'
                : editingAccount
                  ? '保存账号变更'
                  : '确认绑定入池'}
            </button>
          </>
        }
      >
        {/* Step A: Choose Provider */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-200">
            1. 选择目标 AI 订阅平台
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
            {selectableProviders.map((meta) => {
              const selected = provider === meta.id;
              return (
                <button
                  key={meta.id}
                  type="button"
                  onClick={() => handleSelectProviderInModal(meta.id)}
                  className={`rounded-xl border p-2.5 text-left transition-all ${
                    selected
                      ? 'border-cyan-500 bg-cyan-500/15 text-white shadow'
                      : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  <div className="text-xs font-bold truncate">{meta.name}</div>
                  <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                    {meta.badge || meta.id}
                  </div>
                </button>
              );
            })}
          </div>
          {currentProviderMeta?.docsTip && (
            <p className="text-[11px] text-cyan-300/90 bg-cyan-500/10 border border-cyan-500/20 rounded-lg px-3 py-1.5">
              提示: {currentProviderMeta.docsTip}
            </p>
          )}
        </div>

        {/* Step B: 3 Onboarding Modes Switcher */}
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-slate-200">
            2. 选择登录或凭证导入方式
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl border border-slate-800 bg-slate-950/80 p-1.5">
            <button
              type="button"
              onClick={() => setMode('oauth')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-medium transition-all ${
                mode === 'oauth'
                  ? 'bg-gradient-to-r from-cyan-500/25 to-indigo-500/25 border border-cyan-500/40 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ExternalLink className="w-3.5 h-3.5 text-cyan-400" />
              OAuth 授权登录绑定
            </button>
            <button
              type="button"
              onClick={() => setMode('import')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-medium transition-all ${
                mode === 'import'
                  ? 'bg-gradient-to-r from-cyan-500/25 to-indigo-500/25 border border-cyan-500/40 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Terminal className="w-3.5 h-3.5 text-emerald-400" />
              cURL / Cookie / JSON 导入
            </button>
            <button
              type="button"
              onClick={() => setMode('manual')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-medium transition-all ${
                mode === 'manual'
                  ? 'bg-gradient-to-r from-cyan-500/25 to-indigo-500/25 border border-cyan-500/40 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sliders className="w-3.5 h-3.5 text-indigo-400" />
              手动配置凭证 / 沙箱模拟
            </button>
          </div>

          {/* MODE 1: OAUTH */}
          {mode === 'oauth' && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1 space-y-1">
                  <label className="text-[11px] text-slate-400">
                    可选自定义 Redirect URI (留空使用平台标准 CLI 回调地址)
                  </label>
                  <input
                    type="text"
                    value={redirectUri}
                    onChange={(e) => setRedirectUri(e.target.value)}
                    placeholder="默认自动匹配官方 OAuth PKCE 回调地址"
                    className="w-full rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleBuildOAuthUrl}
                  disabled={oauthLoading}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 px-4 py-2 text-xs font-semibold text-cyan-200 transition-colors shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {oauthLoading ? '正在生成...' : '生成官方登录授权页链接'}
                </button>
              </div>

              {oauthBuildResult && (
                <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/25 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-cyan-200">
                      第 1 步：打开官方登录授权页完成账号授权
                    </span>
                    <div className="flex items-center gap-2">
                      <CopyButton
                        text={oauthBuildResult.url}
                        label="复制授权链接"
                        size="xs"
                      />
                      <a
                        href={oauthBuildResult.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 px-3 py-1 text-xs font-semibold text-slate-950 transition-colors"
                      >
                        第 1 步：打开官方登录授权页
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                  {oauthBuildResult.instructions && (
                    <p className="text-xs text-slate-300 leading-relaxed bg-slate-950/70 rounded-lg p-2.5 border border-slate-800">
                      {oauthBuildResult.instructions}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-200">
                  第 2 步：粘贴授权回调 URL 或 Code（支持完整浏览器地址栏回调 URL / Token）
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={callbackInput}
                    onChange={(e) => setCallbackInput(e.target.value)}
                    placeholder="例如 http://localhost:.../oauth2callback?code=4/0A...&state=... 或直接粘贴 code"
                    className="flex-1 rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleExchangeCallback}
                    disabled={exchanging}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 px-4 py-2 text-xs font-semibold text-emerald-200 transition-colors shrink-0"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    {exchanging ? '正在换取令牌...' : '解析回调并填充凭证'}
                  </button>
                </div>
              </div>

              {oauthSuccessBanner && (
                <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{oauthSuccessBanner}</span>
                </div>
              )}
            </div>
          )}

          {/* MODE 2: SMART IMPORT */}
          {mode === 'import' && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-300">
                  支持粘贴浏览器 DevTools <code className="text-cyan-300">Copy as cURL</code>、
                  Cookie 字符串、JWT、或 <code className="text-cyan-300">~/.gemini/oauth_creds.json</code> /{' '}
                  <code className="text-cyan-300">~/.codex/auth.json</code> / WorkBuddy 会话 JSON
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setRawImportInput(
                      `curl 'https://www.codebuddy.ai/v1/chat/completions' -H 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6ImRldkB3b3JrYnVkZHkuYWkifQ.demo' -H 'X-Workspace-Id: team-pro'`
                    )
                  }
                  className="text-[11px] text-cyan-400 hover:text-cyan-300 underline"
                >
                  填入示例 cURL 测试
                </button>
              </div>

              <textarea
                rows={4}
                value={rawImportInput}
                onChange={(e) => setRawImportInput(e.target.value)}
                placeholder={`粘贴任意以下格式内容:\n1) curl 'https://...' -H 'Authorization: Bearer ...' -H 'Cookie: ...'\n2) {"access_token":"...","refresh_token":"..."}\n3) __Secure-1PSID=...; __Secure-next-auth.session-token=...`}
                className="w-full rounded-xl border border-slate-800 bg-slate-900/90 p-3 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />

              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-400">
                  解析器将自动提取 Bearer Token、RefreshToken、Cookie、自定义 Header 与邮箱信息
                </span>
                <button
                  type="button"
                  onClick={handleParseCredential}
                  disabled={parsingImport}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 px-4 py-2 text-xs font-semibold text-emerald-200 transition-colors shrink-0"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  {parsingImport ? '正在解析...' : '智能识别并填充凭证'}
                </button>
              </div>

              {importSummary && (
                <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{importSummary}</span>
                </div>
              )}
            </div>
          )}

          {/* MODE 3: MANUAL & SANDBOX */}
          {mode === 'manual' && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                <span className="text-xs text-slate-300">
                  手动录入订阅凭证参数（编辑已有账号时，留空或保持掩码不会覆盖原存储密钥）
                </span>
                <button
                  type="button"
                  onClick={handleFillMockSandbox}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 px-3 py-1.5 text-xs font-medium text-cyan-200 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                  填入沙箱模拟凭证 (mock://{provider})
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">
                    Access Token (OAuth / Bearer 会话令牌)
                  </label>
                  <input
                    type="password"
                    value={credentials.accessToken || ''}
                    onChange={(e) =>
                      setCredentials((c) => ({ ...c, accessToken: e.target.value }))
                    }
                    placeholder="ya29... / eyJhbGci... / WorkBuddy Token"
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">
                    Refresh Token (用于自动无感续期)
                  </label>
                  <input
                    type="password"
                    value={credentials.refreshToken || ''}
                    onChange={(e) =>
                      setCredentials((c) => ({ ...c, refreshToken: e.target.value }))
                    }
                    placeholder="1//0g... 或 OAuth refresh_token"
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">
                    Session Cookie (网页订阅 Cookie 字符串)
                  </label>
                  <input
                    type="password"
                    value={credentials.sessionCookie || ''}
                    onChange={(e) =>
                      setCredentials((c) => ({ ...c, sessionCookie: e.target.value }))
                    }
                    placeholder="__Secure-1PSID=... / sessionKey=..."
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">
                    API Key (上游中转或官方密钥，可选)
                  </label>
                  <input
                    type="password"
                    value={credentials.apiKey || ''}
                    onChange={(e) =>
                      setCredentials((c) => ({ ...c, apiKey: e.target.value }))
                    }
                    placeholder="AIza... / sk-..."
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[11px] text-slate-400">
                    自定义上游网关 Base URL (留空使用各订阅官方端点；填 mock://{provider} 启用沙箱)
                  </label>
                  <input
                    type="text"
                    value={credentials.baseUrl || ''}
                    onChange={(e) =>
                      setCredentials((c) => ({ ...c, baseUrl: e.target.value }))
                    }
                    placeholder="例如 https://www.codebuddy.ai/v1 或 mock://workbuddy"
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[11px] text-slate-400">
                    附加请求头 Extra Headers (JSON 格式，可选，如 IDE 专属指纹头)
                  </label>
                  <textarea
                    rows={2}
                    value={extraHeadersText}
                    onChange={(e) => setExtraHeadersText(e.target.value)}
                    placeholder='{"X-Client-Version": "2.1.0"}'
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Step C: Account Governance, Models, Weight & Priority */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-200">
              3. 账号标识、调度权重与暴露模型清单
            </label>
            {hasFilledCreds && (
              <span className="text-[11px] text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                凭证参数已就绪
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">账号显示名称</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={`${getProviderVisual(provider).shortLabel} 主力订阅 #1`}
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">订阅邮箱 / 账号标识</label>
              <input
                type="text"
                value={accountEmail}
                onChange={(e) => setAccountEmail(e.target.value)}
                placeholder="team@example.com"
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">订阅等级 (Plan Tier)</label>
              <input
                type="text"
                value={planTier}
                onChange={(e) => setPlanTier(e.target.value)}
                placeholder="Advanced / Pro / Plus / Team"
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">
                负载均衡权重 Weight (1-100，越大分配流量越多)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={weight}
                onChange={(e) => setWeight(Number(e.target.value) || 1)}
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">
                路由优先级 Priority (数字越小越优先调度，1 为主节点)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value) || 1)}
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Model Tags Editor */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">
                该账号支持调度的模型标签 (支持添加 <code className="text-cyan-300">*</code> 通配符)
              </span>
              <button
                type="button"
                onClick={() => setModels(getDefaultModelsForProvider(provider))}
                className="text-[11px] text-cyan-400 hover:text-cyan-300"
              >
                重置为渠道默认模型
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {models.map((m) => (
                <span
                  key={m}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-mono text-slate-200"
                >
                  {m}
                  <button
                    type="button"
                    onClick={() =>
                      setModels((prev) => prev.filter((item) => item !== m))
                    }
                    className="text-slate-400 hover:text-rose-400"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newModelInput}
                onChange={(e) => setNewModelInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addModelTag();
                  }
                }}
                placeholder="输入模型 ID 回车添加，如 gemini-2.5-pro 或 *"
                className="flex-1 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={addModelTag}
                className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs text-slate-200"
              >
                添加模型
              </button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
