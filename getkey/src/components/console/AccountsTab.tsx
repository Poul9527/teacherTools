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
  BookOpen,
} from 'lucide-react';
import type {
  AuthMethod,
  ProviderId,
  SubscriptionAccount,
  SubscriptionCredentials,
} from '@/types';
import {
  AccountStatusBadge,
  CopyButton,
  ExtendedProviderMetadata,
  Modal,
  PROVIDER_INFO,
  ProviderBadge,
  ProviderRegion,
  RegionBadge,
  formatDateTime,
  formatTokens,
  getProviderVisual,
  inferProviderRegion,
  useToast,
} from './ui';
import type { ConsoleTabId } from './console-types';

type OnboardingMode = 'oauth' | 'import' | 'manual';
type RegionFilter = 'all' | 'cn' | 'global' | 'custom';

interface SanitizedAccount extends SubscriptionAccount {
  maskedSummary?: string;
}

const REGION_TABS: Array<{ id: RegionFilter; label: string }> = [
  { id: 'all', label: '全部平台' },
  { id: 'cn', label: '国内主流订阅 (CN)' },
  { id: 'global', label: '海外主流订阅 (Global)' },
  { id: 'custom', label: '自定义扩展' },
];

export default function AccountsTab({
  initialOpenModal = false,
  onClearOpenModal,
  onNavigateTab,
  onDataChanged,
}: {
  initialOpenModal?: boolean;
  onClearOpenModal?: () => void;
  onNavigateTab?: (tab: ConsoleTabId) => void;
  onDataChanged: () => void;
}) {
  const { toast } = useToast();

  const [accounts, setAccounts] = useState<SanitizedAccount[]>([]);
  const [providersMeta, setProvidersMeta] = useState<ExtendedProviderMetadata[]>(
    []
  );
  const [loading, setLoading] = useState(true);

  // List filter state
  const [regionFilter, setRegionFilter] = useState<RegionFilter>('all');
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
  const [editingAccount, setEditingAccount] = useState<SanitizedAccount | null>(
    null
  );
  const [modalRegionTab, setModalRegionTab] = useState<RegionFilter>('cn');
  const [modalProviderSearch, setModalProviderSearch] = useState('');
  const [mode, setMode] = useState<OnboardingMode>('oauth');

  // Form state
  const [provider, setProvider] = useState<ProviderId>('workbuddy');
  const [authMethod, setAuthMethod] = useState<AuthMethod>('oauth_callback');
  const [name, setName] = useState('');
  const [accountEmail, setAccountEmail] = useState('');
  const [planTier, setPlanTier] = useState('');
  const [weight, setWeight] = useState<number>(10);
  const [priority, setPriority] = useState<number>(1);
  const [models, setModels] = useState<string[]>(
    PROVIDER_INFO.workbuddy.defaultModels
  );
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
          setProvidersMeta(json.providersMeta as ExtendedProviderMetadata[]);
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

  const metaById = useMemo(() => {
    const map: Record<string, ExtendedProviderMetadata> = {};
    for (const m of providersMeta) {
      map[m.id] = m;
    }
    return map;
  }, [providersMeta]);

  const selectableProviders = useMemo<ExtendedProviderMetadata[]>(() => {
    if (providersMeta.length > 0) {
      // Ensure any built-in fallback fields are merged smoothly
      const seen = new Set(providersMeta.map((m) => m.id));
      const extras = Object.values(PROVIDER_INFO)
        .filter((info) => !seen.has(info.id))
        .map(
          (info): ExtendedProviderMetadata => ({
            id: info.id,
            name: info.label,
            badge: info.badge,
            accentColor: 'cyan',
            description: '',
            supportedAuthMethods: [],
            defaultModels: info.defaultModels,
            docsTip: '',
            region: info.region,
            category: info.category,
            portalUrl: info.portalUrl,
            cliExtractCommand: info.cliExtractCommand,
          })
        );
      return [...providersMeta, ...extras];
    }
    return Object.values(PROVIDER_INFO).map((info) => ({
      id: info.id,
      name: info.label,
      badge: info.badge,
      accentColor: 'cyan',
      description: '',
      supportedAuthMethods: [],
      defaultModels: info.defaultModels,
      docsTip: '',
      region: info.region,
      category: info.category,
      portalUrl: info.portalUrl,
      cliExtractCommand: info.cliExtractCommand,
    }));
  }, [providersMeta]);

  const getDefaultModelsForProvider = useCallback(
    (pid: string): string[] => {
      const found = selectableProviders.find((m) => m.id === pid);
      if (found?.defaultModels?.length) return [...found.defaultModels];
      return [...(PROVIDER_INFO[pid]?.defaultModels || ['custom-model-v1'])];
    },
    [selectableProviders]
  );

  const openCreateModal = useCallback(
    (defaultProvider?: ProviderId) => {
      const targetPid: ProviderId =
        defaultProvider && defaultProvider !== 'all'
          ? defaultProvider
          : regionFilter === 'global'
            ? 'gemini'
            : regionFilter === 'custom'
              ? 'custom'
              : 'workbuddy';
      const targetRegion: ProviderRegion = inferProviderRegion(
        String(targetPid),
        metaById[String(targetPid)]
      );

      setEditingAccount(null);
      setProvider(targetPid);
      setModalRegionTab(targetRegion);
      setModalProviderSearch('');
      setAuthMethod('oauth_callback');
      setMode(targetPid === 'custom' ? 'manual' : 'oauth');
      setName('');
      setAccountEmail('');
      setPlanTier(
        targetPid === 'workbuddy' ? '教师教育公益版 (2000积分/月 + 混元免费)' : ''
      );
      setWeight(10);
      setPriority(1);
      setModels(getDefaultModelsForProvider(String(targetPid)));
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
    [getDefaultModelsForProvider, metaById, regionFilter]
  );

  useEffect(() => {
    if (initialOpenModal) {
      openCreateModal('workbuddy');
      onClearOpenModal?.();
    }
  }, [initialOpenModal, openCreateModal, onClearOpenModal]);

  const openEditModal = (acc: SanitizedAccount) => {
    const reg = inferProviderRegion(String(acc.provider), metaById[acc.provider]);
    setEditingAccount(acc);
    setProvider(acc.provider);
    setModalRegionTab(reg);
    setModalProviderSearch('');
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
      setModels(getDefaultModelsForProvider(String(pid)));
      if (pid === 'workbuddy') {
        setPlanTier('教师教育公益版 (2000积分/月 + 混元免费)');
      } else if (planTier.includes('教师教育公益版')) {
        setPlanTier('');
      }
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
        toast(
          json?.error || '该渠道建议使用 cURL / Cookie / JSON 导入或手动录入凭证',
          'info'
        );
        return;
      }
      const payload = json.data || json;
      setOauthBuildResult({
        url: String(payload.url || ''),
        state: payload.state ? String(payload.state) : undefined,
        codeVerifier: payload.codeVerifier
          ? String(payload.codeVerifier)
          : undefined,
        instructions: payload.instructions
          ? String(payload.instructions)
          : undefined,
      });
      toast('已生成官方登录授权引导，请完成第 1 步与第 2 步', 'info');
    } catch {
      toast('请求 OAuth 接口异常', 'error');
    } finally {
      setOauthLoading(false);
    }
  };

  const handleExchangeCallback = async () => {
    if (!callbackInput.trim()) {
      toast('请先粘贴授权回调 URL、Code 或提取到的 Token', 'error');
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
        const pLabel = getProviderVisual(provider, metaById[provider]).shortLabel;
        setName(email ? `${pLabel} (${email})` : `${pLabel} 授权订阅`);
      }
      setOauthSuccessBanner(
        `授权凭证提取成功${email ? ` · 识别账号 ${email}` : ''}${tier ? ` (${tier})` : ''}，点击右下角保存即可入池！`
      );
      toast('授权凭证已自动填充！', 'success');
    } catch {
      toast('解析授权回调失败', 'error');
    } finally {
      setExchanging(false);
    }
  };

  const handleParseCredential = async () => {
    if (!rawImportInput.trim()) {
      toast('请粘贴 cURL 命令、Cookie 或本地客户端凭证 JSON', 'error');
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
        const detectedPid = json.detectedProvider as ProviderId;
        setProvider(detectedPid);
        setModalRegionTab(
          inferProviderRegion(String(detectedPid), metaById[detectedPid])
        );
        if (!editingAccount) {
          setModels(getDefaultModelsForProvider(String(detectedPid)));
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
        const targetPid = String(json.detectedProvider || provider);
        setName(
          `${getProviderVisual(targetPid, metaById[targetPid]).shortLabel} 导入订阅`
        );
      }
      toast('凭证智能解析完成，字段已自动填充！', 'success');
    } catch {
      toast('调用凭证解析接口异常', 'error');
    } finally {
      setParsingImport(false);
    }
  };

  const handleFillMockSandbox = () => {
    const visual = getProviderVisual(provider, metaById[provider]);
    setCredentials({
      baseUrl: `mock://${provider}`,
      accessToken: `mock-sandbox-${provider}-token`,
      raw: 'mock',
    });
    setPlanTier(
      provider === 'workbuddy'
        ? '教师教育公益版 (2000积分/月 + 混元免费 · 沙箱)'
        : `${visual.shortLabel} Pro 沙箱`
    );
    setAccountEmail(`sandbox@${provider}.local`);
    if (!name.trim()) {
      setName(`${visual.shortLabel} 沙箱测试通道`);
    }
    if (models.length === 0) {
      setModels(getDefaultModelsForProvider(String(provider)));
    }
    toast(`已填入 mock://${provider} 沙箱凭证，可直接保存并测试流式输出`, 'info');
  };

  /* ==================== Save / Update / Actions ==================== */

  const handleSaveAccount = async () => {
    let parsedHeaders: Record<string, string> | undefined =
      credentials.extraHeaders;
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

    const visual = getProviderVisual(provider, metaById[provider]);
    const payload = {
      name:
        name.trim() || `${visual.shortLabel} 订阅 #${accounts.length + 1}`,
      provider,
      authMethod,
      accountEmail: accountEmail.trim() || undefined,
      planTier: planTier.trim() || undefined,
      weight: Number(weight) > 0 ? Number(weight) : 10,
      priority: Number.isFinite(Number(priority)) ? Number(priority) : 1,
      models:
        models.length > 0
          ? models
          : getDefaultModelsForProvider(String(provider)),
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
          `演示沙箱已注入（含腾讯 WorkBuddy 教育公益版等渠道 · Key: ${json.demoApiKey || '已生成'}）`,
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

  /* ==================== Filtered Accounts & Modal Platform List ==================== */

  const providersInListRegion = useMemo(() => {
    return selectableProviders.filter((m) => {
      if (regionFilter === 'all') return true;
      return inferProviderRegion(m.id, m) === regionFilter;
    });
  }, [selectableProviders, regionFilter]);

  const filteredAccounts = useMemo(() => {
    return accounts.filter((acc) => {
      const accRegion = inferProviderRegion(acc.provider, metaById[acc.provider]);
      if (regionFilter !== 'all' && accRegion !== regionFilter) {
        return false;
      }
      if (filterProvider !== 'all' && acc.provider !== filterProvider) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const visual = getProviderVisual(acc.provider, metaById[acc.provider]);
        const hit =
          acc.name.toLowerCase().includes(q) ||
          visual.label.toLowerCase().includes(q) ||
          (acc.accountEmail || '').toLowerCase().includes(q) ||
          acc.provider.toLowerCase().includes(q) ||
          (acc.planTier || '').toLowerCase().includes(q) ||
          acc.models.some((m) => m.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [accounts, regionFilter, filterProvider, searchQuery, metaById]);

  const modalFilteredProviders = useMemo(() => {
    return selectableProviders.filter((m) => {
      const reg = inferProviderRegion(m.id, m);
      if (modalRegionTab !== 'all' && reg !== modalRegionTab) {
        return false;
      }
      if (modalProviderSearch.trim()) {
        const q = modalProviderSearch.toLowerCase();
        const visual = getProviderVisual(m.id, m);
        return (
          m.id.toLowerCase().includes(q) ||
          visual.label.toLowerCase().includes(q) ||
          visual.badge.toLowerCase().includes(q) ||
          visual.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [selectableProviders, modalRegionTab, modalProviderSearch]);

  const currentProviderMeta = metaById[provider];
  const currentVisual = getProviderVisual(provider, currentProviderMeta);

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
      {/* Top Region Tabs + Search & Action Toolbar */}
      <div className="glass-card rounded-2xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
        {/* Region Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {REGION_TABS.map((tab) => {
            const active = regionFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setRegionFilter(tab.id);
                  setFilterProvider('all');
                }}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 shadow'
                    : 'bg-slate-900/70 text-slate-400 border border-slate-800 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                {tab.label}
              </button>
            );
          })}

          {/* Platform Sub-selector */}
          <select
            value={filterProvider}
            onChange={(e) => setFilterProvider(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none max-w-[200px]"
          >
            <option value="all">全部平台 ({providersInListRegion.length})</option>
            {providersInListRegion.map((m) => (
              <option key={m.id} value={m.id}>
                {getProviderVisual(m.id, m).label}
              </option>
            ))}
          </select>
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索平台 / 账号名 / 模型..."
              className="w-full sm:w-52 rounded-xl border border-slate-800 bg-slate-950/80 pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          {onNavigateTab ? (
            <button
              type="button"
              onClick={() => onNavigateTab('guide')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-300 transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5" />
              查看绑号配置教程
            </button>
          ) : (
            <a
              href="/docs#chapter-onboarding"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-300 transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5" />
              查看绑号配置教程
            </a>
          )}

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
            onClick={() =>
              openCreateModal(
                filterProvider !== 'all' ? filterProvider : undefined
              )
            }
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
          <div className="space-y-1 max-w-xl mx-auto">
            <h3 className="text-base font-bold text-white">
              当前筛选条件下暂无订阅账号
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              支持绑定腾讯 WorkBuddy 国内/教师教育公益版 (2000积分/月+混元免费)、DeepSeek、Kimi、智谱 GLM Coding、通义千问、豆包 Trae 等 12 大国内订阅，以及 Gemini、ChatGPT/Codex、Claude、GitHub Copilot、Cursor 等 10 大海外订阅。
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => openCreateModal('workbuddy')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-emerald-500/20"
            >
              <Plus className="w-4 h-4" />
              绑定腾讯 WorkBuddy 教育版 / 22+ 平台订阅
            </button>
            <button
              type="button"
              onClick={handleSeedDemoQuick}
              disabled={seeding}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-xs font-medium text-cyan-300"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {seeding ? '正在注入...' : '一键注入国内外演示沙箱渠道'}
            </button>
          </div>
        </div>
      ) : (
        /* Account Cards Grid */
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filteredAccounts.map((acc) => {
            const meta = metaById[acc.provider];
            const reg = inferProviderRegion(acc.provider, meta);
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
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <ProviderBadge provider={acc.provider} meta={meta} />
                        <RegionBadge region={reg} />
                        <AccountStatusBadge status={acc.status} />
                        {isMock && (
                          <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-mono text-cyan-300">
                            MOCK 沙箱
                          </span>
                        )}
                        {acc.planTier && (
                          <span className="rounded-full border border-emerald-500/25 bg-slate-800/90 px-2 py-0.5 text-[11px] text-emerald-200">
                            {acc.planTier}
                          </span>
                        )}
                      </div>
                      <h4 className="text-base font-bold text-white pt-0.5">
                        {acc.name}
                      </h4>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                        {acc.accountEmail && (
                          <span>账号: {acc.accountEmail}</span>
                        )}
                        <span className="font-mono">认证: {acc.authMethod}</span>
                        <span className="font-mono">
                          权重 W:{acc.weight} / 优先级 P:{acc.priority}
                        </span>
                      </div>
                    </div>
                  </div>

                  {(acc.maskedSummary || acc.credentials?.baseUrl) && (
                    <div className="rounded-lg border border-slate-800/90 bg-slate-950/60 px-3 py-1.5 text-[11px] font-mono text-slate-400 flex flex-wrap items-center justify-between gap-2">
                      {acc.credentials?.baseUrl && (
                        <span className="truncate">
                          Endpoint:{' '}
                          <span className="text-cyan-300">
                            {acc.credentials.baseUrl}
                          </span>
                        </span>
                      )}
                      {acc.maskedSummary && (
                        <span className="truncate text-slate-500">
                          {acc.maskedSummary}
                        </span>
                      )}
                    </div>
                  )}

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

                <div className="pt-3 border-t border-slate-800/80 space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-lg bg-slate-950/60 px-2.5 py-1.5">
                      <span className="text-slate-500 block text-[11px]">
                        请求 / 成功率
                      </span>
                      <span className="font-mono text-slate-200 font-semibold">
                        {totalReq} 次 ({rate}%)
                      </span>
                    </div>
                    <div className="rounded-lg bg-slate-950/60 px-2.5 py-1.5">
                      <span className="text-slate-500 block text-[11px]">
                        累计 Tokens
                      </span>
                      <span className="font-mono text-slate-200 font-semibold">
                        {formatTokens(acc.stats?.totalTokens || 0)}
                      </span>
                    </div>
                    <div className="rounded-lg bg-slate-950/60 px-2.5 py-1.5">
                      <span className="text-slate-500 block text-[11px]">
                        最近调用
                      </span>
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
        title={
          editingAccount
            ? `编辑订阅账号 · ${editingAccount.name}`
            : '登录 / 绑定国内外 AI 订阅账号 (22+ 主流平台)'
        }
        subtitle="全面支持腾讯 WorkBuddy 国内/教师教育公益版、12大国内订阅、10大海外订阅及本地 CLI 凭证一键提取"
        maxWidth="max-w-4xl"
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
        {/* Step A: Region Tabs + Search + 22-Platform Grid */}
        <div className="space-y-2.5">
          <div className="rounded-xl border border-cyan-500/25 bg-cyan-950/20 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-300">
              不知道如何提取已登录的 WorkBuddy / Gemini / Kimi / DeepSeek 凭证？
            </span>
            <a
              href="/docs#chapter-onboarding"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-cyan-300 hover:text-cyan-200"
            >
              <BookOpen className="w-3.5 h-3.5" />
              查看图文绑号配置全攻略
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label className="text-xs font-semibold text-slate-200">
              1. 选择目标 AI 订阅平台（已选:{' '}
              <span className="text-cyan-300">{currentVisual.label}</span>）
            </label>
            <div className="relative sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={modalProviderSearch}
                onChange={(e) => setModalProviderSearch(e.target.value)}
                placeholder="快速检索 22+ 订阅平台..."
                className="w-full rounded-lg border border-slate-800 bg-slate-950 pl-8 pr-2.5 py-1 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Modal Region Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'cn', label: '国内主流订阅 (CN · 12)' },
                { id: 'global', label: '海外主流订阅 (Global · 10)' },
                { id: 'all', label: '全部平台' },
                { id: 'custom', label: '自定义扩展' },
              ] as const
            ).map((rt) => (
              <button
                key={rt.id}
                type="button"
                onClick={() => setModalRegionTab(rt.id)}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition-all ${
                  modalRegionTab === rt.id
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                    : 'bg-slate-950/70 text-slate-400 border border-slate-800 hover:text-slate-200'
                }`}
              >
                {rt.label}
              </button>
            ))}
          </div>

          {/* Scrollable Platform Selector Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-52 overflow-y-auto pr-1 py-0.5">
            {modalFilteredProviders.map((meta) => {
              const selected = provider === meta.id;
              const vis = getProviderVisual(meta.id, meta);
              return (
                <button
                  key={meta.id}
                  type="button"
                  onClick={() => handleSelectProviderInModal(meta.id)}
                  className={`rounded-xl border p-2.5 text-left transition-all flex flex-col justify-between gap-1 ${
                    selected
                      ? 'border-cyan-500 bg-cyan-500/15 text-white shadow ring-1 ring-cyan-500/30'
                      : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-700 hover:text-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold truncate">
                      {vis.shortLabel}
                    </span>
                    <RegionBadge region={vis.region} />
                  </div>
                  <div className="text-[10px] font-mono text-cyan-300/90 truncate">
                    {vis.badge}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {vis.category}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Platform Portal Link, Docs Tip & Local CLI Extract Command */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5 flex-1 min-w-[220px]">
                <div className="text-xs font-semibold text-white flex items-center gap-2">
                  <span>{currentVisual.label}</span>
                  <span className="text-[11px] font-mono text-emerald-300">
                    {currentVisual.badge}
                  </span>
                </div>
                {(currentProviderMeta?.description ||
                  currentProviderMeta?.docsTip) && (
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {currentProviderMeta?.docsTip ||
                      currentProviderMeta?.description}
                  </p>
                )}
              </div>

              {currentVisual.portalUrl && (
                <a
                  href={currentVisual.portalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition-colors shrink-0"
                >
                  打开官方订阅登录页
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            {currentVisual.cliExtractCommand && (
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 p-2.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5" />
                    本地客户端 / CLI 登录凭证一键提取命令 (提取后直接粘贴到「cURL / JSON 导入」)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <CopyButton
                      text={currentVisual.cliExtractCommand}
                      label="复制提取命令"
                      toastMessage="已复制本地凭证提取命令"
                      size="xs"
                    />
                    {mode !== 'import' && (
                      <button
                        type="button"
                        onClick={() => setMode('import')}
                        className="rounded-lg border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-1 text-[11px] font-medium text-emerald-200"
                      >
                        去粘贴 JSON →
                      </button>
                    )}
                  </div>
                </div>
                <pre className="text-[11px] font-mono text-slate-300 overflow-x-auto bg-slate-950/80 rounded px-2.5 py-1.5 border border-slate-800/80">
                  <code>{currentVisual.cliExtractCommand}</code>
                </pre>
              </div>
            )}
          </div>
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
              OAuth / 官方扫码授权绑定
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
                    可选自定义 Redirect URI (留空使用该平台默认登录/回调流程)
                  </label>
                  <input
                    type="text"
                    value={redirectUri}
                    onChange={(e) => setRedirectUri(e.target.value)}
                    placeholder="留空自动适配官方登录/微信扫码回调地址"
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
                      第 1 步：打开官方登录授权页完成扫码或账号授权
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
                  第 2 步：粘贴授权回调 URL、Authorization Code 或会话 Token
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={callbackInput}
                    onChange={(e) => setCallbackInput(e.target.value)}
                    placeholder="粘贴浏览器回调地址栏完整 URL、code 或提取到的 token"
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
                  Cookie、JWT、或上方命令提取的{' '}
                  <code className="text-emerald-300">.workbuddy / .qwen / .gemini / .codex</code> 本地 JSON
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setRawImportInput(
                      `curl 'https://copilot.tencent.com/v2/chat/completions' -H 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6InRlYWNoZXJAd29ya2J1ZGR5LmNuIn0.edu' -H 'X-Product-Name: WorkBuddy-CN'`
                    )
                  }
                  className="text-[11px] text-cyan-400 hover:text-cyan-300 underline"
                >
                  填入国内 WorkBuddy 教育版示例 cURL
                </button>
              </div>

              <textarea
                rows={4}
                value={rawImportInput}
                onChange={(e) => setRawImportInput(e.target.value)}
                placeholder={`粘贴任意以下格式内容:\n1) curl 'https://copilot.tencent.com/v2/...' -H 'Authorization: Bearer ...'\n2) 本地客户端提取的 {"access_token":"...","refresh_token":"..."}\n3) 网页订阅 Cookie (如 chatglm_refresh_token=... / tongyi_sso_ticket=... / __Secure-1PSID=...)`}
                className="w-full rounded-xl border border-slate-800 bg-slate-900/90 p-3 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />

              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-400">
                  解析器将自动识别所属国内外平台并提取 Token、Cookie、Endpoint 与邮箱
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
                      setCredentials((c) => ({
                        ...c,
                        accessToken: e.target.value,
                      }))
                    }
                    placeholder="WorkBuddy Token / ghu_... / ya29... / userToken"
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
                      setCredentials((c) => ({
                        ...c,
                        refreshToken: e.target.value,
                      }))
                    }
                    placeholder="Kimi / GLM / OAuth refresh_token"
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">
                    Session Cookie (网页会员 Cookie 字符串)
                  </label>
                  <input
                    type="password"
                    value={credentials.sessionCookie || ''}
                    onChange={(e) =>
                      setCredentials((c) => ({
                        ...c,
                        sessionCookie: e.target.value,
                      }))
                    }
                    placeholder="tongyi_sso_ticket=... / sessionid=... / BDUSS=..."
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">
                    API Key (包月 Coding 套餐 Key 或官方密钥，可选)
                  </label>
                  <input
                    type="password"
                    value={credentials.apiKey || ''}
                    onChange={(e) =>
                      setCredentials((c) => ({ ...c, apiKey: e.target.value }))
                    }
                    placeholder="sk-... / GLM Coding Key / 百炼 Key"
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[11px] text-slate-400">
                    自定义上游网关 Base URL (留空使用该平台默认官方地址；填 mock://{provider} 启用沙箱)
                  </label>
                  <input
                    type="text"
                    value={credentials.baseUrl || ''}
                    onChange={(e) =>
                      setCredentials((c) => ({ ...c, baseUrl: e.target.value }))
                    }
                    placeholder="例如 https://copilot.tencent.com/v2 或 mock://workbuddy"
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[11px] text-slate-400">
                    附加请求头 Extra Headers (JSON 格式，可选)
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
                placeholder={`${currentVisual.shortLabel} 主力订阅 #1`}
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">
                订阅邮箱 / 手机号标识
              </label>
              <input
                type="text"
                value={accountEmail}
                onChange={(e) => setAccountEmail(e.target.value)}
                placeholder="teacher@edu.cn"
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">
                订阅套餐等级 (Plan Tier)
              </label>
              <input
                type="text"
                value={planTier}
                onChange={(e) => setPlanTier(e.target.value)}
                placeholder="教师教育公益版 / Coding包月 / Pro"
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">
                负载均衡权重 Weight (1-100)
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
                路由优先级 Priority (1 为最高优先主节点)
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
                onClick={() =>
                  setModels(getDefaultModelsForProvider(String(provider)))
                }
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
                placeholder="输入模型 ID 回车添加，如 hunyuan-turbos-latest / deepseek-v3.1 或 *"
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
