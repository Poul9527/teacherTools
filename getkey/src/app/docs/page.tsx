'use client';

import React from 'react';
import Link from 'next/link';
import {
  KeyRound,
  BookOpen,
  ArrowRight,
  ChevronLeft,
  Play,
  Sparkles,
} from 'lucide-react';
import GuideContent from '@/components/console/GuideContent';

export default function PublicDocsPage() {
  return (
    <div className="min-h-screen bg-slate-950 bg-cyber-radial relative overflow-x-hidden">
      <div className="pointer-events-none fixed inset-0 bg-cyber-grid opacity-40" />

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-xl">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/80 hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              返回首页
            </Link>
            <div className="hidden sm:flex items-center gap-2.5 pl-2 border-l border-slate-800">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500 via-indigo-500 to-emerald-500 p-[1px]">
                <div className="w-full h-full rounded-[11px] bg-slate-950 flex items-center justify-center">
                  <KeyRound className="w-4 h-4 text-cyan-400" />
                </div>
              </div>
              <div>
                <span className="font-bold text-sm text-white">
                  GetKey · 配置与 Agent 接入文档中心
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/dashboard?tab=playground"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/80 hover:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 transition-all"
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
      <main className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-10 pb-20 space-y-8">
        {/* Hero Header */}
        <div className="max-w-3xl space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-1 text-xs font-medium text-cyan-300">
            <BookOpen className="w-3.5 h-3.5" />
            保姆级全流程实操指南 · 22+ 国内外订阅绑号 &amp; 8 大类 AI Agent 一键接入
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight">
            GetKey 订阅配置与全生态 Agent 接入教程
          </h1>
          <p className="text-sm sm:text-base text-slate-300/90 leading-relaxed">
            从绑定<strong>腾讯 WorkBuddy 国内教育公益版</strong>（零积分免费{' '}
            <code className="text-emerald-300">hy4flash-free</code> +{' '}
            <code className="text-cyan-300">deepseek-v4.1-flash</code> +{' '}
            <code className="text-cyan-300">glm-5.4</code>）、DeepSeek、Kimi、Gemini、ChatGPT 等订阅号池，到签发{' '}
            <code className="text-emerald-300">sk-gk-...</code> 聚合密钥并挂载至 Claude Code、Codex CLI、OpenCode、Cursor、Cherry Studio 与 Dify，一页打通！
          </p>
        </div>

        {/* Shared Interactive Guide */}
        <GuideContent />

        {/* Bottom CTA */}
        <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-r from-emerald-950/40 via-slate-900/90 to-indigo-950/40 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-400" />
              已经准备好你的订阅凭证或想立即签发 sk-gk-... 密钥？
            </div>
            <p className="text-xs text-slate-300">
              进入管理控制台后，在「使用教程与接入」标签页还会自动把你名下的真实 API Key 填入所有配置代码中！
            </p>
          </div>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 px-5 py-3 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-cyan-500/20 shrink-0"
          >
            立即进入管理控制台
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </main>
    </div>
  );
}
