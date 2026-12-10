'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  RefreshCw,
  Trash2,
  ArrowRight,
  AlertTriangle,
  Clock,
  Activity,
} from 'lucide-react';
import type { RequestLog } from '@/types';
import {
  CN_PROVIDER_IDS,
  GLOBAL_PROVIDER_IDS,
  PROVIDER_INFO,
  ProtocolBadge,
  ProviderBadge,
  formatDateTime,
  formatTokens,
  useToast,
} from './ui';

export default function LogsTab() {
  const { toast } = useToast();

  const [logs, setLogs] = useState<RequestLog[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [provider, setProvider] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        limit: '150',
      });
      if (provider !== 'all') params.set('provider', provider);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (query.trim()) params.set('q', query.trim());

      const res = await fetch(`/api/admin/logs?${params.toString()}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const json = await res.json();
        setLogs(Array.isArray(json.logs) ? json.logs : []);
        setTotal(Number(json.total ?? json.logs?.length ?? 0));
      }
    } catch {
      toast('获取审计日志失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [provider, statusFilter, query, toast]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const handleClearLogs = async () => {
    setClearing(true);
    try {
      const res = await fetch('/api/admin/logs', { method: 'DELETE' });
      if (res.ok) {
        setLogs([]);
        setTotal(0);
        toast('已清空全部调用审计日志', 'info');
      }
    } catch {
      toast('清空日志失败', 'error');
    } finally {
      setClearing(false);
    }
  };

  const summary = useMemo(() => {
    if (logs.length === 0) {
      return { avgLatency: 0, totalTokens: 0, errors: 0 };
    }
    let sumLat = 0;
    let sumTok = 0;
    let errCnt = 0;
    for (const l of logs) {
      sumLat += l.latencyMs || 0;
      sumTok += l.totalTokens || 0;
      if (l.status >= 400) errCnt += 1;
    }
    return {
      avgLatency: Math.round(sumLat / logs.length),
      totalTokens: sumTok,
      errors: errCnt,
    };
  }, [logs]);

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="glass-card rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索模型 / Key名 / 账号名 / 错误..."
              className="w-full rounded-xl border border-slate-800 bg-slate-950/90 pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="all">全部订阅渠道 (22+)</option>
            <optgroup label="国内主流 AI 订阅 (CN)">
              {CN_PROVIDER_IDS.map((id) => (
                <option key={id} value={id}>
                  {PROVIDER_INFO[id].label}
                </option>
              ))}
            </optgroup>
            <optgroup label="海外主流 AI 订阅 (Global)">
              {GLOBAL_PROVIDER_IDS.map((id) => (
                <option key={id} value={id}>
                  {PROVIDER_INFO[id].label}
                </option>
              ))}
            </optgroup>
            <optgroup label="自定义扩展">
              <option value="custom">自定义渠道</option>
            </optgroup>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="all">全部状态码</option>
            <option value="success">成功响应 (2xx)</option>
            <option value="error">异常请求 (4xx / 5xx)</option>
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={fetchLogs}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs text-slate-200"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>

          <button
            type="button"
            onClick={handleClearLogs}
            disabled={clearing || logs.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-40 px-3 py-1.5 text-xs text-rose-300"
          >
            <Trash2 className="w-3.5 h-3.5" />
            清空日志
          </button>
        </div>
      </div>

      {/* Micro Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl border border-slate-800/90 bg-slate-900/50 px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-slate-400">匹配记录数</span>
          <span className="font-mono font-semibold text-white">{total} 条</span>
        </div>
        <div className="rounded-xl border border-slate-800/90 bg-slate-900/50 px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-slate-400">平均响应耗时</span>
          <span className="font-mono font-semibold text-cyan-300">
            {summary.avgLatency} ms
          </span>
        </div>
        <div className="rounded-xl border border-slate-800/90 bg-slate-900/50 px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-slate-400">筛选累计 Tokens</span>
          <span className="font-mono font-semibold text-emerald-300">
            {formatTokens(summary.totalTokens)}
          </span>
        </div>
        <div className="rounded-xl border border-slate-800/90 bg-slate-900/50 px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-slate-400">异常调用数</span>
          <span
            className={`font-mono font-semibold ${
              summary.errors > 0 ? 'text-rose-400' : 'text-slate-300'
            }`}
          >
            {summary.errors} 条
          </span>
        </div>
      </div>

      {/* Logs Table */}
      <div className="glass-card rounded-2xl overflow-hidden">
        {logs.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <Activity className="w-6 h-6 text-slate-500 mx-auto" />
            <p className="text-xs text-slate-400">
              {loading ? '正在读取审计日志...' : '暂无符合筛选条件的网关调用记录'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/70 text-slate-400">
                  <th className="py-3 px-4 font-medium whitespace-nowrap">时间戳</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">API Key</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">路由订阅账号</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">接入协议</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">
                    请求模型 → 实际上游
                  </th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">耗时</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">
                    Tokens (入/出/总)
                  </th>
                  <th className="py-3 px-4 font-medium text-right whitespace-nowrap">
                    HTTP 状态
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {logs.map((log) => {
                  const isOk = log.status >= 200 && log.status < 300;
                  const rewritten =
                    log.upstreamModel && log.upstreamModel !== log.requestedModel;
                  const isExpanded = expandedId === log.id;

                  return (
                    <React.Fragment key={log.id}>
                      <tr
                        onClick={() =>
                          log.errorMessage
                            ? setExpandedId(isExpanded ? null : log.id)
                            : undefined
                        }
                        className={`hover:bg-slate-900/50 transition-colors ${
                          log.errorMessage ? 'cursor-pointer' : ''
                        }`}
                      >
                        <td className="py-3 px-4 font-mono text-slate-400 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 text-slate-500" />
                            {formatDateTime(log.timestamp)}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-slate-200 font-medium whitespace-nowrap">
                          {log.apiKeyName || '—'}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <ProviderBadge provider={log.provider} short />
                            <span className="text-slate-300 truncate max-w-[150px]">
                              {log.accountName || '—'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <ProtocolBadge protocol={log.protocol} />
                            <span className="text-[10px] font-mono text-slate-400">
                              {log.stream ? 'SSE' : 'JSON'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono whitespace-nowrap">
                          <span className="text-slate-200">{log.requestedModel}</span>
                          {rewritten && (
                            <span className="inline-flex items-center gap-1 text-cyan-300 ml-1.5">
                              <ArrowRight className="w-3 h-3" />
                              {log.upstreamModel}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono whitespace-nowrap">
                          <span
                            className={
                              log.latencyMs < 600
                                ? 'text-emerald-300'
                                : log.latencyMs < 2500
                                  ? 'text-cyan-300'
                                  : 'text-amber-300'
                            }
                          >
                            {log.latencyMs}ms
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-300 whitespace-nowrap">
                          <span className="text-slate-400">
                            {log.promptTokens} + {log.completionTokens} ={' '}
                          </span>
                          <strong className="text-white">
                            {formatTokens(log.totalTokens)}
                          </strong>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
                              isOk
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                            }`}
                          >
                            {!isOk && <AlertTriangle className="w-3 h-3" />}
                            {log.status}
                          </span>
                        </td>
                      </tr>
                      {log.errorMessage && (
                        <tr className="bg-rose-950/20">
                          <td
                            colSpan={8}
                            className="px-4 py-2 text-xs font-mono text-rose-300"
                          >
                            错误详情: {log.errorMessage}
                            {log.clientIp ? ` (Client IP: ${log.clientIp})` : ''}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
