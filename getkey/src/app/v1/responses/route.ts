import {
  createOpenAIResponsesSSEStream,
  formatOpenAIResponsesResponse,
  parseOpenAIResponsesRequest,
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
    return protocolErrorResponse('openai', parsed.error, 400);
  }

  const unifiedRequest = parseOpenAIResponsesRequest(parsed.body);
  const requestedModel =
    typeof parsed.body.model === 'string' && parsed.body.model.trim()
      ? parsed.body.model.trim()
      : unifiedRequest.model || 'gpt-4o';
  const stream = Boolean(parsed.body.stream ?? unifiedRequest.stream);

  return executeRelayChat({
    req,
    protocol: 'openai',
    requestedModel,
    unifiedRequest,
    stream,
    formatResponse: formatOpenAIResponsesResponse,
    createSSEStream: createOpenAIResponsesSSEStream,
  });
}
