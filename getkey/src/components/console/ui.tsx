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
import type { AccountStatus, ProviderId, ProviderMetadata } from '@/types';

export type ProviderRegion = 'cn' | 'global' | 'custom';

export type ExtendedProviderMetadata = ProviderMetadata & {
  region?: ProviderRegion;
  category?: string;
  portalUrl?: string;
  cliExtractCommand?: string;
};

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
      {label !== undefined && <span>{copied ? '已复制' : label}</span>}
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

/* ==================== Full 22+ Domestic & Global Provider Registry ==================== */

export interface ProviderVisualSpec {
  id: string;
  region: ProviderRegion;
  label: string;
  shortLabel: string;
  badge: string;
  category: string;
  portalUrl?: string;
  cliExtractCommand?: string;
  pillClass: string;
  dotClass: string;
  defaultModels: string[];
}

const ACCENT_PALETTE: Record<string, { pillClass: string; dotClass: string }> = {
  emerald: {
    pillClass: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
    dotClass: 'bg-emerald-400',
  },
  cyan: {
    pillClass: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30',
    dotClass: 'bg-cyan-400',
  },
  indigo: {
    pillClass: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/30',
    dotClass: 'bg-indigo-400',
  },
  amber: {
    pillClass: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
    dotClass: 'bg-amber-400',
  },
  sky: {
    pillClass: 'bg-sky-500/10 text-sky-300 border-sky-500/30',
    dotClass: 'bg-sky-400',
  },
  violet: {
    pillClass: 'bg-violet-500/10 text-violet-300 border-violet-500/30',
    dotClass: 'bg-violet-400',
  },
  rose: {
    pillClass: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
    dotClass: 'bg-rose-400',
  },
  teal: {
    pillClass: 'bg-teal-500/10 text-teal-300 border-teal-500/30',
    dotClass: 'bg-teal-400',
  },
  blue: {
    pillClass: 'bg-blue-500/10 text-blue-300 border-blue-500/30',
    dotClass: 'bg-blue-400',
  },
  orange: {
    pillClass: 'bg-orange-500/10 text-orange-300 border-orange-500/30',
    dotClass: 'bg-orange-400',
  },
  fuchsia: {
    pillClass: 'bg-fuchsia-500/10 text-fuchsia-300 border-fuchsia-500/30',
    dotClass: 'bg-fuchsia-400',
  },
};

export const PROVIDER_INFO: Record<string, ProviderVisualSpec> = {
  /* ==================== 国内主流 AI 订阅 (CN · 12 大平台) ==================== */
  workbuddy: {
    id: 'workbuddy',
    region: 'cn',
    label: '腾讯 WorkBuddy (国内/教育公益版)',
    shortLabel: 'WorkBuddy 教育版',
    badge: '国内教育公益 · 2000积分/月',
    category: '教育公益 / AI 工作台',
    portalUrl: 'https://www.workbuddy.cn',
    cliExtractCommand:
      'Get-Content "$env:LOCALAPPDATA\\opencode-workbuddy-auth\\auth.json","$env:USERPROFILE\\.config\\magpie\\plugin-auth.json","$env:USERPROFILE\\.workbuddy\\*.json" -ErrorAction SilentlyContinue',
    ...ACCENT_PALETTE.emerald,
    defaultModels: [
      'hy4flash-free',
      'deepseek-v4.1-flash',
      'glm-5.4',
      'glm-5.3-flash',
      'kimi-k2.5',
      'minimax-m4',
      'hy4std',
      'step-5',
      'hunyuan-turbos-latest',
    ],
  },
  deepseek: {
    id: 'deepseek',
    region: 'cn',
    label: 'DeepSeek 深度求索',
    shortLabel: 'DeepSeek',
    badge: '国内旗舰推理',
    category: '国产基座 / 深度推理',
    portalUrl: 'https://chat.deepseek.com',
    ...ACCENT_PALETTE.blue,
    defaultModels: ['deepseek-chat', 'deepseek-reasoner', 'deepseek-v3', 'deepseek-r1'],
  },
  kimi: {
    id: 'kimi',
    region: 'cn',
    label: 'Kimi 月之暗面 / Kimi Code',
    shortLabel: 'Kimi',
    badge: 'Kimi 会员 / Code',
    category: '长文本 / 编程会员',
    portalUrl: 'https://www.kimi.com',
    ...ACCENT_PALETTE.sky,
    defaultModels: ['kimi-k2.5', 'kimi-k2-thinking', 'kimi-latest', 'moonshot-v1-128k'],
  },
  glm: {
    id: 'glm',
    region: 'cn',
    label: '智谱清言 / GLM Coding Plan',
    shortLabel: '智谱 GLM',
    badge: 'GLM Coding 包月',
    category: '编程套餐 / Agent',
    portalUrl: 'https://chatglm.cn',
    ...ACCENT_PALETTE.indigo,
    defaultModels: ['glm-5', 'glm-4.7', 'glm-4-plus', 'glm-z1-air', 'autoglm-phone'],
  },
  qwen: {
    id: 'qwen',
    region: 'cn',
    label: '阿里通义千问 / Qwen Code',
    shortLabel: '通义千问',
    badge: 'Qwen CLI / 百炼套餐',
    category: '编码 CLI / 全模态',
    portalUrl: 'https://tongyi.aliyun.com',
    cliExtractCommand:
      'Get-Content "$env:USERPROFILE\\.qwen\\oauth_creds.json" -ErrorAction SilentlyContinue',
    ...ACCENT_PALETTE.violet,
    defaultModels: [
      'qwen3-max',
      'qwen3-coder-plus',
      'qwen-max-latest',
      'qwq-plus',
      'qwen-vl-max',
    ],
  },
  doubao: {
    id: 'doubao',
    region: 'cn',
    label: '字节豆包 / Trae 国内版',
    shortLabel: '豆包 / Trae CN',
    badge: '豆包 / Trae 订阅',
    category: 'AI IDE / 火山方舟',
    portalUrl: 'https://www.doubao.com',
    ...ACCENT_PALETTE.cyan,
    defaultModels: [
      'doubao-seed-1.6',
      'doubao-seed-1.6-thinking',
      'doubao-1.5-pro-256k',
      'trae-cn-deepseek-r1',
    ],
  },
  minimax: {
    id: 'minimax',
    region: 'cn',
    label: 'MiniMax 海螺 AI',
    shortLabel: 'MiniMax 海螺',
    badge: 'Coding Plan 套餐',
    category: '超长上下文 / 语音多模态',
    portalUrl: 'https://hailuoai.com',
    ...ACCENT_PALETTE.orange,
    defaultModels: ['MiniMax-M2.5', 'MiniMax-Text-01', 'abab6.5s-chat'],
  },
  ernie: {
    id: 'ernie',
    region: 'cn',
    label: '百度文心一言',
    shortLabel: '文心一言',
    badge: '文心会员 / 千帆',
    category: '国产综合对话',
    portalUrl: 'https://yiyan.baidu.com',
    ...ACCENT_PALETTE.blue,
    defaultModels: ['ernie-4.5-turbo-128k', 'ernie-x1-turbo-32k'],
  },
  spark: {
    id: 'spark',
    region: 'cn',
    label: '讯飞星火认知大模型',
    shortLabel: '讯飞星火',
    badge: '星火会员 / X1',
    category: '教育办公 / 深度推理',
    portalUrl: 'https://xinghuo.xfyun.cn',
    ...ACCENT_PALETTE.sky,
    defaultModels: ['spark-4.0-ultra', 'spark-x1'],
  },
  stepfun: {
    id: 'stepfun',
    region: 'cn',
    label: '阶跃星辰跃问',
    shortLabel: '阶跃跃问',
    badge: '多模态 / Step-R1',
    category: '多模态理解',
    portalUrl: 'https://www.yuewen.cn',
    ...ACCENT_PALETTE.teal,
    defaultModels: ['step-2-16k', 'step-r1-v-mini', 'step-1o-turbo-vision'],
  },
  yi: {
    id: 'yi',
    region: 'cn',
    label: '硅基流动 / 零一万物',
    shortLabel: '硅基流动',
    badge: 'SiliconFlow / Yi',
    category: '高速算力聚合',
    portalUrl: 'https://cloud.siliconflow.cn',
    ...ACCENT_PALETTE.violet,
    defaultModels: [
      'Pro/deepseek-ai/DeepSeek-R1',
      'Pro/deepseek-ai/DeepSeek-V3',
      'Qwen/Qwen3-235B-A22B',
      'yi-lightning',
    ],
  },
  baichuan: {
    id: 'baichuan',
    region: 'cn',
    label: '腾讯元宝 / 百川智能',
    shortLabel: '腾讯元宝 / 百川',
    badge: '混元 T1 + R1 / 百川',
    category: '搜索增强 / 医疗金融',
    portalUrl: 'https://yuanbao.tencent.com',
    ...ACCENT_PALETTE.emerald,
    defaultModels: ['yuanbao-deepseek-r1', 'yuanbao-hunyuan-t1', 'Baichuan4-Turbo'],
  },

  /* ==================== 海外主流 AI 订阅 (Global · 10 大平台) ==================== */
  gemini: {
    id: 'gemini',
    region: 'global',
    label: 'Google Gemini (Advanced / CLI)',
    shortLabel: 'Gemini',
    badge: 'Gemini Advanced / CLI',
    category: 'Google 旗舰多模态',
    portalUrl: 'https://gemini.google.com',
    cliExtractCommand:
      'Get-Content "$env:USERPROFILE\\.gemini\\oauth_creds.json" -ErrorAction SilentlyContinue',
    ...ACCENT_PALETTE.cyan,
    defaultModels: [
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'gemini-2.0-flash-thinking-exp',
    ],
  },
  chatgpt: {
    id: 'chatgpt',
    region: 'global',
    label: 'OpenAI ChatGPT (Plus / Pro / Codex)',
    shortLabel: 'ChatGPT / Codex',
    badge: 'Plus / Pro / Codex CLI',
    category: 'OpenAI 旗舰与编程',
    portalUrl: 'https://chatgpt.com',
    cliExtractCommand:
      'Get-Content "$env:USERPROFILE\\.codex\\auth.json" -ErrorAction SilentlyContinue',
    ...ACCENT_PALETTE.indigo,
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
    id: 'claude',
    region: 'global',
    label: 'Anthropic Claude (Pro / Max)',
    shortLabel: 'Claude',
    badge: 'Pro / Max / Claude Code',
    category: '架构与代码工程旗舰',
    portalUrl: 'https://claude.ai',
    cliExtractCommand:
      'Get-Content "$env:USERPROFILE\\.claude\\.credentials.json" -ErrorAction SilentlyContinue',
    ...ACCENT_PALETTE.amber,
    defaultModels: [
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-20250219',
      'claude-3-5-haiku-20241022',
    ],
  },
  copilot: {
    id: 'copilot',
    region: 'global',
    label: 'GitHub Copilot (Pro / Pro+)',
    shortLabel: 'GitHub Copilot',
    badge: 'Copilot Pro / Business',
    category: '开发者包月编码订阅',
    portalUrl: 'https://github.com/settings/copilot',
    ...ACCENT_PALETTE.sky,
    defaultModels: [
      'gpt-4o',
      'claude-3.7-sonnet',
      'claude-sonnet-4',
      'gemini-2.5-pro',
      'gpt-4.1',
      'o3-mini',
    ],
  },
  cursor: {
    id: 'cursor',
    region: 'global',
    label: 'Cursor Pro / Windsurf',
    shortLabel: 'Cursor / Windsurf',
    badge: 'AI IDE 会员订阅',
    category: 'AI IDE 聚合号池',
    portalUrl: 'https://www.cursor.com/settings',
    ...ACCENT_PALETTE.violet,
    defaultModels: [
      'cursor-claude-4-sonnet',
      'cursor-claude-3.7-sonnet',
      'cursor-gpt-4.1',
      'cursor-gemini-2.5-pro',
      'windsurf-swe-1',
    ],
  },
  grok: {
    id: 'grok',
    region: 'global',
    label: 'xAI SuperGrok / X Premium+',
    shortLabel: 'SuperGrok',
    badge: 'SuperGrok / Grok 3',
    category: '实时推理旗舰',
    portalUrl: 'https://grok.com',
    ...ACCENT_PALETTE.rose,
    defaultModels: ['grok-3', 'grok-3-thinking', 'grok-3-mini', 'grok-2-vision-1212'],
  },
  perplexity: {
    id: 'perplexity',
    region: 'global',
    label: 'Perplexity Pro',
    shortLabel: 'Perplexity',
    badge: 'Deep Research 搜索',
    category: '联网深度搜索研究',
    portalUrl: 'https://www.perplexity.ai',
    ...ACCENT_PALETTE.teal,
    defaultModels: ['sonar-pro', 'sonar-reasoning-pro', 'sonar-deep-research', 'r1-1776'],
  },
  mistral: {
    id: 'mistral',
    region: 'global',
    label: 'Mistral Le Chat Pro / Codestral',
    shortLabel: 'Mistral',
    badge: 'Le Chat / Codestral',
    category: '欧洲旗舰与代码补全',
    portalUrl: 'https://chat.mistral.ai',
    ...ACCENT_PALETTE.orange,
    defaultModels: [
      'mistral-large-latest',
      'codestral-latest',
      'magistral-medium-latest',
    ],
  },
  poe: {
    id: 'poe',
    region: 'global',
    label: 'Poe Subscription',
    shortLabel: 'Poe 订阅',
    badge: 'Poe 多模型积分订阅',
    category: '全模型一站式订阅',
    portalUrl: 'https://poe.com/api_key',
    ...ACCENT_PALETTE.indigo,
    defaultModels: [
      'Claude-Sonnet-4',
      'GPT-4.1',
      'Gemini-2.5-Pro',
      'Grok-3',
      'DeepSeek-R1',
    ],
  },
  codebuddy_global: {
    id: 'codebuddy_global',
    region: 'global',
    label: 'CodeBuddy International (海外版)',
    shortLabel: 'CodeBuddy 海外',
    badge: 'International Edition',
    category: '海外 AI 编码助手',
    portalUrl: 'https://www.codebuddy.ai',
    ...ACCENT_PALETTE.emerald,
    defaultModels: [
      'codebuddy-claude-4-sonnet',
      'codebuddy-claude-3.7-sonnet',
      'codebuddy-gpt-4.1',
      'codebuddy-gemini-2.5-pro',
    ],
  },

  /* ==================== 自定义扩展订阅 ==================== */
  custom: {
    id: 'custom',
    region: 'custom',
    label: '自定义订阅渠道',
    shortLabel: '自定义渠道',
    badge: 'Zero-Code Custom',
    category: '零代码动态接入',
    ...ACCENT_PALETTE.fuchsia,
    defaultModels: ['custom-model-v1'],
  },
};

export const CN_PROVIDER_IDS = Object.values(PROVIDER_INFO)
  .filter((p) => p.region === 'cn')
  .map((p) => p.id);

export const GLOBAL_PROVIDER_IDS = Object.values(PROVIDER_INFO)
  .filter((p) => p.region === 'global')
  .map((p) => p.id);

export function inferProviderRegion(
  provider: string,
  meta?: ExtendedProviderMetadata
): ProviderRegion {
  if (meta?.region) return meta.region;
  const known = PROVIDER_INFO[provider];
  if (known) return known.region;
  return 'custom';
}

export function getProviderVisual(
  provider: ProviderId | string,
  meta?: ExtendedProviderMetadata
): ProviderVisualSpec {
  const known = PROVIDER_INFO[provider];
  const palette =
    (meta?.accentColor && ACCENT_PALETTE[meta.accentColor]) ||
    (known && { pillClass: known.pillClass, dotClass: known.dotClass }) ||
    ACCENT_PALETTE.fuchsia;

  return {
    id: String(provider || 'custom'),
    region: inferProviderRegion(String(provider), meta),
    label: meta?.name || known?.label || String(provider || '自定义订阅'),
    shortLabel:
      known?.shortLabel || meta?.badge || meta?.name || String(provider || 'Custom'),
    badge: meta?.badge || known?.badge || 'Custom Subscription',
    category: meta?.category || known?.category || '自定义订阅平台',
    portalUrl: meta?.portalUrl || known?.portalUrl,
    cliExtractCommand: meta?.cliExtractCommand || known?.cliExtractCommand,
    pillClass: palette.pillClass,
    dotClass: palette.dotClass,
    defaultModels:
      meta?.defaultModels?.length
        ? meta.defaultModels
        : known?.defaultModels || [],
  };
}

export function ProviderBadge({
  provider,
  meta,
  short = false,
}: {
  provider: ProviderId | string;
  meta?: ExtendedProviderMetadata;
  short?: boolean;
}) {
  const info = getProviderVisual(provider, meta);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${info.pillClass}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${info.dotClass}`} />
      <span className="truncate max-w-[180px]">
        {short ? info.shortLabel : info.label}
      </span>
    </span>
  );
}

export function RegionBadge({ region }: { region: ProviderRegion }) {
  if (region === 'cn') {
    return (
      <span className="inline-flex items-center rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
        国内 CN
      </span>
    );
  }
  if (region === 'global') {
    return (
      <span className="inline-flex items-center rounded border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300">
        海外 Global
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded border border-fuchsia-500/30 bg-fuchsia-500/10 px-1.5 py-0.5 text-[10px] font-medium text-fuchsia-300">
      自定义扩展
    </span>
  );
}

export function getStorageDriverLabel(driver?: string): string {
  if (driver === 'turso') return 'Turso Edge SQLite 持久化';
  if (driver === 'vercel-kv') return 'Vercel KV / Upstash 持久化';
  return '本地/Serverless JSON 存储';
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
  const [origin, setOrigin] = useState('https://getkey.magicweb.top');
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      setOrigin(window.location.origin);
    }
  }, []);
  return origin;
}
