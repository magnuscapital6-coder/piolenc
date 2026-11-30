'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Percent, Truck } from 'lucide-react';
import AdminLayout from '@/components/AdminLayout';
import {
  DEFAULT_COMMERCE_SETTINGS,
  VAT_MODES,
  type CommerceSettingsData,
  type VatMode,
} from '@/lib/commerce-types';

type Status = { kind: 'ok' | 'error'; message: string } | null;

export default function CommerceSettingsPage() {
  const [settings, setSettings] = useState<CommerceSettingsData>(DEFAULT_COMMERCE_SETTINGS);
  const [tableReady, setTableReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/commerce', { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Chargement impossible');
        if (!active) return;
        setSettings(data.settings);
        setTableReady(data.tableReady !== false);
      } catch (error: any) {
        if (active) setStatus({ kind: 'error', message: error?.message || 'Chargement impossible' });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const preview = useMemo(() => {
    if (settings.vatMode === 'DISABLED') {
      return '100 € TTC → 100 € HT, aucune TVA affichée.';
    }
    const rate =
      settings.vatMode === 'GLOBAL' ? (settings.globalVatRate ?? 0) : 5.5;
    const ht = Number((100 / (1 + rate / 100)).toFixed(2));
    return `100 € TTC → ${String(ht).replace('.', ',')} € HT + ${String(Number((100 - ht).toFixed(2))).replace('.', ',')} € de TVA (${String(rate).replace('.', ',')} %).`;
  }, [settings.vatMode, settings.globalVatRate]);

  const save = async () => {
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch('/api/admin/commerce', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Enregistrement impossible');
      setSettings(data.settings);
      setStatus({ kind: 'ok', message: 'Réglages commerciaux enregistrés.' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error: any) {
      setStatus({ kind: 'error', message: error?.message || 'Enregistrement impossible' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminLayout>
      <div className="max-w-4xl mx-auto space-y-6 font-sans">
        <header>
          <h1 className="font-poppins text-2xl font-semibold text-primaryText">Réglages commerciaux</h1>
          <p className="text-xs text-secondaryText mt-1">
            Livraison et TVA appliquées à toute la plateforme, sans modifier les prix du catalogue.
          </p>
        </header>

        {status && (
          <div
            role="status"
            className={`flex items-start gap-2 p-4 rounded-lg border text-sm ${
              status.kind === 'ok'
                ? 'bg-statusSuccess/10 border-statusSuccess/30 text-statusSuccess'
                : 'bg-statusError/10 border-statusError/30 text-statusError'
            }`}
          >
            {status.kind === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span>{status.message}</span>
          </div>
        )}

        {!tableReady && (
          <div className="flex items-start gap-2 p-4 rounded-lg border border-statusWarning/30 bg-statusWarning/10 text-sm text-statusWarning">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Table absente : lancez <code>npx prisma migrate deploy</code> avant d&apos;enregistrer.</span>
          </div>
        )}

        {loading ? (
          <div className="p-8 text-center text-sm text-secondaryText">Chargement des réglages…</div>
        ) : (
          <>
            <section className="bg-white rounded-xl border border-subtleBorder p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Truck className="w-5 h-5 text-forest" />
                <h2 className="font-poppins font-semibold text-primaryText">Livraison</h2>
              </div>
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.freeShippingEnabled}
                  onChange={(event) => setSettings({ ...settings, freeShippingEnabled: event.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-forest"
                />
                <span>
                  <span className="font-semibold text-primaryText block">Offrir la livraison sur toute la plateforme</span>
                  <span className="text-[11px] text-secondaryText leading-relaxed block mt-0.5">
                    Tous les pays (France, Belgique, Allemagne, Suisse), aucun seuil, supplément accès difficile inclus.
                  </span>
                </span>
              </label>
              <p className="text-xs text-secondaryText">
                État actuel :{' '}
                <span className={`font-semibold ${settings.freeShippingEnabled ? 'text-statusSuccess' : 'text-secondaryText'}`}>
                  {settings.freeShippingEnabled ? 'Livraison offerte activée' : 'Tarifs habituels en vigueur'}
                </span>
              </p>
            </section>

            <section className="bg-white rounded-xl border border-subtleBorder p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Percent className="w-5 h-5 text-forest" />
                <h2 className="font-poppins font-semibold text-primaryText">TVA</h2>
              </div>
              <label className="block">
                <span className="block font-semibold text-primaryText mb-1.5">Mode de TVA</span>
                <select
                  value={settings.vatMode}
                  onChange={(event) =>
                    setSettings({
                      ...settings,
                      vatMode: event.target.value as VatMode,
                      globalVatRate: event.target.value === 'GLOBAL' ? (settings.globalVatRate ?? 20) : null,
                    })
                  }
                  className="input-field"
                >
                  <option value="PER_PRODUCT">Taux par produit (comportement actuel)</option>
                  <option value="GLOBAL">Taux global</option>
                  <option value="DISABLED">TVA désactivée (prix TTC)</option>
                </select>
              </label>

              {settings.vatMode === 'GLOBAL' && (
                <label className="block">
                  <span className="block font-semibold text-primaryText mb-1.5">Taux global (%)</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    required
                    value={settings.globalVatRate ?? ''}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        globalVatRate:
                          event.target.value === '' ? null : Number(event.target.value.replace(',', '.')),
                      })
                    }
                    className="input-field font-semibold"
                  />
                </label>
              )}

              <p className="p-3 rounded-lg bg-ivory text-xs text-secondaryText">Aperçu : {preview}</p>
            </section>

            <div className="sticky bottom-0 flex items-center justify-between gap-4 bg-white/95 backdrop-blur border border-subtleBorder rounded-xl p-4 shadow-subtle">
              <span className="text-[11px] text-secondaryText">
                Les commandes déjà passées ne sont pas modifiées.
              </span>
              <button
                type="button"
                onClick={save}
                disabled={saving || (settings.vatMode === 'GLOBAL' && (settings.globalVatRate === null || !Number.isFinite(settings.globalVatRate)))}
                className="px-5 py-2.5 rounded-lg bg-forest text-white text-sm font-semibold disabled:opacity-50 hover:bg-forest-dark transition-colors"
              >
                {saving ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            </div>
          </>
        )}
      </div>
    </AdminLayout>
  );
}
