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
} from 'lucide-react';
import { CopyButton, useOrigin } from '@/components/console/ui';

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

type ProtocolKey = 'openai_chat' | 'anthropic_messages' | 'openai_responses' | 'gemini_native';

export default function LandingPage() {
  const origin = useOrigin();
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [activeProtocol, setActiveProtocol] = useState<ProtocolKey>('openai_chat');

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
      desc: '零改动替换所有支持自定义 OPENAI_BASE_URL 的 IDE、桌面客户端与开发框架，自动路由至 Gemini、WorkBuddy 或 ChatGPT 订阅池。',
      clients: 'Cursor · Cline · Roo Code · Cherry Studio · Dify · LangChain · OpenAI SDK',
      code: `curl ${origin}/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer sk-gk-your-api-key" \\
  -d '{
    "model": "workbuddy-claude-3.7-sonnet",
    "stream": true,
    "messages": [
      { "role": "user", "content": "用 TypeScript 实现高并发令牌桶限流器" }
    ]
  }'`,
    },
    anthropic_messages: {
      badge: 'Anthropic Messages 原生协议',
      endpoint: 'POST /v1/messages',
      title: 'Claude Code CLI 原生直连任意订阅渠道',
      desc: '完整实现 Anthropic Messages SSE 事件流（message_start / content_block_delta / message_stop），让 Claude Code 直接驱动 WorkBuddy、Gemini 2.5 Pro 或 GPT-4.1 订阅！',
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
    "model": "gemini-2.5-pro",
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
    "model": "codex-mini-latest",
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

  return (
    <div className="min-h-screen bg-slate-950 bg-cyber-radial relative overflow-x-hidden">
      {/* Subtle Grid Overlay */}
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
                <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] font-mono text-cyan-300">
                  AI Relay Hub
                </span>
              </div>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                Multi-Subscription AI Aggregator &amp; Unified API Gateway
              </p>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm text-slate-300">
            <a href="#pipeline" className="hover:text-cyan-300 transition-colors">
              工作原理
            </a>
            <a href="#protocols" className="hover:text-cyan-300 transition-colors">
              多协议端点
            </a>
            <a href="#providers" className="hover:text-cyan-300 transition-colors">
              订阅渠道生态
            </a>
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
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-medium text-emerald-300">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
            </span>
            Vercel Serverless 原生架构 · 支持 OAuth 回调 / cURL 智能解析 / 四大 Agent 协议直连
          </div>

          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-tight text-white">
            GetKey · 多订阅 AI 聚合反代与{' '}
            <span className="bg-gradient-to-r from-cyan-400 via-indigo-400 to-emerald-400 bg-clip-text text-transparent">
              统一 API 网关
            </span>
          </h1>

          <p className="text-base sm:text-lg text-slate-300/90 max-w-3xl mx-auto leading-relaxed">
            将你现有的{' '}
            <span className="text-cyan-300 font-medium">Gemini Advanced</span>、
            <span className="text-emerald-300 font-medium">WorkBuddy</span>、
            <span className="text-indigo-300 font-medium">ChatGPT Plus / Codex</span>、
            <span className="text-amber-300 font-medium">Claude Pro / Max</span>{' '}
            及任意自定义 AI 订阅账号汇聚成高可用号池，签发具备额度治理与模型别名路由的标准{' '}
            <code className="rounded bg-slate-800/90 border border-slate-700 px-1.5 py-0.5 text-cyan-300 text-sm">
              sk-gk-...
            </code>{' '}
            密钥，一键赋能 Claude Code、Codex CLI、Cursor 与全生态 AI Agent。
          </p>

          {/* Hero CTAs */}
          <div className="flex flex-wrap items-center justify-center gap-3.5 pt-2">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 px-6 py-3.5 text-sm font-semibold text-white shadow-xl shadow-cyan-500/20 transition-all"
            >
              <Sparkles className="w-4 h-4" />
              进入控制台 · 绑定订阅与签发 Key
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/dashboard?tab=playground"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 hover:bg-slate-800/90 hover:border-cyan-500/40 px-6 py-3.5 text-sm font-semibold text-slate-100 transition-all"
            >
              <Terminal className="w-4 h-4 text-emerald-400" />
              打开多协议在线测试台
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
              GET /api/health · 零冷启动阻塞架构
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
                  {healthLoading ? '...' : (health?.totalModels ?? 19)}
                </span>
                <span className="text-xs text-slate-400">跨平台统一路由</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Serverless 运行时 &amp; 存储</span>
                <Database className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="mt-2 flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-emerald-300">
                  {health?.storage?.driver === 'vercel-kv'
                    ? 'Vercel KV / Upstash'
                    : 'Serverless JSON 引擎'}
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

        {/* 3-Step Visual Pipeline */}
        <section id="pipeline" className="space-y-8">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className="text-xs font-mono uppercase tracking-wider text-cyan-400">
              3-Step Subscription-to-API Pipeline
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              三步将个人或团队 AI 订阅转化为企业级 API 基础设施
            </h2>
            <p className="text-sm text-slate-400">
              无需手写复杂抓包脚本，内置 OAuth PKCE 授权、cURL 智能提取、多号池负载均衡与协议双向翻译。
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Step 1 */}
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
                ① 登录 / 智能导入多平台订阅账号
              </h3>
              <p className="text-sm text-slate-300/90 leading-relaxed mb-4">
                支持一键拉起官方 OAuth 授权页并粘贴回调 URL 自动换取 Token，或直接粘贴浏览器 DevTools{' '}
                <code className="text-cyan-300">Copy as cURL</code>、Cookie、以及本地{' '}
                <code className="text-cyan-300">~/.gemini/oauth_creds.json</code> /{' '}
                <code className="text-cyan-300">~/.codex/auth.json</code> / WorkBuddy 会话 JSON 自动识别入池。
              </p>
              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800/80 text-[11px] text-slate-400">
                <span className="rounded bg-slate-800/90 px-2 py-0.5">OAuth PKCE 回调</span>
                <span className="rounded bg-slate-800/90 px-2 py-0.5">cURL 自动解析</span>
                <span className="rounded bg-slate-800/90 px-2 py-0.5">Token 自动续期</span>
              </div>
            </div>

            {/* Step 2 */}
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
                按项目或成员签发独立 <code className="text-indigo-300">sk-gk-...</code> 令牌，精细配置 Token 总额度、RPM 速率限制、渠道与模型白名单，并支持强大的
                <strong className="text-slate-100">模型别名映射</strong>（例如将客户端请求的{' '}
                <code className="text-indigo-300">gpt-4o</code> 无感路由至{' '}
                <code className="text-emerald-300">workbuddy-claude-3.7-sonnet</code>）。
              </p>
              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800/80 text-[11px] text-slate-400">
                <span className="rounded bg-slate-800/90 px-2 py-0.5">加权轮询 / 故障转移</span>
                <span className="rounded bg-slate-800/90 px-2 py-0.5">RPM &amp; 配额管控</span>
                <span className="rounded bg-slate-800/90 px-2 py-0.5">429 自动冷却切号</span>
              </div>
            </div>

            {/* Step 3 */}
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
            {/* Tabs Bar */}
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

            {/* Active Showcase Body */}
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

        {/* Supported Subscription Channels & Extensibility */}
        <section id="providers" className="space-y-6">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className="text-xs font-mono uppercase tracking-wider text-emerald-400">
              Pluggable Subscription Adapters
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              原生支持主流 AI 会员订阅，零代码无限扩展新渠道
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              {
                name: 'Google Gemini 订阅',
                tag: 'Gemini Advanced / CLI',
                color: 'border-cyan-500/30 text-cyan-300 bg-cyan-500/10',
                desc: '支持 Google OAuth2 PKCE 授权续期、Gemini CLI 凭证与 Cookie/API 反代，畅享 gemini-2.5-pro / flash。',
              },
              {
                name: 'WorkBuddy 订阅',
                tag: 'WorkBuddy / CodeBuddy',
                color: 'border-emerald-500/30 text-emerald-300 bg-emerald-500/10',
                desc: '支持 WorkBuddy OAuth 登录、IDE Session JSON 与浏览器 cURL 导入，聚合 Claude 3.7/4 与 DeepSeek R1。',
              },
              {
                name: 'ChatGPT / Codex 订阅',
                tag: 'Plus / Pro / Team',
                color: 'border-indigo-500/30 text-indigo-300 bg-indigo-500/10',
                desc: '支持 OpenAI OAuth PKCE、accessToken 会话提取与 Codex Responses 流式协议，覆盖 gpt-4.1 / o3 / codex。',
              },
              {
                name: 'Claude Pro / Max',
                tag: 'Anthropic Subscription',
                color: 'border-amber-500/30 text-amber-300 bg-amber-500/10',
                desc: '支持 Claude OAuth / SessionKey 与中转上游接入，完整保留思维链与工具调用流式输出。',
              },
              {
                name: '自定义订阅扩展器',
                tag: 'Zero-Code Custom Spec',
                color: 'border-fuchsia-500/30 text-fuchsia-300 bg-fuchsia-500/10',
                desc: '在控制台填写 BaseURL、Bearer/Cookie/Header 鉴权方式与模型列表，无需改代码即可接入任意未来 AI 订阅平台！',
              },
            ].map((item) => (
              <div
                key={item.name}
                className="glass-card glass-card-hover rounded-2xl p-5 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2.5">
                  <span
                    className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-mono ${item.color}`}
                  >
                    {item.tag}
                  </span>
                  <h3 className="text-base font-bold text-white">{item.name}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{item.desc}</p>
                </div>
                <div className="pt-2 border-t border-slate-800/70 flex items-center justify-between text-xs text-slate-300">
                  <span className="flex items-center gap-1 text-emerald-400">
                    <Zap className="w-3.5 h-3.5" />
                    沙箱 + 实盘双模
                  </span>
                  <Link href="/dashboard?tab=accounts" className="hover:text-cyan-300">
                    去绑定 →
                  </Link>
                </div>
              </div>
            ))}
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
              <h4 className="text-sm font-semibold text-white">可插拔中间件插件中心</h4>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                内置系统提示词注入、客户端指纹伪装、内容安全护栏与异常告警 Webhook，支持在线热开关与 JSON 配置。
              </p>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5 flex items-start gap-3.5">
            <Server className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-semibold text-white">Vercel 一键部署 &amp; 双擎持久化</h4>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                零原生 C++ 依赖，自动适配 Vercel KV / Upstash Redis 持久化或本地 JSON 快照存储，支持全量备份导入导出。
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
            <span>· 多订阅聚合反代与统一 API 分发系统</span>
          </div>
          <div className="flex items-center gap-5">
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
