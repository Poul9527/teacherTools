import {
  createGeminiSSEStream,
  formatGeminiGenerateResponse,
  parseGeminiGenerateRequest,
} from '@/lib/providers/translators';
import {
  corsJsonResponse,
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

function parseGeminiSlug(slug: string[]): {
  model: string;
  action: string;
} {
  const rawJoined = decodeURIComponent((slug || []).join('/')).replace(
    /^models\//,
    ''
  );
  const colonIdx = rawJoined.lastIndexOf(':');
  if (colonIdx === -1) {
    return {
      model: rawJoined.trim() || 'gemini-2.5-flash',
      action: 'generateContent',
    };
  }
  return {
    model: rawJoined.slice(0, colonIdx).trim() || 'gemini-2.5-flash',
    action: rawJoined.slice(colonIdx + 1).trim() || 'generateContent',
  };
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string[] }> }
) {
  const { slug } = await context.params;
  const { model } = parseGeminiSlug(slug);
  return corsJsonResponse({
    name: `models/${model}`,
    baseModelId: model,
    version: 'v1beta',
    displayName: model,
    supportedGenerationMethods: ['generateContent', 'streamGenerateContent'],
  });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ slug: string[] }> }
) {
  const { slug } = await context.params;
  const { model: requestedModel, action } = parseGeminiSlug(slug);

  const parsed = await parseJsonBody(req);
  if (!parsed.ok) {
    return protocolErrorResponse('gemini', parsed.error, 400);
  }

  const url = new URL(req.url);
  const stream =
    action === 'streamGenerateContent' ||
    url.searchParams.get('alt') === 'sse' ||
    Boolean(parsed.body.stream);

  const unifiedRequest = parseGeminiGenerateRequest(
    requestedModel,
    parsed.body,
    stream
  );

  return executeRelayChat({
    req,
    protocol: 'gemini',
    requestedModel,
    unifiedRequest,
    stream,
    formatResponse: formatGeminiGenerateResponse,
    createSSEStream: createGeminiSSEStream,
  });
}
