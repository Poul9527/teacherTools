'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  KeyRound,
  ArrowRight,
  Sparkles,
  Server,
  Layers,
  ShieldCheck,
  Terminal,
  Zap,
  Globe,
  Cpu,
  Activity,
  Code2,
  Boxes,
  CheckCircle2,
  Play,
  Database,
  BookOpen,
} from 'lucide-react';
import {
  CN_PROVIDER_IDS,
  CopyButton,
  GLOBAL_PROVIDER_IDS,
  PROVIDER_INFO,
  RegionBadge,
  getStorageDriverLabel,
  useOrigin,
} from '@/components/console/ui';

interface HealthPayload {
  ok: boolean;
  version?: string;
  storage?: {
    driver: string;
    persistent: boolean;
    detail?: string;
  };
  activeAccounts?: number;
  totalModels?: number;
  region?: string;
}

type ProtocolKey =
  | 'openai_chat'
  | 'anthropic_messages'
  | 'openai_responses'
  | 'gemini_native';

type EcosystemTab = 'cn' | 'global' | 'all';

const PROVIDER_SHOWCASE_DESC: Record<string, string> = {
  workbuddy:
    '全国在职教师教育公益版每月 2,000 积分自动补满 + 混元系列免费兜底！支持 workbuddy.cn / copilot.tencent.com 微信扫码、本地 .workbuddy 提取，直调 hunyuan-turbos、deepseek-v3.1/r1、glm-5、kimi-k2.5。',
  deepseek:
    '支持 chat.deepseek.com 会话 Token 与官方 API 双模接入，畅享 deepseek-chat (V3) 与 deepseek-reasoner (R1) 深度推理。',
  kimi:
    '支持 Kimi 会员 / 打赏订阅 refresh_token 自动续期与 Kimi Code 接入，原生驱动 kimi-k2.5 与 kimi-k2-thinking。',
  glm:
    '支持智谱清言 chatglm_refresh_token 会话与 BigModel GLM Coding 编程包月套餐，覆盖 glm-5、glm-4.7 与 autoglm。',
  qwen:
    '支持阿里通义千问 SSO 会话、Qwen CLI (~/.qwen/oauth_creds.json) OAuth 与百炼 Coding 套餐，畅享 qwen3-max 与 qwen3-coder-plus。',
  doubao:
    '聚合字节豆包网页会话、Trae 国内版 (trae.com.cn) 订阅与火山方舟套餐，支持 doubao-seed-1.6 与深度思考流式输出。',
  minimax:
    '支持海螺 AI (hailuoai.com) 会话与 MiniMax Coding Plan 套餐，驱动 MiniMax-M2.5 超长上下文编程与推理。',
  ernie:
    '支持百度文心一言会员 BDUSS 会话与千帆大模型平台，覆盖 ernie-4.5-turbo-128k 与 ernie-x1-turbo。',
  spark:
    '支持讯飞星火网页会话与开放接口接入，适用于教育教学与长文档推理 (spark-4.0-ultra / spark-x1)。',
  stepfun:
    '支持阶跃星辰跃问 (yuewen.cn) 会话与 Step 系列多模态推理模型 (step-2-16k / step-r1-v-mini)。',
  yi:
    '兼容硅基流动 SiliconFlow Pro 算力包与零一万物套餐，高速调用满血 Pro/DeepSeek-R1 与 Qwen3-235B。',
  baichuan:
    '支持腾讯元宝 (yuanbao.tencent.com 混元 T1 + R1) 会话凭证与百川智能 Baichuan4-Turbo 接入。',
  gemini:
    '支持 Google OAuth2 PKCE 授权续期、Gemini CLI (~/.gemini/oauth_creds.json) 与 AI Premium，畅享 gemini-2.5-pro / flash。',
  chatgpt:
    '支持 OpenAI OAuth PKCE、Codex CLI (~/.codex/auth.json) 与 Plus/Pro/Team 会话，覆盖 gpt-4.1、o3、o4-mini 与 codex。',
  claude:
    '支持 Claude Pro / Max 订阅凭证、Claude Code (.credentials.json) 与中转上游，完整保留 Thinking 思维链流式输出。',
  copilot:
    '支持 GitHub Copilot ghu_/gho_ 令牌自动换取短期会话并伪装 VS Code 指纹头，免按量计费直调 Claude 4 / GPT-4.1 / Gemini 2.5。',
  cursor:
    '支持 Cursor Pro / Windsurf 会员会话令牌与桥接端点接入，聚合 cursor-claude-4-sonnet 等主力编码模型。',
  grok:
    '支持 xAI SuperGrok / X Premium+ 会话与 API 接入，驱动 grok-3 与 grok-3-thinking 极速推理。',
  perplexity:
    '支持 Perplexity Pro 订阅接入，提供 sonar-pro、sonar-reasoning-pro 与 sonar-deep-research 联网深度研究能力。',
  mistral:
    '支持 Mistral Le Chat Pro 与 Codestral 编程订阅，高速驱动 codestral-latest 与 mistral-large-latest。',
  poe:
    '支持 Poe 订阅者官方积分 API (api.poe.com/v1) 与 p-b 会话，一号通调全球主流闭源旗舰模型。',
  codebuddy_global:
    '支持 CodeBuddy / WorkBuddy International 海外版订阅，聚合海外 Claude 4 Sonnet 与 GPT-4.1 编码通道。',
};

export default function LandingPage() {
  const origin = useOrigin();
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [activeProtocol, setActiveProtocol] = useState<ProtocolKey>('openai_chat');
  const [ecoTab, setEcoTab] = useState<EcosystemTab>('cn');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/health', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setHealth(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setHealthLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const protocolShowcases: Record<
    ProtocolKey,
    {
      badge: string;
      endpoint: string;
      title: string;
      desc: string;
      clients: string;
      code: string;
    }
  > = {
    openai_chat: {
      badge: 'OpenAI Chat 兼容协议',
      endpoint: 'POST /v1/chat/completions',
      title: '标准 OpenAI Chat Completions 流式网关',
      desc: '零改动替换所有支持自定义 OPENAI_BASE_URL 的 IDE、教学应用与 Agent 框架，自动负载均衡至腾讯 WorkBuddy 教育公益版、DeepSeek、Kimi 或海外订阅池。',
      clients: 'Cursor · Cline · Roo Code · Cherry Studio · Dify · LangChain · OpenAI SDK',
      code: `curl ${origin}/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer sk-gk-your-api-key" \\
  -d '{
    "model": "deepseek-v4.1-flash",
    "stream": true,
    "messages": [
      { "role": "user", "content": "用 TypeScript 实现高并发令牌桶限流器" }
    ]
  }'`,
    },
    anthropic_messages: {
      badge: 'Anthropic Messages 原生协议',
      endpoint: 'POST /v1/messages',
      title: 'Claude Code CLI 原生直连国内教育版与全球订阅',
      desc: '完整实现 Anthropic Messages SSE 事件流，让 Claude Code 直接调用腾讯 WorkBuddy 教育公益版 (deepseek-v3.1 / glm-5 / kimi-k2.5)、智谱 Coding Plan 或 Gemini 2.5 Pro！',
      clients: 'Claude Code CLI · Anthropic TypeScript/Python SDK · Cline Anthropic 模式',
      code: `# 终端一键挂载 Claude Code 到 GetKey 聚合网关
export ANTHROPIC_BASE_URL="${origin}"
export ANTHROPIC_API_KEY="sk-gk-your-api-key"

# 或直接调用 /v1/messages 原生端点
curl ${origin}/v1/messages \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: sk-gk-your-api-key" \\
  -H "anthropic-version: 2023-06-01" \\
  -d '{
    "model": "glm-5.4",
    "max_tokens": 2048,
    "stream": true,
    "messages": [
      { "role": "user", "content": "审查当前仓库架构并输出重构计划" }
    ]
  }'`,
    },
    openai_responses: {
      badge: 'OpenAI Codex / Responses 协议',
      endpoint: 'POST /v1/responses',
      title: 'OpenAI Codex CLI 与新一代 Responses API',
      desc: '原生支持 OpenAI Codex CLI 与 Agents SDK 所使用的 /v1/responses 规范（input 字符串或消息数组 + response.output_text.delta 流式事件）。',
      clients: 'OpenAI Codex CLI · OpenAI Agents SDK · Responses API 工具链',
      code: `# 挂载 OpenAI Codex CLI
export OPENAI_BASE_URL="${origin}/v1"
export OPENAI_API_KEY="sk-gk-your-api-key"

curl ${origin}/v1/responses \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer sk-gk-your-api-key" \\
  -d '{
    "model": "qwen3-coder-plus",
    "stream": true,
    "input": "编写一个支持断点续传的分片上传客户端"
  }'`,
    },
    gemini_native: {
      badge: 'Google Gemini 原生协议',
      endpoint: 'POST /v1beta/models/{model}:generateContent',
      title: 'Google GenAI SDK 与 Gemini CLI 原生协议透传',
      desc: '支持 x-goog-api-key、?key= 查询参数与 Bearer 鉴权，完美兼容 @google/genai 官方 SDK 的 generateContent 与 streamGenerateContent 接口。',
      clients: '@google/genai SDK · Google Generative AI Python SDK · Gemini 工具生态',
      code: `curl "${origin}/v1beta/models/gemini-2.5-flash:generateContent?key=sk-gk-your-api-key" \\
  -H "Content-Type: application/json" \\
  -H "x-goog-api-key: sk-gk-your-api-key" \\
  -d '{
    "contents": [
      {
        "role": "user",
        "parts": [{ "text": "对比 Serverless 边缘网关与传统反向代理的架构差异" }]
      }
    ]
  }'`,
    },
  };

  const currentShowcase = protocolShowcases[activeProtocol];

  const displayedProviderIds =
    ecoTab === 'cn'
      ? CN_PROVIDER_IDS
      : ecoTab === 'global'
        ? GLOBAL_PROVIDER_IDS
        : [...CN_PROVIDER_IDS, ...GLOBAL_PROVIDER_IDS];

  return (
    <div className="min-h-screen bg-slate-950 bg-cyber-radial relative overflow-x-hidden">
      <div className="pointer-events-none fixed inset-0 bg-cyber-grid opacity-45" />

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-xl">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 via-indigo-500 to-emerald-500 p-[1px] shadow-lg shadow-cyan-500/20">
              <div className="w-full h-full rounded-[11px] bg-slate-950 flex items-center justify-center">
                <KeyRound className="w-4 h-4 text-cyan-400" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-lg tracking-tight text-white">
                  GetKey
                </span>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-mono text-emerald-300">
                  22+ 国内外订阅聚合
                </span>
              </div>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                Domestic &amp; Global Multi-Subscription AI Relay Gateway
              </p>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm text-slate-300">
            <a href="#providers" className="hover:text-cyan-300 transition-colors">
              22大国内外订阅生态
            </a>
            <a href="#pipeline" className="hover:text-cyan-300 transition-colors">
              工作原理
            </a>
            <a href="#protocols" className="hover:text-cyan-300 transition-colors">
              四大Agent协议
            </a>
            <Link
              href="/docs"
              className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 font-medium transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5" />
              配置与接入教程
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/dashboard?tab=playground"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/80 hover:bg-slate-800 hover:border-slate-600 px-3.5 py-2 text-xs font-medium text-slate-200 transition-all"
            >
              <Play className="w-3.5 h-3.5 text-emerald-400" />
              在线测试台
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-cyan-500/20 transition-all"
            >
              进入控制台
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-12 pb-24 space-y-20">
        {/* Hero Section */}
        <section className="text-center max-w-4xl mx-auto space-y-7">
          <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-4 py-1.5 text-xs font-medium text-emerald-300">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
            </span>
            首发适配腾讯 WorkBuddy 国内教育公益版 (2000积分/月+混元免费) · 内置 12 大国内 + 10 大海外主流 AI 订阅
          </div>

          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-tight text-white">
            GetKey · 国内外多订阅 AI 聚合反代与{' '}
            <span className="bg-gradient-to-r from-emerald-400 via-cyan-400 to-indigo-400 bg-clip-text text-transparent">
              统一 API 网关
            </span>
          </h1>

          <p className="text-base sm:text-lg text-slate-300/90 max-w-3xl mx-auto leading-relaxed">
            将{' '}
            <span className="text-emerald-300 font-semibold">
              腾讯 WorkBuddy (国内/教师教育公益版)
            </span>
            、<span className="text-sky-300 font-medium">DeepSeek / Kimi / 智谱 GLM Coding / 通义千问 / 豆包 Trae</span>{' '}
            等 <strong>12 大国内订阅</strong>，以及{' '}
            <span className="text-cyan-300 font-medium">
              Google Gemini、ChatGPT/Codex、Claude Max、GitHub Copilot、Cursor、SuperGrok
            </span>{' '}
            等 <strong>10 大海外订阅</strong>汇聚成高可用号池，统一签发标准{' '}
            <code className="rounded bg-slate-800/90 border border-slate-700 px-1.5 py-0.5 text-cyan-300 text-sm">
              sk-gk-...
            </code>{' '}
            密钥，一键接入 Claude Code、Codex CLI、Cursor 与任意教学/开发 Agent！
          </p>

          {/* Hero CTAs */}
          <div className="flex flex-wrap items-center justify-center gap-3.5 pt-2">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 px-6 py-3.5 text-sm font-semibold text-white shadow-xl shadow-cyan-500/20 transition-all"
            >
              <Sparkles className="w-4 h-4" />
              进入控制台 · 绑定国内外订阅与签发 Key
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/docs"
              className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 px-5 py-3.5 text-sm font-semibold text-cyan-200 transition-all"
            >
              <BookOpen className="w-4 h-4 text-cyan-400" />
              配置与 Agent 接入教程
            </Link>
            <Link
              href="/dashboard?tab=playground"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 hover:bg-slate-800/90 hover:border-cyan-500/40 px-5 py-3.5 text-sm font-semibold text-slate-100 transition-all"
            >
              <Terminal className="w-4 h-4 text-emerald-400" />
              多协议在线测试台
            </Link>
          </div>

          {/* Base URL Quick Copy Pill */}
          <div className="pt-2 flex justify-center">
            <div className="inline-flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-800 bg-slate-900/85 px-4 py-2.5 shadow-lg">
              <span className="text-xs text-slate-400 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-cyan-400" />
                当前网关 Base URL:
              </span>
              <code className="text-xs sm:text-sm font-mono text-cyan-300">
                {origin}/v1
              </code>
              <CopyButton
                text={`${origin}/v1`}
                label="复制 /v1 地址"
                toastMessage="已复制 OpenAI 兼容网关地址"
                size="xs"
              />
            </div>
          </div>
        </section>

        {/* Live Gateway Status Strip */}
        <section className="glass-card rounded-2xl p-5 sm:p-6 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-800/80">
            <div className="flex items-center gap-2.5">
              <Activity className="w-4 h-4 text-emerald-400" />
              <span className="text-sm font-semibold text-slate-100">
                实时网关遥测状态
              </span>
              <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                {healthLoading
                  ? '探测中...'
                  : health?.ok
                    ? `ONLINE · v${health.version || '1.0.0'}`
                    : 'GATEWAY READY'}
              </span>
            </div>
            <span className="text-xs text-slate-400 font-mono">
              GET /api/health · 22 Built-in Providers + Zero-Code Custom Extender
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>活跃订阅通道</span>
                <Layers className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold font-mono text-white">
                  {healthLoading ? '...' : (health?.activeAccounts ?? 0)}
                </span>
                <span className="text-xs text-slate-400">个就绪号池节点</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>聚合可用模型数</span>
                <Cpu className="w-4 h-4 text-indigo-400" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold font-mono text-white">
                  {healthLoading ? '...' : (health?.totalModels ?? 85)}
                </span>
                <span className="text-xs text-slate-400">国内外模型统一路由</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Serverless 运行时 &amp; 存储</span>
                <Database className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="mt-2 flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-emerald-300">
                  {getStorageDriverLabel(health?.storage?.driver)}
                </span>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] font-mono text-slate-300">
                  Region: {health?.region || 'local'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>多协议接入网关根地址</span>
                <Server className="w-4 h-4 text-amber-400" />
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <code className="text-xs font-mono text-cyan-300 truncate">
                  {origin}
                </code>
                <CopyButton
                  text={origin}
                  label="复制"
                  toastMessage="已复制网关根地址"
                  size="xs"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 22 Domestic & Overseas AI Subscription Ecosystem Showcase */}
        <section id="providers" className="space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <span className="text-xs font-mono uppercase tracking-wider text-emerald-400">
                22 Domestic &amp; Global Subscription Adapters
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-white">
                全覆盖 12 大国内主流订阅 + 10 大海外旗舰订阅
              </h2>
              <p className="text-xs sm:text-sm text-slate-400">
                专为国内教师与开发者深度适配腾讯 WorkBuddy 教育公益版、国产 Coding 包月套餐及海外全系列会员。
              </p>
            </div>

            {/* Interactive CN vs Global Switcher */}
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900/90 p-1 gap-1 self-start lg:self-auto">
              {(
                [
                  { id: 'cn', label: '国内主流订阅 (12大平台)' },
                  { id: 'global', label: '海外主流订阅 (10大平台)' },
                  { id: 'all', label: '全部 22+ 平台' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setEcoTab(t.id)}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-all ${
                    ecoTab === t.id
                      ? 'bg-gradient-to-r from-emerald-500/25 to-cyan-500/25 border border-cyan-500/40 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Highlight Card for WorkBuddy Education Edition when on CN or All */}
          {(ecoTab === 'cn' || ecoTab === 'all') && (
            <div className="rounded-2xl border border-emerald-500/40 bg-gradient-to-r from-emerald-950/50 via-slate-900/90 to-cyan-950/40 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xl">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-emerald-500/20 border border-emerald-500/40 px-3 py-0.5 text-xs font-semibold text-emerald-300">
                    国内教师与开发者首选 · 腾讯 WorkBuddy 教育公益版
                  </span>
                  <span className="text-xs font-mono text-cyan-300">
                    workbuddy.cn / copilot.tencent.com
                  </span>
                </div>
                <h3 className="text-lg sm:text-xl font-bold text-white">
                  全国在职教师每月 2,000 积分自动补满 + 混元系列免费无限兜底，一键转为标准 OpenAI / Claude Code 接口！
                </h3>
                <p className="text-xs sm:text-sm text-slate-300/90 leading-relaxed">
                  支持网页微信扫码、本地桌面端 <code className="text-emerald-300">~/.workbuddy</code> 凭证一键提取与腾讯云模型路由 CMR，原生调度{' '}
                  <code className="text-cyan-300">hunyuan-turbos-latest</code>、
                  <code className="text-cyan-300">hunyuan-t1-latest</code>、
                  <code className="text-cyan-300">deepseek-v3.1 / r1</code>、
                  <code className="text-cyan-300">glm-5</code> 与{' '}
                  <code className="text-cyan-300">kimi-k2.5</code>。
                </p>
              </div>
              <Link
                href="/dashboard?tab=accounts"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-5 py-3 text-xs sm:text-sm font-bold text-slate-950 transition-all shrink-0"
              >
                立即绑定 WorkBuddy 教育版
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          )}

          {/* Grid of Selected Providers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {displayedProviderIds.map((pid) => {
              const info = PROVIDER_INFO[pid];
              if (!info) return null;
              const isWorkBuddy = pid === 'workbuddy';
              return (
                <div
                  key={pid}
                  className={`glass-card glass-card-hover rounded-2xl p-5 flex flex-col justify-between space-y-4 ${
                    isWorkBuddy ? 'border-emerald-500/45 ring-1 ring-emerald-500/20' : ''
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-mono truncate ${info.pillClass}`}
                      >
                        {info.badge}
                      </span>
                      <RegionBadge region={info.region} />
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-white">
                      {info.label}
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {PROVIDER_SHOWCASE_DESC[pid] || info.category}
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-1">
                      {info.defaultModels.slice(0, 3).map((m) => (
                        <span
                          key={m}
                          className="rounded bg-slate-900/90 border border-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-300"
                        >
                          {m}
                        </span>
                      ))}
                      {info.defaultModels.length > 3 && (
                        <span className="text-[10px] text-slate-500 px-1 py-0.5">
                          +{info.defaultModels.length - 3}
                        </span>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-800/70 flex items-center justify-between text-xs text-slate-300">
                      <span className="flex items-center gap-1 text-emerald-400 text-[11px]">
                        <Zap className="w-3 h-3" />
                        {info.category}
                      </span>
                      <Link
                        href="/dashboard?tab=accounts"
                        className="text-cyan-300 hover:text-cyan-200 font-medium"
                      >
                        去绑定 →
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 3-Step Visual Pipeline */}
        <section id="pipeline" className="space-y-8">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className="text-xs font-mono uppercase tracking-wider text-cyan-400">
              3-Step Subscription-to-API Pipeline
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              三步将国内外个人或团队 AI 订阅转化为企业级 API 基础设施
            </h2>
            <p className="text-sm text-slate-400">
              内置官方登录引导、本地 CLI 凭证提取命令生成、DevTools cURL 智能解析、多号池负载均衡与四大协议互转。
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="glass-card glass-card-hover rounded-2xl p-6 relative overflow-hidden">
              <div className="flex items-center justify-between mb-4">
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 font-mono text-sm font-bold text-cyan-300">
                  01
                </span>
                <span className="text-xs font-mono text-cyan-400/90 bg-cyan-500/10 border border-cyan-500/20 rounded-full px-2.5 py-0.5">
                  Onboarding
                </span>
              </div>
              <h3 className="text-lg font-bold text-white mb-2">
                ① 登录 / 智能导入 22+ 平台订阅账号
              </h3>
              <p className="text-sm text-slate-300/90 leading-relaxed mb-4">
                支持一键打开官方授权页回调、复制本地客户端提取命令（如{' '}
                <code className="text-emerald-300">~/.workbuddy</code>、
                <code className="text-cyan-300">~/.qwen</code>、
                <code className="text-cyan-300">~/.gemini</code>、
                <code className="text-cyan-300">~/.codex</code>），或粘贴浏览器{' '}
                <code className="text-cyan-300">Copy as cURL</code> 自动识别入池。
              </p>
              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800/80 text-[11px] text-slate-400">
                <span className="rounded bg-slate-800/90 px-2 py-0.5">微信扫码/OAuth回调</span>
                <span className="rounded bg-slate-800/90 px-2 py-0.5">本地CLI一键提取</span>
                <span className="rounded bg-slate-800/90 px-2 py-0.5">cURL自动解析</span>
              </div>
            </div>

            <div className="glass-card glass-card-hover rounded-2xl p-6 relative overflow-hidden">
              <div className="flex items-center justify-between mb-4">
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 font-mono text-sm font-bold text-indigo-300">
                  02
                </span>
                <span className="text-xs font-mono text-indigo-300 bg-indigo-500/10 border border-indigo-500/20 rounded-full px-2.5 py-0.5">
                  Governance &amp; Routing
                </span>
              </div>
              <h3 className="text-lg font-bold text-white mb-2">
                ② 签发治理 API Key 与模型别名路由
              </h3>
              <p className="text-sm text-slate-300/90 leading-relaxed mb-4">
                按教学班级、项目或成员签发独立 <code className="text-indigo-300">sk-gk-...</code> 令牌，精细配置 Token 总额度、RPM 速率、渠道白名单，并支持
                <strong className="text-slate-100">模型别名映射</strong>（如将{' '}
                <code className="text-indigo-300">gpt-4o</code> 或{' '}
                <code className="text-indigo-300">claude-3-7-sonnet</code> 无感路由至{' '}
                <code className="text-emerald-300">hunyuan-turbos-latest</code> 或{' '}
                <code className="text-emerald-300">deepseek-v3.1</code>）。
              </p>
              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800/80 text-[11px] text-slate-400">
                <span className="rounded bg-slate-800/90 px-2 py-0.5">加权轮询 / 故障转移</span>
                <span className="rounded bg-slate-800/90 px-2 py-0.5">RPM &amp; 配额管控</span>
                <span className="rounded bg-slate-800/90 px-2 py-0.5">429 自动冷却切号</span>
              </div>
            </div>

            <div className="glass-card glass-card-hover rounded-2xl p-6 relative overflow-hidden">
              <div className="flex items-center justify-between mb-4">
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 font-mono text-sm font-bold text-emerald-300">
                  03
                </span>
                <span className="text-xs font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-full px-2.5 py-0.5">
                  Universal Agent Ready
                </span>
              </div>
              <h3 className="text-lg font-bold text-white mb-2">
                ③ 一键接入全生态 Coding Agent 与应用
              </h3>
              <p className="text-sm text-slate-300/90 leading-relaxed mb-4">
                控制台内置一键配置生成器，同时暴露 OpenAI Chat、Anthropic Messages、OpenAI Responses (Codex) 与 Gemini v1beta 四大标准协议，实时记录每次调用的耗时、Token 消耗与上游通道审计日志。
              </p>
              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800/80 text-[11px] text-slate-400">
                <span className="rounded bg-slate-800/90 px-2 py-0.5">Claude Code</span>
                <span className="rounded bg-slate-800/90 px-2 py-0.5">Codex CLI</span>
                <span className="rounded bg-slate-800/90 px-2 py-0.5">Cursor / Cline</span>
                <span className="rounded bg-slate-800/90 px-2 py-0.5">Cherry Studio / Dify</span>
              </div>
            </div>
          </div>

          {/* 2-Column Practical Quick Tutorial Card */}
          <div className="rounded-2xl border border-cyan-500/30 bg-gradient-to-r from-slate-900/95 via-cyan-950/20 to-indigo-950/25 p-6 space-y-5 shadow-xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-cyan-400" />
                <h3 className="text-base sm:text-lg font-bold text-white">
                  新手极速上手速览：从绑号到 Agent 调用只需 2 步
                </h3>
              </div>
              <Link
                href="/docs"
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 px-4 py-2 text-xs font-semibold text-cyan-200 transition-all self-start sm:self-auto"
              >
                阅读完整图文配置与 8 大 Agent 接入文档
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-2.5">
                <div className="text-sm font-bold text-emerald-300">
                  第 1 步：如何把已登录的国内外订阅配进来？
                </div>
                <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                  <li>
                    • <strong>官方扫码 / OAuth</strong>：腾讯 WorkBuddy 教育版微信扫码、Gemini / ChatGPT 官方 OAuth 回调一键绑定并自动续期。
                  </li>
                  <li>
                    • <strong>本机客户端一键提取</strong>：运行一行命令读取本机已登录的 <code className="text-emerald-300">.workbuddy</code>、<code className="text-cyan-300">.gemini</code>、<code className="text-cyan-300">.codex</code>、<code className="text-cyan-300">.claude</code> 或 <code className="text-cyan-300">.qwen</code> 凭证粘贴即用。
                  </li>
                  <li>
                    • <strong>网页 F12 Copy as cURL</strong>：在 Kimi / DeepSeek / 智谱 / 豆包 / Grok 网页版按 F12 右键聊天请求复制 cURL 粘贴，自动提取 Token 与请求头！
                  </li>
                </ul>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-2.5">
                <div className="text-sm font-bold text-cyan-300">
                  第 2 步：拿到 sk-gk-... 密钥后怎么给 Agent 用？
                </div>
                <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                  <li>
                    • <strong>OpenAI 兼容工具 (Cursor / OpenCode / Dify / SDK)</strong>：Base URL 填 <code className="text-cyan-300">{origin}/v1</code>，API Key 填 <code className="text-emerald-300">sk-gk-...</code>。
                  </li>
                  <li>
                    • <strong>Claude Code CLI</strong>：<code className="text-amber-300">ANTHROPIC_BASE_URL</code> 填根域名 <code className="text-amber-300">{origin}</code>（不带 /v1），内置 WorkBuddy 11128 提示词自动脱敏！
                  </li>
                  <li>
                    • <strong>模型别名路由</strong>：可将 <code className="text-indigo-300">gpt-4o</code> 映射为 <code className="text-emerald-300">deepseek-v4.1-flash</code>、<code className="text-emerald-300">glm-5.4</code> 或零积分免费的 <code className="text-emerald-300">hy4flash-free</code>！
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Multi-Protocol Endpoint Showcase */}
        <section id="protocols" className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <span className="text-xs font-mono uppercase tracking-wider text-indigo-400">
                Multi-Protocol Translation Engine
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-white mt-1">
                四大主流 AI 协议双向实时流式互转
              </h2>
            </div>
            <Link
              href="/dashboard?tab=playground"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 hover:text-cyan-200"
            >
              前往测试台在线发起 SSE 流式请求
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="glass-card rounded-2xl overflow-hidden">
            <div className="flex overflow-x-auto border-b border-slate-800 bg-slate-950/70 p-2 gap-2">
              {(
                [
                  { id: 'openai_chat', label: '/v1/chat/completions', sub: 'OpenAI 标准' },
                  { id: 'anthropic_messages', label: '/v1/messages', sub: 'Claude Code 协议' },
                  { id: 'openai_responses', label: '/v1/responses', sub: 'Codex 协议' },
                  { id: 'gemini_native', label: '/v1beta/models/*', sub: 'Gemini 原生' },
                ] as const
              ).map((tab) => {
                const active = activeProtocol === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveProtocol(tab.id)}
                    className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-left transition-all whitespace-nowrap ${
                      active
                        ? 'bg-gradient-to-r from-cyan-500/20 to-indigo-500/20 border border-cyan-500/40 text-white shadow'
                        : 'border border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/60'
                    }`}
                  >
                    <Code2 className={`w-4 h-4 ${active ? 'text-cyan-400' : 'text-slate-500'}`} />
                    <div>
                      <div className="text-xs font-mono font-semibold">{tab.label}</div>
                      <div className="text-[11px] text-slate-400">{tab.sub}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 p-6">
              <div className="lg:col-span-2 flex flex-col justify-between space-y-5">
                <div className="space-y-3">
                  <span className="inline-flex items-center rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-0.5 text-xs font-medium text-cyan-300">
                    {currentShowcase.badge}
                  </span>
                  <div className="font-mono text-xs text-indigo-300 bg-slate-950/80 border border-slate-800 rounded-lg px-3 py-1.5 inline-block">
                    {currentShowcase.endpoint}
                  </div>
                  <h3 className="text-xl font-bold text-white">
                    {currentShowcase.title}
                  </h3>
                  <p className="text-sm text-slate-300/90 leading-relaxed">
                    {currentShowcase.desc}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2">
                  <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    即插即用生态客户端
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {currentShowcase.clients}
                  </p>
                </div>
              </div>

              <div className="lg:col-span-3 rounded-xl border border-slate-800 bg-slate-950/95 overflow-hidden flex flex-col">
                <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800/90 bg-slate-900/70">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500/70" />
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500/70" />
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/70" />
                    <span className="ml-2 text-xs font-mono text-slate-400">
                      terminal · live endpoint snippet
                    </span>
                  </div>
                  <CopyButton
                    text={currentShowcase.code}
                    label="一键复制命令"
                    toastMessage="已复制代码示例"
                    size="xs"
                  />
                </div>
                <pre className="p-4 text-xs sm:text-[13px] font-mono text-slate-200 overflow-x-auto leading-relaxed flex-1">
                  <code>{currentShowcase.code}</code>
                </pre>
              </div>
            </div>
          </div>
        </section>

        {/* Enterprise Feature Strip */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5 flex items-start gap-3.5">
            <ShieldCheck className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-semibold text-white">AES-256-GCM 凭证加密与精细鉴权</h4>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                无状态 HMAC 管理会话 + 存储层敏感 Token 掩码保护 + API Key 独立配额、IP 白名单与 RPM 限流。
              </p>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5 flex items-start gap-3.5">
            <Boxes className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-semibold text-white">可插拔中间件与零代码新渠道</h4>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                内置系统提示词注入、客户端指纹伪装、安全护栏、告警 Webhook 及动态自定义订阅扩展器。
              </p>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5 flex items-start gap-3.5">
            <Server className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-semibold text-white">Vercel + Turso Edge SQLite 持久化</h4>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                零原生 C++ 依赖，支持 Turso (libSQL HTTP) / Vercel KV 跨冷启动永久持久化与全量备份迁移。
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-slate-800/80 bg-slate-950/90 py-8">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-cyan-400" />
            <span className="font-semibold text-slate-200">GetKey AI Relay Gateway</span>
            <span>· 22+ 国内外多订阅聚合反代与统一 API 分发系统</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/docs" className="text-cyan-300 hover:text-cyan-200 transition-colors">
              配置与接入教程
            </Link>
            <Link href="/login" className="hover:text-cyan-300 transition-colors">
              管理员登录
            </Link>
            <Link href="/dashboard" className="hover:text-cyan-300 transition-colors">
              管理控制台
            </Link>
            <Link href="/dashboard?tab=playground" className="hover:text-cyan-300 transition-colors">
              在线测试台
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
