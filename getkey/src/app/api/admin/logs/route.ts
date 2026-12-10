import { NextResponse } from 'next/server';
import { getStore } from '@/lib/storage';
import { requireAdminAuth } from '@/app/api/_utils/relay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const unauthorized = requireAdminAuth(req);
  if (unauthorized) return unauthorized;

  const url = new URL(req.url);
  const rawLimit = Number(url.searchParams.get('limit') || '100');
  const limit = Number.isFinite(rawLimit)
    ? Math.min(500, Math.max(1, Math.round(rawLimit)))
    : 100;
  const provider = (url.searchParams.get('provider') || '').trim();
  const statusFilter = (url.searchParams.get('status') || '').trim().toLowerCase();
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();

  const store = getStore();
  const allLogs = await store.listLogs(500);

  const filtered = allLogs.filter((log) => {
    if (provider && provider !== 'all' && String(log.provider) !== provider) {
      return false;
    }

    if (statusFilter && statusFilter !== 'all') {
      if (
        statusFilter === 'success' ||
        statusFilter === 'ok' ||
        statusFilter === '2xx'
      ) {
        if (log.status < 200 || log.status >= 400) return false;
      } else if (
        statusFilter === 'error' ||
        statusFilter === 'failed' ||
        statusFilter === 'err'
      ) {
        if (log.status < 400) return false;
      } else if (/^\d+$/.test(statusFilter)) {
        if (String(log.status) !== statusFilter) return false;
      }
    }

    if (q) {
      const haystack = [
        log.requestedModel,
        log.upstreamModel,
        log.apiKeyName,
        log.accountName,
        String(log.provider),
        log.protocol,
        log.errorMessage || '',
        log.clientIp || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }

    return true;
  });

  return NextResponse.json({
    ok: true,
    logs: filtered.slice(0, limit),
    total: filtered.length,
  });
}

export async function DELETE(req: Request) {
  const unauthorized = requireAdminAuth(req);
  if (unauthorized) return unauthorized;

  const store = getStore();
  await store.clearLogs();

  return NextResponse.json({ ok: true });
}
