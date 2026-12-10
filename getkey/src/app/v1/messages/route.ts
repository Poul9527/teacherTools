import {
  createAnthropicSSEStream,
  formatAnthropicMessagesResponse,
  parseAnthropicMessagesRequest,
} from '@/lib/providers/translators';
import {
  corsOptionsResponse,
  executeRelayChat,
  parseJsonBody,
  protocolErrorResponse,
} from '@/app/api/_utils/relay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function OPTIONS() {
  return corsOptionsResponse();
}

export async function POST(req: Request) {
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) {
    return protocolErrorResponse('anthropic', parsed.error, 400);
  }

  const unifiedRequest = parseAnthropicMessagesRequest(parsed.body);
  const requestedModel =
    typeof parsed.body.model === 'string' && parsed.body.model.trim()
      ? parsed.body.model.trim()
      : unifiedRequest.model || 'claude-3-7-sonnet-20250219';
  const stream = Boolean(parsed.body.stream ?? unifiedRequest.stream);

  return executeRelayChat({
    req,
    protocol: 'anthropic',
    requestedModel,
    unifiedRequest,
    stream,
    formatResponse: formatAnthropicMessagesResponse,
    createSSEStream: createAnthropicSSEStream,
  });
}
