# Réglages commerciaux Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter dans l'admin un interrupteur « livraison offerte globale » et un réglage TVA (taux global ou désactivation), appliqués au checkout serveur et à tout l'affichage client sans réécrire les prix produits.

**Architecture:** Table singleton `CommerceSetting`, helpers séparés côté serveur (`commerce.ts`) et types client-safe (`commerce-types.ts`), résolveur de taux central dans `pricing.ts`, hook client `useCommerceSettings()` branché sur `GET /api/commerce`. Le checkout serveur reste source de vérité pour les montants.

**Tech Stack:** Next.js App Router, TypeScript strict, Prisma/PostgreSQL, Tailwind, Node 26 (import TS direct dans les scripts de test), Lucide React.

## Global Constraints

- Aucun prix TTC stocké en base n'est modifié ; `priceTTC`/`promoPrice` restent la source de vérité.
- Aucune commande existante n'est réécrite ; les champs `Order` existants conservent leur nom.
- `vatTotal` continue d'exclure la TVA de livraison.
- Valeurs par défaut neutres : `freeShippingEnabled = false`, `vatMode = 'PER_PRODUCT'`, `globalVatRate = null` → aucun changement avant enregistrement admin.
- Accès API admin : `SUPER_ADMIN` uniquement ; lecture publique : champs non sensibles uniquement.
- Conventions de migration : dossier `YYYYMMDDHHMMSS_snake_case`, `CREATE TABLE IF NOT EXISTS`, commentaire français, valeurs neutres.
- Toutes les commandes s'exécutent depuis `C:\Users\brice\Desktop\piolecen`.

## File Structure

| Fichier | Responsabilité |
|---|---|
| `prisma/schema.prisma` | Ajout du modèle `CommerceSetting` |
| `prisma/migrations/20261130120000_commerce_setting/migration.sql` | Création de la table |
| `src/lib/commerce-types.ts` | Types, constantes et valeurs par défaut, importables côté client |
| `src/lib/commerce.ts` | Lecture serveur fail-open de la ligne unique |
| `src/lib/pricing.ts` | Résolveurs de taux + options de livraison offerte |
| `src/lib/use-commerce-settings.ts` | Hook client lisant `/api/commerce` |
| `src/app/api/admin/commerce/route.ts` | GET/PUT admin |
| `src/app/api/commerce/route.ts` | GET public |
| `src/app/admin/commerce/page.tsx` | Interface de réglage |
| `src/components/AdminLayout.tsx` | Entrée de menu |
| `src/app/api/checkout/route.ts` | Calcul serveur des montants |
| `src/app/panier/page.tsx`, `src/components/CartDrawer.tsx` | Affichage panier |
| `src/app/commande/page.tsx` | Aperçu commande |
| `src/components/ShippingEstimator.tsx` | Estimateur public |
| `src/app/produit/[slug]/ProductClientDetails.tsx` | Détail TVA fiche produit |
| `src/app/boutique/page.tsx`, `src/app/promotions/page.tsx` | Textes « 650 € » |
| `src/app/admin/produits/page.tsx`, `src/app/api/admin/products/route.ts`, `src/app/api/admin/products-import/route.ts` | Cohérence HT/TTC admin |
| `scripts/test-commerce-settings.mjs`, `package.json` | Tests du résolveur |

---

### Task 1: Modèle Prisma et migration

**Files:**
- Modify: `prisma/schema.prisma` (ajouter après le modèle `SeoSetting`, ligne 541)
- Create: `prisma/migrations/20261130120000_commerce_setting/migration.sql`

**Interfaces:**
- Produces: table `CommerceSetting` avec colonnes `freeShippingEnabled`, `vatMode`, `globalVatRate`, `updatedAt`, `createdAt`.

- [ ] **Step 1: Ajouter le modèle**

Ajouter à la fin de `prisma/schema.prisma` :

```prisma
// Réglages commerciaux pilotés depuis /admin/commerce. Table à une seule ligne
// (id "default-commerce"), séparée de SiteSetting dont l'enregistrement réécrit
// toute la ligne. Valeurs neutres : appliquer la migration ne change rien au site.
model CommerceSetting {
  id                  String   @id @default("default-commerce")
  freeShippingEnabled Boolean  @default(false)
  vatMode             String   @default("PER_PRODUCT") // PER_PRODUCT | GLOBAL | DISABLED
  globalVatRate       Float?

  updatedAt DateTime @updatedAt
  createdAt DateTime @default(now())
}
```

- [ ] **Step 2: Écrire la migration**

Créer `prisma/migrations/20261130120000_commerce_setting/migration.sql` :

```sql
-- Réglages commerciaux pilotés depuis /admin/commerce (livraison offerte et TVA).
-- Table distincte de SiteSetting : la personnalisation réécrit toute sa ligne.
-- Valeurs par défaut neutres : appliquer cette migration ne change rien au site.
CREATE TABLE IF NOT EXISTS "CommerceSetting" (
    "id" TEXT NOT NULL DEFAULT 'default-commerce',
    "freeShippingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "vatMode" TEXT NOT NULL DEFAULT 'PER_PRODUCT',
    "globalVatRate" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommerceSetting_pkey" PRIMARY KEY ("id")
);
```

- [ ] **Step 3: Valider le schéma et générer le client**

Run: `npm run db:migrate:validate && npx prisma generate`
Expected: `The schema at prisma/schema.prisma is valid 🚀` puis `Generated Prisma Client`.

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20261130120000_commerce_setting/migration.sql
git commit -m "feat(db): table des reglages commerciaux"
```

---

### Task 2: Types partagés, résolveur de TVA et livraison offerte (TDD)

**Files:**
- Create: `src/lib/commerce-types.ts`
- Create: `scripts/test-commerce-settings.mjs`
- Modify: `src/lib/pricing.ts:45-121`
- Modify: `package.json:5-22`

**Interfaces:**
- Consumes: `CommerceSetting` (Task 1).
- Produces: `CommerceSettingsData`, `VatMode`, `VAT_MODES`, `DEFAULT_COMMERCE_SETTINGS`, `COMMERCE_SETTINGS_ID` (types) ; `resolveItemVatRate(productVatRate, commerce): number`, `resolveShippingVatRate(countryCode, commerce): number`, `ShippingOptions` (pricing).

- [ ] **Step 1: Écrire le test qui échoue**

Créer `scripts/test-commerce-settings.mjs` :

```js
import assert from 'node:assert/strict';
import {
  calculateShippingFee,
  resolveItemVatRate,
  resolveShippingVatRate,
} from '../src/lib/pricing.ts';

const input = { countryCode: 'FR', postalCode: '75001', itemsCount: 1, totalWeightKg: 900 };
const perProduct = { freeShippingEnabled: false, vatMode: 'PER_PRODUCT', globalVatRate: null };
const global20 = { freeShippingEnabled: false, vatMode: 'GLOBAL', globalVatRate: 20 };
const disabled = { freeShippingEnabled: true, vatMode: 'DISABLED', globalVatRate: null };

assert.equal(calculateShippingFee(input, 100).shippingFeeTTC, 49);
assert.equal(calculateShippingFee(input, 700).shippingFeeTTC, 0);
assert.equal(calculateShippingFee({ ...input, difficultAccess: true }, 100).shippingFeeTTC, 84);
assert.equal(calculateShippingFee({ ...input, countryCode: 'CH', difficultAccess: true }, 100, 650, { freeShippingEnabled: true }).shippingFeeTTC, 0);
assert.equal(calculateShippingFee({ ...input, difficultAccess: true }, 700).shippingFeeTTC, 35);
assert.equal(resolveItemVatRate(5.5, perProduct), 5.5);
assert.equal(resolveItemVatRate(5.5, global20), 20);
assert.equal(resolveItemVatRate(5.5, disabled), 0);
assert.equal(resolveShippingVatRate('FR', perProduct), 20);
assert.equal(resolveShippingVatRate('FR', global20), 20);
assert.equal(resolveShippingVatRate('FR', disabled), 0);
assert.equal(
  calculateShippingFee(input, 100, 650, { vatRateOverride: 20 }).shippingFeeHT,
  40.83
);
assert.equal(
  calculateShippingFee(input, 100, 650, { vatDisabled: true }).shippingFeeHT,
  49
);
console.log(' Commerce settings: 12 assertions OK');
```

Ajouter dans `package.json`, après `"test:scenarios"` :

```json
"test:commerce": "node scripts/test-commerce-settings.mjs",
```

- [ ] **Step 2: Vérifier que le test échoue**

Run: `npm run test:commerce`
Expected: `ERR_MODULE_NOT_FOUND` ou `does not provide an export named 'resolveItemVatRate'`.

- [ ] **Step 3: Écrire les types partagés**

Créer `src/lib/commerce-types.ts` :

```ts
/**
 * Types et valeurs par défaut des réglages commerciaux.
 * Ce fichier n'importe pas Prisma : il peut être utilisé dans un composant client.
 */
export type VatMode = 'PER_PRODUCT' | 'GLOBAL' | 'DISABLED';

export const VAT_MODES: readonly VatMode[] = ['PER_PRODUCT', 'GLOBAL', 'DISABLED'] as const;

export interface CommerceSettingsData {
  freeShippingEnabled: boolean;
  vatMode: VatMode;
  globalVatRate: number | null;
}

export const DEFAULT_COMMERCE_SETTINGS: CommerceSettingsData = {
  freeShippingEnabled: false,
  vatMode: 'PER_PRODUCT',
  globalVatRate: null,
};

export const COMMERCE_SETTINGS_ID = 'default-commerce';
```

- [ ] **Step 4: Ajouter les résolveurs et les options à `pricing.ts`**

Ajouter en haut de `src/lib/pricing.ts` (après le commentaire d'en-tête) :

```ts
import type { CommerceSettingsData } from './commerce-types';
```

Ajouter après `DeliveryCalculationInput` :

```ts
export interface ShippingOptions {
  freeShippingEnabled?: boolean;
  vatRateOverride?: number | null;
  vatDisabled?: boolean;
}

/** Taux appliqué aux articles : global si défini, sinon taux du produit. */
export function resolveItemVatRate(productVatRate: number, commerce: CommerceSettingsData): number {
  if (commerce.vatMode === 'DISABLED') return 0;
  if (commerce.vatMode === 'GLOBAL') return commerce.globalVatRate ?? 0;
  return typeof productVatRate === 'number' ? productVatRate : 5.5;
}

/** Taux appliqué à la livraison : global si défini, sinon taux standard du pays. */
export function resolveShippingVatRate(countryCode: string, commerce: CommerceSettingsData): number {
  if (commerce.vatMode === 'DISABLED') return 0;
  if (commerce.vatMode === 'GLOBAL') return commerce.globalVatRate ?? 0;
  const rule = COUNTRY_TAX_RULES[(countryCode || '').toUpperCase()] || COUNTRY_TAX_RULES.FR;
  return rule.standardVatRate;
}
```

Remplacer la signature et le corps de `calculateShippingFee` (lignes 58-121) par :

```ts
export function calculateShippingFee(
  input: DeliveryCalculationInput,
  subtotalTTC: number,
  freeShippingThreshold = 650,
  options: ShippingOptions = {}
): {
  shippingFeeHT: number;
  shippingFeeTTC: number;
  vatRate: number;
  estimatedLeadDays: number;
  carrierName: string;
  isEligibleForFreeShipping: boolean;
} {
  const country = input.countryCode.toUpperCase();
  const taxRule = COUNTRY_TAX_RULES[country] || COUNTRY_TAX_RULES.FR;

  let baseRateEUR = 49.0;
  let perPalletRateEUR = 18.0;
  let estimatedDays = 4;
  let carrierName = 'Geodis Calberson';

  if (country === 'DE') {
    baseRateEUR = 59.0;
    perPalletRateEUR = 22.0;
    estimatedDays = 5;
    carrierName = 'Dachser European Logistics';
  } else if (country === 'BE') {
    baseRateEUR = 52.0;
    perPalletRateEUR = 19.0;
    estimatedDays = 4;
    carrierName = 'Geodis Eurofirst';
  } else if (country === 'CH') {
    baseRateEUR = 89.0;
    perPalletRateEUR = 28.0;
    estimatedDays = 6;
    carrierName = 'Schenker Suisse Transports';
  }

  const freeForAll = options.freeShippingEnabled === true;
  // Le supplément accès difficile est offert lui aussi quand l'admin a activé
  // la livraison gratuite sur toute la plateforme.
  const difficultAccessSupplementEUR = input.difficultAccess && !freeForAll ? 35.0 : 0.0;
  const isFreeEligible =
    freeForAll || ((country === 'FR' || country === 'BE') && subtotalTTC >= freeShippingThreshold);

  let feeEUR = 0;
  if (freeForAll) {
    feeEUR = 0;
  } else if (!isFreeEligible) {
    const additionalUnits = Math.max(0, input.itemsCount - 1);
    feeEUR = baseRateEUR + additionalUnits * perPalletRateEUR + difficultAccessSupplementEUR;
  } else if (difficultAccessSupplementEUR > 0) {
    feeEUR = difficultAccessSupplementEUR;
  }

  const feeLocalCurrency = Number((feeEUR * taxRule.exchangeRateFromEUR).toFixed(2));
  const vatRate = options.vatDisabled
    ? 0
    : options.vatRateOverride ?? taxRule.standardVatRate;
  const shippingFeeHT = Number((feeLocalCurrency / (1 + vatRate / 100)).toFixed(2));
  const shippingFeeTTC = feeLocalCurrency;

  return {
    shippingFeeHT,
    shippingFeeTTC,
    vatRate,
    estimatedLeadDays: estimatedDays,
    carrierName,
    isEligibleForFreeShipping: isFreeEligible,
  };
}
```

- [ ] **Step 5: Vérifier que le test passe**

Run: `npm run test:commerce`
Expected: `Commerce settings: 12 assertions OK` (un avertissement Node `MODULE_TYPELESS_PACKAGE_JSON` est normal et sans effet).

- [ ] **Step 6: Commit**

```bash
git add src/lib/commerce-types.ts src/lib/pricing.ts scripts/test-commerce-settings.mjs package.json
git commit -m "feat(pricing): resolveurs TVA et livraison offerte globale"
```

---

### Task 3: Lecture serveur et API des réglages

**Files:**
- Create: `src/lib/commerce.ts`
- Create: `src/app/api/admin/commerce/route.ts`
- Create: `src/app/api/commerce/route.ts`

**Interfaces:**
- Consumes: `CommerceSettingsData`, `COMMERCE_SETTINGS_ID`, `VAT_MODES`, `DEFAULT_COMMERCE_SETTINGS` (Task 2), `getAdminUser()` (`src/lib/auth.ts`).
- Produces: `getCommerceSettings(): Promise<CommerceSettingsData>` ; `GET/PUT /api/admin/commerce` ; `GET /api/commerce`.

- [ ] **Step 1: Écrire le test d'intégration des API**

Créer `scripts/test-commerce-api.mjs` :

```js
import assert from 'node:assert/strict';

const base = process.env.TEST_BASE_URL || 'http://localhost:3000';
const publicRes = await fetch(`${base}/api/commerce`);
assert.equal(publicRes.status, 200);
const publicData = await publicRes.json();
assert.equal(typeof publicData.freeShippingEnabled, 'boolean');
assert.ok(['PER_PRODUCT', 'GLOBAL', 'DISABLED'].includes(publicData.vatMode));

const denied = await fetch(`${base}/api/admin/commerce`, { method: 'GET' });
assert.equal(denied.status, 403);
console.log(' Commerce API: 3 assertions OK');
```

- [ ] **Step 2: Vérifier que le test échoue (serveur non démarré ou route absente)**

Run: `npm run dev` dans un terminal, puis `node scripts/test-commerce-api.mjs` dans un autre.
Expected: échec avec `404` sur `/api/commerce`.

- [ ] **Step 3: Écrire le helper serveur**

Créer `src/lib/commerce.ts` :

```ts
import { prisma } from './prisma';
import {
  COMMERCE_SETTINGS_ID,
  DEFAULT_COMMERCE_SETTINGS,
  VAT_MODES,
  type CommerceSettingsData,
  type VatMode,
} from './commerce-types';

/**
 * Lecture des réglages commerciaux. Ne lève jamais : si la migration n'est pas
 * appliquée ou si la base est injoignable, le site garde les valeurs neutres.
 */
export async function getCommerceSettings(): Promise<CommerceSettingsData> {
  try {
    const row = await prisma.commerceSetting.findUnique({ where: { id: COMMERCE_SETTINGS_ID } });
    if (!row) return DEFAULT_COMMERCE_SETTINGS;
    return {
      freeShippingEnabled: row.freeShippingEnabled,
      vatMode: VAT_MODES.includes(row.vatMode as VatMode) ? (row.vatMode as VatMode) : 'PER_PRODUCT',
      globalVatRate: row.globalVatRate,
    };
  } catch {
    return DEFAULT_COMMERCE_SETTINGS;
  }
}
```

- [ ] **Step 4: Écrire l'API admin**

Créer `src/app/api/admin/commerce/route.ts` :

```ts
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAdminUser } from '@/lib/auth';
import { getCommerceSettings } from '@/lib/commerce';
import {
  COMMERCE_SETTINGS_ID,
  VAT_MODES,
  type CommerceSettingsData,
  type VatMode,
} from '@/lib/commerce-types';

export const dynamic = 'force-dynamic';

const COMMERCE_ROLES = ['SUPER_ADMIN'];

async function requireSuperAdmin() {
  const user = await getAdminUser();
  return user && COMMERCE_ROLES.includes(user.role) ? user : null;
}

function normalize(body: any): CommerceSettingsData | { error: string } {
  if (!body || !VAT_MODES.includes(body.vatMode as VatMode)) {
    return { error: 'Mode de TVA invalide' };
  }
  const vatMode = body.vatMode as VatMode;
  let globalVatRate: number | null = null;
  if (vatMode === 'GLOBAL') {
    const raw = typeof body.globalVatRate === 'string' ? body.globalVatRate.replace(',', '.') : body.globalVatRate;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      return { error: 'Le taux de TVA global doit être compris entre 0 et 100' };
    }
    globalVatRate = Math.round(parsed * 100) / 100;
  }
  return {
    freeShippingEnabled: body.freeShippingEnabled === true,
    vatMode,
    globalVatRate,
  };
}

export async function GET() {
  const user = await requireSuperAdmin();
  if (!user) return NextResponse.json({ error: 'Accès non autorisé' }, { status: 403 });

  let tableReady = true;
  try {
    await prisma.commerceSetting.findFirst({ select: { id: true } });
  } catch {
    tableReady = false;
  }

  return NextResponse.json({ settings: await getCommerceSettings(), tableReady });
}

export async function PUT(request: Request) {
  const user = await requireSuperAdmin();
  if (!user) return NextResponse.json({ error: 'Accès non autorisé' }, { status: 403 });

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Requête invalide' }, { status: 400 });
  }

  const data = normalize(body);
  if ('error' in data) return NextResponse.json({ error: data.error }, { status: 400 });

  try {
    await prisma.commerceSetting.upsert({
      where: { id: COMMERCE_SETTINGS_ID },
      update: data,
      create: { id: COMMERCE_SETTINGS_ID, ...data },
    });
  } catch (error: any) {
    console.error('[commerce] enregistrement impossible:', error?.message || error);
    return NextResponse.json(
      { error: 'Enregistrement impossible. Appliquez la migration « commerce_setting » (npx prisma migrate deploy).' },
      { status: 500 }
    );
  }

  await prisma.auditLog
    .create({
      data: {
        userId: user.id,
        action: 'COMMERCE_SETTINGS_UPDATED',
        resourceType: 'CommerceSetting',
        resourceId: COMMERCE_SETTINGS_ID,
        details: JSON.stringify(data),
      },
    })
    .catch(() => undefined);

  return NextResponse.json({ success: true, settings: await getCommerceSettings() });
}
```

- [ ] **Step 5: Écrire l'API publique**

Créer `src/app/api/commerce/route.ts` :

```ts
import { NextResponse } from 'next/server';
import { getCommerceSettings } from '@/lib/commerce';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(await getCommerceSettings());
}
```

- [ ] **Step 6: Appliquer la migration en local et vérifier les API**

Run: `npx prisma migrate deploy && npm run dev` (laisser le serveur tourner), puis dans un autre terminal : `node scripts/test-commerce-api.mjs`
Expected: `Commerce API: 3 assertions OK`.

- [ ] **Step 7: Commit**

```bash
git add src/lib/commerce.ts src/app/api/admin/commerce/route.ts src/app/api/commerce/route.ts scripts/test-commerce-api.mjs
git commit -m "feat(api): endpoints des reglages commerciaux"
```

---

### Task 4: Interface admin et entrée de menu

**Files:**
- Create: `src/app/admin/commerce/page.tsx`
- Modify: `src/components/AdminLayout.tsx:6-28,40-54`

**Interfaces:**
- Consumes: `GET/PUT /api/admin/commerce` (Task 3), `VAT_MODES`, `CommerceSettingsData` (Task 2).
- Produces: page `/admin/commerce`.

- [ ] **Step 1: Ajouter l'icône et l'entrée de menu**

Dans `src/components/AdminLayout.tsx`, ajouter `BadgePercent` à la liste d'imports de `lucide-react` (après `CreditCard`), puis insérer après la ligne `SEO & Google` dans `navigation` :

```ts
  { name: 'Réglages commerciaux', href: '/admin/commerce', icon: BadgePercent },
```

- [ ] **Step 2: Écrire la page admin**

Créer `src/app/admin/commerce/page.tsx` :

```tsx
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
```

- [ ] **Step 3: Vérifier la compilation et l'accès**

Run: `npm run typecheck` puis ouvrir `http://localhost:3000/admin/commerce` avec un compte SUPER_ADMIN.
Expected: aucune erreur TypeScript ; page chargée sans bandeau de migration, bouton actif.

- [ ] **Step 4: Tester le refus pour les autres rôles**

Avec un compte `CONTENT_MANAGER`, `GET /api/admin/commerce` doit répondre 403 et la page doit afficher le message d'erreur.

- [ ] **Step 5: Commit**

```bash
git add src/app/admin/commerce/page.tsx src/components/AdminLayout.tsx
git commit -m "feat(admin): page reglages commerciaux"
```

---

### Task 5: Checkout serveur

**Files:**
- Modify: `src/app/api/checkout/route.ts:3-8,16-20,131-142,175-189`

**Interfaces:**
- Consumes: `getCommerceSettings()` (Task 3), `resolveItemVatRate`, `resolveShippingVatRate` (Task 2).
- Produces: commandes dont `subtotalHT`, `vatTotal` et `shippingFee` reflètent le mode actif.

- [ ] **Step 1: Brancher les réglages**

Remplacer les imports des lignes 4-5 :

```ts
import { getSiteSettings } from '@/lib/settings';
import { getCommerceSettings } from '@/lib/commerce';
import { calculateShippingFee, resolveItemVatRate, resolveShippingVatRate } from '@/lib/pricing';
```

Remplacer les lignes 18-20 :

```ts
    const user = await getCurrentUser();
    const siteSettings = await getSiteSettings();
    const commerce = await getCommerceSettings();
    const body = await request.json();
```

- [ ] **Step 2: Appliquer le taux effectif aux articles**

Remplacer les lignes 131-134 :

```ts
      const effectivePriceTTC =
        dbProduct.promoPrice && dbProduct.promoPrice > 0 ? dbProduct.promoPrice : dbProduct.priceTTC;
      const effectiveVatRate = resolveItemVatRate(dbProduct.vatRate, commerce);
      const vatMultiplier = 1 + effectiveVatRate / 100;
      const effectivePriceHT = Number((effectivePriceTTC / vatMultiplier).toFixed(2));
```

- [ ] **Step 3: Appliquer les options au calcul de livraison**

Remplacer l'appel des lignes 176-189 par :

```ts
    const shippingResult = calculateShippingFee(
      {
        countryCode: shippingAddress.country,
        postalCode: shippingAddress.postalCode,
        itemsCount: totalItemsCount,
        totalWeightKg,
        // Le supplément « accès difficile » ne s'applique que si le client a
        // déclaré explicitement une contrainte (pente ou camion non accessible).
        difficultAccess: accessibility?.steepSlope === true || accessibility?.heavyTruckAccessible === false,
      },
      calculatedSubtotalTTC,
      siteSettings.freeShippingThreshold,
      {
        freeShippingEnabled: commerce.freeShippingEnabled,
        vatDisabled: commerce.vatMode === 'DISABLED',
        vatRateOverride:
          commerce.vatMode === 'GLOBAL' ? resolveShippingVatRate(shippingAddress.country, commerce) : undefined,
      }
    );
```

- [ ] **Step 4: Vérifier**

Run: `npm run typecheck && npm run test:commerce`
Expected: aucune erreur ; 12 assertions OK.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/checkout/route.ts
git commit -m "feat(checkout): appliquer les reglages commerciaux serveur"
```

---

### Task 6: Affichage client des réglages

**Files:**
- Create: `src/lib/use-commerce-settings.ts`
- Modify: `src/app/panier/page.tsx:71-72,264-280,289-301`
- Modify: `src/components/CartDrawer.tsx:23-25,55-71`
- Modify: `src/app/commande/page.tsx:7,24-26,84-100,457-460`
- Modify: `src/components/ShippingEstimator.tsx:5,7-11,16-25,147-163`
- Modify: `src/app/produit/[slug]/ProductClientDetails.tsx:52,168-184`
- Modify: `src/app/boutique/page.tsx:123-127`
- Modify: `src/app/promotions/page.tsx:42-44`

**Interfaces:**
- Consumes: `GET /api/commerce` (Task 3), `resolveItemVatRate` (Task 2).
- Produces: `useCommerceSettings(): { settings: CommerceSettingsData; loading: boolean }`.

- [ ] **Step 1: Écrire le hook client**

Créer `src/lib/use-commerce-settings.ts` :

```ts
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
```

- [ ] **Step 2: Panier — données dérivées**

Dans `src/app/panier/page.tsx`, importer le hook :

```tsx
import { useCommerceSettings } from '@/lib/use-commerce-settings';
```

Ajouter juste après le début du composant (avant `const blockedItems`) :

```tsx
  const { settings: commerce } = useCommerceSettings();
  const displaySubtotalHT =
    commerce.vatMode === 'DISABLED'
      ? subtotalTTC
      : commerce.vatMode === 'GLOBAL'
        ? Number((subtotalTTC / (1 + (commerce.globalVatRate ?? 0) / 100)).toFixed(2))
        : subtotalHT;
  const displayVatRate =
    commerce.vatMode === 'GLOBAL'
      ? (commerce.globalVatRate ?? 0)
      : Number((((subtotalTTC - subtotalHT) / Math.max(subtotalHT, 0.01)) * 100).toFixed(2));
```

Remplacer les lignes 71-72 par :

```tsx
  const freeShippingThreshold = 650;
  const remainingForFree = commerce.freeShippingEnabled ? 0 : Math.max(0, freeShippingThreshold - subtotalTTC);
```

Remplacer le bloc de la barre « livraison offerte » (lignes 264-280) par :

```tsx
              <div className="mt-4 p-4 bg-forest-50 border border-forest-100 rounded-lg">
                <div className="flex items-center space-x-2 text-xs font-medium text-forest-dark mb-2">
                  <Truck className="w-4 h-4 text-forest shrink-0" />
                  <span>
                    {commerce.freeShippingEnabled
                      ? 'Livraison offerte sur toute la plateforme.'
                      : remainingForFree > 0
                        ? `Ajoutez ${formatPrice(remainingForFree)} pour bénéficier de la livraison offerte !`
                        : 'Votre commande bénéficie de la livraison offerte !'}
                  </span>
                </div>
                {!commerce.freeShippingEnabled && (
                  <div className="w-full bg-forest-200/60 rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-forest h-1.5 rounded-full transition-all duration-300"
                      style={{ width: `${Math.min(100, (subtotalTTC / freeShippingThreshold) * 100)}%` }}
                    />
                  </div>
                )}
              </div>
```

Remplacer les trois lignes du récapitulatif (290-301) par :

```tsx
                <div className="flex justify-between items-center">
                  <span>Sous-total articles HT</span>
                  <span className="font-medium text-primaryText">{formatPrice(displaySubtotalHT)}</span>
                </div>
                {commerce.vatMode !== 'DISABLED' && (
                  <div className="flex justify-between items-center">
                    <span>TVA ({String(displayVatRate).replace('.', ',')}%)</span>
                    <span className="font-medium text-primaryText">{formatPrice(subtotalTTC - displaySubtotalHT)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center">
                  <span>Sous-total articles TTC</span>
                  <span className="font-medium text-primaryText">{formatPrice(subtotalTTC)}</span>
                </div>
```

- [ ] **Step 3: Tiroir panier**

Dans `src/components/CartDrawer.tsx`, importer le hook et remplacer les lignes 23-25 :

```tsx
  const { settings: commerce } = useCommerceSettings();
  const freeShippingThreshold = 650;
  const remainingForFreeShipping = commerce.freeShippingEnabled ? 0 : Math.max(0, freeShippingThreshold - subtotalTTC);
  const progressPercent = commerce.freeShippingEnabled
    ? 100
    : Math.min(100, Math.round((subtotalTTC / freeShippingThreshold) * 100));
```

Remplacer le contenu du bloc `Delivery Threshold Notice` (lignes 56-71) par :

```tsx
          <div className="bg-forest-50 p-4 border-b border-forest-100">
            <div className="flex items-center space-x-2 text-xs font-medium text-forest-dark mb-2">
              <Truck className="w-4 h-4 text-forest shrink-0" />
              <span>
                {commerce.freeShippingEnabled
                  ? 'Livraison offerte sur toute la plateforme.'
                  : remainingForFreeShipping > 0
                    ? `Plus que ${formatPrice(remainingForFreeShipping)} pour la livraison offerte (France/Belgique)`
                    : 'Livraison offerte appliquée à votre commande'}
              </span>
            </div>
            {!commerce.freeShippingEnabled && (
              <div className="w-full bg-forest-200/60 rounded-full h-1.5 overflow-hidden">
                <div
                  className="bg-forest h-1.5 rounded-full transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            )}
          </div>
```

- [ ] **Step 4: Page commande**

Dans `src/app/commande/page.tsx`, ajouter l'import du hook et, dans le composant après `const { items, ... } = useCart();` :

```tsx
  const { settings: commerce } = useCommerceSettings();
```

Remplacer l'appel `calculateShippingFee` (lignes 84-93) par :

```tsx
  const shippingPreview = calculateShippingFee(
    {
      countryCode: country,
      postalCode,
      itemsCount: totalItemsCount,
      totalWeightKg: totalItemsCount * 900,
      difficultAccess: accessibility.steepSlope || !accessibility.heavyTruckAccessible,
    },
    subtotalTTC,
    650,
    {
      freeShippingEnabled: commerce.freeShippingEnabled,
      vatDisabled: commerce.vatMode === 'DISABLED',
      vatRateOverride: commerce.vatMode === 'GLOBAL' ? (commerce.globalVatRate ?? 0) : undefined,
    }
  );
```

Remplacer le calcul de `itemsVatRate` (ligne 100) par :

```tsx
  const displaySubtotalHT =
    commerce.vatMode === 'DISABLED'
      ? subtotalTTC
      : commerce.vatMode === 'GLOBAL'
        ? Number((subtotalTTC / (1 + (commerce.globalVatRate ?? 0) / 100)).toFixed(2))
        : subtotalHT;
  const itemsVatRate =
    commerce.vatMode === 'GLOBAL'
      ? (commerce.globalVatRate ?? 0)
      : Number((((subtotalTTC - subtotalHT) / Math.max(subtotalHT, 0.01)) * 100).toFixed(2));
```

Remplacer la ligne TVA du récapitulatif (457-460) par :

```tsx
              {commerce.vatMode !== 'DISABLED' && (
                <div className="flex justify-between items-center">
                  <span>TVA ({String(itemsVatRate).replace('.', ',')}%)</span>
                  <span className="font-medium text-primaryText">
                    {formatPrice(subtotalTTC - displaySubtotalHT, country === 'CH' ? 'CHF' : 'EUR')}
                  </span>
                </div>
              )}
```

- [ ] **Step 5: Estimateur de livraison**

Dans `src/components/ShippingEstimator.tsx`, importer le hook et ajouter dans le composant :

```tsx
  const { settings: commerce } = useCommerceSettings();
```

Remplacer l'appel (lignes 16-25) par :

```tsx
  const result = calculateShippingFee(
    {
      countryCode: country,
      postalCode,
      itemsCount: palletsCount,
      totalWeightKg: estimatedWeight,
      difficultAccess,
    },
    sampleSubtotalTTC,
    650,
    {
      freeShippingEnabled: commerce.freeShippingEnabled,
      vatDisabled: commerce.vatMode === 'DISABLED',
      vatRateOverride: commerce.vatMode === 'GLOBAL' ? (commerce.globalVatRate ?? 0) : undefined,
    }
  );
```

Remplacer le bloc d'affichage (147-163) par :

```tsx
              {result.isEligibleForFreeShipping && (commerce.freeShippingEnabled || !difficultAccess) ? (
                <div>
                  <span className="font-poppins font-semibold text-xl text-statusSuccess">LIVRAISON OFFERTE</span>
                  <p className="text-[11px] text-secondaryText mt-1">
                    {commerce.freeShippingEnabled
                      ? 'Offre applicable à toutes les commandes, tous pays confondus.'
                      : 'Offre applicable dès 650 € d’achat en France et Belgique.'}
                  </p>
                </div>
              ) : (
                <div>
                  <span className="font-poppins font-semibold text-3xl text-primaryText">
                    {formatPrice(result.shippingFeeTTC, country === 'CH' ? 'CHF' : 'EUR')}
                  </span>
                  <span className="text-[11px] text-secondaryText block mt-0.5">
                    {commerce.vatMode === 'DISABLED'
                      ? 'TTC, sans TVA'
                      : `TTC (dont TVA ${result.vatRate}%)`}
                  </span>
                </div>
              )}
```

- [ ] **Step 6: Fiche produit**

Dans `src/app/produit/[slug]/ProductClientDetails.tsx`, importer le hook et `resolveItemVatRate`, puis ajouter dans le composant :

```tsx
  const { settings: commerce } = useCommerceSettings();
  const effectiveVatRate = resolveItemVatRate(Number(product.vatRate ?? 5.5), commerce);
  const effectivePriceHT =
    commerce.vatMode === 'DISABLED'
      ? effectivePriceTTC
      : Number((effectivePriceTTC / (1 + effectiveVatRate / 100)).toFixed(2));
```

Remplacer les lignes 182-184 par :

```tsx
              <span className="text-[11px] text-secondaryText block mt-0.5">
                {commerce.vatMode === 'DISABLED'
                  ? `Prix TTC, sans TVA · ${product.unit}`
                  : `Dont TVA ${String(effectiveVatRate).replace('.', ',')}% (${formatPrice(effectivePriceHT)} HT) · ${product.unit}`}
              </span>
```

- [ ] **Step 7: Textes statiques**

`src/app/boutique/page.tsx` et `src/app/promotions/page.tsx` sont des composants serveur (imports Prisma, `generateMetadata`, `dynamic = 'force-dynamic'`) : on ne peut pas y appeler le hook client. Lire les réglages côté serveur avec `getCommerceSettings()` dans chaque page async, puis remplacer le texte.

Dans `src/app/boutique/page.tsx`, ajouter `import { getCommerceSettings } from '@/lib/commerce';`, appeler `const commerce = await getCommerceSettings();` dans le composant, et remplacer la ligne 124 par :

```tsx
              <span className="font-medium text-primaryText block">
                {commerce.freeShippingEnabled ? 'Livraison offerte sur toute la plateforme' : 'Livraison offerte dès 650 €'}
              </span>
```

Dans `src/app/promotions/page.tsx`, ajouter le même import et le même appel, puis remplacer la ligne 43 par :

```tsx
              {commerce.freeShippingEnabled
                ? 'Consultez nos remises directes sur les palettes de bois sec étuvé et granulés de bois, avec livraison offerte sur toute la plateforme.'
                : 'Consultez nos remises directes sur les palettes de bois sec étuvé et granulés de bois, avec livraison offerte dès 650 € d’achat en France et Belgique.'}
```

- [ ] **Step 8: Vérifier**

Run: `npm run typecheck`
Expected: aucune erreur.

- [ ] **Step 9: Commit**

```bash
git add src/lib/use-commerce-settings.ts src/app/panier/page.tsx src/components/CartDrawer.tsx src/app/commande/page.tsx src/components/ShippingEstimator.tsx 'src/app/produit/[slug]/ProductClientDetails.tsx' src/app/boutique/page.tsx src/app/promotions/page.tsx
git commit -m "feat(front): affichage des reglages commerciaux"
```

---

### Task 7: Cohérence des prix dans l'admin produits

**Files:**
- Modify: `src/app/admin/produits/page.tsx:206-215`
- Modify: `src/app/api/admin/products/route.ts:152`
- Modify: `src/app/api/admin/products-import/route.ts:198`

**Interfaces:**
- Consumes: `resolveItemVatRate` (Task 2), `getCommerceSettings()` (Task 3), `useCommerceSettings()` (Task 6).
- Produces: saisie HT/TTC cohérente avec le taux effectif.

- [ ] **Step 1: Côté client admin**

Ajouter les imports :

```tsx
import { resolveItemVatRate } from '@/lib/pricing';
import { useCommerceSettings } from '@/lib/use-commerce-settings';
```

Ajouter dans le composant :

```tsx
  const { settings: commerce } = useCommerceSettings();
```

Remplacer `syncPrice` (lignes 206-215) par :

```tsx
  const syncPrice = (field: 'priceHT' | 'priceTTC', value: string) => {
    const raw = Number(form?.vatRate ?? 5.5);
    const rate = resolveItemVatRate(Number.isFinite(raw) ? raw : 5.5, commerce);
    const amount = Number(value.replace(',', '.'));
    if (field === 'priceHT') {
      patch({ priceHT: value, ...(Number.isFinite(amount) ? { priceTTC: (Math.round(amount * (1 + rate / 100) * 100) / 100).toFixed(2) } : {}) });
    } else {
      patch({ priceTTC: value, ...(Number.isFinite(amount) ? { priceHT: (Math.round((amount / (1 + rate / 100)) * 100) / 100).toFixed(2) } : {}) });
    }
  };
```

- [ ] **Step 2: API création produit**

Ajouter l'import :

```ts
import { getCommerceSettings } from '@/lib/commerce';
import { resolveItemVatRate } from '@/lib/pricing';
```

Conserver la ligne 152 telle quelle (le taux saisi doit rester stocké sur le produit), puis ajouter juste après :

```ts
    const effectiveVatRate = resolveItemVatRate(vatRate, await getCommerceSettings());
```

Remplacer les lignes 160-161 par :

```ts
    if (!Number.isFinite(priceHT)) priceHT = round2(priceTTC / (1 + effectiveVatRate / 100));
    if (!Number.isFinite(priceTTC)) priceTTC = round2(priceHT * (1 + effectiveVatRate / 100));
```

La ligne 184 (`vatRate,` dans `prisma.product.create`) reste inchangée : aucun taux produit n'est réécrit.

- [ ] **Step 3: API import produit**

Ajouter les mêmes imports. Conserver la ligne 198, puis ajouter juste après :

```ts
  const effectiveVatRate = resolveItemVatRate(vatRate, await getCommerceSettings());
```

Remplacer les lignes 200 et 202 pour utiliser `effectiveVatRate` au lieu de `vatRate`. `data.vatRate` n'est jamais modifié : le taux d'origine reste stocké.

- [ ] **Step 4: Vérifier**

Run: `npm run typecheck`
Expected: aucune erreur.

- [ ] **Step 5: Commit**

```bash
git add src/app/admin/produits/page.tsx src/app/api/admin/products/route.ts src/app/api/admin/products-import/route.ts
git commit -m "feat(admin): synchronisation des prix au taux effectif"
```

---

### Task 8: Vérification complète et publication

**Files:** aucun Code à écrire ; vérification et push.

**Interfaces:**
- Consumes: tous les tasks précédents.

- [ ] **Step 1: Vérifications automatiques**

Run (depuis la racine) :

```bash
npm run db:migrate:validate
npm run test:commerce
npm run typecheck
npm run build
npm run test:scenarios
```

Expected : schéma valide ; 12 assertions OK ; aucune erreur TypeScript ; build réussi ; scénarios existants inchangés (mode par défaut).

- [ ] **Step 2: Vérification manuelle des 3 modes**

Avec le serveur de dev démarré et un compte SUPER_ADMIN, pour chaque mode enregistré depuis `/admin/commerce` :

1. `PER_PRODUCT` : fiche produit affiche « Dont TVA 5,5 % », panier et commande affichent la TVA habituelle, livraison FR 49 €.
2. `GLOBAL` à 20 % : fiche produit affiche « Dont TVA 20 % », `100 € TTC → 83,33 € HT + 16,67 € TVA` ; le checkout enregistre `subtotalHT = 83,33` et `vatTotal = 16,67` pour un article à 100 € TTC.
3. `DISABLED` : aucune ligne TVA sur fiche/panier/commande ; le checkout enregistre `subtotalHT = subtotalTTC` et `vatTotal = 0`.
4. Avec livraison offerte activée : estimateur CH avec accès difficile affiche « LIVRAISON OFFERTE », et la commande enregistre `shippingFee = 0`.
5. Avec un compte `CONTENT_MANAGER` : `PUT /api/admin/commerce` répond 403.

- [ ] **Step 3: Commit final si ajustements et push**

```bash
git status --short
git push origin main
```

Expected : `main -> main`, arbre de travail propre.

---

## Self-Review Notes

- Chaque exigence du spécificatif est couverte : table et migration (T1), résolveur et livraison offerte (T2), API et rôles (T3), interface et menu (T4), checkout (T5), affichage client (T6), cohérence admin (T7), vérification (T8).
- Aucun placeholder ; les identifiants (`CommerceSettingsData`, `resolveItemVatRate`, `useCommerceSettings`, `getCommerceSettings`) sont cohérents entre les tâches.
- `commerce-types.ts` ne contient aucun import Prisma : le hook client ne embarque pas le client Prisma.
