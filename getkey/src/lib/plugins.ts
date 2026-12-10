import type {
  ApiKeyRecord,
  ChatMessage,
  PluginConfig,
  ProviderId,
  RequestLog,
  UnifiedChatRequest,
} from '@/types';

function extractMessageText(msg: ChatMessage): string {
  if (typeof msg.content === 'string') {
    return msg.content;
  }
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .join('\n');
  }
  return '';
}

function parseKeywords(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => String(item ?? '').trim())
      .filter((s) => s.length > 0);
  }
  if (typeof raw === 'string') {
    return raw
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }
  return [];
}

export async function applyRequestPlugins(
  req: UnifiedChatRequest,
  plugins: PluginConfig[],
  context: { provider: ProviderId; apiKey: ApiKeyRecord }
): Promise<{
  request: UnifiedChatRequest;
  extraHeaders: Record<string, string>;
  blockedReason?: string;
}> {
  const clonedMessages: ChatMessage[] = (req.messages || []).map((m) => ({
    ...m,
  }));
  const updatedReq: UnifiedChatRequest = {
    ...req,
    messages: clonedMessages,
  };
  const extraHeaders: Record<string, string> = {
    ...(req.extraHeaders || {}),
  };

  const activePlugins = (plugins || []).filter((p) => p && p.enabled);

  for (const plugin of activePlugins) {
    const cfg = plugin.config || {};

    // 1. Security / Content Guardrail Filter
    if (
      plugin.id === 'content-guardrail-filter' ||
      plugin.category === 'security'
    ) {
      const keywords = parseKeywords(
        cfg.blockedKeywords ?? cfg.keywords ?? cfg.patterns
      );
      if (keywords.length > 0) {
        const fullCorpus = [
          updatedReq.system || '',
          ...updatedReq.messages.map(extractMessageText),
        ].join('\n');

        const hit = keywords.find((kw) =>
          fullCorpus.toLowerCase().includes(kw.toLowerCase())
        );
        if (hit) {
          const reason =
            typeof cfg.blockMessage === 'string' && cfg.blockMessage.trim()
              ? cfg.blockMessage.trim()
              : `请求命中安全护栏策略 (${plugin.name}): 包含受限特征 "${hit.slice(0, 24)}"`;
          return {
            request: updatedReq,
            extraHeaders,
            blockedReason: reason,
          };
        }
      }
    }

    // 2. Transform / System Prompt Injector
    if (
      plugin.id === 'system-prompt-injector' ||
      plugin.category === 'transform'
    ) {
      const injectText = String(
        cfg.prompt ?? cfg.systemPrompt ?? cfg.text ?? ''
      ).trim();
      const mode = cfg.mode === 'append' ? 'append' : 'prepend';

      if (injectText) {
        if (updatedReq.system) {
          updatedReq.system =
            mode === 'append'
              ? `${updatedReq.system}\n\n${injectText}`
              : `${injectText}\n\n${updatedReq.system}`;
        } else {
          const sysIdx = updatedReq.messages.findIndex(
            (m) => m.role === 'system'
          );
          if (sysIdx >= 0 && typeof updatedReq.messages[sysIdx].content === 'string') {
            const existing = updatedReq.messages[sysIdx].content as string;
            updatedReq.messages[sysIdx] = {
              ...updatedReq.messages[sysIdx],
              content:
                mode === 'append'
                  ? `${existing}\n\n${injectText}`
                  : `${injectText}\n\n${existing}`,
            };
          } else {
            updatedReq.messages.unshift({
              role: 'system',
              content: injectText,
            });
          }
        }
      }
    }

    // 3. Routing / Client Fingerprint Header Masquerade
    if (
      plugin.id === 'client-header-masquerade' ||
      plugin.category === 'routing'
    ) {
      if (cfg.injectIdeHeaders !== false) {
        if (context.provider === 'gemini') {
          extraHeaders['X-Goog-Api-Client'] ||=
            'gl-node/22.0.0 gemini-code-assist/1.0';
        } else if (context.provider === 'workbuddy') {
          extraHeaders['X-Product-Name'] ||= 'WorkBuddy';
          extraHeaders['X-Client-Type'] ||= 'IDE-Plugin';
        } else if (context.provider === 'chatgpt') {
          extraHeaders['OpenAI-Beta'] ||= 'responses=v1';
        } else if (context.provider === 'claude') {
          extraHeaders['Anthropic-Beta'] ||= 'claude-code-20250219';
        }
      }

      if (typeof cfg.userAgent === 'string' && cfg.userAgent.trim()) {
        extraHeaders['User-Agent'] = cfg.userAgent.trim();
      }

      const customHeaders = (cfg.customHeaders ?? cfg.headers) as
        | Record<string, unknown>
        | undefined;
      if (customHeaders && typeof customHeaders === 'object') {
        for (const [k, v] of Object.entries(customHeaders)) {
          if (k.trim() && typeof v === 'string' && v.trim()) {
            extraHeaders[k.trim()] = v.trim();
          }
        }
      }
    }
  }

  updatedReq.extraHeaders = extraHeaders;
  return {
    request: updatedReq,
    extraHeaders,
  };
}

export async function notifyAfterRequestPlugins(
  log: RequestLog,
  plugins: PluginConfig[]
): Promise<void> {
  const activePlugins = (plugins || []).filter(
    (p) =>
      p &&
      p.enabled &&
      (p.id === 'webhook-alert-notifier' || p.category === 'observability')
  );

  if (activePlugins.length === 0) return;

  await Promise.allSettled(
    activePlugins.map(async (plugin) => {
      const cfg = plugin.config || {};
      const webhookUrl = String(cfg.webhookUrl || '').trim();
      if (
        !webhookUrl ||
        (!webhookUrl.startsWith('http://') &&
          !webhookUrl.startsWith('https://'))
      ) {
        return;
      }

      const statusTriggers = Array.isArray(cfg.notifyOnStatus)
        ? cfg.notifyOnStatus.map(Number)
        : [401, 403, 429, 500, 502, 503, 504];
      const minLatencyMs = Number(cfg.minLatencyAlertMs || 30000);

      const isErrorTrigger =
        log.status >= 400 &&
        (statusTriggers.length === 0 || statusTriggers.includes(log.status));
      const isLatencyTrigger =
        minLatencyMs > 0 && log.latencyMs >= minLatencyMs;

      if (!isErrorTrigger && !isLatencyTrigger) {
        return;
      }

      const summary = `[GetKey 网关告警] 渠道=${log.accountName} (${log.provider}) | 模型=${log.requestedModel}->${log.upstreamModel} | 状态=${log.status} | 耗时=${log.latencyMs}ms${
        log.errorMessage ? ` | 错误=${log.errorMessage}` : ''
      }`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            msg_type: 'text',
            text: summary,
            content: { text: summary },
            event: 'getkey.gateway.alert',
            log,
          }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    })
  );
}
