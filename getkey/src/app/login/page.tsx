'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  KeyRound,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  AlertTriangle,
  Sparkles,
  ChevronLeft,
} from 'lucide-react';
import { useToast } from '@/components/console/ui';

export default function LoginPage() {
  const router = useRouter();
  const { toast } = useToast();

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [defaultPasswordHint, setDefaultPasswordHint] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/session', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (data.authenticated) {
          router.replace('/dashboard');
          return;
        }
        if (data.defaultPasswordHint) {
          setDefaultPasswordHint(true);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCheckingSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setErrorMsg('请输入管理员密码');
      return;
    }
    setLoading(true);
    setErrorMsg('');

    try {
      const res = await fetch('/api/admin/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: password.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok !== false) {
        toast('登录成功，欢迎进入 GetKey 控制台', 'success');
        router.push('/dashboard');
        router.refresh();
      } else {
        setErrorMsg(data?.error || '管理员密码验证失败，请重试');
      }
    } catch {
      setErrorMsg('网络请求异常，请检查服务运行状态');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 bg-cyber-radial relative flex flex-col justify-center items-center px-4 py-12">
      <div className="pointer-events-none fixed inset-0 bg-cyber-grid opacity-40" />

      <div className="relative z-10 w-full max-w-md space-y-6">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-cyan-300 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
            返回网关首页
          </Link>
          <span className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-400">
            <ShieldCheck className="w-3.5 h-3.5" />
            Admin Console Auth
          </span>
        </div>

        <div className="glass-card rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
          {/* Header */}
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-500 via-indigo-500 to-emerald-500 p-[1px] shadow-lg shadow-cyan-500/20">
              <div className="w-full h-full rounded-[15px] bg-slate-950 flex items-center justify-center">
                <KeyRound className="w-5 h-5 text-cyan-400" />
              </div>
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">登录 GetKey 管理台</h1>
              <p className="text-xs text-slate-400 mt-0.5">
                管理多平台订阅号池、API Key 令牌治理与路由策略
              </p>
            </div>
          </div>

          {/* Default Password Dev Banner */}
          {defaultPasswordHint && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 space-y-2">
              <div className="flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-100/95 leading-relaxed">
                  当前未配置 <code className="font-mono text-amber-300">ADMIN_PASSWORD</code>{' '}
                  环境变量，默认初始密码:{' '}
                  <code className="rounded bg-slate-900/90 border border-amber-500/30 px-1.5 py-0.5 font-mono font-semibold text-amber-300">
                    admin123
                  </code>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setPassword('admin123');
                    setErrorMsg('');
                  }}
                  className="rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 px-2.5 py-1 text-xs font-medium text-amber-200 transition-colors"
                >
                  一键填入默认密码
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 flex items-center gap-2 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="admin-password"
                className="block text-xs font-medium text-slate-300"
              >
                管理员访问密码
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    checkingSession ? '正在检查会话状态...' : '请输入管理员密码...'
                  }
                  autoFocus
                  className="w-full rounded-xl border border-slate-700/90 bg-slate-950/90 pl-10 pr-10 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500/50 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1"
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || checkingSession}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 disabled:opacity-50 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-cyan-500/20 transition-all"
            >
              {loading ? '正在验证并签发会话...' : '验证并进入管理控制台'}
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <p className="text-[11px] text-center text-slate-500 leading-relaxed">
            生产部署建议在 Vercel 环境变量中配置强口令{' '}
            <code className="font-mono text-slate-400">ADMIN_PASSWORD</code> 与{' '}
            <code className="font-mono text-slate-400">ENCRYPTION_SECRET</code>。
          </p>
        </div>
      </div>
    </div>
  );
}
