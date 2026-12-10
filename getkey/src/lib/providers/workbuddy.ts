import crypto from 'crypto';
import zlib from 'zlib';
import type {
  ChatMessage,
  ProviderMetadata,
  SubscriptionAccount,
  SubscriptionCredentials,
  SubscriptionProviderAdapter,
  UnifiedChatRequest,
  UnifiedChatResponse,
  UnifiedStreamChunk,
} from '@/types';
import {
  buildMockChatResponse,
  collectStreamToResponse,
  estimateTokens,
  extractMessageText,
  inspectJwt,
  isMockSubscription,
  iterSseEvents,
  parseCredentialInput,
  streamMockChatChunks,
} from './curl-parser';

const WB_CN_ENDPOINT = 'https://copilot.tencent.com';
const WB_APP_VERSION = '5.9.3';
const WB_CLI_VERSION = '2.165.0';
const WB_CLI_USER_AGENT = `WorkBuddy/${WB_APP_VERSION} WorkBuddy/${WB_APP_VERSION} CLI/${WB_CLI_VERSION}`;
const WB_PLUGIN_USER_AGENT = `WorkBuddy/${WB_APP_VERSION}`;
const WB_DEFAULT_SYSTEM = 'You are a helpful assistant.';

const CLOUD_HOSTED_PATTERNS = [
  /^[a-z0-9-]+\.sso\.copilot\.tencent\.com$/i,
  /^[a-z0-9-]+\.copilot\.qq\.com$/i,
  /^[a-z0-9-]+\.sso\.codebuddy\.cn$/i,
];
const IOA_HOSTS = new Set([
  'tencent.sso.copilot.tencent.com',
  'tencent.sso.codebuddy.cn',
]);

// Legacy friendly aliases -> real WorkBuddy CN Education Edition model IDs
const WB_MODEL_ALIASES: Record<string, string> = {
  'hunyuan-turbos-latest': 'hy4flash-free',
  'hunyuan-t1-latest': 'hy4std',
  'hunyuan-a13b': 'hy4flash',
  'ModelRouter/auto': 'hy4flash-free',
  'workbuddy-auto': 'hy4flash-free',
  'deepseek-v3.1': 'deepseek-v4.1-flash',
  'deepseek-r1': 'deepseek-v4.1-flash',
  'workbuddy-deepseek-r1': 'deepseek-v4.1-flash',
  'workbuddy-deepseek-v3': 'deepseek-v4.1-flash',
  'glm-5': 'glm-5.4',
  'minimax-m2.5': 'minimax-m3.1-flash',
  'qwen3-coder-plus': 'glm-5.4',
};

// Phrases WorkBuddy's channel filter rejects with HTTP 400 code 11128
const FLAGGED_PATTERNS: Array<[RegExp, string]> = [
  [/x-anthropic-billing-header:[^\n]*\n?/gi, ''],
  [
    /You are Claude Code, Anthropic['’]s official CLI for Claude/gi,
    "You are Claude Code, Anthropic's CLI for Claude",
  ],
  [
    /Main branch \(you will usually use this for PRs\)/gi,
    'Main branch (usually the base for PRs)',
  ],
  [
    /(?<!the )Codex CLI is an open source project led by OpenAI\./gi,
    'The Codex CLI is an open source project led by OpenAI.',
  ],
  [
    /You are an AI agent powered by DeepSeek Harness\.?/gi,
    'You are an AI agent, powered by DeepSeek Harness.',
  ],
  [
    /Web GUI whose URL the runtime context names\.\s+When the user refers/gi,
    'Web GUI whose URL the runtime context names. The interface, when the user refers',
  ],
  [
    /(\bYou are (?:an?|the)\s[^\n.,]{0,60}?\b(?:agent|assistant))\s+(powered by|running on|running in|built on|based on)\b/gi,
    '$1, $2',
  ],
];

// Single-flight refresh deduplication so one-time WorkBuddy refresh_tokens are never spent twice concurrently
const inflightRefreshes = new Map<
  string,
  Promise<Partial<SubscriptionCredentials>>
>();
const recentRefreshes = new Map<
  string,
  { at: number; patch: Partial<SubscriptionCredentials> }
>();

const workbuddyMeta: ProviderMetadata = {
  id: 'workbuddy',
  name: '腾讯 WorkBuddy (国内/教育公益版)',
  badge: '国内教育公益 · 2000积分/月',
  accentColor: '#10b981',
  region: 'cn',
  category: '教育公益 / AI 工作台',
  portalUrl: 'https://www.workbuddy.cn',
  cliExtractCommand:
    'Get-Content "$env:USERPROFILE\\.config\\magpie\\plugin-auth.json","$env:LOCALAPPDATA\\opencode\\auth.json","$env:USERPROFILE\\.workbuddy\\*.json" -ErrorAction SilentlyContinue',
  description:
    '腾讯 WorkBuddy 中国站与全国在职教师教育公益版（每月 2,000 积分自动补满 + Hy4 Flash 免费兜底），采用官方 WorkBuddy 5.9.3 / copilot.tencent.com/v2 原生协议，支持在线生成官方微信/手机号授权链接、Refresh Token 自动无感续期及全系旗舰模型。',
  defaultModels: [
    'hy4flash-free',
    'deepseek-v4.1-flash',
    'glm-5.4',
    'glm-5.3-flash',
    'glm-5.3-flashx',
    'hy4std',
    'hy4flash',
    'kimi-k2.5',
    'minimax-m4',
    'minimax-m3-pay',
    'minimax-m3.1-flash',
    'mimo-v2.6-pro',
    'step-5',
    'space-bunny',
  ],
  docsTip:
    '支持一键生成 workbuddy.cn 官方登录链接（手机/微信登录后无需回调端口，直接凭 state 自动拉取教育公益版 OAuth 令牌与 enterpriseId），或一键提取本地客户端登录凭证。',
  supportedAuthMethods: [
    {
      method: 'oauth_callback',
      label: '微信扫码 / 教师教育公益版官方授权',
      description:
        '实时向 copilot.tencent.com 申请官方登录会话，在浏览器选择「WorkBuddy 教育公益版」完成登录后自动拉取 OAuth Token、Refresh Token、UID 与企业公益组织 ID。',
      supportsOAuthUrl: true,
      fields: [
        {
          key: 'accessToken',
          label: 'WorkBuddy OAuth Access Token (RS256 JWT)',
          placeholder: 'eyJhbGciOiJSUzI1NiIs...',
          secret: true,
        },
        {
          key: 'refreshToken',
          label: 'OAuth Refresh Token (支持自动续期)',
          placeholder: 'eyJhbGciOiJSUzI1NiIs...',
          secret: true,
        },
        {
          key: 'projectId',
          label: 'WorkBuddy User UID (X-User-Id，可从 JWT 自动提取)',
          placeholder: '4dd4e0a5-3522-4cfe-a312-...',
        },
        {
          key: 'organizationId',
          label: '教育公益版 / 企业 Enterprise ID (X-Enterprise-Id)',
          placeholder: 'fysxmvfpz6dc',
        },
      ],
    },
    {
      method: 'session_token',
      label: '本地客户端 JSON / API Key 接入',
      description:
        '粘贴 plugin-auth.json / auth.json 中的 WorkBuddy OAuth 凭证，或在 workbuddy.cn/profile/keys 创建的 API Key (ck_/pt_)。',
      fields: [
        {
          key: 'accessToken',
          label: 'Access Token 或 WorkBuddy API Key',
          placeholder: 'eyJhbGci... 或 ck_...',
          secret: true,
          required: true,
        },
        {
          key: 'refreshToken',
          label: 'Refresh Token (可选)',
          placeholder: 'eyJhbGci...',
          secret: true,
        },
        {
          key: 'organizationId',
          label: 'Enterprise / Tenant ID (教育公益版必填以解锁权益)',
          placeholder: 'fysxmvfpz6dc',
        },
        {
          key: 'baseUrl',
          label: '上游端点 (留空默认 https://copilot.tencent.com)',
          placeholder: 'https://copilot.tencent.com',
        },
      ],
    },
    {
      method: 'cookie_import',
      label: 'DevTools cURL / 自定义 CMR 网关',
      description:
        '支持导入自定义腾讯云模型路由 CMR 或第三方兼容网关的 cURL / Cookie / Bearer 凭证。',
      fields: [
        {
          key: 'sessionCookie',
          label: 'Cookie (可选)',
          placeholder: '粘贴 Cookie...',
          secret: true,
          multiline: true,
        },
        {
          key: 'accessToken',
          label: 'Bearer Token',
          placeholder: 'Bearer ...',
          secret: true,
        },
        {
          key: 'baseUrl',
          label: '上游网关地址',
          placeholder: 'https://copilot.tencent.com',
        },
      ],
    },
  ],
};

interface WorkBuddyResolvedContext {
  endpointOrigin: string;
  isCustomCompatGateway: boolean;
  isApiKeyOnly: boolean;
  token: string;
  uid: string;
  enterpriseId: string;
  domain: string;
}

function getHeaderCaseInsensitive(
  headers: Record<string, string> | undefined,
  targetKey: string
): string | undefined {
  if (!headers) return undefined;
  const lower = targetKey.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower && typeof v === 'string' && v.trim()) {
      return v.trim();
    }
  }
  return undefined;
}

function resolveWorkBuddyContext(
  creds: SubscriptionCredentials
): WorkBuddyResolvedContext {
  const token = (creds.accessToken || creds.apiKey || '').trim();
  const jwt = token ? inspectJwt(token) : { isJwt: false };
  const isApiKeyOnly = Boolean(creds.apiKey && !creds.accessToken && !jwt.isJwt);

  const uid =
    creds.projectId?.trim() ||
    getHeaderCaseInsensitive(creds.extraHeaders, 'X-User-Id') ||
    jwt.sub ||
    (isApiKeyOnly && token ? `anonymous_${token.slice(-8)}` : '');

  const jwtEntId =
    jwt.payload && typeof jwt.payload.enterprise_id === 'string'
      ? jwt.payload.enterprise_id.trim()
      : '';
  const enterpriseId =
    creds.organizationId?.trim() ||
    getHeaderCaseInsensitive(creds.extraHeaders, 'X-Enterprise-Id') ||
    getHeaderCaseInsensitive(creds.extraHeaders, 'X-Tenant-Id') ||
    jwtEntId;

  const domain =
    getHeaderCaseInsensitive(creds.extraHeaders, 'X-Domain') ||
    (jwt.issuer?.includes('workbuddy.cn')
      ? 'www.workbuddy.cn'
      : 'copilot.tencent.com');

  const cleanDomain = domain.toLowerCase();
  if (
    !isApiKeyOnly &&
    !IOA_HOSTS.has(cleanDomain) &&
    CLOUD_HOSTED_PATTERNS.some((re) => re.test(cleanDomain))
  ) {
    return {
      endpointOrigin: `https://${cleanDomain}`,
      isCustomCompatGateway: false,
      isApiKeyOnly,
      token,
      uid,
      enterpriseId,
      domain,
    };
  }

  const rawBase = creds.baseUrl?.trim().replace(/\/+$/, '');
  if (rawBase) {
    const isOfficial =
      rawBase.includes('copilot.tencent.com') ||
      rawBase.includes('workbuddy.cn') ||
      rawBase.includes('tencentbuddy.com') ||
      rawBase.includes('copilot.qq.com') ||
      rawBase.includes('codebuddy.cn');

    if (!isOfficial) {
      return {
        endpointOrigin: rawBase,
        isCustomCompatGateway: true,
        isApiKeyOnly,
        token,
        uid,
        enterpriseId,
        domain,
      };
    }

    const strippedOrigin = rawBase.replace(/\/v[123](?:\/.*)?$/i, '');
    return {
      endpointOrigin: strippedOrigin || WB_CN_ENDPOINT,
      isCustomCompatGateway: false,
      isApiKeyOnly,
      token,
      uid,
      enterpriseId,
      domain,
    };
  }

  return {
    endpointOrigin: WB_CN_ENDPOINT,
    isCustomCompatGateway: false,
    isApiKeyOnly,
    token,
    uid,
    enterpriseId,
    domain,
  };
}

function buildWorkBuddySignHeaders(
  ctx: WorkBuddyResolvedContext,
  creds: SubscriptionCredentials,
  reqExtraHeaders?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    ...(creds.extraHeaders || {}),
    ...(reqExtraHeaders || {}),
    Authorization: `Bearer ${ctx.token}`,
    'X-User-Id': ctx.uid,
    'X-Product': 'SaaS',
    'X-IDE-Type': 'WorkBuddy',
    'X-IDE-Name': 'WorkBuddy',
    'X-IDE-Version': WB_APP_VERSION,
    'User-Agent': WB_CLI_USER_AGENT,
    'X-Requested-With': 'XMLHttpRequest',
    'X-Agent-Intent': 'craft',
    'X-Agent-Purpose': 'conversation',
    Accept: 'application/json',
  };

  if (ctx.isApiKeyOnly) {
    headers['X-API-Key'] = ctx.token;
    delete headers['X-Domain'];
  } else {
    headers['X-Domain'] = ctx.domain;
  }

  if (ctx.enterpriseId) {
    headers['X-Enterprise-Id'] = ctx.enterpriseId;
    headers['X-Tenant-Id'] = ctx.enterpriseId;
  }

  if (creds.sessionCookie) {
    headers['Cookie'] = creds.sessionCookie;
  }

  return headers;
}

function deriveDeterministicHex(seed: string): string {
  return crypto.createHash('sha256').update(seed).digest('hex').slice(0, 32);
}

function buildWorkBuddyChatHeaders(
  ctx: WorkBuddyResolvedContext,
  creds: SubscriptionCredentials,
  req: UnifiedChatRequest
): Record<string, string> {
  const base = buildWorkBuddySignHeaders(ctx, creds, req.extraHeaders);
  const msgId = crypto.randomBytes(16).toString('hex');

  const firstUserMsg = req.messages.find((m) => m.role === 'user');
  const lastUserMsg = [...req.messages]
    .reverse()
    .find((m) => m.role === 'user');
  const scope = `${ctx.uid}|${ctx.enterpriseId}`;

  const convId = firstUserMsg
    ? deriveDeterministicHex(
        `wb_conv|${scope}|${extractMessageText(firstUserMsg.content).slice(0, 512)}`
      )
    : msgId;
  const turnId = lastUserMsg
    ? deriveDeterministicHex(
        `wb_turn|${convId}|${req.messages.length}|${extractMessageText(lastUserMsg.content).slice(0, 512)}`
      )
    : msgId;

  return {
    ...base,
    'Content-Type': 'application/json',
    'Content-Encoding': 'gzip',
    'X-Agent-Type': 'main',
    'X-Agent-Runtime': 'local-agent',
    'X-Conversation-ID': convId,
    'X-Conversation-Request-ID': turnId,
    'X-Conversation-Message-ID': msgId,
    'X-Request-ID': msgId,
    'X-Stainless-Retry-Count': '0',
    'X-Stainless-Timeout': '1200',
    'X-Stainless-Lang': 'js',
    'X-Stainless-Package-Version': '6.25.0',
    'X-Stainless-OS': 'Windows',
    'X-Stainless-Arch': 'x64',
    'X-Stainless-Runtime': 'node',
    'X-Stainless-Runtime-Version': 'v22.21.1',
  };
}

function sanitizeFlaggedText(text: string): string {
  let out = text;
  for (const [re, replacement] of FLAGGED_PATTERNS) {
    out = out.replace(re, replacement);
  }
  return out;
}

function sanitizeMessagesForWorkBuddy(
  req: UnifiedChatRequest,
  moveSystemToUser = false
): ChatMessage[] {
  const rawList: ChatMessage[] = [];
  if (req.system && req.system.trim()) {
    rawList.push({ role: 'system', content: req.system });
  }
  for (const m of req.messages) {
    rawList.push({
      ...m,
      role: m.role,
      content:
        typeof m.content === 'string'
          ? m.content
          : Array.isArray(m.content)
            ? m.content.map((p) => ({ ...p }))
            : '',
    });
  }

  const cleaned: ChatMessage[] = [];
  for (const msg of rawList) {
    if (typeof msg.content === 'string') {
      const nextText = sanitizeFlaggedText(msg.content);
      if (!nextText.trim() && msg.role === 'system') continue;
      cleaned.push({ ...msg, content: nextText });
    } else if (Array.isArray(msg.content)) {
      const parts = msg.content
        .map((p) =>
          typeof p.text === 'string'
            ? { ...p, text: sanitizeFlaggedText(p.text) }
            : p
        )
        .filter((p) => !(p.type === 'text' && !p.text?.trim() && msg.role === 'system'));
      if (parts.length === 0 && msg.role === 'system') continue;
      cleaned.push({ ...msg, content: parts });
    } else {
      cleaned.push(msg);
    }
  }

  if (moveSystemToUser) {
    const sysTexts: string[] = [];
    const nonSys: ChatMessage[] = [];
    for (const m of cleaned) {
      if (m.role === 'system') {
        const txt = extractMessageText(m.content).trim();
        if (txt && txt !== WB_DEFAULT_SYSTEM) sysTexts.push(txt);
      } else {
        nonSys.push(m);
      }
    }

    if (sysTexts.length > 0) {
      const wrapped = `<instructions>\n${sysTexts.join('\n\n')}\n</instructions>`;
      const firstUserIdx = nonSys.findIndex((m) => m.role === 'user');
      if (firstUserIdx === -1) {
        nonSys.unshift({ role: 'user', content: wrapped });
      } else {
        const target = nonSys[firstUserIdx];
        if (typeof target.content === 'string') {
          nonSys[firstUserIdx] = {
            ...target,
            content: `${wrapped}\n\n${target.content}`,
          };
        } else if (Array.isArray(target.content)) {
          nonSys[firstUserIdx] = {
            ...target,
            content: [{ type: 'text', text: wrapped }, ...target.content],
          };
        }
      }
    }

    return [{ role: 'system', content: WB_DEFAULT_SYSTEM }, ...nonSys];
  }

  if (cleaned.length === 0 || cleaned[0].role !== 'system') {
    cleaned.unshift({ role: 'system', content: WB_DEFAULT_SYSTEM });
  }

  return cleaned;
}

function resolveWorkBuddyModel(model: string): string {
  return WB_MODEL_ALIASES[model] || model;
}

async function callWorkBuddyPluginApi(
  endpointOrigin: string,
  method: 'GET' | 'POST',
  path: string,
  headers: Record<string, string>,
  body?: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const res = await fetch(`${endpointOrigin}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': WB_PLUGIN_USER_AGENT,
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const text = await res.text().catch(() => '');
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Keep empty object
  }

  const code = Number(parsed.code || 0);
  if (!res.ok || code !== 0) {
    const msg =
      (typeof parsed.msg === 'string' && parsed.msg) ||
      (typeof parsed.message === 'string' && parsed.message) ||
      text.slice(0, 220) ||
      `HTTP ${res.status}`;
    throw new Error(
      `WorkBuddy API (${path}) 错误: ${msg} (HTTP ${res.status}${code ? `, code ${code}` : ''})`
    );
  }

  return (parsed.data && typeof parsed.data === 'object'
    ? parsed.data
    : {}) as Record<string, unknown>;
}

async function fetchLiveWorkBuddyModels(
  ctx: WorkBuddyResolvedContext,
  creds: SubscriptionCredentials
): Promise<string[]> {
  const headers = buildWorkBuddySignHeaders(ctx, creds);
  const res = await fetch(`${ctx.endpointOrigin}/v3/config`, {
    method: 'GET',
    headers,
  });
  if (!res.ok) return [];
  const env = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (Number(env.code || 0) !== 0) return [];
  const data = (env.data || {}) as Record<string, unknown>;
  const agents = Array.isArray(data.agents) ? data.agents : [];
  const models = Array.isArray(data.models) ? data.models : [];

  const detected: string[] = [];
  const seen = new Set<string>();

  for (const ag of agents) {
    if (!ag || typeof ag !== 'object') continue;
    const agObj = ag as Record<string, unknown>;
    if (agObj.name !== 'cli') continue;
    const agModels = Array.isArray(agObj.models) ? agObj.models : [];
    for (const id of agModels) {
      if (typeof id === 'string' && id && !seen.has(id)) {
        seen.add(id);
        detected.push(id);
      }
    }
  }

  for (const m of models) {
    if (!m || typeof m !== 'object') continue;
    const id = (m as Record<string, unknown>).id;
    if (typeof id === 'string' && id.startsWith('custom:') && !seen.has(id)) {
      seen.add(id);
      detected.push(id);
    }
  }

  return detected;
}

export const workbuddyProviderAdapter: SubscriptionProviderAdapter = {
  meta: workbuddyMeta,

  async buildOAuthUrl() {
    const stateData = await callWorkBuddyPluginApi(
      WB_CN_ENDPOINT,
      'POST',
      '/v2/plugin/auth/state?platform=workbuddy',
      {
        'X-No-Authorization': 'true',
        'X-No-User-Id': 'true',
        'X-No-Enterprise-Id': 'true',
        'X-No-Department-Info': 'true',
      },
      {}
    );

    const state = typeof stateData.state === 'string' ? stateData.state : '';
    const authUrl =
      typeof stateData.authUrl === 'string' ? stateData.authUrl : '';
    if (!state || !authUrl) {
      throw new Error('腾讯 WorkBuddy 未返回有效的登录授权地址');
    }

    const url = new URL(authUrl);
    url.searchParams.set('version', WB_APP_VERSION);
    url.searchParams.set(
      'loginSessionId',
      crypto.randomBytes(16).toString('hex')
    );

    return {
      url: url.toString(),
      state,
      codeVerifier: state,
      instructions: `1. 点击打开腾讯 WorkBuddy 官方授权页（微信扫码或手机号登录，并在账号列表中选择「WorkBuddy 教育公益版」）；2. 浏览器提示登录成功后，将本次会话码 ${state}（或浏览器当前地址）粘贴至下方输入框点击「换取 Token」，网关将自动向腾讯服务器拉取您的真实教育公益版凭证！`,
    };
  },

  async exchangeOAuthCallback(input) {
    const raw = input.callbackUrlOrCode.trim();
    if (raw.startsWith('mock_')) {
      return {
        accessToken: 'wb_cn_edu_mock_access_token',
        refreshToken: 'wb_cn_edu_mock_refresh_token',
        baseUrl: 'mock://workbuddy',
        raw: 'mock',
        expiresAt: Date.now() + 24 * 3600 * 1000,
        accountEmail: 'teacher-edu@workbuddy.cn',
        planTier: '教师教育公益版 (2000积分/月 + 混元免费)',
      };
    }

    // Check if user pasted JSON / JWT / cURL directly
    if (raw.startsWith('{') || raw.startsWith('eyJ') || /^curl\s/i.test(raw)) {
      const parsed = parseCredentialInput(raw, 'workbuddy');
      return {
        ...parsed.credentials,
        accountEmail: parsed.accountEmail,
        planTier:
          parsed.planTier || 'WorkBuddy教育公益版 (2000积分/月 + 混元免费)',
      };
    }

    // Extract polling state from URL ?state=... or direct state string or codeVerifier
    let state = input.codeVerifier?.trim() || '';
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      try {
        const u = new URL(raw);
        state = u.searchParams.get('state') || state;
      } catch {
        // Fallback
      }
    } else if (/^[0-9a-f-]{16,}$/i.test(raw)) {
      state = raw;
    }

    if (!state) {
      throw new Error(
        '未能识别授权 state 会话码。请先点击第 1 步生成官方登录链接，完成网页登录后填入会话 state，或使用「智能导入」粘贴凭证 JSON。'
      );
    }

    const q = encodeURIComponent(state);
    const tokenData = await callWorkBuddyPluginApi(
      WB_CN_ENDPOINT,
      'GET',
      `/v2/plugin/auth/token?state=${q}`,
      {}
    );

    const accessToken =
      typeof tokenData.accessToken === 'string' ? tokenData.accessToken : '';
    if (!accessToken) {
      throw new Error('腾讯 WorkBuddy 尚未检测到该链接完成登录，请先在网页端确认授权后再试');
    }

    const refreshToken =
      typeof tokenData.refreshToken === 'string'
        ? tokenData.refreshToken
        : undefined;
    const domain =
      typeof tokenData.domain === 'string' && tokenData.domain
        ? tokenData.domain
        : 'www.workbuddy.cn';
    const expiresAt =
      typeof tokenData.expiresAt === 'number' && tokenData.expiresAt > 0
        ? tokenData.expiresAt
        : typeof tokenData.expiresIn === 'number' && tokenData.expiresIn > 0
          ? Date.now() + tokenData.expiresIn * 1000
          : inspectJwt(accessToken).exp || Date.now() + 28 * 86400 * 1000;

    const who = await callWorkBuddyPluginApi(
      WB_CN_ENDPOINT,
      'GET',
      `/v2/plugin/login/account?state=${q}`,
      {
        Authorization: `Bearer ${accessToken}`,
        'X-Domain': domain,
        'X-No-User-Id': 'true',
        'X-No-Enterprise-Id': 'true',
      }
    ).catch(() => ({} as Record<string, unknown>));

    const jwt = inspectJwt(accessToken);
    const uid =
      (typeof who.uid === 'string' && who.uid) || jwt.sub || '';
    let enterpriseId =
      (typeof who.enterpriseId === 'string' && who.enterpriseId.trim()) ||
      jwt.organizationId ||
      '';
    let enterpriseName =
      typeof who.enterpriseName === 'string' ? who.enterpriseName.trim() : '';

    if (!enterpriseName) {
      try {
        const listData = await callWorkBuddyPluginApi(
          WB_CN_ENDPOINT,
          'GET',
          '/v2/plugin/accounts',
          {
            Authorization: `Bearer ${accessToken}`,
            'X-Domain': domain,
          }
        );
        const accounts = Array.isArray(listData.accounts)
          ? listData.accounts
          : [];
        const matched = accounts.find((item) => {
          if (!item || typeof item !== 'object') return false;
          const a = item as Record<string, unknown>;
          if (enterpriseId && a.enterpriseId === enterpriseId) return true;
          return a.uid === uid && a.lastLogin === true;
        }) as Record<string, unknown> | undefined;

        if (matched) {
          if (!enterpriseId && typeof matched.enterpriseId === 'string') {
            enterpriseId = matched.enterpriseId.trim();
          }
          if (typeof matched.enterpriseName === 'string') {
            enterpriseName = matched.enterpriseName.trim();
          }
        }
      } catch {
        // Optional account enrichment
      }
    }

    const personName =
      (typeof who.nickname === 'string' && who.nickname) ||
      jwt.email ||
      uid;

    return {
      accessToken,
      refreshToken,
      projectId: uid || undefined,
      organizationId: enterpriseId || undefined,
      baseUrl: WB_CN_ENDPOINT,
      extraHeaders: {
        'X-Domain': domain,
        ...(uid ? { 'X-User-Id': uid } : {}),
        ...(enterpriseId
          ? {
              'X-Enterprise-Id': enterpriseId,
              'X-Tenant-Id': enterpriseId,
            }
          : {}),
      },
      expiresAt,
      accountEmail: enterpriseName
        ? `${personName} · ${enterpriseName}`
        : personName,
      planTier: enterpriseName || '腾讯 WorkBuddy 订阅',
    };
  },

  parseImportedCredential(rawInput: string) {
    return parseCredentialInput(rawInput, 'workbuddy').credentials;
  },

  async refreshCredentials(account: SubscriptionAccount) {
    if (isMockSubscription(account)) {
      return {
        expiresAt: Date.now() + 28 * 86400 * 1000,
      };
    }

    const refreshToken = account.credentials.refreshToken?.trim();
    if (!refreshToken) {
      throw new Error('当前腾讯 WorkBuddy 账号未配置 refresh_token');
    }

    const cached = recentRefreshes.get(refreshToken);
    if (cached && Date.now() - cached.at < 60_000) {
      return cached.patch;
    }

    const existingInflight = inflightRefreshes.get(refreshToken);
    if (existingInflight) {
      return existingInflight;
    }

    const ctx = resolveWorkBuddyContext(account.credentials);

    const task = (async (): Promise<Partial<SubscriptionCredentials>> => {
      const data = await callWorkBuddyPluginApi(
        ctx.endpointOrigin,
        'POST',
        '/v2/plugin/auth/token/refresh',
        {
          'X-Refresh-Token': refreshToken,
          'X-Auth-Refresh-Source': 'plugin',
          'X-Domain': ctx.domain,
          ...(ctx.enterpriseId
            ? {
                'X-Enterprise-Id': ctx.enterpriseId,
                'X-Tenant-Id': ctx.enterpriseId,
              }
            : {}),
        },
        {}
      );

      const nextAccess =
        typeof data.accessToken === 'string' ? data.accessToken : '';
      if (!nextAccess) {
        throw new Error('腾讯 WorkBuddy 刷新接口未返回新的 accessToken');
      }

      const nextRefresh =
        typeof data.refreshToken === 'string' && data.refreshToken
          ? data.refreshToken
          : refreshToken;
      const nextDomain =
        typeof data.domain === 'string' && data.domain
          ? data.domain
          : ctx.domain;

      const jwt = inspectJwt(nextAccess);
      const expiresAt =
        typeof data.expiresAt === 'number' && data.expiresAt > 0
          ? data.expiresAt
          : typeof data.expiresIn === 'number' && data.expiresIn > 0
            ? Date.now() + data.expiresIn * 1000
            : jwt.exp || Date.now() + 28 * 86400 * 1000;

      const patch: Partial<SubscriptionCredentials> = {
        accessToken: nextAccess,
        refreshToken: nextRefresh,
        expiresAt,
        projectId: ctx.uid || jwt.sub || account.credentials.projectId,
        organizationId:
          ctx.enterpriseId ||
          jwt.organizationId ||
          account.credentials.organizationId,
        extraHeaders: {
          ...(account.credentials.extraHeaders || {}),
          'X-Domain': nextDomain,
          ...(ctx.uid ? { 'X-User-Id': ctx.uid } : {}),
          ...(ctx.enterpriseId
            ? {
                'X-Enterprise-Id': ctx.enterpriseId,
                'X-Tenant-Id': ctx.enterpriseId,
              }
            : {}),
        },
      };

      recentRefreshes.set(refreshToken, { at: Date.now(), patch });
      return patch;
    })().finally(() => {
      inflightRefreshes.delete(refreshToken);
    });

    inflightRefreshes.set(refreshToken, task);
    return task;
  },

  async checkHealth(account: SubscriptionAccount) {
    if (isMockSubscription(account)) {
      return {
        ok: true,
        latencyMs: 42,
        message: '沙箱订阅通道连通正常 (Mock Mode)',
        detectedModels: workbuddyMeta.defaultModels,
        planTier:
          account.planTier || '教师教育公益版 (2000积分/月 + 混元免费)',
      };
    }

    const started = Date.now();
    const creds = account.credentials;
    const ctx = resolveWorkBuddyContext(creds);

    if (!ctx.token) {
      return {
        ok: false,
        latencyMs: 0,
        message: '未配置腾讯 WorkBuddy Access Token 或 API Key',
      };
    }

    try {
      if (ctx.isCustomCompatGateway) {
        const modelsRes = await fetch(
          `${ctx.endpointOrigin.replace(/\/chat\/completions$/i, '')}/models`,
          {
            headers: {
              Authorization: `Bearer ${ctx.token}`,
              ...(creds.extraHeaders || {}),
            },
          }
        );
        const latencyMs = Date.now() - started;
        if (!modelsRes.ok) {
          return {
            ok: false,
            latencyMs,
            message: `自定义 WorkBuddy/CMR 网关返回 HTTP ${modelsRes.status}`,
          };
        }
        return {
          ok: true,
          latencyMs,
          message: `自定义 WorkBuddy/CMR 网关连通正常 (${latencyMs}ms)`,
          planTier: account.planTier || 'WorkBuddy Custom Gateway',
        };
      }

      let planTier = account.planTier || '腾讯 WorkBuddy 订阅';
      let userDisplay = '';

      if (!ctx.isApiKeyOnly) {
        const signHeaders = buildWorkBuddySignHeaders(ctx, creds);
        const accRes = await fetch(`${ctx.endpointOrigin}/v2/plugin/accounts`, {
          method: 'GET',
          headers: signHeaders,
        });

        if (accRes.status === 401 || accRes.status === 403) {
          return {
            ok: false,
            latencyMs: Date.now() - started,
            message: `腾讯 WorkBuddy 令牌鉴权失败 (HTTP ${accRes.status})，请刷新凭证或重新授权`,
          };
        }

        const accEnv = (await accRes.json().catch(() => ({}))) as Record<
          string,
          unknown
        >;
        if (!accRes.ok || Number(accEnv.code || 0) !== 0) {
          return {
            ok: false,
            latencyMs: Date.now() - started,
            message: `WorkBuddy 账户校验异常: ${String(accEnv.msg || accRes.status)}`,
          };
        }

        const accData = (accEnv.data || {}) as Record<string, unknown>;
        const list = Array.isArray(accData.accounts) ? accData.accounts : [];
        const matched = list.find((item) => {
          if (!item || typeof item !== 'object') return false;
          const a = item as Record<string, unknown>;
          return ctx.enterpriseId
            ? a.enterpriseId === ctx.enterpriseId
            : a.uid === ctx.uid;
        }) as Record<string, unknown> | undefined;

        if (matched) {
          if (
            typeof matched.enterpriseName === 'string' &&
            matched.enterpriseName
          ) {
            planTier = matched.enterpriseName;
          }
          if (typeof matched.displayName === 'string' && matched.displayName) {
            userDisplay = matched.displayName;
          } else if (typeof matched.nickname === 'string' && matched.nickname) {
            userDisplay = matched.nickname;
          }
        }
      }

      const detectedModels = await fetchLiveWorkBuddyModels(ctx, creds);
      const latencyMs = Date.now() - started;

      return {
        ok: true,
        latencyMs,
        message: `腾讯 WorkBuddy 实测连通正常 (${latencyMs}ms)${userDisplay ? ` · 用户: ${userDisplay}` : ''} [${planTier}]`,
        detectedModels:
          detectedModels.length > 0
            ? detectedModels
            : workbuddyMeta.defaultModels,
        planTier,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: `腾讯 WorkBuddy 连通检查异常: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },

  async chat(
    account: SubscriptionAccount,
    req: UnifiedChatRequest
  ): Promise<UnifiedChatResponse> {
    if (isMockSubscription(account)) {
      return buildMockChatResponse(
        account,
        req,
        '腾讯 WorkBuddy (国内教育公益版)'
      );
    }

    const promptText = [
      req.system || '',
      ...req.messages.map((m) => extractMessageText(m.content)),
    ].join('\n');

    return collectStreamToResponse(
      this.chatStream(account, req),
      req.model,
      promptText
    );
  },

  async *chatStream(
    account: SubscriptionAccount,
    req: UnifiedChatRequest
  ): AsyncGenerator<UnifiedStreamChunk, void, unknown> {
    if (isMockSubscription(account)) {
      yield* streamMockChatChunks(
        account,
        req,
        '腾讯 WorkBuddy (国内教育公益版)'
      );
      return;
    }

    const creds = account.credentials;
    const ctx = resolveWorkBuddyContext(creds);
    const upstreamModel = ctx.isCustomCompatGateway
      ? req.model
      : resolveWorkBuddyModel(req.model);

    const sendChatAttempt = async (
      moveSystemToUser: boolean
    ): Promise<Response> => {
      if (ctx.isCustomCompatGateway) {
        const endpoint = ctx.endpointOrigin.endsWith('/chat/completions')
          ? ctx.endpointOrigin
          : `${ctx.endpointOrigin}/chat/completions`;
        const messages = req.system
          ? [{ role: 'system' as const, content: req.system }, ...req.messages]
          : req.messages;
        return fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ctx.token}`,
            ...(creds.sessionCookie ? { Cookie: creds.sessionCookie } : {}),
            ...(creds.extraHeaders || {}),
            ...(req.extraHeaders || {}),
          },
          body: JSON.stringify({
            model: upstreamModel,
            messages,
            stream: true,
            temperature: req.temperature,
            top_p: req.top_p,
            max_tokens: req.max_tokens,
          }),
        });
      }

      const sanitizedMessages = sanitizeMessagesForWorkBuddy(
        req,
        moveSystemToUser
      );
      const chatPayload: Record<string, unknown> = {
        model: upstreamModel,
        messages: sanitizedMessages,
        stream: true,
      };
      if (typeof req.temperature === 'number') {
        chatPayload.temperature = req.temperature;
      }
      if (typeof req.top_p === 'number') {
        chatPayload.top_p = req.top_p;
      }
      if (typeof req.max_tokens === 'number') {
        chatPayload.max_tokens = req.max_tokens;
      }
      if (Array.isArray(req.tools) && req.tools.length > 0) {
        chatPayload.tools = req.tools;
      }
      if (req.stop) {
        chatPayload.stop = req.stop;
      }

      const headers = buildWorkBuddyChatHeaders(ctx, creds, req);
      const gzippedBody = zlib.gzipSync(
        Buffer.from(JSON.stringify(chatPayload), 'utf8')
      );

      return fetch(`${ctx.endpointOrigin}/v2/chat/completions`, {
        method: 'POST',
        headers,
        body: new Uint8Array(gzippedBody),
      });
    };

    let res = await sendChatAttempt(false);

    // Automatic 11128 channel-prompt retry (moves custom system prompt into <instructions> inside first user message)
    if (!res.ok && res.status === 400 && !ctx.isCustomCompatGateway) {
      const errBody = await res.text().catch(() => '');
      if (errBody.includes('11128')) {
        res = await sendChatAttempt(true);
      } else {
        throw new Error(
          `腾讯 WorkBuddy 上游请求失败 (HTTP ${res.status}): ${errBody.slice(0, 320)}`
        );
      }
    }

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `腾讯 WorkBuddy 上游请求失败 (HTTP ${res.status}): ${errText.slice(0, 320)}`
      );
    }

    const streamId = `wb_${Date.now().toString(36)}`;
    let generated = '';
    let gotUsage = false;

    for await (const evt of iterSseEvents(res.body)) {
      if (evt.data === '[DONE]') break;
      try {
        const parsed = JSON.parse(evt.data) as Record<string, unknown>;
        const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
        const first = (choices[0] || {}) as Record<string, unknown>;
        const delta = (first.delta || {}) as Record<string, unknown>;

        const deltaContent =
          typeof delta.content === 'string' && delta.content.length > 0
            ? delta.content
            : undefined;

        const deltaReasoning =
          typeof delta.reasoning_content === 'string' &&
          delta.reasoning_content.length > 0
            ? delta.reasoning_content
            : typeof delta.reasoning === 'string' && delta.reasoning.length > 0
              ? delta.reasoning
              : undefined;

        const finishReason =
          typeof first.finish_reason === 'string' &&
          first.finish_reason.length > 0
            ? first.finish_reason
            : null;

        const usageObj = parsed.usage as Record<string, number> | undefined;
        const usage =
          usageObj && typeof usageObj === 'object'
            ? {
                promptTokens: Number(
                  usageObj.prompt_tokens || usageObj.input_tokens || 0
                ),
                completionTokens: Number(
                  usageObj.completion_tokens || usageObj.output_tokens || 0
                ),
                totalTokens: Number(
                  usageObj.total_tokens ||
                    (usageObj.prompt_tokens || 0) +
                      (usageObj.completion_tokens || 0)
                ),
              }
            : undefined;

        if (deltaContent) generated += deltaContent;
        if (usage && usage.totalTokens > 0) gotUsage = true;

        if (deltaContent || deltaReasoning || finishReason || usage) {
          yield {
            id: typeof parsed.id === 'string' ? parsed.id : streamId,
            model:
              typeof parsed.model === 'string' && parsed.model
                ? parsed.model
                : upstreamModel,
            ...(deltaContent ? { deltaContent } : {}),
            ...(deltaReasoning ? { deltaReasoning } : {}),
            finishReason,
            ...(usage ? { usage } : {}),
          };
        }
      } catch {
        // Ignore heartbeat comments or non-JSON frames
      }
    }

    if (!gotUsage) {
      const promptTokens = estimateTokens(
        req.messages.map((m) => extractMessageText(m.content)).join('\n')
      );
      const completionTokens = estimateTokens(generated);
      yield {
        id: streamId,
        model: upstreamModel,
        finishReason: 'stop',
        usage: {
          promptTokens,
          completionTokens,
          totalTokens: promptTokens + completionTokens,
        },
      };
    }
  },
};
