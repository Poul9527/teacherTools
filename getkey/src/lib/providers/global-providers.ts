import type { SubscriptionProviderAdapter } from '@/types';
import { createStandardSubscriptionAdapter } from './cn-providers';

// Cache exchanged short-lived GitHub Copilot API bearer tokens in memory
const copilotTokenCache = new Map<
  string,
  { token: string; endpoint: string; expiresAt: number }
>();

async function exchangeGitHubCopilotToken(ghToken: string): Promise<{
  token: string;
  endpoint: string;
}> {
  const cached = copilotTokenCache.get(ghToken);
  if (cached && cached.expiresAt - Date.now() > 60_000) {
    return { token: cached.token, endpoint: cached.endpoint };
  }

  const res = await fetch(
    'https://api.github.com/copilot_internal/v2/token',
    {
      method: 'GET',
      headers: {
        Authorization: `token ${ghToken}`,
        Accept: 'application/json',
        'Editor-Version': 'vscode/1.99.0',
        'Editor-Plugin-Version': 'copilot-chat/0.26.0',
        'User-Agent': 'GitHubCopilotChat/0.26.0',
      },
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `GitHub Copilot 订阅令牌换取失败 (HTTP ${res.status}): ${errText.slice(0, 200)}`
    );
  }

  const data = (await res.json()) as Record<string, unknown>;
  const token = typeof data.token === 'string' ? data.token : '';
  if (!token) {
    throw new Error('GitHub Copilot 未返回有效的会话 token');
  }

  const endpoints =
    data.endpoints && typeof data.endpoints === 'object'
      ? (data.endpoints as Record<string, unknown>)
      : {};
  const apiBase =
    typeof endpoints.api === 'string'
      ? endpoints.api.replace(/\/+$/, '')
      : 'https://api.githubcopilot.com';
  const expiresAt =
    typeof data.expires_at === 'number'
      ? data.expires_at * 1000
      : Date.now() + 25 * 60 * 1000;

  const endpoint = `${apiBase}/chat/completions`;
  copilotTokenCache.set(ghToken, { token, endpoint, expiresAt });
  return { token, endpoint };
}

export const copilotProviderAdapter = createStandardSubscriptionAdapter({
  id: 'copilot',
  name: 'GitHub Copilot (Pro / Pro+ / Business)',
  mockLabel: 'GitHub Copilot Pro+',
  badge: 'Copilot 订阅直连',
  accentColor: '#6366f1',
  region: 'global',
  category: '海外 AI 编程订阅',
  portalUrl: 'https://github.com/settings/copilot',
  oauthAuthorizeUrl: 'https://github.com/login/device',
  cliExtractCommand:
    'Get-Content "$env:LOCALAPPDATA\\github-copilot\\hosts.json","$env:LOCALAPPDATA\\github-copilot\\apps.json" -ErrorAction SilentlyContinue',
  description:
    '支持提取本地 VS Code / JetBrains 的 GitHub Copilot 订阅令牌 (ghu_... / gho_...) 自动换取 Copilot Chat 会话，畅享 Claude Sonnet 4、GPT-4.1 与 Gemini 2.5 Pro。',
  docsTip:
    '一键运行本地提取命令读取 apps.json 中的 oauth_token (ghu_*/gho_*)，网关会自动通过 copilot_internal/v2/token 换取实时推理凭证。',
  defaultBaseUrl: 'https://api.githubcopilot.com',
  chatPath: '/chat/completions',
  modelsPath: '/models',
  defaultModels: [
    'gpt-4o',
    'claude-3.7-sonnet',
    'claude-sonnet-4',
    'gemini-2.5-pro',
    'gpt-4.1',
    'o3-mini',
  ],
  tokenPlaceholder: 'ghu_... 或 gho_...',
  defaultHeaders: {
    'Copilot-Integration-Id': 'vscode-chat',
    'Editor-Version': 'vscode/1.99.0',
    'Editor-Plugin-Version': 'copilot-chat/0.26.0',
    'Openai-Intent': 'conversation-panel',
  },
  async prepareAuth(account) {
    const rawToken =
      account.credentials.accessToken || account.credentials.apiKey || '';
    if (
      !account.credentials.baseUrl &&
      (rawToken.startsWith('ghu_') || rawToken.startsWith('gho_'))
    ) {
      const exchanged = await exchangeGitHubCopilotToken(rawToken);
      return {
        token: exchanged.token,
        endpoint: exchanged.endpoint,
      };
    }
    return {};
  },
});

export const cursorProviderAdapter = createStandardSubscriptionAdapter({
  id: 'cursor',
  name: 'Cursor Pro / Windsurf 订阅',
  mockLabel: 'Cursor Pro Subscription',
  badge: 'Cursor Pro / Ultra',
  accentColor: '#38bdf8',
  region: 'global',
  category: 'AI IDE 会员订阅',
  portalUrl: 'https://www.cursor.com/settings',
  description:
    '接入 Cursor Pro / Ultra 会员 WorkosCursorSessionToken、客户端 Bearer Token 或 Cursor-To-OpenAI / Windsurf 订阅反代桥接节点。',
  docsTip:
    '支持导入浏览器 cursor.com 的 WorkosCursorSessionToken Cookie 配合桥接服务，或直接配置订阅网关 Base URL。',
  defaultBaseUrl: 'https://api2.cursor.sh/v1',
  defaultModels: [
    'cursor-claude-4-sonnet',
    'cursor-claude-3.7-sonnet',
    'cursor-gpt-4.1',
    'cursor-gemini-2.5-pro',
    'windsurf-swe-1',
  ],
  cookiePlaceholder: 'WorkosCursorSessionToken=user_01...',
});

export const grokProviderAdapter = createStandardSubscriptionAdapter({
  id: 'grok',
  name: 'xAI SuperGrok / X Premium+',
  mockLabel: 'xAI SuperGrok',
  badge: 'Grok 3 / Thinking',
  accentColor: '#f43f5e',
  region: 'global',
  category: '海外旗舰 / 实时搜索推理',
  portalUrl: 'https://grok.com',
  description:
    '接入 xAI SuperGrok / X Premium+ 网页端 sso 会话桥接或官方 api.x.ai/v1 接口，支持 Grok-3 与 Grok-3-Thinking 深度推理。',
  docsTip:
    '支持 xai-... 官方密钥直连，或导入 grok.com 网页端 sso Cookie 接入 SuperGrok 会话反代。',
  defaultBaseUrl: 'https://api.x.ai/v1',
  defaultModels: [
    'grok-3',
    'grok-3-thinking',
    'grok-3-mini',
    'grok-2-vision-1212',
  ],
  tokenPlaceholder: 'xai-...',
  cookiePlaceholder: 'sso=...; sso-rw=...',
});

export const perplexityProviderAdapter = createStandardSubscriptionAdapter({
  id: 'perplexity',
  name: 'Perplexity Pro 订阅',
  mockLabel: 'Perplexity Pro',
  badge: 'Sonar Pro / Deep Research',
  accentColor: '#14b8a6',
  region: 'global',
  category: 'AI 联网搜索 / 深度研究',
  portalUrl: 'https://www.perplexity.ai',
  description:
    '接入 Perplexity Pro 会员赠送的每月 API 额度 (api.perplexity.ai) 或网页端 Pro 搜索会话，提供实时联网引文与 Deep Research 能力。',
  docsTip:
    'Perplexity Pro 订阅用户每月在设置页享有免费 API 额度 (pplx-...)，可直接填入转化为标准 OpenAI 接口。',
  defaultBaseUrl: 'https://api.perplexity.ai',
  chatPath: '/chat/completions',
  defaultModels: [
    'sonar-pro',
    'sonar-reasoning-pro',
    'sonar-deep-research',
    'r1-1776',
  ],
  tokenPlaceholder: 'pplx-...',
});

export const mistralProviderAdapter = createStandardSubscriptionAdapter({
  id: 'mistral',
  name: 'Mistral Le Chat Pro / Codestral',
  mockLabel: 'Mistral Le Chat Pro',
  badge: 'Codestral / Mistral Large',
  accentColor: '#f97316',
  region: 'global',
  category: '欧洲旗舰 / 代码补全订阅',
  portalUrl: 'https://chat.mistral.ai',
  description:
    '接入 Mistral Le Chat Pro 订阅与 Codestral 免费开发者编程通道 (api.mistral.ai/v1 & codestral.mistral.ai/v1)。',
  docsTip:
    '支持 Mistral 平台密钥或 Codestral 专属编程密钥，无缝接入各类 IDE 与命令行 Agent。',
  defaultBaseUrl: 'https://api.mistral.ai/v1',
  defaultModels: [
    'mistral-large-latest',
    'codestral-latest',
    'magistral-medium-latest',
  ],
});

export const poeProviderAdapter = createStandardSubscriptionAdapter({
  id: 'poe',
  name: 'Poe Subscription 全球聚合会员',
  mockLabel: 'Poe Pro Subscription',
  badge: 'Poe 积分池直连',
  accentColor: '#a855f7',
  region: 'global',
  category: '多模型积分订阅池',
  portalUrl: 'https://poe.com/api_key',
  description:
    '通过 Poe 官方会员积分 OpenAI 兼容接口 (api.poe.com/v1) 或 p-b 会话 Cookie，直接消耗 Poe 订阅积分调用 Claude 4、GPT-4.1、Gemini 2.5 与 Grok-3。',
  docsTip:
    'Poe 订阅会员可直接前往 poe.com/api_key 生成官方订阅积分密钥填入，一套积分畅调全球闭源旗舰模型。',
  defaultBaseUrl: 'https://api.poe.com/v1',
  defaultModels: [
    'Claude-Sonnet-4',
    'GPT-4.1',
    'Gemini-2.5-Pro',
    'Grok-3',
    'DeepSeek-R1',
  ],
  cookiePlaceholder: 'p-b=...; p-lat=...',
});

export const codebuddyGlobalProviderAdapter = createStandardSubscriptionAdapter(
  {
    id: 'codebuddy_global',
    name: 'CodeBuddy 国际版 (Overseas)',
    mockLabel: 'CodeBuddy International',
    badge: 'CodeBuddy 海外版',
    accentColor: '#10b981',
    region: 'global',
    category: '海外 AI IDE 订阅',
    portalUrl: 'https://www.codebuddy.ai',
    oauthAuthorizeUrl: 'https://www.codebuddy.ai/login',
    description:
      '腾讯 CodeBuddy / WorkBuddy 海外国际站 (codebuddy.ai, Google/GitHub 登录)，内置海外 Claude 4 Sonnet、GPT-4.1 与 Gemini 2.5 Pro 编程额度（注：国内微信/教师公益版请选择「腾讯 WorkBuddy 国内版」）。',
    docsTip:
      '此项专供 codebuddy.ai 国际版账号使用；中国大陆及全国教师教育公益版请选择列表首位的「腾讯 WorkBuddy (国内/教育公益版)」。',
    defaultBaseUrl: 'https://www.codebuddy.ai/v1',
    defaultModels: [
      'codebuddy-claude-4-sonnet',
      'codebuddy-claude-3.7-sonnet',
      'codebuddy-gpt-4.1',
      'codebuddy-gemini-2.5-pro',
    ],
  }
);

export const GLOBAL_EXTRA_ADAPTERS: SubscriptionProviderAdapter[] = [
  copilotProviderAdapter,
  cursorProviderAdapter,
  grokProviderAdapter,
  perplexityProviderAdapter,
  mistralProviderAdapter,
  poeProviderAdapter,
  codebuddyGlobalProviderAdapter,
];
