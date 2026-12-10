import { NextResponse } from 'next/server';
import type { ProviderId } from '@/types';
import { getStore } from '@/lib/storage';
import {
  getProviderAdapter,
  parseAnyCredentialInput,
} from '@/lib/providers';
import { parseJsonBody, requireAdminAuth } from '@/app/api/_utils/relay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const unauthorized = requireAdminAuth(req);
  if (unauthorized) return unauthorized;

  const parsed = await parseJsonBody(req);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: 400 }
    );
  }

  const body = parsed.body;
  const action = typeof body.action === 'string' ? body.action.trim() : '';
  const store = getStore();
  const customProviders = await store.listCustomProviders();

  try {
    if (action === 'build_url') {
      const provider = (
        typeof body.provider === 'string' && body.provider.trim()
          ? body.provider.trim()
          : 'gemini'
      ) as ProviderId;

      const adapter = getProviderAdapter(provider, customProviders);
      if (!adapter.buildOAuthUrl) {
        return NextResponse.json(
          {
            ok: false,
            error: `渠道 "${adapter.meta.name}" 暂不支持直接生成 OAuth 链接，请使用 cURL / Session 智能导入或手动配置凭证`,
          },
          { status: 400 }
        );
      }

      const result = await adapter.buildOAuthUrl({
        redirectUri:
          typeof body.redirectUri === 'string' && body.redirectUri.trim()
            ? body.redirectUri.trim()
            : undefined,
        state:
          typeof body.state === 'string' && body.state.trim()
            ? body.state.trim()
            : undefined,
      });

      return NextResponse.json({
        ok: true,
        ...result,
      });
    }

    if (action === 'exchange_callback') {
      const provider = (
        typeof body.provider === 'string' && body.provider.trim()
          ? body.provider.trim()
          : 'gemini'
      ) as ProviderId;

      const callbackUrlOrCode = String(
        body.callbackUrlOrCode ?? body.callbackUrl ?? body.code ?? ''
      ).trim();

      if (!callbackUrlOrCode) {
        return NextResponse.json(
          { ok: false, error: '请提供授权回调 URL 或授权码 (Code)' },
          { status: 400 }
        );
      }

      const adapter = getProviderAdapter(provider, customProviders);
      if (adapter.exchangeOAuthCallback) {
        const exchanged = await adapter.exchangeOAuthCallback({
          callbackUrlOrCode,
          codeVerifier:
            typeof body.codeVerifier === 'string' && body.codeVerifier.trim()
              ? body.codeVerifier.trim()
              : undefined,
          redirectUri:
            typeof body.redirectUri === 'string' && body.redirectUri.trim()
              ? body.redirectUri.trim()
              : undefined,
        });

        const { accountEmail, planTier, ...credentials } = exchanged;
        return NextResponse.json({
          ok: true,
          credentials,
          accountEmail,
          planTier,
        });
      }

      const fallback = parseAnyCredentialInput(callbackUrlOrCode, provider);
      return NextResponse.json({
        ok: true,
        credentials: fallback.credentials,
        detectedProvider: fallback.detectedProvider || provider,
        summary: fallback.summary,
      });
    }

    if (action === 'parse_credential') {
      const rawInput = String(body.rawInput ?? body.input ?? '').trim();
      if (!rawInput) {
        return NextResponse.json(
          {
            ok: false,
            error: '请粘贴需要解析的 cURL 命令、Cookie、JWT 或 JSON 凭证内容',
          },
          { status: 400 }
        );
      }

      const providerHint =
        typeof body.provider === 'string' && body.provider.trim()
          ? (body.provider.trim() as ProviderId)
          : undefined;

      const extracted = parseAnyCredentialInput(rawInput, providerHint);
      let credentials = { ...extracted.credentials };

      const targetProvider = providerHint || extracted.detectedProvider;
      if (targetProvider) {
        const adapter = getProviderAdapter(targetProvider, customProviders);
        if (adapter.parseImportedCredential) {
          const adapterCreds = adapter.parseImportedCredential(rawInput);
          credentials = {
            ...credentials,
            ...Object.fromEntries(
              Object.entries(adapterCreds).filter(([, v]) => v !== undefined && v !== '')
            ),
          };
        }
      }

      return NextResponse.json({
        ok: true,
        ...extracted,
        credentials,
        detectedProvider: extracted.detectedProvider || providerHint,
        summary: extracted.summary,
      });
    }

    return NextResponse.json(
      { ok: false, error: `不支持的 OAuth 操作类型: "${action}"` },
      { status: 400 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { ok: false, error: message },
      { status: 400 }
    );
  }
}
