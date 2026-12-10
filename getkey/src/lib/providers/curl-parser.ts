import crypto from 'crypto';
import type {
  ChatMessage,
  ProviderId,
  SubscriptionAccount,
  SubscriptionCredentials,
  UnifiedChatRequest,
  UnifiedChatResponse,
  UnifiedStreamChunk,
} from '@/types';

export interface JwtInspection {
  isJwt: boolean;
  payload?: Record<string, unknown>;
  email?: string;
  exp?: number;
  sub?: string;
  planTier?: string;
  organizationId?: string;
  issuer?: string;
}

export interface ParsedCurlCommand {
  url?: string;
  baseUrl?: string;
  method?: string;
  headers: Record<string, string>;
  cookies?: string;
  body?: string;
}

export interface ParsedCredentialResult {
  credentials: Partial<SubscriptionCredentials>;
  detectedProvider?: ProviderId;
  accountEmail?: string;
  planTier?: string;
  oauthCode?: string;
  oauthState?: string;
  summary: string;
}

const IGNORED_BROWSER_HEADERS = new Set([
  'accept',
  'accept-encoding',
  'accept-language',
  'cache-control',
  'connection',
  'content-length',
  'content-type',
  'dnt',
  'host',
  'origin',
  'pragma',
  'priority',
  'referer',
  'sec-ch-ua',
  'sec-ch-ua-arch',
  'sec-ch-ua-bitness',
  'sec-ch-ua-full-version',
  'sec-ch-ua-full-version-list',
  'sec-ch-ua-mobile',
  'sec-ch-ua-model',
  'sec-ch-ua-platform',
  'sec-ch-ua-platform-version',
  'sec-fetch-dest',
  'sec-fetch-mode',
  'sec-fetch-site',
  'sec-fetch-user',
  'te',
  'upgrade-insecure-requests',
]);

export function generateOAuthState(prefix = 'gk'): string {
  return `${prefix}_${crypto.randomBytes(16).toString('hex')}`;
}

export function generatePkcePair(): {
  codeVerifier: string;
  codeChallenge: string;
} {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  return { codeVerifier, codeChallenge };
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLen);
    const decoded = Buffer.from(padded, 'base64').toString('utf8');
    const parsed: unknown = JSON.parse(decoded);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export function inspectJwt(token: string): JwtInspection {
  const clean = token.trim();
  const parts = clean.split('.');
  if (parts.length !== 3 || !clean.startsWith('eyJ')) {
    return { isJwt: false };
  }
  const payload = decodeBase64UrlJson(parts[1]);
  if (!payload) {
    return { isJwt: false };
  }

  let email: string | undefined;
  if (typeof payload.email === 'string' && payload.email) {
    email = payload.email;
  } else if (
    typeof payload.preferred_username === 'string' &&
    payload.preferred_username.includes('@')
  ) {
    email = payload.preferred_username;
  } else if (typeof payload.upn === 'string' && payload.upn.includes('@')) {
    email = payload.upn;
  } else if (
    payload['https://api.openai.com/profile'] &&
    typeof payload['https://api.openai.com/profile'] === 'object'
  ) {
    const prof = payload['https://api.openai.com/profile'] as Record<
      string,
      unknown
    >;
    if (typeof prof.email === 'string') {
      email = prof.email;
    }
  }

  let exp: number | undefined;
  if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
    exp = payload.exp < 1e12 ? payload.exp * 1000 : payload.exp;
  }

  let planTier: string | undefined;
  let organizationId: string | undefined;
  if (typeof payload.enterprise_id === 'string' && payload.enterprise_id) {
    organizationId = payload.enterprise_id;
  }
  if (
    payload['https://api.openai.com/auth'] &&
    typeof payload['https://api.openai.com/auth'] === 'object'
  ) {
    const authClaim = payload['https://api.openai.com/auth'] as Record<
      string,
      unknown
    >;
    if (typeof authClaim.chatgpt_plan_type === 'string') {
      const rawPlan = authClaim.chatgpt_plan_type;
      planTier = `ChatGPT ${rawPlan.charAt(0).toUpperCase()}${rawPlan.slice(1)}`;
    }
    if (typeof authClaim.chatgpt_account_id === 'string') {
      organizationId = authClaim.chatgpt_account_id;
    }
  } else if (typeof payload.plan === 'string') {
    planTier = payload.plan;
  } else if (typeof payload.tier === 'string') {
    planTier = payload.tier;
  }

  const sub = typeof payload.sub === 'string' ? payload.sub : undefined;
  const issuer = typeof payload.iss === 'string' ? payload.iss : undefined;

  if (!email && issuer?.includes('workbuddy')) {
    if (typeof payload.name === 'string' && payload.name.trim()) {
      email = payload.name.trim();
    } else if (typeof payload.nickname === 'string' && payload.nickname.trim()) {
      email = payload.nickname.trim();
    }
  }

  return {
    isJwt: true,
    payload,
    email,
    exp,
    sub,
    planTier,
    organizationId,
    issuer,
  };
}

export function deriveBaseUrlFromEndpoint(rawUrl: string): string | undefined {
  try {
    const u = new URL(rawUrl);
    const pathname = u.pathname.replace(/\/+$/, '');

    if (u.hostname.includes('generativelanguage.googleapis.com')) {
      return `${u.protocol}//${u.host}`;
    }

    const stripPatterns = [
      /\/chat\/completions$/i,
      /\/completions$/i,
      /\/responses$/i,
      /\/messages$/i,
      /\/models(?:\/.*)?$/i,
      /\/chat$/i,
    ];

    let basePath = pathname;
    for (const pattern of stripPatterns) {
      if (pattern.test(basePath)) {
        basePath = basePath.replace(pattern, '');
        break;
      }
    }

    return `${u.protocol}//${u.host}${basePath}`;
  } catch {
    return undefined;
  }
}

const KNOWN_PROVIDER_IDS = new Set<string>([
  'workbuddy',
  'deepseek',
  'kimi',
  'glm',
  'qwen',
  'doubao',
  'minimax',
  'ernie',
  'spark',
  'stepfun',
  'yi',
  'baichuan',
  'gemini',
  'chatgpt',
  'claude',
  'copilot',
  'cursor',
  'grok',
  'perplexity',
  'mistral',
  'poe',
  'codebuddy_global',
  'custom',
]);

function detectProviderFromUrl(rawUrl: string): ProviderId | undefined {
  const lower = rawUrl.toLowerCase();
  if (
    lower.includes('workbuddy.cn') ||
    lower.includes('copilot.tencent.com') ||
    lower.includes('cmr.ccs.tencentyun.com')
  ) {
    return 'workbuddy';
  }
  if (lower.includes('codebuddy.ai')) {
    return 'codebuddy_global';
  }
  if (lower.includes('deepseek.com')) {
    return 'deepseek';
  }
  if (lower.includes('kimi.com') || lower.includes('moonshot.cn')) {
    return 'kimi';
  }
  if (lower.includes('chatglm.cn') || lower.includes('bigmodel.cn')) {
    return 'glm';
  }
  if (
    lower.includes('tongyi.aliyun.com') ||
    lower.includes('dashscope.aliyuncs.com') ||
    lower.includes('qwen.ai')
  ) {
    return 'qwen';
  }
  if (
    lower.includes('doubao.com') ||
    lower.includes('trae.com.cn') ||
    lower.includes('volces.com')
  ) {
    return 'doubao';
  }
  if (lower.includes('hailuoai.com') || lower.includes('minimax.chat') || lower.includes('minimaxi.com')) {
    return 'minimax';
  }
  if (lower.includes('yiyan.baidu.com') || lower.includes('baidubce.com')) {
    return 'ernie';
  }
  if (lower.includes('xfyun.cn') || lower.includes('xf-yun.com')) {
    return 'spark';
  }
  if (lower.includes('yuewen.cn') || lower.includes('stepfun.com')) {
    return 'stepfun';
  }
  if (lower.includes('siliconflow.cn') || lower.includes('lingyiwanwu.com')) {
    return 'yi';
  }
  if (lower.includes('yuanbao.tencent.com') || lower.includes('baichuan-ai.com')) {
    return 'baichuan';
  }
  if (
    lower.includes('googleapis.com') ||
    lower.includes('gemini.google.com') ||
    lower.includes('clients6.google.com') ||
    lower.includes('cloudcode-pa.googleapis.com')
  ) {
    return 'gemini';
  }
  if (lower.includes('chatgpt.com') || lower.includes('openai.com')) {
    return 'chatgpt';
  }
  if (lower.includes('anthropic.com') || lower.includes('claude.ai')) {
    return 'claude';
  }
  if (lower.includes('githubcopilot.com') || lower.includes('api.github.com/copilot')) {
    return 'copilot';
  }
  if (lower.includes('cursor.com') || lower.includes('cursor.sh') || lower.includes('codeium.com')) {
    return 'cursor';
  }
  if (lower.includes('grok.com') || lower.includes('api.x.ai')) {
    return 'grok';
  }
  if (lower.includes('perplexity.ai')) {
    return 'perplexity';
  }
  if (lower.includes('mistral.ai')) {
    return 'mistral';
  }
  if (lower.includes('poe.com')) {
    return 'poe';
  }
  return undefined;
}

function detectProviderFromCookie(cookie: string): ProviderId | undefined {
  if (
    cookie.includes('__Secure-1PSID') ||
    cookie.includes('__Secure-1PSIDTS')
  ) {
    return 'gemini';
  }
  if (
    cookie.includes('__Secure-next-auth.session-token') ||
    cookie.includes('oai-did')
  ) {
    return 'chatgpt';
  }
  if (cookie.includes('sessionKey=sk-ant-') || cookie.includes('claude')) {
    return 'claude';
  }
  if (cookie.includes('WorkosCursorSessionToken')) {
    return 'cursor';
  }
  if (cookie.includes('chatglm_refresh_token') || cookie.includes('chatglm_token')) {
    return 'glm';
  }
  if (cookie.includes('tongyi_sso_ticket')) {
    return 'qwen';
  }
  if (cookie.includes('BDUSS')) {
    return 'ernie';
  }
  if (cookie.includes('hy_token') || cookie.includes('hy_user')) {
    return 'baichuan';
  }
  if (cookie.includes('kimi-auth')) {
    return 'kimi';
  }
  if (/(?:^|;\s*)p-b=/.test(cookie)) {
    return 'poe';
  }
  if (
    cookie.toLowerCase().includes('workbuddy') ||
    cookie.toLowerCase().includes('tencent')
  ) {
    return 'workbuddy';
  }
  if (cookie.toLowerCase().includes('codebuddy')) {
    return 'codebuddy_global';
  }
  return undefined;
}

function tokenizeShellArgs(command: string): string[] {
  const normalized = command
    .replace(/\\\r?\n/g, ' ')
    .replace(/\^\r?\n/g, ' ')
    .replace(/`\r?\n/g, ' ')
    .replace(/\^"/g, '"')
    .replace(/\^%/g, '%');

  const tokens: string[] = [];
  let current = '';
  let quote: "'" | '"' | null = null;
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];

    if (!quote && ch === '$' && normalized[i + 1] === "'") {
      quote = "'";
      i += 2;
      continue;
    }

    if (!quote && (ch === "'" || ch === '"')) {
      quote = ch;
      i++;
      continue;
    }

    if (quote && ch === quote) {
      quote = null;
      i++;
      continue;
    }

    if (quote === '"' && ch === '\\' && i + 1 < normalized.length) {
      const next = normalized[i + 1];
      if (next === '"' || next === '\\' || next === '$') {
        current += next;
        i += 2;
        continue;
      }
    }

    if (!quote && /\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      i++;
      continue;
    }

    current += ch;
    i++;
  }

  if (current.length > 0) {
    tokens.push(current);
  }

  return tokens;
}

export function parseCurlCommand(curlText: string): ParsedCurlCommand {
  const args = tokenizeShellArgs(curlText.trim());
  const headers: Record<string, string> = {};
  let url: string | undefined;
  let method: string | undefined;
  let cookies: string | undefined;
  let body: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (i === 0 && /^curl(?:\.exe)?$/i.test(arg)) {
      continue;
    }

    if ((arg === '-H' || arg === '--header') && i + 1 < args.length) {
      const headerLine = args[++i];
      const colonIdx = headerLine.indexOf(':');
      if (colonIdx > 0) {
        const name = headerLine.slice(0, colonIdx).trim();
        const val = headerLine.slice(colonIdx + 1).trim();
        headers[name] = val;
      }
      continue;
    }

    if ((arg === '-b' || arg === '--cookie') && i + 1 < args.length) {
      cookies = args[++i].trim();
      continue;
    }

    if (
      (arg === '-X' || arg === '--request') &&
      i + 1 < args.length
    ) {
      method = args[++i].toUpperCase();
      continue;
    }

    if (
      (arg === '-d' ||
        arg === '--data' ||
        arg === '--data-raw' ||
        arg === '--data-binary') &&
      i + 1 < args.length
    ) {
      body = args[++i];
      if (!method) method = 'POST';
      continue;
    }

    if (arg === '--url' && i + 1 < args.length) {
      url = args[++i];
      continue;
    }

    if (!arg.startsWith('-') && /^https?:\/\//i.test(arg)) {
      url = arg;
    }
  }

  return {
    url,
    baseUrl: url ? deriveBaseUrlFromEndpoint(url) : undefined,
    method,
    headers,
    cookies,
    body,
  };
}

export function parseCredentialInput(
  rawInput: string,
  providerHint?: ProviderId
): ParsedCredentialResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      credentials: {},
      detectedProvider: providerHint,
      summary: '输入为空，未提取到凭证字段',
    };
  }

  // 1. Mock / Sandbox mode
  if (trimmed === 'mock' || trimmed.startsWith('mock://')) {
    const mockTarget = trimmed.startsWith('mock://')
      ? trimmed.slice('mock://'.length).split('/')[0]
      : providerHint || 'workbuddy';
    const detectedProvider: ProviderId = KNOWN_PROVIDER_IDS.has(mockTarget)
      ? (mockTarget as ProviderId)
      : providerHint || 'workbuddy';
    return {
      credentials: {
        baseUrl: trimmed.startsWith('mock://')
          ? trimmed
          : `mock://${detectedProvider}`,
        raw: 'mock',
      },
      detectedProvider,
      planTier: 'Sandbox Pro Subscription',
      summary: `已配置沙箱模拟订阅通道 (mock://${detectedProvider})`,
    };
  }

  // 2. cURL command
  if (/^\s*curl(?:\.exe)?\s+/i.test(trimmed)) {
    const parsedCurl = parseCurlCommand(trimmed);
    const credentials: Partial<SubscriptionCredentials> = {};
    const extraHeaders: Record<string, string> = {};
    let detectedProvider =
      (parsedCurl.url ? detectProviderFromUrl(parsedCurl.url) : undefined) ||
      providerHint;
    let accountEmail: string | undefined;
    let planTier: string | undefined;
    const summaryParts: string[] = [];

    if (parsedCurl.baseUrl) {
      credentials.baseUrl = parsedCurl.baseUrl;
      summaryParts.push(`Base URL (${parsedCurl.baseUrl})`);
    }

    if (parsedCurl.cookies) {
      credentials.sessionCookie = parsedCurl.cookies;
      detectedProvider =
        detectProviderFromCookie(parsedCurl.cookies) || detectedProvider;
      summaryParts.push('Cookie');
    }

    for (const [rawKey, val] of Object.entries(parsedCurl.headers)) {
      const lowerKey = rawKey.toLowerCase();
      if (lowerKey === 'authorization') {
        const bearerMatch = val.match(/^Bearer\s+(.+)$/i);
        const token = (bearerMatch ? bearerMatch[1] : val).trim();
        if (token.startsWith('sk-ant-api')) {
          credentials.apiKey = token;
          detectedProvider = detectedProvider || 'claude';
          summaryParts.push('Anthropic API Key');
        } else {
          credentials.accessToken = token;
          summaryParts.push('Bearer Token');
          const jwt = inspectJwt(token);
          if (jwt.isJwt) {
            accountEmail = jwt.email || accountEmail;
            planTier = jwt.planTier || planTier;
            if (jwt.exp) credentials.expiresAt = jwt.exp;
            if (jwt.organizationId) {
              credentials.organizationId = jwt.organizationId;
            }
            if (!detectedProvider && jwt.issuer) {
              if (jwt.issuer.includes('openai')) detectedProvider = 'chatgpt';
              else if (jwt.issuer.includes('google'))
                detectedProvider = 'gemini';
            }
          }
        }
      } else if (lowerKey === 'cookie') {
        credentials.sessionCookie = credentials.sessionCookie
          ? `${credentials.sessionCookie}; ${val}`
          : val;
        detectedProvider = detectProviderFromCookie(val) || detectedProvider;
        if (!summaryParts.includes('Cookie')) summaryParts.push('Cookie');
      } else if (lowerKey === 'x-goog-api-key') {
        credentials.apiKey = val;
        detectedProvider = 'gemini';
        summaryParts.push('Gemini API Key');
      } else if (lowerKey === 'x-api-key') {
        credentials.apiKey = val;
        if (val.startsWith('sk-ant-')) detectedProvider = 'claude';
        summaryParts.push('X-API-Key');
      } else if (lowerKey === 'x-goog-user-project') {
        credentials.projectId = val;
      } else if (
        lowerKey === 'chatgpt-account-id' ||
        lowerKey === 'openai-organization' ||
        lowerKey === 'x-workspace-id'
      ) {
        credentials.organizationId = val;
        extraHeaders[rawKey] = val;
      } else if (!IGNORED_BROWSER_HEADERS.has(lowerKey)) {
        extraHeaders[rawKey] = val;
      }
    }

    if (Object.keys(extraHeaders).length > 0) {
      credentials.extraHeaders = extraHeaders;
      summaryParts.push(`${Object.keys(extraHeaders).length} 个自定义请求头`);
    }

    if (accountEmail) {
      summaryParts.push(`账号 ${accountEmail}`);
    }

    return {
      credentials,
      detectedProvider,
      accountEmail,
      planTier,
      summary:
        summaryParts.length > 0
          ? `已从 cURL 智能提取: ${summaryParts.join('、')}`
          : '已解析 cURL 命令',
    };
  }

  // 3. JSON credential file / session payload
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const rawObj = JSON.parse(trimmed) as Record<string, unknown>;
      let detectedProvider = providerHint;
      // Support magpie plugin-auth.json / OpenCode auth.json root wrapper { workbuddy: { ... } }
      const obj =
        rawObj.workbuddy &&
        typeof rawObj.workbuddy === 'object' &&
        !Array.isArray(rawObj.workbuddy)
          ? ((detectedProvider = 'workbuddy'),
            (rawObj.workbuddy as Record<string, unknown>))
          : rawObj;

      const credentials: Partial<SubscriptionCredentials> = {};
      let accountEmail: string | undefined;
      let planTier: string | undefined;
      const summaryParts: string[] = [];

      // Support nested Codex ~/.codex/auth.json { tokens: { access_token, refresh_token, id_token, account_id }, OPENAI_API_KEY }
      const tokensObj =
        obj.tokens && typeof obj.tokens === 'object'
          ? (obj.tokens as Record<string, unknown>)
          : undefined;

      const accessToken =
        (typeof obj.access_token === 'string' && obj.access_token) ||
        (typeof obj.accessToken === 'string' && obj.accessToken) ||
        (typeof obj.access === 'string' && obj.access) ||
        (tokensObj &&
          typeof tokensObj.access_token === 'string' &&
          tokensObj.access_token) ||
        (typeof obj.token === 'string' && obj.token) ||
        undefined;

      const refreshToken =
        (typeof obj.refresh_token === 'string' && obj.refresh_token) ||
        (typeof obj.refreshToken === 'string' && obj.refreshToken) ||
        (typeof obj.refresh === 'string' && obj.refresh) ||
        (tokensObj &&
          typeof tokensObj.refresh_token === 'string' &&
          tokensObj.refresh_token) ||
        undefined;

      const idToken =
        (typeof obj.id_token === 'string' && obj.id_token) ||
        (tokensObj &&
          typeof tokensObj.id_token === 'string' &&
          tokensObj.id_token) ||
        undefined;

      const apiKey =
        (typeof obj.api_key === 'string' && obj.api_key) ||
        (typeof obj.apiKey === 'string' && obj.apiKey) ||
        (typeof obj.OPENAI_API_KEY === 'string' && obj.OPENAI_API_KEY) ||
        (typeof obj.ANTHROPIC_API_KEY === 'string' && obj.ANTHROPIC_API_KEY) ||
        (typeof obj.GEMINI_API_KEY === 'string' && obj.GEMINI_API_KEY) ||
        undefined;

      const sessionCookie =
        (typeof obj.sessionCookie === 'string' && obj.sessionCookie) ||
        (typeof obj.cookie === 'string' && obj.cookie) ||
        (typeof obj.sessionKey === 'string' &&
          `sessionKey=${obj.sessionKey}`) ||
        undefined;

      const baseUrl =
        (typeof obj.baseUrl === 'string' && obj.baseUrl) ||
        (typeof obj.base_url === 'string' && obj.base_url) ||
        (typeof obj.endpoint === 'string' && obj.endpoint) ||
        undefined;

      const projectId =
        (typeof obj.projectId === 'string' && obj.projectId) ||
        (typeof obj.project_id === 'string' && obj.project_id) ||
        (typeof obj.uid === 'string' && obj.uid) ||
        undefined;

      const organizationId =
        (typeof obj.organizationId === 'string' && obj.organizationId) ||
        (typeof obj.organization_id === 'string' && obj.organization_id) ||
        (typeof obj.enterpriseId === 'string' && obj.enterpriseId) ||
        (typeof obj.enterprise_id === 'string' && obj.enterprise_id) ||
        (typeof obj.account_id === 'string' && obj.account_id) ||
        (tokensObj &&
          typeof tokensObj.account_id === 'string' &&
          tokensObj.account_id) ||
        undefined;

      if (typeof obj.accountId === 'string' && obj.accountId) {
        accountEmail = obj.accountId;
        if (obj.accountId.includes('WorkBuddy')) {
          detectedProvider = 'workbuddy';
          const parts = obj.accountId.split('·');
          if (parts.length > 1) planTier = parts[parts.length - 1].trim();
        }
      }

      if (typeof obj.domain === 'string' && obj.domain.includes('workbuddy.cn')) {
        detectedProvider = 'workbuddy';
      }

      if (accessToken) {
        credentials.accessToken = accessToken;
        summaryParts.push('Access Token');
        if (accessToken.startsWith('ya29.')) detectedProvider = 'gemini';
        if (accessToken.startsWith('sk-ant-oat')) detectedProvider = 'claude';
        const jwt = inspectJwt(accessToken);
        if (jwt.isJwt) {
          accountEmail = jwt.email || accountEmail;
          planTier = jwt.planTier || planTier;
          if (jwt.exp) credentials.expiresAt = jwt.exp;
          if (jwt.organizationId && !organizationId) {
            credentials.organizationId = jwt.organizationId;
          }
          if (!detectedProvider && jwt.issuer?.includes('openai')) {
            detectedProvider = 'chatgpt';
          } else if (!detectedProvider && jwt.issuer?.includes('workbuddy.cn')) {
            detectedProvider = 'workbuddy';
          }
          if (jwt.issuer?.includes('workbuddy') && jwt.sub && !projectId) {
            credentials.projectId = jwt.sub;
          }
        }
      }

      if (idToken) {
        const idJwt = inspectJwt(idToken);
        if (idJwt.isJwt) {
          accountEmail = idJwt.email || accountEmail;
          planTier = idJwt.planTier || planTier;
          if (!detectedProvider && idJwt.issuer?.includes('google')) {
            detectedProvider = 'gemini';
          } else if (!detectedProvider && idJwt.issuer?.includes('openai')) {
            detectedProvider = 'chatgpt';
          }
        }
      }

      if (refreshToken) {
        credentials.refreshToken = refreshToken;
        summaryParts.push('Refresh Token');
        if (refreshToken.startsWith('1//')) detectedProvider = 'gemini';
        if (refreshToken.startsWith('rt_')) detectedProvider = 'chatgpt';
        if (refreshToken.startsWith('sk-ant-ort')) detectedProvider = 'claude';
      }

      if (apiKey) {
        credentials.apiKey = apiKey;
        summaryParts.push('API Key');
        if (apiKey.startsWith('AIza')) detectedProvider = 'gemini';
        else if (apiKey.startsWith('sk-ant-')) detectedProvider = 'claude';
        else if (apiKey.startsWith('sk-'))
          detectedProvider = detectedProvider || 'chatgpt';
      }

      if (sessionCookie) {
        credentials.sessionCookie = sessionCookie;
        detectedProvider =
          detectProviderFromCookie(sessionCookie) || detectedProvider;
        summaryParts.push('Session Cookie');
      }

      if (baseUrl) {
        credentials.baseUrl = baseUrl;
        detectedProvider = detectProviderFromUrl(baseUrl) || detectedProvider;
        summaryParts.push(`Base URL (${baseUrl})`);
      }

      if (projectId) credentials.projectId = projectId;
      if (organizationId) credentials.organizationId = organizationId;

      if (typeof obj.expiry_date === 'number') {
        credentials.expiresAt =
          obj.expiry_date < 1e12 ? obj.expiry_date * 1000 : obj.expiry_date;
      } else if (typeof obj.expiresAt === 'number') {
        credentials.expiresAt =
          obj.expiresAt < 1e12 ? obj.expiresAt * 1000 : obj.expiresAt;
      } else if (typeof obj.expires === 'number') {
        credentials.expiresAt =
          obj.expires < 1e12 ? obj.expires * 1000 : obj.expires;
      } else if (typeof obj.expires === 'string') {
        const parsedTs = Date.parse(obj.expires);
        if (!Number.isNaN(parsedTs)) credentials.expiresAt = parsedTs;
      }

      if (typeof obj.domain === 'string' && obj.domain) {
        credentials.extraHeaders = {
          ...(credentials.extraHeaders || {}),
          'X-Domain': obj.domain,
        };
      }

      if (obj.user && typeof obj.user === 'object') {
        const u = obj.user as Record<string, unknown>;
        if (typeof u.email === 'string') accountEmail = u.email;
        detectedProvider = detectedProvider || 'chatgpt';
      }

      if (typeof obj.scope === 'string' && obj.scope.includes('googleapis')) {
        detectedProvider = 'gemini';
      }

      if (obj.extraHeaders && typeof obj.extraHeaders === 'object') {
        credentials.extraHeaders = obj.extraHeaders as Record<string, string>;
      } else if (obj.headers && typeof obj.headers === 'object') {
        credentials.extraHeaders = obj.headers as Record<string, string>;
      }

      if (accountEmail) summaryParts.push(`账号 ${accountEmail}`);

      return {
        credentials,
        detectedProvider,
        accountEmail,
        planTier,
        summary:
          summaryParts.length > 0
            ? `已从 JSON 提取: ${summaryParts.join('、')}`
            : '已解析 JSON 凭证对象',
      };
    } catch {
      // Fall through if invalid JSON
    }
  }

  // 4. OAuth Callback URL (?code=... or #access_token=...)
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsedUrl = new URL(trimmed);
      const searchParams = parsedUrl.searchParams;
      const hashParams = new URLSearchParams(
        parsedUrl.hash.startsWith('#')
          ? parsedUrl.hash.slice(1)
          : parsedUrl.hash
      );
      const code = searchParams.get('code') || hashParams.get('code') || undefined;
      const state =
        searchParams.get('state') || hashParams.get('state') || undefined;
      const accessToken =
        searchParams.get('access_token') ||
        hashParams.get('access_token') ||
        searchParams.get('token') ||
        hashParams.get('token') ||
        undefined;
      const refreshToken =
        searchParams.get('refresh_token') ||
        hashParams.get('refresh_token') ||
        undefined;
      const scope = searchParams.get('scope') || '';

      let detectedProvider =
        detectProviderFromUrl(trimmed) || providerHint;
      if (scope.includes('googleapis.com')) detectedProvider = 'gemini';
      if (parsedUrl.port === '8085') detectedProvider = detectedProvider || 'gemini';
      if (parsedUrl.port === '1455') detectedProvider = detectedProvider || 'chatgpt';

      const credentials: Partial<SubscriptionCredentials> = {};
      let accountEmail: string | undefined;
      let planTier: string | undefined;

      if (accessToken) {
        credentials.accessToken = accessToken;
        const jwt = inspectJwt(accessToken);
        if (jwt.isJwt) {
          accountEmail = jwt.email;
          planTier = jwt.planTier;
          if (jwt.exp) credentials.expiresAt = jwt.exp;
        }
      }
      if (refreshToken) credentials.refreshToken = refreshToken;
      if (code && !accessToken) {
        credentials.raw = trimmed;
      }

      return {
        credentials,
        detectedProvider,
        accountEmail,
        planTier,
        oauthCode: code,
        oauthState: state,
        summary: accessToken
          ? '已从回调 URL 提取 Access Token'
          : code
            ? `已识别 OAuth 授权回调 Code (${code.slice(0, 12)}...)，可执行换取 Token`
            : `已识别上游地址 (${trimmed})`,
      };
    } catch {
      // Fall through
    }
  }

  // 5. Raw JWT (eyJ...)
  if (trimmed.startsWith('eyJ') && trimmed.split('.').length === 3) {
    const jwt = inspectJwt(trimmed);
    let detectedProvider = providerHint;
    if (!detectedProvider && jwt.issuer) {
      if (jwt.issuer.includes('openai')) detectedProvider = 'chatgpt';
      else if (jwt.issuer.includes('google')) detectedProvider = 'gemini';
      else if (jwt.issuer.includes('workbuddy.cn'))
        detectedProvider = 'workbuddy';
      else if (
        jwt.issuer.includes('codebuddy') ||
        jwt.issuer.includes('workbuddy.ai')
      ) {
        detectedProvider = 'codebuddy_global';
      }
    }
    const credentials: Partial<SubscriptionCredentials> = {
      accessToken: trimmed,
    };
    if (jwt.exp) credentials.expiresAt = jwt.exp;
    if (jwt.organizationId) credentials.organizationId = jwt.organizationId;
    if (detectedProvider === 'workbuddy') {
      if (jwt.sub) credentials.projectId = jwt.sub;
      credentials.extraHeaders = {
        'X-Domain': 'www.workbuddy.cn',
        ...(jwt.sub ? { 'X-User-Id': jwt.sub } : {}),
        ...(jwt.organizationId
          ? {
              'X-Enterprise-Id': jwt.organizationId,
              'X-Tenant-Id': jwt.organizationId,
            }
          : {}),
      };
    }

    return {
      credentials,
      detectedProvider: detectedProvider || 'chatgpt',
      accountEmail: jwt.email,
      planTier: jwt.planTier,
      summary: `已解析 JWT Access Token${jwt.email ? ` (${jwt.email})` : ''}${jwt.planTier ? ` [${jwt.planTier}]` : ''}`,
    };
  }

  // 6. Known Token / Key / Cookie prefixes
  if (trimmed.startsWith('AIza')) {
    return {
      credentials: { apiKey: trimmed },
      detectedProvider: 'gemini',
      summary: '已识别 Google Gemini AI Studio API Key',
    };
  }
  if (trimmed.startsWith('ya29.')) {
    return {
      credentials: { accessToken: trimmed },
      detectedProvider: 'gemini',
      summary: '已识别 Google OAuth2 Access Token (ya29.*)',
    };
  }
  if (trimmed.startsWith('1//')) {
    return {
      credentials: { refreshToken: trimmed },
      detectedProvider: 'gemini',
      summary: '已识别 Google OAuth2 Refresh Token (1//*)',
    };
  }
  if (trimmed.startsWith('sk-ant-oat')) {
    return {
      credentials: { accessToken: trimmed },
      detectedProvider: 'claude',
      planTier: 'Claude Pro / Max (OAuth)',
      summary: '已识别 Claude Code OAuth 订阅 Token (sk-ant-oat*)',
    };
  }
  if (trimmed.startsWith('sk-ant-sid')) {
    return {
      credentials: {
        sessionCookie: `sessionKey=${trimmed}`,
        accessToken: trimmed,
      },
      detectedProvider: 'claude',
      planTier: 'Claude Pro / Max (Session)',
      summary: '已识别 Claude Web 订阅 sessionKey',
    };
  }
  if (trimmed.startsWith('sk-ant-')) {
    return {
      credentials: { apiKey: trimmed },
      detectedProvider: 'claude',
      summary: '已识别 Anthropic Claude API Key',
    };
  }
  if (trimmed.startsWith('ghu_') || trimmed.startsWith('gho_')) {
    return {
      credentials: { accessToken: trimmed },
      detectedProvider: 'copilot',
      planTier: 'GitHub Copilot Pro',
      summary: '已识别 GitHub Copilot OAuth 订阅令牌 (ghu_/gho_*)',
    };
  }
  if (trimmed.startsWith('xai-')) {
    return {
      credentials: { apiKey: trimmed },
      detectedProvider: 'grok',
      summary: '已识别 xAI Grok API Key',
    };
  }
  if (trimmed.startsWith('pplx-')) {
    return {
      credentials: { apiKey: trimmed },
      detectedProvider: 'perplexity',
      summary: '已识别 Perplexity Pro API Key',
    };
  }
  if (trimmed.startsWith('sk-')) {
    return {
      credentials: { apiKey: trimmed },
      detectedProvider: providerHint || 'chatgpt',
      summary: '已识别 API Key (sk-*)',
    };
  }

  // Cookie string detection (key=value; key2=value2)
  if (
    trimmed.includes('=') &&
    (trimmed.includes(';') ||
      trimmed.includes('__Secure-') ||
      trimmed.includes('sessionKey='))
  ) {
    const detectedProvider =
      detectProviderFromCookie(trimmed) || providerHint;
    return {
      credentials: { sessionCookie: trimmed },
      detectedProvider,
      summary: `已识别浏览器会话 Cookie${detectedProvider ? ` (${detectedProvider})` : ''}`,
    };
  }

  // Fallback Bearer token
  const strippedBearer = trimmed.replace(/^Bearer\s+/i, '').trim();
  return {
    credentials: { accessToken: strippedBearer },
    detectedProvider: providerHint,
    summary: '已作为 Bearer Access Token 导入',
  };
}

// ============================================================================
// Shared Provider Runtime Helpers (Mock Sandbox, Text Extraction, SSE Reader)
// ============================================================================

export function isMockSubscription(
  account: SubscriptionAccount,
  fallbackBaseUrl?: string
): boolean {
  const baseUrl = account.credentials.baseUrl || fallbackBaseUrl || '';
  return (
    baseUrl.startsWith('mock://') ||
    account.credentials.raw === 'mock' ||
    account.credentials.accessToken === 'mock'
  );
}

export function extractMessageText(content: ChatMessage['content']): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part.text === 'string') return part.text;
        if (part.image_url?.url) return '[图片附件]';
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

export function estimateTokens(text: string): number {
  if (!text) return 1;
  // ~1 token per 2.5 chars mixed CJK/ASCII
  return Math.max(1, Math.ceil(text.length / 2.5));
}

function isReasoningModel(model: string): boolean {
  const lower = model.toLowerCase();
  return (
    lower.includes('thinking') ||
    lower.includes('reasoner') ||
    lower.includes('reasoning') ||
    lower.includes('deepseek-r1') ||
    lower.includes('hunyuan-t1') ||
    lower.includes('glm-z1') ||
    lower.includes('qwq') ||
    lower.includes('ernie-x1') ||
    lower.includes('spark-x1') ||
    lower.includes('step-r1') ||
    lower.includes('r1-1776') ||
    lower.includes('magistral') ||
    lower === 'o3' ||
    lower.startsWith('o3-') ||
    lower.startsWith('o4-') ||
    lower.startsWith('o1')
  );
}

function buildMockReplyBodies(
  account: SubscriptionAccount,
  req: UnifiedChatRequest,
  providerLabel: string
): {
  content: string;
  reasoning?: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
} {
  const allPromptText = [
    req.system || '',
    ...req.messages.map((m) => extractMessageText(m.content)),
  ]
    .filter(Boolean)
    .join('\n');

  const userMessages = req.messages.filter((m) => m.role === 'user');
  const lastUserText =
    userMessages.length > 0
      ? extractMessageText(userMessages[userMessages.length - 1].content).trim()
      : '你好';

  const snippet =
    lastUserText.length > 140
      ? `${lastUserText.slice(0, 140)}...`
      : lastUserText || '连通性测试请求';

  const tier = account.planTier || providerLabel;
  const reasoning = isReasoningModel(req.model)
    ? `正在通过 ${providerLabel} (${tier}) 订阅通道分析用户请求「${snippet.slice(0, 50)}」，校核上下文与系统指令，准备生成结构化响应。`
    : undefined;

  const content = [
    `[${providerLabel} 订阅反代通道 · 实时响应]`,
    `- 命中订阅节点：${account.name} (${tier})`,
    `- 上游调度模型：${req.model}`,
    `- 收到指令内容：${snippet}`,
    '',
    `订阅中转链路验证通过！您可以直接将此网关签发的 API Key 配置到 Claude Code、OpenAI Codex、Cursor、Cline 或任意 OpenAI/Anthropic/Gemini SDK 中无缝调用 ${providerLabel} 订阅算力。`,
  ].join('\n');

  const promptTokens = estimateTokens(allPromptText) + 12;
  const completionTokens =
    estimateTokens(content) + (reasoning ? estimateTokens(reasoning) : 0);

  return {
    content,
    reasoning,
    usage: {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
    },
  };
}

export function buildMockChatResponse(
  account: SubscriptionAccount,
  req: UnifiedChatRequest,
  providerLabel: string
): UnifiedChatResponse {
  const { content, reasoning, usage } = buildMockReplyBodies(
    account,
    req,
    providerLabel
  );
  return {
    id: `gk_${account.provider}_${Date.now().toString(36)}`,
    model: req.model,
    content,
    ...(reasoning ? { reasoning } : {}),
    finishReason: 'stop',
    usage,
  };
}

export async function* streamMockChatChunks(
  account: SubscriptionAccount,
  req: UnifiedChatRequest,
  providerLabel: string
): AsyncGenerator<UnifiedStreamChunk, void, unknown> {
  const { content, reasoning, usage } = buildMockReplyBodies(
    account,
    req,
    providerLabel
  );
  const id = `gk_${account.provider}_${Date.now().toString(36)}`;

  if (reasoning) {
    const mid = Math.ceil(reasoning.length / 2);
    for (const part of [reasoning.slice(0, mid), reasoning.slice(mid)]) {
      if (part) {
        yield { id, model: req.model, deltaReasoning: part };
        await new Promise((r) => setTimeout(r, 8));
      }
    }
  }

  // Split content into 5 realistic streaming chunks
  const chunkSize = Math.max(16, Math.ceil(content.length / 5));
  for (let i = 0; i < content.length; i += chunkSize) {
    const slice = content.slice(i, i + chunkSize);
    yield {
      id,
      model: req.model,
      deltaContent: slice,
      finishReason: null,
    };
    await new Promise((r) => setTimeout(r, 8));
  }

  yield {
    id,
    model: req.model,
    finishReason: 'stop',
    usage,
  };
}

export async function* iterSseEvents(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<{ event?: string; data: string }, void, unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const parseBlock = (
    block: string
  ): { event?: string; data: string } | null => {
    const lines = block.split('\n');
    let eventName: string | undefined;
    const dataLines: string[] = [];

    for (const rawLine of lines) {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventName = line.slice('event:'.length).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice('data:'.length).trimStart());
      }
    }

    if (dataLines.length === 0) return null;
    return {
      event: eventName,
      data: dataLines.join('\n'),
    };
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

      let boundaryIdx = buffer.indexOf('\n\n');
      while (boundaryIdx !== -1) {
        const block = buffer.slice(0, boundaryIdx);
        buffer = buffer.slice(boundaryIdx + 2);
        const evt = parseBlock(block);
        if (evt) yield evt;
        boundaryIdx = buffer.indexOf('\n\n');
      }
    }

    buffer += decoder.decode().replace(/\r\n/g, '\n');
    if (buffer.trim()) {
      const evt = parseBlock(buffer);
      if (evt) yield evt;
    }
  } finally {
    reader.releaseLock();
  }
}

export async function collectStreamToResponse(
  stream: AsyncGenerator<UnifiedStreamChunk, void, unknown>,
  fallbackModel: string,
  promptTextForEstimate = ''
): Promise<UnifiedChatResponse> {
  let id = `gk_${Date.now().toString(36)}`;
  let model = fallbackModel;
  let content = '';
  let reasoning = '';
  let finishReason = 'stop';
  let usage:
    | { promptTokens: number; completionTokens: number; totalTokens: number }
    | undefined;

  for await (const chunk of stream) {
    if (chunk.id) id = chunk.id;
    if (chunk.model) model = chunk.model;
    if (chunk.deltaContent) content += chunk.deltaContent;
    if (chunk.deltaReasoning) reasoning += chunk.deltaReasoning;
    if (chunk.finishReason) finishReason = chunk.finishReason;
    if (chunk.usage) usage = chunk.usage;
  }

  if (!usage) {
    const promptTokens = estimateTokens(promptTextForEstimate);
    const completionTokens =
      estimateTokens(content) + (reasoning ? estimateTokens(reasoning) : 0);
    usage = {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
    };
  }

  return {
    id,
    model,
    content,
    ...(reasoning ? { reasoning } : {}),
    finishReason,
    usage,
  };
}
