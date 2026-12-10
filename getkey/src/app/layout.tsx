import type { Metadata } from 'next';
import './globals.css';
import { ToastProvider } from '@/components/console/ui';

const FAVICON_DATA_URI =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23020617' stroke='%2322d3ee' stroke-width='2'/%3E%3Ccircle cx='12' cy='16' r='4' fill='none' stroke='%2322d3ee' stroke-width='2.2'/%3E%3Cpath d='M16 16h9m-3 0v3m-3-3v2' stroke='%23818cf8' stroke-width='2.2' stroke-linecap='round'/%3E%3C/svg%3E";

export const metadata: Metadata = {
  title: 'GetKey · 多订阅 AI 聚合反代与统一 API 网关',
  description:
    '将 Gemini Advanced、WorkBuddy、ChatGPT Plus/Codex、Claude Pro/Max 及自定义 AI 订阅转化为标准 OpenAI / Anthropic / Gemini API Key，一键接入 Claude Code、Codex CLI、Cursor 与全生态 Agent。',
  icons: {
    icon: FAVICON_DATA_URI,
    shortcut: FAVICON_DATA_URI,
    apple: FAVICON_DATA_URI,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="dark">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased selection:bg-cyan-500/30 selection:text-cyan-200">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
