import type {
  ChatMessage,
  UnifiedChatRequest,
  UnifiedChatResponse,
  UnifiedStreamChunk,
} from '@/types';
import { estimateTokens } from './curl-parser';

type UsageCallback = (u: {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}) => void;

function normalizeRole(rawRole: unknown): ChatMessage['role'] {
  if (rawRole === 'system' || rawRole === 'developer') return 'system';
  if (rawRole === 'assistant' || rawRole === 'model') return 'assistant';
  if (rawRole === 'tool') return 'tool';
  return 'user';
}

function normalizeMessageContent(rawContent: unknown): ChatMessage['content'] {
  if (typeof rawContent === 'string') {
    return rawContent;
  }
  if (Array.isArray(rawContent)) {
    const parts: Array<{
      type: string;
      text?: string;
      image_url?: { url: string };
    }> = [];

    for (const item of rawContent) {
      if (typeof item === 'string') {
        parts.push({ type: 'text', text: item });
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const type = typeof obj.type === 'string' ? obj.type : 'text';

      if (
        (type === 'text' ||
          type === 'input_text' ||
          type === 'output_text') &&
        typeof obj.text === 'string'
      ) {
        parts.push({ type: 'text', text: obj.text });
      } else if (type === 'image_url' || type === 'input_image') {
        if (typeof obj.image_url === 'string') {
          parts.push({ type: 'image_url', image_url: { url: obj.image_url } });
        } else if (
          obj.image_url &&
          typeof obj.image_url === 'object' &&
          typeof (obj.image_url as Record<string, unknown>).url === 'string'
        ) {
          parts.push({
            type: 'image_url',
            image_url: {
              url: (obj.image_url as Record<string, unknown>).url as string,
            },
          });
        }
      } else if (type === 'image' && obj.source && typeof obj.source === 'object') {
        // Anthropic image block
        const src = obj.source as Record<string, unknown>;
        if (
          src.type === 'base64' &&
          typeof src.media_type === 'string' &&
          typeof src.data === 'string'
        ) {
          parts.push({
            type: 'image_url',
            image_url: { url: `data:${src.media_type};base64,${src.data}` },
          });
        } else if (typeof src.url === 'string') {
          parts.push({
            type: 'image_url',
            image_url: { url: src.url },
          });
        }
      } else if (type === 'tool_result') {
        const resContent =
          typeof obj.content === 'string'
            ? obj.content
            : JSON.stringify(obj.content ?? '');
        parts.push({ type: 'text', text: resContent });
      } else if (type === 'tool_use') {
        parts.push({
          type: 'text',
          text: `[Tool Call: ${String(obj.name || 'tool')}(${JSON.stringify(obj.input ?? {})})]`,
        });
      }
    }

    if (parts.length === 1 && parts[0].type === 'text' && parts[0].text !== undefined) {
      return parts[0].text;
    }
    return parts.length > 0 ? parts : '';
  }
  if (rawContent !== null && rawContent !== undefined) {
    return String(rawContent);
  }
  return '';
}

function parseOptionalNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return undefined;
}

function parseStop(val: unknown): string | string[] | undefined {
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) {
    const strs = val.filter((v): v is string => typeof v === 'string');
    return strs.length > 0 ? strs : undefined;
  }
  return undefined;
}

// ============================================================================
// 1. OpenAI Chat Completions (/v1/chat/completions)
// ============================================================================

export function parseOpenAIChatRequest(
  body: Record<string, unknown>
): UnifiedChatRequest {
  const model =
    typeof body.model === 'string' && body.model.trim()
      ? body.model.trim()
      : 'gpt-4o';

  const rawMessages = Array.isArray(body.messages) ? body.messages : [];
  const messages: ChatMessage[] = [];

  for (const item of rawMessages) {
    if (!item || typeof item !== 'object') continue;
    const msg = item as Record<string, unknown>;
    messages.push({
      role: normalizeRole(msg.role),
      content: normalizeMessageContent(msg.content),
      ...(typeof msg.name === 'string' ? { name: msg.name } : {}),
      ...(Array.isArray(msg.tool_calls) ? { tool_calls: msg.tool_calls } : {}),
      ...(typeof msg.tool_call_id === 'string'
        ? { tool_call_id: msg.tool_call_id }
        : {}),
    });
  }

  if (messages.length === 0 && typeof body.prompt === 'string') {
    messages.push({ role: 'user', content: body.prompt });
  }

  return {
    model,
    messages,
    stream: body.stream === true,
    temperature: parseOptionalNumber(body.temperature),
    top_p: parseOptionalNumber(body.top_p),
    max_tokens:
      parseOptionalNumber(body.max_tokens) ??
      parseOptionalNumber(body.max_completion_tokens),
    tools: Array.isArray(body.tools) ? body.tools : undefined,
    stop: parseStop(body.stop),
    system: typeof body.system === 'string' ? body.system : undefined,
    rawBody: body,
  };
}

export function formatOpenAIChatResponse(
  res: UnifiedChatResponse
): Record<string, unknown> {
  const id = res.id.startsWith('chatcmpl') ? res.id : `chatcmpl-${res.id}`;
  return {
    id,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: res.model,
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: res.content,
          ...(res.reasoning ? { reasoning_content: res.reasoning } : {}),
        },
        finish_reason: res.finishReason || 'stop',
      },
    ],
    usage: {
      prompt_tokens: res.usage.promptTokens,
      completion_tokens: res.usage.completionTokens,
      total_tokens: res.usage.totalTokens,
    },
  };
}

export function createOpenAISSEStream(
  gen: AsyncGenerator<UnifiedStreamChunk, void, unknown>,
  model: string,
  onUsage?: UsageCallback
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const created = Math.floor(Date.now() / 1000);
      let chunkId = `chatcmpl-${Date.now().toString(36)}`;
      let currentModel = model;
      let fullText = '';
      let sentFinish = false;
      let finalUsage: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
      } | null = null;

      const sendJson = (payload: Record<string, unknown>) => {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)
        );
      };

      // Initial assistant role delta
      sendJson({
        id: chunkId,
        object: 'chat.completion.chunk',
        created,
        model: currentModel,
        choices: [
          {
            index: 0,
            delta: { role: 'assistant', content: '' },
            finish_reason: null,
          },
        ],
      });

      try {
        for await (const chunk of gen) {
          if (chunk.id) {
            chunkId = chunk.id.startsWith('chatcmpl')
              ? chunk.id
              : `chatcmpl-${chunk.id}`;
          }
          if (chunk.model) currentModel = chunk.model;
          if (chunk.usage) finalUsage = chunk.usage;

          const delta: Record<string, unknown> = {};
          if (chunk.deltaReasoning) {
            delta.reasoning_content = chunk.deltaReasoning;
          }
          if (chunk.deltaContent) {
            delta.content = chunk.deltaContent;
            fullText += chunk.deltaContent;
          }

          if (Object.keys(delta).length > 0 || chunk.finishReason) {
            if (chunk.finishReason) sentFinish = true;
            sendJson({
              id: chunkId,
              object: 'chat.completion.chunk',
              created,
              model: currentModel,
              choices: [
                {
                  index: 0,
                  delta,
                  finish_reason: chunk.finishReason ?? null,
                },
              ],
              ...(chunk.usage
                ? {
                    usage: {
                      prompt_tokens: chunk.usage.promptTokens,
                      completion_tokens: chunk.usage.completionTokens,
                      total_tokens: chunk.usage.totalTokens,
                    },
                  }
                : {}),
            });
          }
        }

        if (!finalUsage) {
          const completionTokens = estimateTokens(fullText);
          finalUsage = {
            promptTokens: 16,
            completionTokens,
            totalTokens: 16 + completionTokens,
          };
        }

        if (!sentFinish) {
          sendJson({
            id: chunkId,
            object: 'chat.completion.chunk',
            created,
            model: currentModel,
            choices: [
              {
                index: 0,
                delta: {},
                finish_reason: 'stop',
              },
            ],
            usage: {
              prompt_tokens: finalUsage.promptTokens,
              completion_tokens: finalUsage.completionTokens,
              total_tokens: finalUsage.totalTokens,
            },
          });
        }

        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        onUsage?.(finalUsage);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sendJson({
          error: {
            message: msg,
            type: 'upstream_relay_error',
          },
        });
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        if (finalUsage) onUsage?.(finalUsage);
      } finally {
        controller.close();
      }
    },
  });
}

// ============================================================================
// 2. OpenAI Responses / Codex API (/v1/responses)
// ============================================================================

export function parseOpenAIResponsesRequest(
  body: Record<string, unknown>
): UnifiedChatRequest {
  const model =
    typeof body.model === 'string' && body.model.trim()
      ? body.model.trim()
      : 'gpt-4.1';

  const system =
    typeof body.instructions === 'string' && body.instructions.trim()
      ? body.instructions.trim()
      : undefined;

  const messages: ChatMessage[] = [];
  const rawInput = body.input;

  if (typeof rawInput === 'string') {
    messages.push({ role: 'user', content: rawInput });
  } else if (Array.isArray(rawInput)) {
    for (const item of rawInput) {
      if (typeof item === 'string') {
        messages.push({ role: 'user', content: item });
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;

      if (obj.type === 'function_call_output') {
        messages.push({
          role: 'tool',
          content:
            typeof obj.output === 'string'
              ? obj.output
              : JSON.stringify(obj.output ?? ''),
          ...(typeof obj.call_id === 'string'
            ? { tool_call_id: obj.call_id }
            : {}),
        });
        continue;
      }

      if (obj.role || obj.content !== undefined) {
        messages.push({
          role: normalizeRole(obj.role),
          content: normalizeMessageContent(obj.content),
        });
      }
    }
  } else if (Array.isArray(body.messages)) {
    return parseOpenAIChatRequest(body);
  }

  if (messages.length === 0) {
    messages.push({ role: 'user', content: 'Hello' });
  }

  return {
    model,
    messages,
    stream: body.stream === true,
    temperature: parseOptionalNumber(body.temperature),
    top_p: parseOptionalNumber(body.top_p),
    max_tokens:
      parseOptionalNumber(body.max_output_tokens) ??
      parseOptionalNumber(body.max_tokens),
    tools: Array.isArray(body.tools) ? body.tools : undefined,
    system,
    rawBody: body,
  };
}

export function formatOpenAIResponsesResponse(
  res: UnifiedChatResponse
): Record<string, unknown> {
  const respId = res.id.startsWith('resp_') ? res.id : `resp_${res.id}`;
  const msgId = `msg_${res.id}`;
  const createdAt = Math.floor(Date.now() / 1000);

  return {
    id: respId,
    object: 'response',
    created_at: createdAt,
    status: 'completed',
    error: null,
    model: res.model,
    output_text: res.content,
    output: [
      ...(res.reasoning
        ? [
            {
              id: `rs_${res.id}`,
              type: 'reasoning',
              summary: [
                {
                  type: 'summary_text',
                  text: res.reasoning,
                },
              ],
            },
          ]
        : []),
      {
        id: msgId,
        type: 'message',
        status: 'completed',
        role: 'assistant',
        content: [
          {
            type: 'output_text',
            text: res.content,
            annotations: [],
          },
        ],
      },
    ],
    usage: {
      input_tokens: res.usage.promptTokens,
      output_tokens: res.usage.completionTokens,
      total_tokens: res.usage.totalTokens,
    },
  };
}

export function createOpenAIResponsesSSEStream(
  gen: AsyncGenerator<UnifiedStreamChunk, void, unknown>,
  model: string,
  onUsage?: UsageCallback
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const baseSeed = Date.now().toString(36);
      const respId = `resp_${baseSeed}`;
      const itemId = `msg_${baseSeed}`;
      const createdAt = Math.floor(Date.now() / 1000);

      let currentModel = model;
      let fullText = '';
      let fullReasoning = '';
      let finalUsage: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
      } | null = null;

      const emitEvent = (eventName: string, payload: Record<string, unknown>) => {
        controller.enqueue(
          encoder.encode(
            `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`
          )
        );
      };

      emitEvent('response.created', {
        type: 'response.created',
        response: {
          id: respId,
          object: 'response',
          created_at: createdAt,
          status: 'in_progress',
          model: currentModel,
          output: [],
        },
      });

      emitEvent('response.output_item.added', {
        type: 'response.output_item.added',
        output_index: 0,
        item: {
          id: itemId,
          type: 'message',
          status: 'in_progress',
          role: 'assistant',
          content: [],
        },
      });

      emitEvent('response.content_part.added', {
        type: 'response.content_part.added',
        item_id: itemId,
        output_index: 0,
        content_index: 0,
        part: {
          type: 'output_text',
          text: '',
          annotations: [],
        },
      });

      try {
        for await (const chunk of gen) {
          if (chunk.model) currentModel = chunk.model;
          if (chunk.usage) finalUsage = chunk.usage;

          if (chunk.deltaReasoning) {
            fullReasoning += chunk.deltaReasoning;
            emitEvent('response.reasoning_summary_text.delta', {
              type: 'response.reasoning_summary_text.delta',
              item_id: itemId,
              output_index: 0,
              summary_index: 0,
              delta: chunk.deltaReasoning,
            });
          }

          if (chunk.deltaContent) {
            fullText += chunk.deltaContent;
            emitEvent('response.output_text.delta', {
              type: 'response.output_text.delta',
              item_id: itemId,
              output_index: 0,
              content_index: 0,
              delta: chunk.deltaContent,
            });
          }
        }

        if (!finalUsage) {
          const completionTokens = estimateTokens(fullText + fullReasoning);
          finalUsage = {
            promptTokens: 16,
            completionTokens,
            totalTokens: 16 + completionTokens,
          };
        }

        emitEvent('response.output_text.done', {
          type: 'response.output_text.done',
          item_id: itemId,
          output_index: 0,
          content_index: 0,
          text: fullText,
        });

        const completedResponse = formatOpenAIResponsesResponse({
          id: respId,
          model: currentModel,
          content: fullText,
          ...(fullReasoning ? { reasoning: fullReasoning } : {}),
          finishReason: 'stop',
          usage: finalUsage,
        });

        emitEvent('response.completed', {
          type: 'response.completed',
          response: completedResponse,
        });

        onUsage?.(finalUsage);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        emitEvent('error', {
          type: 'error',
          message: msg,
        });
        if (finalUsage) onUsage?.(finalUsage);
      } finally {
        controller.close();
      }
    },
  });
}

// ============================================================================
// 3. Anthropic Messages API (/v1/messages for Claude Code / Cline)
// ============================================================================

export function parseAnthropicMessagesRequest(
  body: Record<string, unknown>
): UnifiedChatRequest {
  const model =
    typeof body.model === 'string' && body.model.trim()
      ? body.model.trim()
      : 'claude-sonnet-4-20250514';

  let system: string | undefined;
  if (typeof body.system === 'string' && body.system.trim()) {
    system = body.system.trim();
  } else if (Array.isArray(body.system)) {
    const sysBlocks = body.system
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const txt = (item as Record<string, unknown>).text;
          if (typeof txt === 'string') return txt;
        }
        return '';
      })
      .filter(Boolean);
    if (sysBlocks.length > 0) {
      system = sysBlocks.join('\n\n');
    }
  }

  const rawMessages = Array.isArray(body.messages) ? body.messages : [];
  const messages: ChatMessage[] = [];

  for (const item of rawMessages) {
    if (!item || typeof item !== 'object') continue;
    const msg = item as Record<string, unknown>;
    messages.push({
      role: normalizeRole(msg.role),
      content: normalizeMessageContent(msg.content),
    });
  }

  return {
    model,
    messages,
    stream: body.stream === true,
    temperature: parseOptionalNumber(body.temperature),
    top_p: parseOptionalNumber(body.top_p),
    max_tokens: parseOptionalNumber(body.max_tokens) ?? 4096,
    tools: Array.isArray(body.tools) ? body.tools : undefined,
    stop: parseStop(body.stop_sequences),
    system,
    rawBody: body,
  };
}

function toAnthropicStopReason(reason?: string | null): string {
  if (!reason) return 'end_turn';
  if (reason === 'length' || reason === 'max_tokens') return 'max_tokens';
  if (reason === 'tool_calls' || reason === 'tool_use') return 'tool_use';
  return 'end_turn';
}

export function formatAnthropicMessagesResponse(
  res: UnifiedChatResponse
): Record<string, unknown> {
  const id = res.id.startsWith('msg_') ? res.id : `msg_${res.id}`;
  const contentBlocks: Array<Record<string, unknown>> = [];

  if (res.reasoning) {
    contentBlocks.push({
      type: 'thinking',
      thinking: res.reasoning,
    });
  }

  contentBlocks.push({
    type: 'text',
    text: res.content,
  });

  return {
    id,
    type: 'message',
    role: 'assistant',
    model: res.model,
    content: contentBlocks,
    stop_reason: toAnthropicStopReason(res.finishReason),
    stop_sequence: null,
    usage: {
      input_tokens: res.usage.promptTokens,
      output_tokens: res.usage.completionTokens,
    },
  };
}

export function createAnthropicSSEStream(
  gen: AsyncGenerator<UnifiedStreamChunk, void, unknown>,
  model: string,
  onUsage?: UsageCallback
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const msgId = `msg_${Date.now().toString(36)}`;
      let currentModel = model;
      let fullText = '';
      let finishReason = 'stop';
      let finalUsage: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
      } | null = null;

      let activeBlockType: 'thinking' | 'text' | null = null;
      let blockIndex = -1;

      const emitEvent = (eventName: string, payload: Record<string, unknown>) => {
        controller.enqueue(
          encoder.encode(
            `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`
          )
        );
      };

      const ensureBlock = (desiredType: 'thinking' | 'text') => {
        if (activeBlockType === desiredType) return;
        if (activeBlockType !== null) {
          emitEvent('content_block_stop', {
            type: 'content_block_stop',
            index: blockIndex,
          });
        }
        blockIndex += 1;
        activeBlockType = desiredType;
        emitEvent('content_block_start', {
          type: 'content_block_start',
          index: blockIndex,
          content_block:
            desiredType === 'thinking'
              ? { type: 'thinking', thinking: '' }
              : { type: 'text', text: '' },
        });
      };

      emitEvent('message_start', {
        type: 'message_start',
        message: {
          id: msgId,
          type: 'message',
          role: 'assistant',
          model: currentModel,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: {
            input_tokens: 0,
            output_tokens: 0,
          },
        },
      });

      try {
        for await (const chunk of gen) {
          if (chunk.model) currentModel = chunk.model;
          if (chunk.usage) finalUsage = chunk.usage;
          if (chunk.finishReason) finishReason = chunk.finishReason;

          if (chunk.deltaReasoning) {
            ensureBlock('thinking');
            emitEvent('content_block_delta', {
              type: 'content_block_delta',
              index: blockIndex,
              delta: {
                type: 'thinking_delta',
                thinking: chunk.deltaReasoning,
              },
            });
          }

          if (chunk.deltaContent) {
            fullText += chunk.deltaContent;
            ensureBlock('text');
            emitEvent('content_block_delta', {
              type: 'content_block_delta',
              index: blockIndex,
              delta: {
                type: 'text_delta',
                text: chunk.deltaContent,
              },
            });
          }
        }

        if (activeBlockType === null) {
          ensureBlock('text');
        }

        emitEvent('content_block_stop', {
          type: 'content_block_stop',
          index: blockIndex,
        });

        if (!finalUsage) {
          const completionTokens = estimateTokens(fullText);
          finalUsage = {
            promptTokens: 16,
            completionTokens,
            totalTokens: 16 + completionTokens,
          };
        }

        emitEvent('message_delta', {
          type: 'message_delta',
          delta: {
            stop_reason: toAnthropicStopReason(finishReason),
            stop_sequence: null,
          },
          usage: {
            input_tokens: finalUsage.promptTokens,
            output_tokens: finalUsage.completionTokens,
          },
        });

        emitEvent('message_stop', {
          type: 'message_stop',
        });

        onUsage?.(finalUsage);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        emitEvent('error', {
          type: 'error',
          error: {
            type: 'api_error',
            message: msg,
          },
        });
        if (finalUsage) onUsage?.(finalUsage);
      } finally {
        controller.close();
      }
    },
  });
}

// ============================================================================
// 4. Google Gemini Native SDK Protocol (/v1beta/models/{model}:generateContent)
// ============================================================================

export function parseGeminiGenerateRequest(
  model: string,
  body: Record<string, unknown>,
  stream: boolean
): UnifiedChatRequest {
  const cleanModel = (model || 'gemini-2.5-flash')
    .replace(/^models\//, '')
    .trim();

  let system: string | undefined;
  const sysInst =
    body.systemInstruction || body.system_instruction;
  if (typeof sysInst === 'string') {
    system = sysInst;
  } else if (sysInst && typeof sysInst === 'object') {
    const parts = (sysInst as Record<string, unknown>).parts;
    if (Array.isArray(parts)) {
      const texts = parts
        .map((p) =>
          p && typeof p === 'object' && typeof (p as Record<string, unknown>).text === 'string'
            ? ((p as Record<string, unknown>).text as string)
            : ''
        )
        .filter(Boolean);
      if (texts.length > 0) system = texts.join('\n\n');
    }
  }

  const messages: ChatMessage[] = [];
  const rawContents = Array.isArray(body.contents) ? body.contents : [];

  for (const item of rawContents) {
    if (!item || typeof item !== 'object') continue;
    const contentObj = item as Record<string, unknown>;
    const role = contentObj.role === 'model' ? 'assistant' : 'user';
    const rawParts = Array.isArray(contentObj.parts) ? contentObj.parts : [];

    const convertedParts: Array<{
      type: string;
      text?: string;
      image_url?: { url: string };
    }> = [];

    for (const p of rawParts) {
      if (!p || typeof p !== 'object') continue;
      const partObj = p as Record<string, unknown>;
      if (typeof partObj.text === 'string') {
        convertedParts.push({ type: 'text', text: partObj.text });
      } else if (partObj.inlineData && typeof partObj.inlineData === 'object') {
        const inline = partObj.inlineData as Record<string, unknown>;
        if (
          typeof inline.mimeType === 'string' &&
          typeof inline.data === 'string'
        ) {
          convertedParts.push({
            type: 'image_url',
            image_url: { url: `data:${inline.mimeType};base64,${inline.data}` },
          });
        }
      }
    }

    if (
      convertedParts.length === 1 &&
      convertedParts[0].type === 'text' &&
      convertedParts[0].text !== undefined
    ) {
      messages.push({ role, content: convertedParts[0].text });
    } else if (convertedParts.length > 0) {
      messages.push({ role, content: convertedParts });
    }
  }

  if (messages.length === 0 && Array.isArray(body.messages)) {
    const fallback = parseOpenAIChatRequest({ ...body, model: cleanModel });
    return { ...fallback, stream };
  }

  if (messages.length === 0) {
    messages.push({ role: 'user', content: 'Hello' });
  }

  const genCfg =
    body.generationConfig && typeof body.generationConfig === 'object'
      ? (body.generationConfig as Record<string, unknown>)
      : {};

  return {
    model: cleanModel,
    messages,
    stream,
    temperature: parseOptionalNumber(genCfg.temperature),
    top_p: parseOptionalNumber(genCfg.topP),
    max_tokens: parseOptionalNumber(genCfg.maxOutputTokens),
    stop: parseStop(genCfg.stopSequences),
    system,
    rawBody: body,
  };
}

export function formatGeminiGenerateResponse(
  res: UnifiedChatResponse
): Record<string, unknown> {
  const parts: Array<Record<string, unknown>> = [];
  if (res.reasoning) {
    parts.push({ text: res.reasoning, thought: true });
  }
  parts.push({ text: res.content });

  return {
    responseId: res.id,
    modelVersion: res.model,
    candidates: [
      {
        content: {
          role: 'model',
          parts,
        },
        finishReason: res.finishReason === 'length' ? 'MAX_TOKENS' : 'STOP',
        index: 0,
      },
    ],
    usageMetadata: {
      promptTokenCount: res.usage.promptTokens,
      candidatesTokenCount: res.usage.completionTokens,
      totalTokenCount: res.usage.totalTokens,
    },
  };
}

export function createGeminiSSEStream(
  gen: AsyncGenerator<UnifiedStreamChunk, void, unknown>,
  model: string,
  onUsage?: UsageCallback
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let responseId = `gemini_${Date.now().toString(36)}`;
      let currentModel = model;
      let fullText = '';
      let finalUsage: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
      } | null = null;

      const sendChunk = (payload: Record<string, unknown>) => {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)
        );
      };

      try {
        for await (const chunk of gen) {
          if (chunk.id) responseId = chunk.id;
          if (chunk.model) currentModel = chunk.model;
          if (chunk.usage) finalUsage = chunk.usage;

          const parts: Array<Record<string, unknown>> = [];
          if (chunk.deltaReasoning) {
            parts.push({ text: chunk.deltaReasoning, thought: true });
          }
          if (chunk.deltaContent) {
            fullText += chunk.deltaContent;
            parts.push({ text: chunk.deltaContent });
          }

          if (parts.length > 0) {
            sendChunk({
              responseId,
              modelVersion: currentModel,
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts,
                  },
                  index: 0,
                },
              ],
            });
          }
        }

        if (!finalUsage) {
          const completionTokens = estimateTokens(fullText);
          finalUsage = {
            promptTokens: 16,
            completionTokens,
            totalTokens: 16 + completionTokens,
          };
        }

        sendChunk({
          responseId,
          modelVersion: currentModel,
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ text: '' }],
              },
              finishReason: 'STOP',
              index: 0,
            },
          ],
          usageMetadata: {
            promptTokenCount: finalUsage.promptTokens,
            candidatesTokenCount: finalUsage.completionTokens,
            totalTokenCount: finalUsage.totalTokens,
          },
        });

        onUsage?.(finalUsage);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sendChunk({
          error: {
            code: 500,
            message: msg,
            status: 'INTERNAL',
          },
        });
        if (finalUsage) onUsage?.(finalUsage);
      } finally {
        controller.close();
      }
    },
  });
}
