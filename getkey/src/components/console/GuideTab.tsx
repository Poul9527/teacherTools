'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { ApiKeyRecord } from '@/types';
import GuideContent from './GuideContent';
import type { ConsoleTabId, NavigateTabOptions } from './console-types';

export default function GuideTab({
  onNavigateTab,
}: {
  onNavigateTab: (tab: ConsoleTabId, opts?: NavigateTabOptions) => void;
}) {
  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [availableModels, setAvailableModels] = useState<
    Array<{ id: string; provider: string }>
  >([]);

  const loadLiveContext = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/keys', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      if (Array.isArray(json.keys)) {
        setKeys(json.keys);
      }
      if (Array.isArray(json.availableModels)) {
        setAvailableModels(
          json.availableModels.map((m: { id: string; provider: string }) => ({
            id: m.id,
            provider: String(m.provider),
          }))
        );
      }
    } catch {
      // Optional enrichment
    }
  }, []);

  useEffect(() => {
    loadLiveContext();
  }, [loadLiveContext]);

  return (
    <GuideContent
      apiKeys={keys}
      availableModels={availableModels}
      onJumpTab={(tab) => onNavigateTab(tab)}
    />
  );
}
