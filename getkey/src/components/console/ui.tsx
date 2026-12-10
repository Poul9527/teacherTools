'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  Check,
  Copy,
  CheckCircle2,
  AlertTriangle,
  Info,
  X,
} from 'lucide-react';
import type { AccountStatus, ProviderId } from '@/types';

/* ==================== Toast Context ==================== */

export type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  message: string;
  kind: ToastKind;
}

interface ToastContextValue {
  toast: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue>({
  toast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, kind: ToastKind = 'success') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setItems((prev) => [...prev.slice(-4), { id, message, kind }]);
    setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, 3200);
  }, []);

  const dismiss = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-5 right-5 z-[100] flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {items.map((item) => {
          const borderStyle =
            item.kind === 'error'
              ? 'border-rose-500/40 bg-slate-900/95 text-rose-100 shadow-rose-950/50'
              : item.kind === 'info'
                ? 'border-cyan-500/40 bg-slate-900/95 text-cyan-100 shadow-cyan-950/50'
                : 'border-emerald-500/40 bg-slate-900/95 text-emerald-100 shadow-emerald-950/50';

          return (
            <div
              key={item.id}
              className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm shadow-xl backdrop-blur-md transition-all ${borderStyle}`}
            >
              {item.kind === 'error' ? (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              ) : item.kind === 'info' ? (
                <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              )}
              <span className="flex-1 leading-snug break-words">{item.message}</span>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                className="text-slate-400 hover:text-slate-200 transition-colors"
                aria-label="关闭通知"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

/* ==================== Copy Button ==================== */

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
    return true;
  } catch {
    return false;
  }
}

export function CopyButton({
  text,
  label,
  toastMessage = '已复制到剪贴板',
  className = '',
  size = 'sm',
}: {
  text: string;
  label?: string;
  toastMessage?: string;
  className?: string;
  size?: 'xs' | 'sm' | 'md';
}) {
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(true);
      toast(toastMessage, 'success');
      setTimeout(() => setCopied(false), 1800);
    } else {
      toast('复制失败，请手动选择复制', 'error');
    }
  };

  const sizeClass =
    size === 'xs'
      ? 'px-2 py-1 text-xs gap-1'
      : size === 'md'
        ? 'px-3.5 py-2 text-sm gap-2'
        : 'px-2.5 py-1.5 text-xs gap-1.5';

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`inline-flex items-center justify-center rounded-lg border border-slate-700/80 bg-slate-800/80 hover:bg-slate-700/80 hover:border-cyan-500/40 text-slate-200 font-medium transition-all ${sizeClass} ${className}`}
      title="点击复制"
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
      ) : (
        <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      )}
      {label !== undefined && (
        <span>{copied ? '已复制' : label}</span>
      )}
    </button>
  );
}

/* ==================== Modal ==================== */

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-2xl',
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
  footer?: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5">
      <div
        className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        className={`relative z-10 flex flex-col w-full ${maxWidth} max-h-[90vh] rounded-2xl border border-slate-800 bg-slate-900/95 shadow-2xl shadow-black/70 overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-800/90 px-5 py-4 bg-slate-900/90">
          <div>
            <h3 className="text-base sm:text-lg font-semibold text-slate-100">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
            aria-label="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {children}
        </div>
        {footer && (
          <div className="border-t border-slate-800/90 bg-slate-950/60 px-5 py-3.5 flex items-center justify-end gap-2.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

/* ==================== Provider & Status Badges ==================== */

export const PROVIDER_INFO: Record<
  string,
  { label: string; shortLabel: string; pillClass: string; dotClass: string; defaultModels: string[] }
> = {
  gemini: {
    label: 'Gemini 订阅',
    shortLabel: 'Gemini',
    pillClass: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30',
    dotClass: 'bg-cyan-400',
    defaultModels: [
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'gemini-2.0-flash-thinking-exp',
    ],
  },
  workbuddy: {
    label: 'WorkBuddy 订阅',
    shortLabel: 'WorkBuddy',
    pillClass: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
    dotClass: 'bg-emerald-400',
    defaultModels: [
      'workbuddy-auto',
      'workbuddy-claude-3.7-sonnet',
      'workbuddy-claude-4-sonnet',
      'workbuddy-deepseek-r1',
      'workbuddy-deepseek-v3',
      'workbuddy-gpt-4o',
    ],
  },
  chatgpt: {
    label: 'ChatGPT / Codex',
    shortLabel: 'ChatGPT',
    pillClass: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/30',
    dotClass: 'bg-indigo-400',
    defaultModels: [
      'gpt-4o',
      'gpt-4.1',
      'gpt-4.1-mini',
      'o3',
      'o4-mini',
      'codex-mini-latest',
    ],
  },
  claude: {
    label: 'Claude 订阅',
    shortLabel: 'Claude',
    pillClass: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
    dotClass: 'bg-amber-400',
    defaultModels: [
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-20250219',
      'claude-3-5-haiku-20241022',
    ],
  },
  custom: {
    label: '自定义渠道',
    shortLabel: 'Custom',
    pillClass: 'bg-fuchsia-500/10 text-fuchsia-300 border-fuchsia-500/30',
    dotClass: 'bg-fuchsia-400',
    defaultModels: ['custom-model-v1'],
  },
};

export function getProviderVisual(provider: ProviderId | string) {
  return (
    PROVIDER_INFO[provider] || {
      label: provider || '自定义订阅',
      shortLabel: provider || 'Custom',
      pillClass: 'bg-fuchsia-500/10 text-fuchsia-300 border-fuchsia-500/30',
      dotClass: 'bg-fuchsia-400',
      defaultModels: [],
    }
  );
}

export function ProviderBadge({
  provider,
  short = false,
}: {
  provider: ProviderId | string;
  short?: boolean;
}) {
  const info = getProviderVisual(provider);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${info.pillClass}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${info.dotClass}`} />
      {short ? info.shortLabel : info.label}
    </span>
  );
}

export function AccountStatusBadge({ status }: { status: AccountStatus | string }) {
  const map: Record<string, { label: string; cls: string }> = {
    active: {
      label: '在线就绪',
      cls: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
    },
    cooldown: {
      label: '限流冷却中',
      cls: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
    },
    expired: {
      label: '凭证过期',
      cls: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
    },
    disabled: {
      label: '已停用',
      cls: 'bg-slate-700/40 text-slate-400 border-slate-600/40',
    },
    error: {
      label: '连通异常',
      cls: 'bg-red-500/15 text-red-300 border-red-500/30',
    },
  };
  const cfg = map[status] || {
    label: status,
    cls: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
}

export function KeyStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    active: {
      label: '有效启用',
      cls: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
    },
    disabled: {
      label: '已禁用',
      cls: 'bg-slate-700/40 text-slate-400 border-slate-600/40',
    },
    expired: {
      label: '已过期',
      cls: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
    },
    exhausted: {
      label: '额度耗尽',
      cls: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
    },
  };
  const cfg = map[status] || {
    label: status,
    cls: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
}

export function ProtocolBadge({ protocol }: { protocol: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    openai: {
      label: 'OpenAI',
      cls: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/30',
    },
    anthropic: {
      label: 'Anthropic',
      cls: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
    },
    gemini: {
      label: 'Gemini',
      cls: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30',
    },
  };
  const cfg = map[protocol] || {
    label: protocol,
    cls: 'bg-slate-800 text-slate-300 border-slate-700',
  };
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-mono font-medium ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
}

/* ==================== Formatters ==================== */

export function formatTokens(n?: number | null): string {
  if (n === undefined || n === null || Number.isNaN(n)) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function formatDateTime(ts?: number | null): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return '—';
  }
}

export function useOrigin(): string {
  const [origin, setOrigin] = useState('https://your-getkey.vercel.app');
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      setOrigin(window.location.origin);
    }
  }, []);
  return origin;
}
