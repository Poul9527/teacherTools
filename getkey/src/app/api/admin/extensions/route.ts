import { NextResponse } from 'next/server';
import type {
  BalanceStrategy,
  CustomProviderSpec,
  PluginConfig,
  StoreSnapshot,
  SystemSettings,
} from '@/types';
import { getStore } from '@/lib/storage';
import { generateId } from '@/lib/crypto';
import { parseJsonBody, requireAdminAuth } from '@/app/api/_utils/relay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const unauthorized = requireAdminAuth(req);
  if (unauthorized) return unauthorized;

  const store = getStore();
  const [plugins, customProviders, settings, storage] = await Promise.all([
    store.listPlugins(),
    store.listCustomProviders(),
    store.getSettings(),
    Promise.resolve(store.getStorageInfo()),
  ]);

  return NextResponse.json({
    ok: true,
    plugins,
    customProviders,
    settings,
    storage,
  });
}

function asRecord(val: unknown): Record<string, unknown> {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return {};
}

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
  const type = typeof body.type === 'string' ? body.type.trim() : '';
  const store = getStore();

  try {
    if (type === 'plugin') {
      const payload = asRecord(body.payload ?? body.plugin ?? body);
      const pluginId = String(payload.id || '').trim();
      if (!pluginId) {
        return NextResponse.json(
          { ok: false, error: '插件 ID 不能为空' },
          { status: 400 }
        );
      }

      const existingPlugins = await store.listPlugins();
      const existing = existingPlugins.find((p) => p.id === pluginId);

      const categoryRaw = String(
        payload.category ?? existing?.category ?? 'transform'
      );
      const category: PluginConfig['category'] = (
        ['routing', 'security', 'transform', 'observability'].includes(
          categoryRaw
        )
          ? categoryRaw
          : 'transform'
      ) as PluginConfig['category'];

      const updatedPlugin: PluginConfig = {
        id: pluginId,
        name:
          typeof payload.name === 'string' && payload.name.trim()
            ? payload.name.trim()
            : existing?.name || pluginId,
        description:
          typeof payload.description === 'string'
            ? payload.description
            : existing?.description || '',
        category,
        enabled:
          typeof payload.enabled === 'boolean'
            ? payload.enabled
            : existing?.enabled ?? false,
        config:
          payload.config && typeof payload.config === 'object' && !Array.isArray(payload.config)
            ? (payload.config as Record<string, unknown>)
            : existing?.config || {},
      };

      await store.savePlugin(updatedPlugin);
      const plugins = await store.listPlugins();

      return NextResponse.json({
        ok: true,
        plugin: updatedPlugin,
        plugins,
      });
    }

    if (type === 'custom_provider') {
      const payload = asRecord(
        body.payload ?? body.customProvider ?? body.provider ?? body
      );

      const name = String(payload.name || '').trim();
      const baseUrl = String(payload.baseUrl || '').trim();
      if (!name || !baseUrl) {
        return NextResponse.json(
          { ok: false, error: '自定义订阅渠道的名称与 Base URL 不能为空' },
          { status: 400 }
        );
      }

      const existingSpecs = await store.listCustomProviders();
      const providedId =
        typeof payload.id === 'string' && payload.id.trim()
          ? payload.id.trim()
          : '';
      const existing = providedId
        ? existingSpecs.find((s) => s.id === providedId)
        : undefined;

      const modelsRaw = payload.models;
      const models = Array.isArray(modelsRaw)
        ? modelsRaw.map((m) => String(m ?? '').trim()).filter(Boolean)
        : typeof modelsRaw === 'string'
          ? modelsRaw
              .split(/[\n,]+/)
              .map((m) => m.trim())
              .filter(Boolean)
          : [];

      const authTypeRaw = String(payload.authType || existing?.authType || 'bearer');
      const authType: CustomProviderSpec['authType'] = (
        ['bearer', 'cookie', 'header'].includes(authTypeRaw)
          ? authTypeRaw
          : 'bearer'
      ) as CustomProviderSpec['authType'];

      const tplRaw = String(
        payload.requestTemplate || existing?.requestTemplate || 'openai'
      );
      const requestTemplate: CustomProviderSpec['requestTemplate'] = (
        ['openai', 'anthropic', 'gemini'].includes(tplRaw) ? tplRaw : 'openai'
      ) as CustomProviderSpec['requestTemplate'];

      let defaultHeaders: Record<string, string> | undefined =
        existing?.defaultHeaders;
      if (payload.defaultHeaders && typeof payload.defaultHeaders === 'object' && !Array.isArray(payload.defaultHeaders)) {
        defaultHeaders = Object.fromEntries(
          Object.entries(payload.defaultHeaders as Record<string, unknown>)
            .map(([k, v]) => [k.trim(), String(v ?? '').trim()])
            .filter(([k, v]) => k.length > 0 && v.length > 0)
        );
      }

      const spec: CustomProviderSpec = {
        id: existing?.id || providedId || generateId('custom'),
        name,
        description:
          typeof payload.description === 'string'
            ? payload.description.trim()
            : existing?.description || `${name} 自定义订阅渠道`,
        baseUrl: baseUrl.replace(/\/+$/, ''),
        authType,
        authHeaderName:
          typeof payload.authHeaderName === 'string' &&
          payload.authHeaderName.trim()
            ? payload.authHeaderName.trim()
            : existing?.authHeaderName,
        chatPath:
          typeof payload.chatPath === 'string' && payload.chatPath.trim()
            ? payload.chatPath.trim()
            : existing?.chatPath || '/v1/chat/completions',
        models: models.length > 0 ? models : [`${name.toLowerCase().replace(/\s+/g, '-')}-default`],
        defaultHeaders,
        requestTemplate,
        enabled:
          typeof payload.enabled === 'boolean'
            ? payload.enabled
            : existing?.enabled ?? true,
        createdAt: existing?.createdAt || Date.now(),
      };

      await store.saveCustomProvider(spec);
      const customProviders = await store.listCustomProviders();

      return NextResponse.json({
        ok: true,
        customProvider: spec,
        customProviders,
      });
    }

    if (type === 'delete_custom_provider') {
      const payload = asRecord(body.payload ?? body);
      const id = String(payload.id || body.id || '').trim();
      if (!id) {
        return NextResponse.json(
          { ok: false, error: '请提供要删除的自定义渠道 ID' },
          { status: 400 }
        );
      }

      await store.deleteCustomProvider(id);
      const customProviders = await store.listCustomProviders();

      return NextResponse.json({
        ok: true,
        customProviders,
      });
    }

    if (type === 'settings') {
      const payload = asRecord(body.payload ?? body.settings ?? body);
      const current = await store.getSettings();

      const validStrategies: BalanceStrategy[] = [
        'weighted_rr',
        'least_used',
        'priority',
        'failover',
      ];
      const nextStrategy = validStrategies.includes(
        payload.balanceStrategy as BalanceStrategy
      )
        ? (payload.balanceStrategy as BalanceStrategy)
        : current.balanceStrategy;

      let nextGlobalMappings = current.globalModelMappings;
      if (
        payload.globalModelMappings &&
        typeof payload.globalModelMappings === 'object' &&
        !Array.isArray(payload.globalModelMappings)
      ) {
        nextGlobalMappings = {};
        for (const [k, v] of Object.entries(
          payload.globalModelMappings as Record<string, unknown>
        )) {
          const from = k.trim();
          const to = String(v ?? '').trim();
          if (from && to) {
            nextGlobalMappings[from] = to;
          }
        }
      }

      const nextSettings: SystemSettings = {
        siteName:
          typeof payload.siteName === 'string' && payload.siteName.trim()
            ? payload.siteName.trim()
            : current.siteName,
        siteSubtitle:
          typeof payload.siteSubtitle === 'string'
            ? payload.siteSubtitle.trim()
            : current.siteSubtitle,
        balanceStrategy: nextStrategy,
        autoRefreshTokens:
          typeof payload.autoRefreshTokens === 'boolean'
            ? payload.autoRefreshTokens
            : current.autoRefreshTokens,
        retryCount:
          payload.retryCount !== undefined &&
          Number.isFinite(Number(payload.retryCount))
            ? Math.max(0, Math.min(10, Math.round(Number(payload.retryCount))))
            : current.retryCount,
        cooldownSeconds:
          payload.cooldownSeconds !== undefined &&
          Number.isFinite(Number(payload.cooldownSeconds))
            ? Math.max(
                0,
                Math.min(86400, Math.round(Number(payload.cooldownSeconds)))
              )
            : current.cooldownSeconds,
        globalModelMappings: nextGlobalMappings,
        allowPublicModelsList:
          typeof payload.allowPublicModelsList === 'boolean'
            ? payload.allowPublicModelsList
            : current.allowPublicModelsList,
      };

      await store.saveSettings(nextSettings);

      return NextResponse.json({
        ok: true,
        settings: nextSettings,
      });
    }

    if (type === 'export_backup') {
      const snapshot = await store.exportSnapshot();
      return NextResponse.json({
        ok: true,
        snapshot,
      });
    }

    if (type === 'import_backup') {
      const rawSnapshot =
        body.snapshot ??
        (body.payload && typeof body.payload === 'object' && 'snapshot' in (body.payload as Record<string, unknown>)
          ? (body.payload as Record<string, unknown>).snapshot
          : body.payload);

      if (!rawSnapshot || typeof rawSnapshot !== 'object') {
        return NextResponse.json(
          { ok: false, error: '无效的备份快照 JSON 数据' },
          { status: 400 }
        );
      }

      await store.importSnapshot(rawSnapshot as StoreSnapshot);

      const [plugins, customProviders, settings] = await Promise.all([
        store.listPlugins(),
        store.listCustomProviders(),
        store.getSettings(),
      ]);

      return NextResponse.json({
        ok: true,
        plugins,
        customProviders,
        settings,
      });
    }

    return NextResponse.json(
      { ok: false, error: `不支持的扩展请求类型: "${type}"` },
      { status: 400 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500 }
    );
  }
}
