'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Send,
  Sparkles,
  Terminal,
  Trash2,
  ChevronDown,
  ChevronUp,
  Gauge,
  Clock,
  Cpu,
  Bot,
  KeyRound,
  Square,
} from 'lucide-react';
import type { ApiKeyRecord, ProviderId } from '@/types';
import { CopyButton, formatTokens, useOrigin, useToast } from './ui';

type PlaygroundProtocol =
  | 'openai_chat'
  | 'anthropic_messages'
  | 'openai_responses'
  | 'gemini_native';

interface AvailableModelItem {
  id: string;
  provider: ProviderId;
  owned_by: string;
  activeAccounts: number;
}

interface PlaygroundTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  model?: string;
  protocol?: PlaygroundProtocol;
  ttftMs?: number;
  latencyMs?: number;
  tokens?: number;
  error?: boolean;
}

const QUICK_PROMPTS = [
  '你好！请汇报你当前所属的订阅渠道、模型标识及核心擅长能力。',
  '用 TypeScript 编写一个支持指数退避重试与熔断的异步请求封装函数。',
  '对比 OpenAI Chat、Anthropic Messages 与 Responses 协议的流式设计差异。',
];

export default function PlaygroundTab({
  initialModel,
  initialApiKey,
  onClearInitialParams,
  onDataChanged,
}: {
  initialModel?: string;
  initialApiKey?: string;
  onClearInitialParams?: () => void;
  onDataChanged: () => void;
}) {
  const origin = useOrigin();
  const { toast } = useToast();

  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [availableModels, setAvailableModels] = useState<AvailableModelItem[]>([]);
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [protocol, setProtocol] = useState<PlaygroundProtocol>('openai_chat');
  const [model, setModel] = useState<string>('hunyuan-turbos-latest');
  const [streamEnabled, setStreamEnabled] = useState<boolean>(true);
  const [systemPrompt, setSystemPrompt] = useState<string>('');
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [temperature, setTemperature] = useState<number>(0.7);
  const [maxTokens, setMaxTokens] = useState<number>(2048);
  const [showCurlPreview, setShowCurlPreview] = useState<boolean>(false);

  const [messages, setMessages] = useState<PlaygroundTurn[]>([]);
  const [inputPrompt, setInputPrompt] = useState<string>('');
  const [sending, setSending] = useState<boolean>(false);
  const [seeding, setSeeding] = useState<boolean>(false);

  // Live metrics
  const [metrics, setMetrics] = useState<{
    status: 'idle' | 'connecting' | 'streaming' | 'done' | 'error';
    ttftMs: number | null;
    latencyMs: number | null;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  }>({
    status: 'idle',
    ttftMs: null,
    latencyMs: null,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
  });

  const abortRef = useRef<AbortController | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/keys', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      const loadedKeys: ApiKeyRecord[] = Array.isArray(json.keys)
        ? json.keys
        : [];
      const loadedModels: AvailableModelItem[] = Array.isArray(
        json.availableModels
      )
        ? json.availableModels
        : [];
      setKeys(loadedKeys);
      setAvailableModels(loadedModels);

      const activeKeys = loadedKeys.filter((k) => k.status === 'active');
      setApiKeyInput((prev) => {
        if (prev) return prev;
        return activeKeys[0]?.key || loadedKeys[0]?.key || '';
      });

      setModel((prev) => {
        if (initialModel) return initialModel;
        if (
          prev &&
          loadedModels.some((m) => m.id === prev && m.activeAccounts > 0)
        ) {
          return prev;
        }
        const firstActiveModel = loadedModels.find((m) => m.activeAccounts > 0);
        return firstActiveModel?.id || loadedModels[0]?.id || prev;
      });
    } catch {
      // ignore
    }
  }, [initialModel]);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (initialModel) {
      setModel(initialModel);
    }
    if (initialApiKey) {
      setApiKeyInput(initialApiKey);
    }
    if (initialModel || initialApiKey) {
      onClearInitialParams?.();
    }
  }, [initialModel, initialApiKey, onClearInitialParams]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleQuickSeed = async () => {
    setSeeding(true);
    try {
      const res = await fetch('/api/admin/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'seed_demo' }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok !== false) {
        if (json.demoApiKey) {
          setApiKeyInput(String(json.demoApiKey));
        }
        toast('沙箱订阅渠道与测试 API Key 已自动就绪！', 'success');
        await loadBootstrap();
        onDataChanged();
      }
    } catch {
      toast('初始化沙箱失败', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const allModelChoices = useMemo(() => {
    const selectedKeyObj = keys.find((k) => k.key === apiKeyInput);
    const aliasNames = selectedKeyObj
      ? Object.keys(selectedKeyObj.modelMappings || {})
      : [];
    const seen = new Set<string>();
    const list: Array<{ id: string; label: string }> = [];

    for (const alias of aliasNames) {
      seen.add(alias);
      list.push({
        id: alias,
        label: `${alias} (别名 → ${selectedKeyObj?.modelMappings[alias]})`,
      });
    }

    for (const m of availableModels) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      list.push({
        id: m.id,
        label: `${m.id} [${m.provider}${m.activeAccounts > 0 ? ` · ${m.activeAccounts}在线` : ''}]`,
      });
    }

    return list;
  }, [keys, apiKeyInput, availableModels]);

  /* ==================== Live cURL Command Generator ==================== */
  const liveCurlPreview = useMemo(() => {
    const keyDisplay = apiKeyInput || 'sk-gk-your-api-key';
    const samplePrompt =
      inputPrompt.trim() ||
      messages[messages.length - 1]?.content ||
      '你好，测试多协议网关连通性';

    if (protocol === 'anthropic_messages') {
      return `curl ${origin}/v1/messages \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ${keyDisplay}" \\
  -H "anthropic-version: 2023-06-01" \\
  -d '${JSON.stringify(
    {
      model,
      max_tokens: maxTokens,
      stream: streamEnabled,
      ...(systemPrompt.trim() ? { system: systemPrompt.trim() } : {}),
      messages: [{ role: 'user', content: samplePrompt }],
    },
    null,
    2
  )}'`;
    }

    if (protocol === 'openai_responses') {
      return `curl ${origin}/v1/responses \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${keyDisplay}" \\
  -d '${JSON.stringify(
    {
      model,
      stream: streamEnabled,
      ...(systemPrompt.trim() ? { instructions: systemPrompt.trim() } : {}),
      input: samplePrompt,
    },
    null,
    2
  )}'`;
    }

    if (protocol === 'gemini_native') {
      const action = streamEnabled
        ? 'streamGenerateContent?alt=sse'
        : 'generateContent';
      return `curl "${origin}/v1beta/models/${encodeURIComponent(model)}:${action}" \\
  -H "Content-Type: application/json" \\
  -H "x-goog-api-key: ${keyDisplay}" \\
  -d '${JSON.stringify(
    {
      ...(systemPrompt.trim()
        ? { systemInstruction: { parts: [{ text: systemPrompt.trim() }] } }
        : {}),
      contents: [{ role: 'user', parts: [{ text: samplePrompt }] }],
    },
    null,
    2
  )}'`;
    }

    return `curl ${origin}/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${keyDisplay}" \\
  -d '${JSON.stringify(
    {
      model,
      stream: streamEnabled,
      temperature,
      messages: [
        ...(systemPrompt.trim()
          ? [{ role: 'system', content: systemPrompt.trim() }]
          : []),
        { role: 'user', content: samplePrompt },
      ],
    },
    null,
    2
  )}'`;
  }, [
    origin,
    apiKeyInput,
    protocol,
    model,
    streamEnabled,
    temperature,
    maxTokens,
    systemPrompt,
    inputPrompt,
    messages,
  ]);

  /* ==================== Send & Stream Multi-Protocol Handler ==================== */
  const handleSend = async (overrideText?: string) => {
    const promptText = (overrideText ?? inputPrompt).trim();
    if (!promptText || sending) return;

    if (!apiKeyInput.trim()) {
      toast('请先选择或粘贴一枚有效的 sk-gk-... API Key（或点击一键初始化沙箱）', 'error');
      return;
    }

    const userTurn: PlaygroundTurn = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: promptText,
    };
    const assistantId = `a_${Date.now() + 1}`;
    const assistantTurn: PlaygroundTurn = {
      id: assistantId,
      role: 'assistant',
      content: '',
      reasoning: '',
      model,
      protocol,
    };

    const historyForRequest = [...messages.filter((m) => !m.error), userTurn];
    setMessages((prev) => [...prev, userTurn, assistantTurn]);
    if (!overrideText) setInputPrompt('');
    setSending(true);

    const startTs = performance.now();
    let firstTokenTs: number | null = null;
    let usageStats = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

    setMetrics({
      status: 'connecting',
      ttftMs: null,
      latencyMs: null,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    });

    const controller = new AbortController();
    abortRef.current = controller;

    const markFirstToken = () => {
      if (firstTokenTs === null) {
        firstTokenTs = performance.now();
        const ttft = Math.round(firstTokenTs - startTs);
        setMetrics((m) => ({ ...m, status: 'streaming', ttftMs: ttft }));
      }
    };

    const appendDelta = (deltaText: string, deltaReason = '') => {
      if (!deltaText && !deltaReason) return;
      markFirstToken();
      setMessages((prev) =>
        prev.map((turn) =>
          turn.id === assistantId
            ? {
                ...turn,
                content: turn.content + deltaText,
                reasoning: (turn.reasoning || '') + deltaReason,
              }
            : turn
        )
      );
    };

    try {
      let endpoint = '/v1/chat/completions';
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      let bodyPayload: Record<string, unknown> = {};

      if (protocol === 'openai_chat') {
        endpoint = '/v1/chat/completions';
        headers.Authorization = `Bearer ${apiKeyInput.trim()}`;
        bodyPayload = {
          model: model.trim(),
          stream: streamEnabled,
          temperature,
          max_tokens: maxTokens,
          messages: [
            ...(systemPrompt.trim()
              ? [{ role: 'system', content: systemPrompt.trim() }]
              : []),
            ...historyForRequest.map((m) => ({
              role: m.role,
              content: m.content,
            })),
          ],
        };
      } else if (protocol === 'anthropic_messages') {
        endpoint = '/v1/messages';
        headers['x-api-key'] = apiKeyInput.trim();
        headers['anthropic-version'] = '2023-06-01';
        bodyPayload = {
          model: model.trim(),
          max_tokens: maxTokens,
          temperature,
          stream: streamEnabled,
          ...(systemPrompt.trim() ? { system: systemPrompt.trim() } : {}),
          messages: historyForRequest.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        };
      } else if (protocol === 'openai_responses') {
        endpoint = '/v1/responses';
        headers.Authorization = `Bearer ${apiKeyInput.trim()}`;
        bodyPayload = {
          model: model.trim(),
          stream: streamEnabled,
          temperature,
          max_output_tokens: maxTokens,
          ...(systemPrompt.trim()
            ? { instructions: systemPrompt.trim() }
            : {}),
          input: historyForRequest.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        };
      } else if (protocol === 'gemini_native') {
        const action = streamEnabled
          ? 'streamGenerateContent?alt=sse'
          : 'generateContent';
        endpoint = `/v1beta/models/${encodeURIComponent(model.trim())}:${action}`;
        headers['x-goog-api-key'] = apiKeyInput.trim();
        bodyPayload = {
          ...(systemPrompt.trim()
            ? { systemInstruction: { parts: [{ text: systemPrompt.trim() }] } }
            : {}),
          generationConfig: {
            temperature,
            maxOutputTokens: maxTokens,
          },
          contents: historyForRequest.map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
          })),
        };
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        let errMsg = `HTTP ${res.status}`;
        try {
          const errJson = JSON.parse(errText);
          errMsg =
            errJson?.error?.message ||
            errJson?.error ||
            errJson?.message ||
            errText ||
            errMsg;
        } catch {
          if (errText) errMsg = errText;
        }
        throw new Error(String(errMsg));
      }

      if (!streamEnabled || !res.body) {
        const json = await res.json();
        markFirstToken();
        let text = '';
        let reason = '';

        if (protocol === 'openai_chat') {
          text = json?.choices?.[0]?.message?.content || '';
          reason = json?.choices?.[0]?.message?.reasoning_content || '';
          if (json?.usage) {
            usageStats = {
              promptTokens: Number(json.usage.prompt_tokens ?? 0),
              completionTokens: Number(json.usage.completion_tokens ?? 0),
              totalTokens: Number(json.usage.total_tokens ?? 0),
            };
          }
        } else if (protocol === 'anthropic_messages') {
          const blocks = Array.isArray(json?.content) ? json.content : [];
          for (const b of blocks) {
            if (b?.type === 'thinking') reason += b.thinking || '';
            if (b?.type === 'text') text += b.text || '';
          }
          if (json?.usage) {
            const p = Number(json.usage.input_tokens ?? 0);
            const c = Number(json.usage.output_tokens ?? 0);
            usageStats = { promptTokens: p, completionTokens: c, totalTokens: p + c };
          }
        } else if (protocol === 'openai_responses') {
          text = json?.output_text || '';
          if (!text && Array.isArray(json?.output)) {
            for (const item of json.output) {
              if (item?.type === 'message' && Array.isArray(item.content)) {
                for (const c of item.content) {
                  if (typeof c?.text === 'string') text += c.text;
                }
              }
            }
          }
          if (json?.usage) {
            const p = Number(json.usage.input_tokens ?? 0);
            const c = Number(json.usage.output_tokens ?? 0);
            usageStats = {
              promptTokens: p,
              completionTokens: c,
              totalTokens: Number(json.usage.total_tokens ?? p + c),
            };
          }
        } else if (protocol === 'gemini_native') {
          const parts = json?.candidates?.[0]?.content?.parts || [];
          for (const part of parts) {
            if (part?.thought) reason += part.text || '';
            else if (typeof part?.text === 'string') text += part.text;
          }
          if (json?.usageMetadata) {
            usageStats = {
              promptTokens: Number(json.usageMetadata.promptTokenCount ?? 0),
              completionTokens: Number(
                json.usageMetadata.candidatesTokenCount ?? 0
              ),
              totalTokens: Number(json.usageMetadata.totalTokenCount ?? 0),
            };
          }
        }

        appendDelta(text, reason);
      } else {
        // Parse SSE Stream
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || !line.startsWith('data:')) continue;
            const dataStr = line.slice(5).trim();
            if (!dataStr || dataStr === '[DONE]') continue;

            let evt: Record<string, unknown>;
            try {
              evt = JSON.parse(dataStr);
            } catch {
              continue;
            }

            if (evt.error) {
              const errObj = evt.error as Record<string, unknown>;
              throw new Error(String(errObj.message || evt.error));
            }

            if (protocol === 'openai_chat') {
              const choices = evt.choices as Array<Record<string, unknown>> | undefined;
              const delta = (choices?.[0]?.delta || {}) as Record<string, unknown>;
              const contentChunk =
                typeof delta.content === 'string' ? delta.content : '';
              const reasonChunk =
                typeof delta.reasoning_content === 'string'
                  ? delta.reasoning_content
                  : '';
              appendDelta(contentChunk, reasonChunk);

              if (evt.usage && typeof evt.usage === 'object') {
                const u = evt.usage as Record<string, unknown>;
                usageStats = {
                  promptTokens: Number(u.prompt_tokens ?? 0),
                  completionTokens: Number(u.completion_tokens ?? 0),
                  totalTokens: Number(u.total_tokens ?? 0),
                };
              }
            } else if (protocol === 'anthropic_messages') {
              if (evt.type === 'content_block_delta' && evt.delta) {
                const d = evt.delta as Record<string, unknown>;
                if (d.type === 'text_delta' && typeof d.text === 'string') {
                  appendDelta(d.text, '');
                } else if (
                  d.type === 'thinking_delta' &&
                  typeof d.thinking === 'string'
                ) {
                  appendDelta('', d.thinking);
                }
              } else if (evt.type === 'message_delta' && evt.usage) {
                const u = evt.usage as Record<string, unknown>;
                const p = Number(u.input_tokens ?? usageStats.promptTokens ?? 0);
                const c = Number(u.output_tokens ?? 0);
                usageStats = {
                  promptTokens: p,
                  completionTokens: c,
                  totalTokens: p + c,
                };
              }
            } else if (protocol === 'openai_responses') {
              if (
                evt.type === 'response.output_text.delta' &&
                typeof evt.delta === 'string'
              ) {
                appendDelta(evt.delta, '');
              } else if (
                evt.type === 'response.reasoning_summary_text.delta' &&
                typeof evt.delta === 'string'
              ) {
                appendDelta('', evt.delta);
              } else if (
                evt.type === 'response.completed' &&
                evt.response &&
                typeof evt.response === 'object'
              ) {
                const respObj = evt.response as Record<string, unknown>;
                if (respObj.usage && typeof respObj.usage === 'object') {
                  const u = respObj.usage as Record<string, unknown>;
                  const p = Number(u.input_tokens ?? 0);
                  const c = Number(u.output_tokens ?? 0);
                  usageStats = {
                    promptTokens: p,
                    completionTokens: c,
                    totalTokens: Number(u.total_tokens ?? p + c),
                  };
                }
              }
            } else if (protocol === 'gemini_native') {
              const candidates = evt.candidates as
                | Array<Record<string, unknown>>
                | undefined;
              const contentObj = candidates?.[0]?.content as
                | Record<string, unknown>
                | undefined;
              const parts = Array.isArray(contentObj?.parts)
                ? (contentObj?.parts as Array<Record<string, unknown>>)
                : [];
              for (const part of parts) {
                const txt = typeof part.text === 'string' ? part.text : '';
                if (!txt) continue;
                if (part.thought) appendDelta('', txt);
                else appendDelta(txt, '');
              }
              if (evt.usageMetadata && typeof evt.usageMetadata === 'object') {
                const u = evt.usageMetadata as Record<string, unknown>;
                usageStats = {
                  promptTokens: Number(u.promptTokenCount ?? 0),
                  completionTokens: Number(u.candidatesTokenCount ?? 0),
                  totalTokens: Number(u.totalTokenCount ?? 0),
                };
              }
            }
          }
        }
      }

      const endTs = performance.now();
      const totalLatency = Math.round(endTs - startTs);
      const finalTtft =
        firstTokenTs !== null
          ? Math.round(firstTokenTs - startTs)
          : totalLatency;

      setMetrics({
        status: 'done',
        ttftMs: finalTtft,
        latencyMs: totalLatency,
        ...usageStats,
      });

      setMessages((prev) =>
        prev.map((turn) =>
          turn.id === assistantId
            ? {
                ...turn,
                ttftMs: finalTtft,
                latencyMs: totalLatency,
                tokens: usageStats.totalTokens,
              }
            : turn
        )
      );
      onDataChanged();
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setMetrics((m) => ({ ...m, status: 'done' }));
        return;
      }
      const errMsg = err instanceof Error ? err.message : String(err);
      setMetrics((m) => ({
        ...m,
        status: 'error',
        latencyMs: Math.round(performance.now() - startTs),
      }));
      setMessages((prev) =>
        prev.map((turn) =>
          turn.id === assistantId
            ? {
                ...turn,
                content: `调用错误: ${errMsg}`,
                error: true,
              }
            : turn
        )
      );
      toast(errMsg, 'error');
    } finally {
      setSending(false);
      abortRef.current = null;
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setSending(false);
  };

  return (
    <div className="space-y-4">
      {/* Control Toolbar */}
      <div className="glass-card rounded-2xl p-4 space-y-3.5">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          {/* API Key Picker / Input */}
          <div className="md:col-span-4 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-medium text-slate-400 flex items-center gap-1 whitespace-nowrap shrink-0">
                <KeyRound className="w-3 h-3 text-cyan-400 shrink-0" />
                调用 API Key (sk-gk-...)
              </label>
              {keys.length > 0 && (
                <select
                  value={keys.some((k) => k.key === apiKeyInput) ? apiKeyInput : ''}
                  onChange={(e) => {
                    if (e.target.value) setApiKeyInput(e.target.value);
                  }}
                  className="bg-transparent text-[11px] text-cyan-300 focus:outline-none cursor-pointer max-w-[145px] truncate"
                >
                  <option value="" className="bg-slate-900">
                    切换已签发密钥...
                  </option>
                  {keys.map((k) => (
                    <option key={k.id} value={k.key} className="bg-slate-900">
                      {k.name} ({k.keyPrefix})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <input
              type="text"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="粘贴或从右上角选择 sk-gk-... 密钥"
              className="w-full rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-2 text-xs font-mono text-cyan-300 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          {/* Protocol Selector */}
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-medium text-slate-400 block">
              请求网关协议端点
            </label>
            <select
              value={protocol}
              onChange={(e) => setProtocol(e.target.value as PlaygroundProtocol)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-2 text-xs font-mono text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              <option value="openai_chat">
                OpenAI Chat (/v1/chat/completions)
              </option>
              <option value="anthropic_messages">
                Anthropic Messages (/v1/messages · Claude Code)
              </option>
              <option value="openai_responses">
                OpenAI Responses (/v1/responses · Codex)
              </option>
              <option value="gemini_native">
                Google Gemini Native (/v1beta/models/*)
              </option>
            </select>
          </div>

          {/* Model Input + Datalist / Dropdown */}
          <div className="md:col-span-4 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-medium text-slate-400 whitespace-nowrap shrink-0">
                目标模型 ID (支持输入别名)
              </label>
              {allModelChoices.length > 0 && (
                <select
                  value={
                    allModelChoices.some((m) => m.id === model) ? model : ''
                  }
                  onChange={(e) => {
                    if (e.target.value) setModel(e.target.value);
                  }}
                  className="bg-transparent text-[11px] text-indigo-300 focus:outline-none cursor-pointer max-w-[145px] truncate"
                >
                  <option value="" className="bg-slate-900">
                    快速选模型...
                  </option>
                  {allModelChoices.map((m) => (
                    <option key={m.id} value={m.id} className="bg-slate-900">
                      {m.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="例如 hunyuan-turbos-latest、deepseek-v3.1 或 gemini-2.5-flash"
              className="w-full rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Sub-toolbar: Stream Toggle, Advanced, cURL Preview, Sandbox Quick Init */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-200">
              <input
                type="checkbox"
                checked={streamEnabled}
                onChange={(e) => setStreamEnabled(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
              />
              <span>Stream SSE 实时流式输出</span>
            </label>

            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
            >
              系统提示词 &amp; 参数
              {showAdvanced ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowCurlPreview((v) => !v)}
              className="inline-flex items-center gap-1 text-xs text-cyan-300 hover:text-cyan-200"
            >
              <Terminal className="w-3.5 h-3.5" />
              {showCurlPreview ? '收起实时 cURL' : '查看等价 cURL 命令'}
            </button>
          </div>

          <div className="flex items-center gap-2">
            {!apiKeyInput && (
              <button
                type="button"
                onClick={handleQuickSeed}
                disabled={seeding}
                className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 px-2.5 py-1 text-xs text-cyan-200"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {seeding ? '正在注入...' : '一键注入沙箱渠道与测试 Key'}
              </button>
            )}
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 px-2.5 py-1 text-xs text-slate-400 hover:text-slate-200"
              >
                <Trash2 className="w-3.5 h-3.5" />
                清空对话
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Advanced Params */}
        {showAdvanced && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-2 border-t border-slate-800/70">
            <div className="md:col-span-2 space-y-1">
              <label className="text-[11px] text-slate-400">
                System Prompt / Instructions (可选)
              </label>
              <input
                type="text"
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                placeholder="例如: 你是资深架构师，回答简洁专业..."
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">
                Temperature ({temperature})
              </label>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.1}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="w-full accent-cyan-500 mt-2"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Max Tokens</label>
              <input
                type="number"
                min={64}
                max={32768}
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value) || 2048)}
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Collapsible Live cURL Preview */}
        {showCurlPreview && (
          <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
            <div className="flex items-center justify-between px-3.5 py-2 border-b border-slate-800 bg-slate-900/70">
              <span className="text-[11px] font-mono text-slate-400">
                Live cURL Equivalent · 与当前上方所选协议/密钥实时同步
              </span>
              <CopyButton text={liveCurlPreview} label="复制 cURL" size="xs" />
            </div>
            <pre className="p-3 text-xs font-mono text-slate-300 overflow-x-auto leading-relaxed max-h-52">
              <code>{liveCurlPreview}</code>
            </pre>
          </div>
        )}
      </div>

      {/* Live Telemetry Metrics Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-800/90 bg-slate-900/60 px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-xs text-slate-400 flex items-center gap-1.5">
            <Gauge className="w-3.5 h-3.5 text-cyan-400" />
            请求状态
          </span>
          <span className="text-xs font-mono font-semibold text-emerald-300">
            {metrics.status === 'idle' && '就绪待命'}
            {metrics.status === 'connecting' && '连接路由中...'}
            {metrics.status === 'streaming' && 'SSE 流式接收中'}
            {metrics.status === 'done' && '响应完成'}
            {metrics.status === 'error' && '请求异常'}
          </span>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-slate-900/60 px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-xs text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-indigo-400" />
            首字延迟 TTFT
          </span>
          <span className="text-xs font-mono text-white">
            {metrics.ttftMs !== null ? `${metrics.ttftMs} ms` : '—'}
          </span>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-slate-900/60 px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-xs text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-emerald-400" />
            端到端总耗时
          </span>
          <span className="text-xs font-mono text-white">
            {metrics.latencyMs !== null ? `${metrics.latencyMs} ms` : '—'}
          </span>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-slate-900/60 px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-xs text-slate-400 flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-amber-400" />
            本轮 Tokens
          </span>
          <span className="text-xs font-mono text-white">
            {metrics.totalTokens > 0
              ? `${metrics.promptTokens} + ${metrics.completionTokens} = ${formatTokens(metrics.totalTokens)}`
              : '—'}
          </span>
        </div>
      </div>

      {/* Chat Transcript Window */}
      <div className="glass-card rounded-2xl flex flex-col min-h-[420px] max-h-[600px] overflow-hidden">
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full py-12 flex flex-col items-center justify-center text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-indigo-500/20 border border-cyan-500/30 flex items-center justify-center">
                <Bot className="w-6 h-6 text-cyan-400" />
              </div>
              <div className="space-y-1 max-w-md">
                <h4 className="text-sm font-bold text-white">
                  多协议真实网关在线测试台
                </h4>
                <p className="text-xs text-slate-400 leading-relaxed">
                  所有请求均通过真实的 <code className="text-cyan-300">/v1/*</code> 或{' '}
                  <code className="text-cyan-300">/v1beta/*</code> 网关鉴权、负载均衡、插件处理与协议翻译器执行，并自动计入审计日志。
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 max-w-2xl">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSend(q)}
                    className="rounded-xl border border-slate-800 bg-slate-900/80 hover:bg-slate-800 hover:border-cyan-500/40 px-3.5 py-2 text-xs text-slate-300 text-left transition-all"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((turn) => (
              <div
                key={turn.id}
                className={`flex ${
                  turn.role === 'user' ? 'justify-end' : 'justify-start'
                }`}
              >
                <div
                  className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 space-y-2 ${
                    turn.role === 'user'
                      ? 'bg-gradient-to-r from-cyan-600/90 to-indigo-600/90 text-white'
                      : turn.error
                        ? 'border border-rose-500/40 bg-rose-950/30 text-rose-200'
                        : 'border border-slate-800 bg-slate-950/85 text-slate-100'
                  }`}
                >
                  {turn.role === 'assistant' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-800/80 text-[11px] text-slate-400">
                      <span className="font-mono text-cyan-300">
                        {turn.model} · {turn.protocol}
                      </span>
                      <div className="flex items-center gap-2">
                        {turn.ttftMs !== undefined && (
                          <span className="font-mono">TTFT {turn.ttftMs}ms</span>
                        )}
                        {turn.latencyMs !== undefined && (
                          <span className="font-mono">总计 {turn.latencyMs}ms</span>
                        )}
                        {turn.content && (
                          <CopyButton text={turn.content} size="xs" />
                        )}
                      </div>
                    </div>
                  )}

                  {turn.reasoning && (
                    <div className="rounded-xl border border-indigo-500/25 bg-indigo-950/20 p-2.5 text-xs text-indigo-200/90 font-mono whitespace-pre-wrap">
                      <div className="text-[10px] uppercase tracking-wider text-indigo-400 mb-1">
                        Reasoning / Thinking Stream
                      </div>
                      {turn.reasoning}
                    </div>
                  )}

                  <div className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words">
                    {turn.content ||
                      (sending && turn.role === 'assistant' ? (
                        <span className="inline-flex items-center gap-1.5 text-cyan-300 animate-pulse">
                          正在等待上游订阅通道流式吐字...
                        </span>
                      ) : (
                        ''
                      ))}
                  </div>
                </div>
              </div>
            ))
          )}
          <div ref={chatBottomRef} />
        </div>

        {/* Input Composer */}
        <div className="border-t border-slate-800 bg-slate-950/90 p-3 sm:p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex items-end gap-2.5"
          >
            <textarea
              rows={2}
              value={inputPrompt}
              onChange={(e) => setInputPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="输入测试消息 (Enter 发送，Shift+Enter 换行)..."
              className="flex-1 resize-none rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
            {sending ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/20 hover:bg-rose-500/30 px-4 py-3 text-xs font-semibold text-rose-200 shrink-0"
              >
                <Square className="w-3.5 h-3.5" />
                停止
              </button>
            ) : (
              <button
                type="submit"
                disabled={!inputPrompt.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 disabled:opacity-40 px-5 py-3 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-cyan-500/20 transition-all shrink-0"
              >
                <Send className="w-4 h-4" />
                发送请求
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
