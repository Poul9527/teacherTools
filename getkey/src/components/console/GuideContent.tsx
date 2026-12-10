'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  KeyRound,
  Terminal,
  Globe,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  Layers,
  Code2,
  Cpu,
  ShieldCheck,
  HelpCircle,
  Zap,
  Boxes,
} from 'lucide-react';
import type { ApiKeyRecord } from '@/types';
import { CopyButton, useOrigin } from './ui';
import type { ConsoleTabId } from './console-types';

type ShellKind = 'powershell' | 'bash';

type AgentCategoryTab =
  | 'claude_code'
  | 'codex_cli'
  | 'opencode_aider'
  | 'ide_cursor'
  | 'vscode_cline'
  | 'desktop_chat'
  | 'workflow_bot'
  | 'sdk_curl';

const CURATED_MODELS = [
  { id: 'deepseek-v4.1-flash', note: 'WorkBuddy 教育版 · DeepSeek V4.1 极速推理' },
  { id: 'glm-5.4', note: 'WorkBuddy 教育版 / 智谱旗舰编程模型' },
  { id: 'hy4flash-free', note: 'WorkBuddy 教育版 · 零积分永久免费兜底' },
  { id: 'kimi-k2.5', note: 'Kimi K2.5 / WorkBuddy 长上下文编码' },
  { id: 'minimax-m4', note: 'WorkBuddy / MiniMax M4 旗舰' },
  { id: 'hy4std', note: '腾讯混元 4 标准版' },
  { id: 'step-5', note: '阶跃星辰 Step-5 推理' },
  { id: 'gemini-2.5-pro', note: 'Google Gemini 2.5 Pro' },
  { id: 'gpt-4o', note: 'OpenAI GPT-4o (或用作别名源模型)' },
  { id: 'claude-sonnet-4-20250514', note: 'Anthropic Claude Sonnet 4' },
  { id: 'qwen3-coder-plus', note: '阿里通义 Qwen3 Coder Plus' },
];

export default function GuideContent({
  apiKeys,
  availableModels,
  onJumpTab,
}: {
  apiKeys?: ApiKeyRecord[];
  availableModels?: Array<{ id: string; provider: string }>;
  onJumpTab?: (tab: ConsoleTabId) => void;
}) {
  const origin = useOrigin();

  const [selectedKey, setSelectedKey] = useState<string>('sk-gk-你的专属密钥');
  const [selectedModel, setSelectedModel] = useState<string>(
    'deepseek-v4.1-flash'
  );
  const [shell, setShell] = useState<ShellKind>('powershell');
  const [agentTab, setAgentTab] = useState<AgentCategoryTab>('claude_code');

  // Auto-populate real active API key when rendered inside /dashboard
  useEffect(() => {
    if (apiKeys && apiKeys.length > 0) {
      const active = apiKeys.find((k) => k.status === 'active') || apiKeys[0];
      if (active?.key) {
        setSelectedKey((prev) =>
          prev === 'sk-gk-你的专属密钥' || !prev ? active.key : prev
        );
      }
    }
  }, [apiKeys]);

  // Auto-select realistic active model if available
  useEffect(() => {
    if (availableModels && availableModels.length > 0) {
      const preferred =
        availableModels.find((m) => m.id === 'deepseek-v4.1-flash') ||
        availableModels.find((m) => m.id === 'glm-5.4') ||
        availableModels.find((m) => m.id === 'hy4flash-free') ||
        availableModels[0];
      if (preferred?.id) {
        setSelectedModel((prev) => prev || preferred.id);
      }
    }
  }, [availableModels]);

  const modelChoices = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of CURATED_MODELS) {
      map.set(item.id, `${item.id} (${item.note})`);
    }
    if (availableModels) {
      for (const m of availableModels) {
        if (!map.has(m.id)) {
          map.set(m.id, `${m.id} [${m.provider}]`);
        }
      }
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [availableModels]);

  const cliExtractRows = useMemo(
    () => [
      {
        platform: '腾讯 WorkBuddy (国内 / 教育公益版)',
        badge: '强烈推荐 · 2000积分/月 + hy4flash-free 免费',
        pathWin:
          '%USERPROFILE%\\.workbuddy\\* 或 %USERPROFILE%\\.config\\magpie\\plugin-auth.json',
        pathUnix: '~/.workbuddy/* 或 ~/.config/magpie/plugin-auth.json',
        cmdWin:
          'Get-Content "$env:USERPROFILE\\.config\\magpie\\plugin-auth.json","$env:LOCALAPPDATA\\opencode-workbuddy-auth\\auth.json","$env:USERPROFILE\\.workbuddy\\*.json" -ErrorAction SilentlyContinue',
        cmdUnix:
          'cat ~/.config/magpie/plugin-auth.json ~/.local/share/opencode-workbuddy-auth/auth.json ~/.workbuddy/*.json 2>/dev/null',
      },
      {
        platform: 'Google Gemini CLI',
        badge: 'Google OAuth 持久刷新凭证',
        pathWin: '%USERPROFILE%\\.gemini\\oauth_creds.json',
        pathUnix: '~/.gemini/oauth_creds.json',
        cmdWin:
          'Get-Content "$env:USERPROFILE\\.gemini\\oauth_creds.json" -ErrorAction SilentlyContinue',
        cmdUnix: 'cat ~/.gemini/oauth_creds.json',
      },
      {
        platform: 'OpenAI Codex CLI',
        badge: 'ChatGPT Plus / Pro / Team 令牌',
        pathWin: '%USERPROFILE%\\.codex\\auth.json',
        pathUnix: '~/.codex/auth.json',
        cmdWin:
          'Get-Content "$env:USERPROFILE\\.codex\\auth.json" -ErrorAction SilentlyContinue',
        cmdUnix: 'cat ~/.codex/auth.json',
      },
      {
        platform: 'Anthropic Claude Code CLI',
        badge: 'Claude Pro / Max 订阅凭证',
        pathWin: '%USERPROFILE%\\.claude\\.credentials.json',
        pathUnix: '~/.claude/.credentials.json',
        cmdWin:
          'Get-Content "$env:USERPROFILE\\.claude\\.credentials.json" -ErrorAction SilentlyContinue',
        cmdUnix: 'cat ~/.claude/.credentials.json',
      },
      {
        platform: '阿里通义 Qwen Code CLI',
        badge: '通义千问免费 / 百炼编码授权',
        pathWin: '%USERPROFILE%\\.qwen\\oauth_creds.json',
        pathUnix: '~/.qwen/oauth_creds.json',
        cmdWin:
          'Get-Content "$env:USERPROFILE\\.qwen\\oauth_creds.json" -ErrorAction SilentlyContinue',
        cmdUnix: 'cat ~/.qwen/oauth_creds.json',
      },
    ],
    []
  );

  /* ==================== Dynamic Agent Snippets ==================== */

  const claudeCodeTempCmd =
    shell === 'powershell'
      ? `# Windows PowerShell 临时启动 Claude Code (注意 Base URL 填根域名，不要加 /v1)
$env:ANTHROPIC_BASE_URL="${origin}"
$env:ANTHROPIC_AUTH_TOKEN="${selectedKey}"
$env:ANTHROPIC_API_KEY="${selectedKey}"
$env:ANTHROPIC_MODEL="${selectedModel}"
claude`
      : `# macOS / Linux Bash 临时启动 Claude Code (注意 Base URL 填根域名，不要加 /v1)
export ANTHROPIC_BASE_URL="${origin}"
export ANTHROPIC_AUTH_TOKEN="${selectedKey}"
export ANTHROPIC_API_KEY="${selectedKey}"
export ANTHROPIC_MODEL="${selectedModel}"
claude`;

  const claudeCodeSettingsJson = `{
  "env": {
    "ANTHROPIC_BASE_URL": "${origin}",
    "ANTHROPIC_AUTH_TOKEN": "${selectedKey}",
    "ANTHROPIC_API_KEY": "${selectedKey}",
    "ANTHROPIC_MODEL": "${selectedModel}",
    "ANTHROPIC_DEFAULT_SONNET_MODEL": "${selectedModel}",
    "ANTHROPIC_SMALL_FAST_MODEL": "hy4flash-free"
  }
}`;

  const codexEnvCmd =
    shell === 'powershell'
      ? `# Windows PowerShell 启动 OpenAI Codex CLI
$env:OPENAI_BASE_URL="${origin}/v1"
$env:OPENAI_API_KEY="${selectedKey}"
codex -m "${selectedModel}"`
      : `# macOS / Linux Bash 启动 OpenAI Codex CLI
export OPENAI_BASE_URL="${origin}/v1"
export OPENAI_API_KEY="${selectedKey}"
codex -m "${selectedModel}"`;

  const codexConfigToml = `# 保存至 ~/.codex/config.toml (Windows 为 %USERPROFILE%\\.codex\\config.toml)
model = "${selectedModel}"
model_provider = "getkey"

[model_providers.getkey]
name = "GetKey Multi-Subscription Relay"
base_url = "${origin}/v1"
env_key = "GETKEY_API_KEY"
wire_api = "responses"

# 然后在终端设置环境变量 GETKEY_API_KEY="${selectedKey}" 即可直接运行 codex`;

  const openCodeJson = `{
  "$schema": "https://opencode.ai/config.json",
  "model": "getkey/${selectedModel}",
  "small_model": "getkey/hy4flash-free",
  "provider": {
    "getkey": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "GetKey 聚合网关",
      "options": {
        "baseURL": "${origin}/v1",
        "apiKey": "${selectedKey}"
      },
      "models": {
        "${selectedModel}": {
          "name": "${selectedModel}"
        },
        "glm-5.4": {
          "name": "WorkBuddy GLM-5.4"
        },
        "deepseek-v4.1-flash": {
          "name": "WorkBuddy DeepSeek-V4.1-Flash"
        },
        "hy4flash-free": {
          "name": "WorkBuddy 混元4 Flash (零积分免费)"
        },
        "kimi-k2.5": {
          "name": "Kimi K2.5"
        }
      }
    }
  }
}`;

  const aiderCmd =
    shell === 'powershell'
      ? `# Windows PowerShell 启动 Aider 编程助手
$env:OPENAI_API_BASE="${origin}/v1"
$env:OPENAI_API_KEY="${selectedKey}"
aider --model "openai/${selectedModel}"`
      : `# macOS / Linux 启动 Aider 编程助手
export OPENAI_API_BASE="${origin}/v1"
export OPENAI_API_KEY="${selectedKey}"
aider --model "openai/${selectedModel}"`;

  const continueYaml = `# ~/.continue/config.yaml 示例
name: GetKey Relay Config
version: 1.0.0
schema: v1
models:
  - name: GetKey - ${selectedModel}
    provider: openai
    model: ${selectedModel}
    apiBase: ${origin}/v1
    apiKey: ${selectedKey}
    roles:
      - chat
      - edit
      - apply`;

  const curlStreamSnippet =
    shell === 'powershell'
      ? `# Windows PowerShell 调用测试 (使用 curl.exe)
curl.exe -N "${origin}/v1/chat/completions" \`
  -H "Content-Type: application/json" \`
  -H "Authorization: Bearer ${selectedKey}" \`
  -d "{\\"model\\":\\"${selectedModel}\\",\\"stream\\":true,\\"messages\\":[{\\"role\\":\\"user\\",\\"content\\":\\"你好，请计算 37 * 23 并介绍你的模型能力\\"}]}"`
      : `# macOS / Linux Bash 流式调用测试
curl -N "${origin}/v1/chat/completions" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${selectedKey}" \\
  -d '{
    "model": "${selectedModel}",
    "stream": true,
    "messages": [
      { "role": "user", "content": "你好，请计算 37 * 23 并介绍你的模型能力" }
    ]
  }'`;

  const pythonAndTsSdkSnippet = `# ==================== 1) Python (openai 官方 SDK) ====================
from openai import OpenAI

client = OpenAI(
    base_url="${origin}/v1",
    api_key="${selectedKey}",
)

stream = client.chat.completions.create(
    model="${selectedModel}",
    messages=[{"role": "user", "content": "用 Python 写一个异步并发爬虫框架骨架"}],
    stream=True,
)
for chunk in stream:
    if chunk.choices and chunk.choices[0].delta.content:
        print(chunk.choices[0].delta.content, end="", flush=True)


// ==================== 2) Node.js / TypeScript (openai & @anthropic-ai/sdk) ====================
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';

// 方式 A：标准 OpenAI SDK (baseURL 带 /v1)
const openai = new OpenAI({
  baseURL: '${origin}/v1',
  apiKey: '${selectedKey}',
});

// 方式 B：Anthropic 官方 SDK (baseURL 填根域名，不带 /v1)
const anthropic = new Anthropic({
  baseURL: '${origin}',
  apiKey: '${selectedKey}',
});

// 方式 C：Google Gemini 官方 @google/genai SDK
// 请求端点: ${origin}/v1beta/models/${selectedModel}:generateContent (Header: x-goog-api-key: ${selectedKey})`;

  return (
    <div className="space-y-8">
      {/* ==================== Interactive Live Snippet Config Bar ==================== */}
      <div className="rounded-2xl border border-cyan-500/35 bg-gradient-to-r from-slate-900/95 via-cyan-950/25 to-indigo-950/30 p-5 shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm sm:text-base font-bold text-white">
              交互式配置联动工作台（修改下方任意参数，全页所有教程命令与配置文件实时自动替换！）
            </h2>
          </div>

          {/* Shell OS Toggle */}
          <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950/90 p-1 gap-1">
            <button
              type="button"
              onClick={() => setShell('powershell')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition-all ${
                shell === 'powershell'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Windows PowerShell
            </button>
            <button
              type="button"
              onClick={() => setShell('bash')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition-all ${
                shell === 'bash'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              macOS / Linux Bash
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {/* Origin */}
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-400 flex items-center gap-1">
              <Globe className="w-3.5 h-3.5 text-cyan-400" />
              当前网关地址 (自动识别)
            </label>
            <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-2">
              <code className="text-xs font-mono text-cyan-300 truncate flex-1">
                {origin}
              </code>
              <CopyButton text={origin} label="复制" size="xs" />
            </div>
          </div>

          {/* API Key */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-medium text-slate-400 flex items-center gap-1 whitespace-nowrap">
                <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
                你的 GetKey 密钥 (sk-gk-...)
              </label>
              {apiKeys && apiKeys.length > 0 && (
                <select
                  value={
                    apiKeys.some((k) => k.key === selectedKey) ? selectedKey : ''
                  }
                  onChange={(e) => {
                    if (e.target.value) setSelectedKey(e.target.value);
                  }}
                  className="bg-transparent text-[11px] text-emerald-300 focus:outline-none cursor-pointer max-w-[140px] truncate"
                >
                  <option value="" className="bg-slate-900">
                    切换已有密钥...
                  </option>
                  {apiKeys.map((k) => (
                    <option key={k.id} value={k.key} className="bg-slate-900">
                      {k.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <input
              type="text"
              value={selectedKey}
              onChange={(e) => setSelectedKey(e.target.value)}
              placeholder="粘贴你的 sk-gk-... 密钥，全页代码实时更新"
              className="w-full rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-2 text-xs font-mono text-emerald-300 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          {/* Model */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-medium text-slate-400 flex items-center gap-1 whitespace-nowrap">
                <Cpu className="w-3.5 h-3.5 text-indigo-400" />
                默认调用模型 ID
              </label>
              <select
                value={
                  modelChoices.some((m) => m.id === selectedModel)
                    ? selectedModel
                    : ''
                }
                onChange={(e) => {
                  if (e.target.value) setSelectedModel(e.target.value);
                }}
                className="bg-transparent text-[11px] text-indigo-300 focus:outline-none cursor-pointer max-w-[155px] truncate"
              >
                <option value="" className="bg-slate-900">
                  快速选择热门模型...
                </option>
                {modelChoices.map((m) => (
                  <option key={m.id} value={m.id} className="bg-slate-900">
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              placeholder="例如 deepseek-v4.1-flash / glm-5.4 / hy4flash-free"
              className="w-full rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-2 text-xs font-mono text-indigo-300 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Chapter Anchor Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80 text-xs">
          <span className="text-slate-400">章节直达:</span>
          <a
            href="#chapter-onboarding"
            className="rounded-lg border border-slate-800 bg-slate-950/80 hover:border-cyan-500/40 px-2.5 py-1 text-slate-200 transition-colors"
          >
            1. 订阅账号绑号全攻略
          </a>
          <a
            href="#chapter-key-routing"
            className="rounded-lg border border-slate-800 bg-slate-950/80 hover:border-cyan-500/40 px-2.5 py-1 text-slate-200 transition-colors"
          >
            2. 签发 Key 与 Base URL 避坑表
          </a>
          <a
            href="#chapter-agents"
            className="rounded-lg border border-slate-800 bg-slate-950/80 hover:border-cyan-500/40 px-2.5 py-1 text-cyan-300 font-medium transition-colors"
          >
            3. 八大类 AI Agent 保姆级接入
          </a>
          <a
            href="#chapter-faq"
            className="rounded-lg border border-slate-800 bg-slate-950/80 hover:border-cyan-500/40 px-2.5 py-1 text-slate-200 transition-colors"
          >
            4. 常见排错 FAQ
          </a>
        </div>
      </div>

      {/* ==================== CHAPTER 1: 订阅账号配置全攻略 ==================== */}
      <section id="chapter-onboarding" className="glass-card rounded-2xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
          <div className="space-y-1">
            <span className="text-xs font-mono uppercase tracking-wider text-emerald-400">
              Chapter 01 · Subscription Onboarding Guide
            </span>
            <h3 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
              <Layers className="w-5 h-5 text-emerald-400" />
              第一步：如何把你已有的国内外 AI 订阅账号配置进网关？
            </h3>
            <p className="text-xs sm:text-sm text-slate-400">
              支持 12 大国内主流订阅（腾讯 WorkBuddy 教育公益版、DeepSeek、Kimi、智谱、千问、豆包等）与 10 大海外订阅，任选以下 4 种最顺手的方式入池：
            </p>
          </div>

          {onJumpTab ? (
            <button
              type="button"
              onClick={() => onJumpTab('accounts')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 px-4 py-2.5 text-xs font-semibold text-emerald-200 shrink-0"
            >
              前往「订阅账号池」立即绑号
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <Link
              href="/dashboard?tab=accounts"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 px-4 py-2.5 text-xs font-semibold text-emerald-200 shrink-0"
            >
              进入控制台「订阅账号池」
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>

        {/* Method 1: Official OAuth / QR Scan */}
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-2.5 py-0.5 text-xs font-mono font-bold text-emerald-300">
                姿势 1 · 最推荐
              </span>
              <h4 className="text-sm sm:text-base font-bold text-white">
                官方 OAuth / 微信扫码授权绑定（自动带出 refresh_token 持久续期）
              </h4>
            </div>
            <span className="text-[11px] text-emerald-300">
              适用：腾讯 WorkBuddy 教育版 · Google Gemini · ChatGPT / Codex
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-2">
              <div className="font-bold text-emerald-300">
                腾讯 WorkBuddy（国内 / 教师教育公益版）
              </div>
              <p className="text-slate-300/90 leading-relaxed">
                1. 在「订阅账号池 → 登录/绑定」选择 <strong>WorkBuddy 教育版</strong>，点击「生成官方登录授权页链接」。<br />
                2. 打开腾讯官方页使用<strong>微信扫码或手机号登录</strong>（认证教师每月享 2,000 积分 + <code className="text-cyan-300">hy4flash-free</code> 零积分免费）。<br />
                3. 授权完成后点击「解析回调并填充凭证」，网关会自动识别你的企业 ID（<code className="text-emerald-300">X-Enterprise-Id</code>）并启用 28 天周期无感自动续期！
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-2">
              <div className="font-bold text-cyan-300">
                Google Gemini (Advanced / AI Premium)
              </div>
              <p className="text-slate-300/90 leading-relaxed">
                1. 选择 <strong>Google Gemini</strong>，点击生成 Google OAuth2 PKCE 授权链接并在新标签页登录 Google 账号。<br />
                2. 同意授权后浏览器会跳转到 <code className="text-cyan-300">http://localhost:.../?code=4/0A...</code>（即使显示无法访问此网站也完全正常！）。<br />
                3. 直接复制浏览器<strong>地址栏整串 URL</strong> 粘贴回第 2 步输入框，点击换取凭证即可保存。
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-2">
              <div className="font-bold text-indigo-300">
                OpenAI ChatGPT (Plus / Pro / Team)
              </div>
              <p className="text-slate-300/90 leading-relaxed">
                1. 选择 <strong>ChatGPT / Codex</strong>，生成 <code className="text-indigo-300">auth.openai.com</code> PKCE 登录链接。<br />
                2. 完成账号验证后，同样将浏览器跳转的回调 URL 或 Authorization Code 粘贴回弹窗。<br />
                3. 自动获取 <code className="text-indigo-300">access_token</code> 与 <code className="text-indigo-300">refresh_token</code>，支持 GPT-4.1 / o3 / Codex 全系列。
              </p>
            </div>
          </div>
        </div>

        {/* Method 2: Local Desktop / CLI One-Click Extraction */}
        <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/15 p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-cyan-500/20 border border-cyan-500/40 px-2.5 py-0.5 text-xs font-mono font-bold text-cyan-300">
                姿势 2 · 极速零抓包
              </span>
              <h4 className="text-sm sm:text-base font-bold text-white">
                本机已登录桌面端 / CLI 凭证一键提取（复制 JSON 粘贴即绑好！）
              </h4>
            </div>
            <span className="text-[11px] text-cyan-300">
              当前命令格式: {shell === 'powershell' ? 'Windows PowerShell' : 'macOS / Linux Bash'}
            </span>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            如果你电脑上已经登录过 <strong>WorkBuddy 桌面端/插件、Gemini CLI、Codex CLI、Claude Code 或 Qwen CLI</strong>，直接在本机终端运行对应的一键读取命令，将打印出的 JSON 全选复制，粘贴到控制台<strong>「绑定订阅账号 → cURL / Cookie / JSON 导入」</strong>即可自动解析全部字段！
          </p>

          <div className="space-y-2.5">
            {cliExtractRows.map((row) => {
              const cmd = shell === 'powershell' ? row.cmdWin : row.cmdUnix;
              const filePath = shell === 'powershell' ? row.pathWin : row.pathUnix;
              return (
                <div
                  key={row.platform}
                  className="rounded-xl border border-slate-800 bg-slate-950/90 p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-white">
                        {row.platform}
                      </span>
                      <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-emerald-300">
                        {row.badge}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        路径: {filePath}
                      </span>
                    </div>
                    <CopyButton
                      text={cmd}
                      label="复制提取命令"
                      toastMessage={`已复制 ${row.platform} 凭证提取命令`}
                      size="xs"
                    />
                  </div>
                  <pre className="text-xs font-mono text-cyan-300 overflow-x-auto bg-slate-900/80 rounded-lg px-3 py-2 border border-slate-800/80">
                    <code>{cmd}</code>
                  </pre>
                </div>
              );
            })}
          </div>
        </div>

        {/* Method 3: Browser F12 Copy as cURL */}
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/15 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-indigo-500/20 border border-indigo-500/40 px-2.5 py-0.5 text-xs font-mono font-bold text-indigo-300">
                姿势 3 · 万能通杀法
              </span>
              <h4 className="text-sm sm:text-base font-bold text-white">
                网页端 F12 抓包「Copy as cURL」智能解析（通杀国内外 22+ 网页会员订阅）
              </h4>
            </div>
            <span className="text-[11px] text-indigo-300">
              适用：Kimi / DeepSeek / 智谱清言 / 豆包 / 海螺 / 元宝 / 文心 / Grok / Perplexity / Cursor 等
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {[
              {
                step: 'STEP 01',
                title: '登录对应 AI 官网网页版',
                desc: '在 Chrome / Edge 浏览器正常登录你的会员账号（如 kimi.com、chat.deepseek.com、chatglm.cn、doubao.com、grok.com）。',
              },
              {
                step: 'STEP 02',
                title: '按 F12 打开 Network 面板',
                desc: '按下键盘 F12（或右键网页空白处点「检查」），顶部切换到「Network (网络)」选项卡，筛选器点选「Fetch/XHR」。',
              },
              {
                step: 'STEP 03',
                title: '发一条消息并 Copy as cURL',
                desc: '在网页聊天框随便发送“你好”，在右侧新出现的请求上右键 -> 选择「Copy」->「Copy as cURL (bash)」。',
              },
              {
                step: 'STEP 04',
                title: '一键粘贴解析 & 连通测试',
                desc: '进入 GetKey「订阅账号池 -> cURL / Cookie / JSON 导入」，粘贴整段 cURL 点「智能识别」，保存后点击「连通测试」变绿即成功！',
              },
            ].map((s) => (
              <div
                key={s.step}
                className="rounded-xl border border-slate-800 bg-slate-950/85 p-3.5 space-y-1.5"
              >
                <span className="text-[10px] font-mono font-bold text-indigo-400">
                  {s.step}
                </span>
                <div className="font-bold text-white">{s.title}</div>
                <p className="text-slate-400 leading-relaxed">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Method 4: Coding Plan / Subscriber Token Direct Fill */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-amber-500/20 border border-amber-500/40 px-2.5 py-0.5 text-xs font-mono font-bold text-amber-300">
              姿势 4 · 包月套餐直连
            </span>
            <h4 className="text-sm sm:text-base font-bold text-white">
              编程包月套餐 (Coding Plan) 与开发者订阅积分 Key 直填法
            </h4>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-300">
            <div className="rounded-lg border border-slate-800/90 bg-slate-900/50 p-3">
              <strong className="text-amber-300">
                国产包月 Coding 套餐（智谱 GLM Coding / 阿里百炼 / 火山方舟 / 硅基流动）：
              </strong>
              <p className="text-slate-400 mt-1 leading-relaxed">
                在绑定弹窗选择对应平台，切到「手动配置凭证」，直接将套餐专属 API Key 填入{' '}
                <code className="text-cyan-300">API Key</code> 字段即可享受多号池轮询、统一别名映射与 Claude Code 协议转换。
              </p>
            </div>
            <div className="rounded-lg border border-slate-800/90 bg-slate-900/50 p-3">
              <strong className="text-sky-300">
                GitHub Copilot &amp; Poe 订阅者专属密钥：
              </strong>
              <p className="text-slate-400 mt-1 leading-relaxed">
                GitHub Copilot 填入本地 IDE 授权的 <code className="text-cyan-300">ghu_...</code> /{' '}
                <code className="text-cyan-300">gho_...</code> 令牌（网关自动换取短期 VS Code Copilot 会话）；Poe 订阅用户访问{' '}
                <code className="text-cyan-300">poe.com/api_key</code> 复制订阅积分 Key 填入即可。
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== CHAPTER 2: 签发 API Key 与 Base URL 避坑对照表 ==================== */}
      <section id="chapter-key-routing" className="glass-card rounded-2xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
          <div className="space-y-1">
            <span className="text-xs font-mono uppercase tracking-wider text-cyan-400">
              Chapter 02 · API Key Issuance &amp; Base URL Cheat Sheet
            </span>
            <h3 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-cyan-400" />
              第二步：签发 sk-gk-... 聚合密钥、配置模型别名与 Base URL 避坑指南
            </h3>
          </div>

          {onJumpTab ? (
            <button
              type="button"
              onClick={() => onJumpTab('keys')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 px-4 py-2.5 text-xs font-semibold text-cyan-200 shrink-0"
            >
              前往「API Key 令牌」签发密钥
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <Link
              href="/dashboard?tab=keys"
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 px-4 py-2.5 text-xs font-semibold text-cyan-200 shrink-0"
            >
              进入控制台签发 API Key
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>

        {/* Model Alias Pro Tip */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 space-y-2.5">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              1. 创建专属 API Key 令牌（分权与限流）
            </div>
            <p className="text-xs text-slate-300/90 leading-relaxed">
              进入控制台<strong>「API Key 令牌 → 签发新 API Key」</strong>，即可一键生成形如{' '}
              <code className="text-emerald-300">sk-gk-xxxxxx</code> 的标准令牌。你可以为不同团队成员、教学班级或自动化脚本分别设置<strong>有效期、Token 总额度上限、每分钟请求限制 (RPM)</strong> 以及允许调用的订阅渠道范围。
            </p>
          </div>

          <div className="rounded-xl border border-indigo-500/35 bg-indigo-950/20 p-4 space-y-2.5">
            <div className="text-xs font-bold text-indigo-200 flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-amber-400" />
              2. 高阶神技：模型别名映射 (Model Alias Rewrite)
            </div>
            <p className="text-xs text-slate-300/90 leading-relaxed">
              许多第三方插件写死了只能请求 <code className="text-indigo-300">gpt-4o</code> 或{' '}
              <code className="text-indigo-300">claude-sonnet-4-20250514</code>。只需在创建 Key 时添加映射规则：<br />
              <code className="text-slate-200">gpt-4o</code> →{' '}
              <code className="text-emerald-300">deepseek-v4.1-flash</code>（或零积分免费兜底的{' '}
              <code className="text-cyan-300">hy4flash-free</code> / <code className="text-cyan-300">glm-5.4</code>），客户端无需改一行代码即可无缝走你的教育公益版或包月订阅！
            </p>
          </div>
        </div>

        {/* Base URL Pitfall Prevention Table */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            四大协议 Base URL 填写避坑对照表（90% 的接入 404 错误都是因为多加或少加了 /v1！）
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/90 text-slate-300">
                  <th className="py-3 px-4 font-semibold">协议类型 / 适用客户端</th>
                  <th className="py-3 px-4 font-semibold">应填写的 Base URL</th>
                  <th className="py-3 px-4 font-semibold">网关完整请求端点</th>
                  <th className="py-3 px-4 font-semibold">避坑要点</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 bg-slate-950/50">
                <tr>
                  <td className="py-3 px-4 font-medium text-white">
                    OpenAI Chat 标准兼容<br />
                    <span className="text-[11px] text-slate-400">
                      Cursor / Cline(OpenAI) / OpenCode / Dify / OpenAI SDK
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <code className="font-mono text-cyan-300">{origin}/v1</code>
                      <CopyButton text={`${origin}/v1`} size="xs" />
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-400">
                    POST /v1/chat/completions
                  </td>
                  <td className="py-3 px-4 text-emerald-300">
                    末尾<strong>必须带 /v1</strong>（Cherry Studio 除外，见下方说明）
                  </td>
                </tr>

                <tr>
                  <td className="py-3 px-4 font-medium text-white">
                    Anthropic Messages 协议<br />
                    <span className="text-[11px] text-slate-400">
                      Claude Code CLI / Anthropic SDK / Cline(Anthropic)
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <code className="font-mono text-amber-300">{origin}</code>
                      <CopyButton text={origin} size="xs" />
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-400">
                    POST /v1/messages
                  </td>
                  <td className="py-3 px-4 text-amber-300">
                    填<strong>根域名，切勿加 /v1</strong>（SDK 会自动拼上 /v1/messages）
                  </td>
                </tr>

                <tr>
                  <td className="py-3 px-4 font-medium text-white">
                    OpenAI Responses 协议<br />
                    <span className="text-[11px] text-slate-400">
                      OpenAI Codex CLI / OpenAI Agents SDK
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <code className="font-mono text-indigo-300">{origin}/v1</code>
                      <CopyButton text={`${origin}/v1`} size="xs" />
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-400">
                    POST /v1/responses
                  </td>
                  <td className="py-3 px-4 text-slate-300">
                    末尾<strong>带 /v1</strong>，Codex `wire_api = &quot;responses&quot;` 原生支持
                  </td>
                </tr>

                <tr>
                  <td className="py-3 px-4 font-medium text-white">
                    Google Gemini 原生协议<br />
                    <span className="text-[11px] text-slate-400">
                      @google/genai SDK / Gemini 原生客户端
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <code className="font-mono text-emerald-300">{origin}</code>
                      <CopyButton text={origin} size="xs" />
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-400">
                    POST /v1beta/models/*:generateContent
                  </td>
                  <td className="py-3 px-4 text-slate-300">
                    支持 <code className="text-cyan-300">x-goog-api-key</code> 或 <code className="text-cyan-300">?key=sk-gk-...</code>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ==================== CHAPTER 3: 全生态 AI Agent 保姆级接入指南 ==================== */}
      <section id="chapter-agents" className="glass-card rounded-2xl p-6 space-y-5">
        <div className="space-y-1 pb-3 border-b border-slate-800/80">
          <span className="text-xs font-mono uppercase tracking-wider text-indigo-400">
            Chapter 03 · Universal AI Agent Integration Recipes
          </span>
          <h3 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <Terminal className="w-5 h-5 text-indigo-400" />
            第三步：全生态 8 大类 AI Agent 保姆级接入配置（复制即用）
          </h3>
          <p className="text-xs sm:text-sm text-slate-400">
            下方所有代码与配置文件均已自动填入你上方选中的网关域名、API Key (<code className="text-emerald-300">{selectedKey.slice(0, 12)}...</code>) 与模型 (<code className="text-cyan-300">{selectedModel}</code>)：
          </p>
        </div>

        {/* 8 Agent Category Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(
            [
              { id: 'claude_code', title: '1. Claude Code CLI', sub: 'Anthropic 原生协议' },
              { id: 'codex_cli', title: '2. OpenAI Codex CLI', sub: 'Responses 协议' },
              { id: 'opencode_aider', title: '3. OpenCode / Aider', sub: '终端极客 Agent' },
              { id: 'ide_cursor', title: '4. Cursor / Windsurf / Trae', sub: 'AI 编程 IDE' },
              { id: 'vscode_cline', title: '5. Cline / Roo / Continue', sub: 'VS Code 插件' },
              { id: 'desktop_chat', title: '6. Cherry Studio / LobeChat', sub: '桌面与网页客户端' },
              { id: 'workflow_bot', title: '7. Dify / n8n / AstrBot', sub: '工作流与机器人' },
              { id: 'sdk_curl', title: '8. Python / TS SDK & cURL', sub: '自有代码集成' },
            ] as const
          ).map((tab) => {
            const active = agentTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAgentTab(tab.id)}
                className={`rounded-xl border p-2.5 text-left transition-all ${
                  active
                    ? 'border-cyan-500 bg-gradient-to-r from-cyan-500/20 to-indigo-500/20 text-white shadow'
                    : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                <div className="text-xs font-bold truncate">{tab.title}</div>
                <div className="text-[10px] text-slate-400 truncate mt-0.5">
                  {tab.sub}
                </div>
              </button>
            );
          })}
        </div>

        {/* TAB 1: Claude Code */}
        {agentTab === 'claude_code' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-4 py-3 text-xs text-emerald-200 leading-relaxed">
              <strong>WorkBuddy 教育版完美兼容提示：</strong>腾讯 WorkBuddy 官方通道默认会拦截包含 Claude Code 特征头的系统提示词（返回 HTTP 400 code 11128）。<strong>GetKey 网关已内置自动提示词脱敏与 &lt;instructions&gt; 无感重试机制</strong>，直接按下方配置即可 100% 稳定驱动 <code className="text-cyan-300">glm-5.4</code>、<code className="text-cyan-300">deepseek-v4.1-flash</code> 与免费 <code className="text-cyan-300">hy4flash-free</code>！
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-slate-900/70">
                <span className="text-xs font-semibold text-slate-200">
                  方式 A：终端环境变量直接启动 ({shell === 'powershell' ? 'PowerShell' : 'Bash / Zsh'})
                </span>
                <CopyButton text={claudeCodeTempCmd} label="一键复制命令" size="xs" />
              </div>
              <pre className="p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                <code>{claudeCodeTempCmd}</code>
              </pre>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-slate-900/70">
                <span className="text-xs font-semibold text-slate-200">
                  方式 B：写入 ~/.claude/settings.json 永久生效（Windows 路径: %USERPROFILE%\.claude\settings.json）
                </span>
                <CopyButton
                  text={claudeCodeSettingsJson}
                  label="复制 settings.json"
                  size="xs"
                />
              </div>
              <pre className="p-4 text-xs font-mono text-emerald-300 overflow-x-auto leading-relaxed">
                <code>{claudeCodeSettingsJson}</code>
              </pre>
            </div>
          </div>
        )}

        {/* TAB 2: Codex CLI */}
        {agentTab === 'codex_cli' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-slate-900/70">
                <span className="text-xs font-semibold text-slate-200">
                  方式 A：环境变量极速启动 OpenAI Codex CLI
                </span>
                <CopyButton text={codexEnvCmd} label="复制启动命令" size="xs" />
              </div>
              <pre className="p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                <code>{codexEnvCmd}</code>
              </pre>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-slate-900/70">
                <span className="text-xs font-semibold text-slate-200">
                  方式 B：持久化配置 ~/.codex/config.toml (原生走 /v1/responses 协议)
                </span>
                <CopyButton text={codexConfigToml} label="复制 config.toml" size="xs" />
              </div>
              <pre className="p-4 text-xs font-mono text-cyan-300 overflow-x-auto leading-relaxed">
                <code>{codexConfigToml}</code>
              </pre>
            </div>
          </div>
        )}

        {/* TAB 3: OpenCode / Aider */}
        {agentTab === 'opencode_aider' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-slate-900/70">
                <span className="text-xs font-semibold text-slate-200">
                  1) OpenCode CLI 配置文件 (~/.config/opencode/opencode.json)
                </span>
                <CopyButton text={openCodeJson} label="复制 opencode.json" size="xs" />
              </div>
              <pre className="p-4 text-xs font-mono text-emerald-300 overflow-x-auto leading-relaxed">
                <code>{openCodeJson}</code>
              </pre>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-slate-900/70">
                <span className="text-xs font-semibold text-slate-200">
                  2) Aider 终端结对编程启动命令
                </span>
                <CopyButton text={aiderCmd} label="复制 Aider 命令" size="xs" />
              </div>
              <pre className="p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                <code>{aiderCmd}</code>
              </pre>
            </div>
          </div>
        )}

        {/* TAB 4: Cursor / Windsurf / Trae */}
        {agentTab === 'ide_cursor' && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              {[
                {
                  step: '第 1 步：打开模型设置',
                  desc: '打开 Cursor / Windsurf / Trae -> 点击右上角齿轮进入 Settings -> 左侧选择「Models」。',
                },
                {
                  step: '第 2 步：添加自定义模型',
                  desc: `点击「+ Add Model」，输入模型名称 ${selectedModel}（或 hy4flash-free / glm-5.4）并勾选启用。`,
                },
                {
                  step: '第 3 步：覆盖 Base URL',
                  desc: `展开「OpenAI API Key」区域，打开「Override OpenAI Base URL」开关，填入 ${origin}/v1。`,
                },
                {
                  step: '第 4 步：填入密钥并验证',
                  desc: '在 OpenAI API Key 输入框粘贴你的 sk-gk-... 密钥，点击右侧「Verify」变绿即可在 Composer / Chat 中畅用！',
                },
              ].map((s) => (
                <div
                  key={s.step}
                  className="rounded-xl border border-slate-800 bg-slate-950/85 p-4 space-y-1.5"
                >
                  <div className="font-bold text-cyan-300">{s.step}</div>
                  <p className="text-slate-300 leading-relaxed">{s.desc}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { label: 'Override OpenAI Base URL', val: `${origin}/v1` },
                { label: 'OpenAI API Key', val: selectedKey },
                { label: 'Custom Model Name', val: selectedModel },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-400">{item.label}</div>
                    <code className="font-mono text-cyan-300 truncate block">
                      {item.val}
                    </code>
                  </div>
                  <CopyButton text={item.val} label="复制" size="xs" />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 5: Cline / Roo Code / Continue */}
        {agentTab === 'vscode_cline' && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950/85 p-4 space-y-2.5">
                <div className="font-bold text-cyan-300">
                  方案 A：Cline / Roo Code 选「OpenAI Compatible」（推荐）
                </div>
                <ul className="space-y-1.5 text-slate-300">
                  <li>
                    • <strong>API Provider</strong>: 选择{' '}
                    <code className="text-white">OpenAI Compatible</code>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>
                      • <strong>Base URL</strong>:{' '}
                      <code className="text-cyan-300">{origin}/v1</code>
                    </span>
                    <CopyButton text={`${origin}/v1`} size="xs" />
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      • <strong>API Key</strong>:{' '}
                      <code className="text-emerald-300">{selectedKey}</code>
                    </span>
                    <CopyButton text={selectedKey} size="xs" />
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>
                      • <strong>Model ID</strong>:{' '}
                      <code className="text-indigo-300">{selectedModel}</code>
                    </span>
                    <CopyButton text={selectedModel} size="xs" />
                  </li>
                </ul>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/85 p-4 space-y-2.5">
                <div className="font-bold text-amber-300">
                  方案 B：Cline / Roo Code 选「Anthropic」原生协议
                </div>
                <ul className="space-y-1.5 text-slate-300">
                  <li>
                    • <strong>API Provider</strong>: 选择{' '}
                    <code className="text-white">Anthropic</code> 并勾选{' '}
                    <code className="text-white">Use custom base URL</code>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>
                      • <strong>Custom Base URL</strong>:{' '}
                      <code className="text-amber-300">{origin}</code> (不加 /v1)
                    </span>
                    <CopyButton text={origin} size="xs" />
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      • <strong>Anthropic API Key</strong>:{' '}
                      <code className="text-emerald-300">{selectedKey}</code>
                    </span>
                    <CopyButton text={selectedKey} size="xs" />
                  </li>
                </ul>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800 bg-slate-900/70">
                <span className="font-semibold text-slate-200">
                  Continue 插件配置文件 (~/.continue/config.yaml)
                </span>
                <CopyButton text={continueYaml} label="复制 YAML" size="xs" />
              </div>
              <pre className="p-3.5 font-mono text-slate-200 overflow-x-auto leading-relaxed">
                <code>{continueYaml}</code>
              </pre>
            </div>
          </div>
        )}

        {/* TAB 6: Cherry Studio / Chatbox / LobeChat / OpenWebUI */}
        {agentTab === 'desktop_chat' && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950/85 p-4 space-y-2.5">
                <h4 className="text-sm font-bold text-white">
                  Cherry Studio / Chatbox 接入步骤
                </h4>
                <ol className="space-y-2 text-slate-300 leading-relaxed list-decimal list-inside">
                  <li>
                    打开设置 → <strong>模型服务 → 添加自定义服务商</strong>，类型选择{' '}
                    <code className="text-cyan-300">OpenAI</code>。
                  </li>
                  <li>
                    <strong>API 地址</strong>：Cherry Studio 会自动补全{' '}
                    <code>/v1/chat/completions</code>，因此填{' '}
                    <code className="text-cyan-300">{origin}</code>（观察输入框下方的预览完整地址为{' '}
                    <code className="text-emerald-300">
                      {origin}/v1/chat/completions
                    </code>{' '}
                    即完全正确！若客户端不自动补 /v1 则填{' '}
                    <code>{origin}/v1</code>）。
                  </li>
                  <li>
                    <strong>API 密钥</strong>：粘贴 <code className="text-emerald-300">{selectedKey}</code>。
                  </li>
                  <li>
                    点击下方<strong>「管理 / 获取模型列表」</strong>，客户端会自动请求{' '}
                    <code>/v1/models</code> 一键拉取网关内所有已激活的国内外模型，点击加号添加后点右上角「检测」即可！
                  </li>
                </ol>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/85 p-4 space-y-2.5">
                <h4 className="text-sm font-bold text-white">
                  LobeChat / NextChat / OpenWebUI 环境变量
                </h4>
                <p className="text-slate-400">
                  自部署对话面板只需将 OpenAI 上游指向 GetKey 网关，即可全团队共享你的多平台会员号池：
                </p>
                <pre className="rounded-lg border border-slate-800 bg-slate-900/90 p-3 font-mono text-cyan-300 overflow-x-auto">
                  <code>{`OPENAI_API_KEY=${selectedKey}
OPENAI_PROXY_URL=${origin}/v1
# OpenWebUI 变量名:
OPENAI_API_BASE_URL=${origin}/v1`}</code>
                </pre>
              </div>
            </div>
          </div>
        )}

        {/* TAB 7: Dify / FastGPT / n8n / Coze / AstrBot / OpenClaw */}
        {agentTab === 'workflow_bot' && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-slate-800 bg-slate-950/85 p-4 space-y-3">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Boxes className="w-4 h-4 text-emerald-400" />
                Dify / FastGPT / n8n / AstrBot / OpenClaw 统一接入规范
              </h4>
              <p className="text-slate-300 leading-relaxed">
                在所有 AI 工作流编排平台、知识库问答系统与微信/QQ/飞书/Telegram 机器人框架（如 AstrBot、OpenClaw、LangBot）中，均选择<strong>「OpenAI-API-compatible (OpenAI 兼容接口)」</strong>供应商，按以下标准参数填入：
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    k: 'API Endpoint / Base URL',
                    v: `${origin}/v1`,
                  },
                  {
                    k: 'API Key',
                    v: selectedKey,
                  },
                  {
                    k: 'Model Name (模型名称)',
                    v: selectedModel,
                  },
                  {
                    k: '免费高并发工作流推荐模型',
                    v: 'hy4flash-free',
                  },
                ].map((item) => (
                  <div
                    key={item.k}
                    className="rounded-lg border border-slate-800 bg-slate-900/80 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-400">{item.k}</div>
                      <code className="font-mono text-cyan-300 truncate block">
                        {item.v}
                      </code>
                    </div>
                    <CopyButton text={item.v} label="复制" size="xs" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 8: Python / TS SDK & cURL */}
        {agentTab === 'sdk_curl' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800 bg-slate-900/70">
                <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Code2 className="w-3.5 h-3.5 text-cyan-400" />
                  终端 cURL 流式连通性自检命令
                </span>
                <CopyButton text={curlStreamSnippet} label="复制 cURL" size="xs" />
              </div>
              <pre className="p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                <code>{curlStreamSnippet}</code>
              </pre>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800 bg-slate-900/70">
                <span className="text-xs font-semibold text-slate-200">
                  Python &amp; Node.js / TypeScript 官方 SDK 完整调用示例
                </span>
                <CopyButton
                  text={pythonAndTsSdkSnippet}
                  label="复制 SDK 代码"
                  size="xs"
                />
              </div>
              <pre className="p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                <code>{pythonAndTsSdkSnippet}</code>
              </pre>
            </div>
          </div>
        )}
      </section>

      {/* ==================== CHAPTER 4: 常见问题排错 FAQ ==================== */}
      <section id="chapter-faq" className="glass-card rounded-2xl p-6 space-y-4">
        <div className="space-y-1 pb-3 border-b border-slate-800/80">
          <span className="text-xs font-mono uppercase tracking-wider text-amber-400">
            Chapter 04 · Troubleshooting &amp; Best Practices
          </span>
          <h3 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-amber-400" />
            常见问题排错指南 (FAQ)
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 space-y-2">
            <div className="font-bold text-white flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
              Q1: 客户端报错 HTTP 401 Unauthorized 怎么办？
            </div>
            <p className="text-slate-400 leading-relaxed">
              • 请确认填入客户端的是在「API Key 令牌」页面签发的{' '}
              <code className="text-cyan-300">sk-gk-...</code> 密钥，而非控制台管理员登录密码。<br />
              • 若使用 <strong>Claude Code</strong>，新版客户端可能会优先读取{' '}
              <code>ANTHROPIC_AUTH_TOKEN</code>，请按上方教程同时设置{' '}
              <code>ANTHROPIC_AUTH_TOKEN</code> 与 <code>ANTHROPIC_API_KEY</code>。
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 space-y-2">
            <div className="font-bold text-white flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              Q2: 客户端报错 HTTP 404 Not Found 或路径出现 /v1/v1？
            </div>
            <p className="text-slate-400 leading-relaxed">
              • 对照第二章「Base URL 避坑表」：OpenAI SDK / Cursor / Codex 填{' '}
              <code className="text-cyan-300">{origin}/v1</code>；而{' '}
              <strong>Claude Code 的 ANTHROPIC_BASE_URL 只能填根域名</strong>{' '}
              <code className="text-amber-300">{origin}</code>（不能带 /v1）。<br />
              • Cherry Studio 会自动拼接 <code>/v1</code>，请观察其输入框下方的完整预览地址。
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 space-y-2">
            <div className="font-bold text-white flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              Q3: 遇到 429 频率限制或单号月度积分用完如何无感兜底？
            </div>
            <p className="text-slate-400 leading-relaxed">
              • 可在「订阅账号池」绑定多个同平台或跨平台账号，网关遇到 429 会自动冷却该节点并毫秒级切换下一健康账号。<br />
              • <strong>腾讯 WorkBuddy 教育版专属福利</strong>：模型{' '}
              <code className="text-emerald-300">hy4flash-free</code>{' '}
              不消耗月度 2,000 积分（永久 0 积分免费），非常适合作为高频轻量任务、标题摘要或小模型（<code>small_model</code>）主力！
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 space-y-2">
            <div className="font-bold text-white flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
              Q4: 深度推理模型响应较慢或连接中断怎么优化？
            </div>
            <p className="text-slate-400 leading-relaxed">
              • 调用 <code className="text-cyan-300">deepseek-v4.1-flash</code>、
              <code className="text-cyan-300">glm-5.4</code>、
              <code className="text-cyan-300">kimi-k2-thinking</code> 等推理模型时，请务必在客户端开启{' '}
              <strong>Stream (SSE 流式输出)</strong>。<br />
              • 流式模式下首字返回仅需 ~1 秒，既能实时展示思维链，又能避免长文本等待触发网关或代理层空闲超时。
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
