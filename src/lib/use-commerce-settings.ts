'use client';

import { useEffect, useState } from 'react';
import { DEFAULT_COMMERCE_SETTINGS, type CommerceSettingsData } from './commerce-types';

export function useCommerceSettings(): { settings: CommerceSettingsData; loading: boolean } {
  const [settings, setSettings] = useState<CommerceSettingsData>(DEFAULT_COMMERCE_SETTINGS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/commerce', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('commerce'))))
      .then((data: CommerceSettingsData) => {
        if (active) setSettings(data);
      })
      .catch(() => {
        if (active) setSettings(DEFAULT_COMMERCE_SETTINGS);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return { settings, loading };
}
