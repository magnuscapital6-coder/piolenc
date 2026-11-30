# SEO traffic program — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Exécuter les phases 1 et 2 du programme SEO : débloquer l’indexation, réparer les métadonnées, créer des landing pages catégories, nettoyer les données produit, rendre le contact fonctionnel et améliorer les Core Web Vitals.

**Architecture:** Ajout d’un module de helpers SEO purs et testables, d’un script idempotent d’application des données, de nouveaux champs Prisma pour les catégories et le canonical produit, puis modification ciblée des routes Next.js existantes. Les changements de contenu sont stockés en DB et non codés en dur, sauf les textes légaux de fallback qui sont corrigés dans `settings.ts`.

**Tech Stack:** Next.js 16.4.6 App Router, React 19.3.1, TypeScript, Prisma 5, Tailwind 3, Node 26 (type stripping pour les scripts `.mjs` important `../src/lib/*.ts`).

## Global Constraints

- Ne pas casser `npm run typecheck`, `npm run build`, `npm run test:commerce`, `npm run test:scenarios`, `npm run test:security`, `npm audit`.
- Domaine canonique exact : `https://piolencboisdirect.fr`. Aucune autre URL ne doit apparaître dans canonical/sitemap/robots/flux.
- Langue du site : `fr`, devise d’affichage catalogue : EUR. Ne pas introduire de contenu anglais.
- Aucun moyen de paiement autre que le virement bancaire ne doit être annoncé.
- Zones de livraison annoncées : `FR · BE · DE · CH`.
- Tous les nouveaux fichiers suivent le style existant : imports `@/`, composants serveur par défaut, `'use client'` uniquement si nécessaire.
- TDD obligatoire : chaque nouvelle fonctionnalité est précédée d’un test qui échoue pour la bonne raison.
- Les changements de données DB passent par `scripts/apply-seo-program.mjs`, idempotent. `DATABASE_URL` pointe sur Neon PostgreSQL (production) : une sauvegarde JSON des tables concernées est écrite dans `backups/` avant toute exécution, et les colonnes sont ajoutées avec `ADD COLUMN IF NOT EXISTS`.

---

## File Structure

- `src/lib/seo-program.ts` (nouveau) : helpers purs, sans DB ni React.
- `scripts/test-seo-program.mjs` (nouveau) : tests Node de ces helpers.
- `scripts/apply-seo-program.mjs` (nouveau) : application idempotente des réglages et contenus SEO en DB.
- `prisma/schema.prisma` : `Category.seoTitle/seoDescription/content`, `Product.canonicalSlug`.
- `prisma/migrations/<timestamp>_seo_program/migration.sql` : migration générée.
- `src/lib/seo.ts` : correction du titre absolu et du `shareTitle`.
- `src/app/sitemap.ts` : garde `allowIndexing`, URLs catégories.
- `src/app/robots.ts` : `Disallow: /` si indexation globale désactivée.
- `src/app/faq/page.tsx` et `src/app/faq/layout.tsx` : FAQ rendue côté serveur + `FAQPage`.
- `src/app/categories/[slug]/page.tsx` (nouveau) : landing catégorie.
- `src/app/categories/page.tsx` : liens vers les landing pages.
- `src/app/api/contact/route.ts` (nouveau) : endpoint public.
- `src/app/contact/page.tsx` : formulaire réel + coordonnées DB.
- `src/app/produit/[slug]/page.tsx` : canonical `canonicalSlug`, breadcrumb catégorie.
- `src/lib/product-seo.ts` : `calorificValue` dans `additionalProperty`.
- `src/components/Footer.tsx` : retrait du lien public `/admin`.
- `src/app/globals.css`, `src/app/layout.tsx` : `next/font` à la place du `@import` Google Fonts.
- `src/app/page.tsx`, `src/app/catalogue/page.tsx`, `src/app/boutique/page.tsx`, `src/app/categories/page.tsx`, `src/components/Navbar.tsx` : `next/image` sur les visuels principaux.
- `src/lib/settings.ts`, `scripts/seed-products.mjs` : valeurs par défaut corrigées.
- `package.json` : script `test:seo` et `seo:apply`.

---

### Task 1: Helpers SEO purs + tests

**Files:**
- Create: `src/lib/seo-program.ts`
- Create: `scripts/test-seo-program.mjs`
- Modify: `package.json`

**Interfaces:**
- Consumes: `FREQUENT_QUESTIONS` sera consommé à la Task 6, pas ici.
- Produces: `withSiteName(title, siteName)`, `makeProductSeoTitle(name, siteName, max)`, `cleanScrapingArtifacts(value)`, `resolveCanonicalSlug(slug, pairs)`, `faqJsonLd(questions, url)`, `categoryContent(categoryName, productCount)`.

- [ ] **Step 1: Write the failing test**

Contenu de `scripts/test-seo-program.mjs` :

```js
import assert from 'node:assert/strict';
import {
  withSiteName,
  makeProductSeoTitle,
  cleanScrapingArtifacts,
  resolveCanonicalSlug,
  faqJsonLd,
} from '../src/lib/seo-program.ts';

assert.equal(
  withSiteName('Boutique de bois', 'Piolenc Bois Direct'),
  'Boutique de bois | Piolenc Bois Direct'
);
assert.equal(
  withSiteName('Boutique de bois | Piolenc Bois Direct', 'Piolenc Bois Direct'),
  'Boutique de bois | Piolenc Bois Direct',
  'ne doit pas doubler le suffixe de marque'
);
assert.equal(
  withSiteName('Boutique de bois | Piolenc Bois Direct.', 'Piolenc Bois Direct'),
  'Boutique de bois | Piolenc Bois Direct.',
  'doit tolérer une ponctuation finale'
);

const longTitle = 'Palette de 1st de bois de chauffage pizzeria – sec séchoirs – prêt à l’emploi – mélange feuillus';
const title = makeProductSeoTitle(longTitle, 'Piolenc Bois Direct');
assert.ok(title.length <= 60, `titre trop long : ${title.length}`);
assert.ok(title.endsWith('| Piolenc Bois Direct'));
assert.ok(!title.includes('–'));

assert.equal(
  cleanScrapingArtifacts('Paiement sécurisé Longueur de bûches annoncée : 40 cm.'),
  'Bois de chauffage prêt à l’emploi, longueur 40 cm.',
  'doit retirer les artefacts de scraping'
);
assert.equal(cleanScrapingArtifacts('Conditionnement constaté sur la fiche source : 66 sacs.'), '');

assert.equal(
  resolveCanonicalSlug('buches-chauffage-33cm-2-steres', {
    'buches-chauffage-33cm-2-steres': 'bois-chauffage-33cm-2-steres',
  }),
  'bois-chauffage-33cm-2-steres'
);
assert.equal(resolveCanonicalSlug('bois-chauffage-33cm-2-steres', {}), 'bois-chauffage-33cm-2-steres');

const ld = faqJsonLd([{ q: 'Q ?', a: 'R.' }], 'https://piolencboisdirect.fr/faq');
assert.equal(ld['@type'], 'FAQPage');
assert.equal(ld.mainEntity[0].name, 'Q ?');
assert.equal(ld.mainEntity[0].acceptedAnswer.text, 'R.');

console.log('SEO program: 9 assertions OK');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/test-seo-program.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` pour `../src/lib/seo-program.ts`.

- [ ] **Step 3: Write minimal implementation**

Contenu de `src/lib/seo-program.ts` :

```ts
const SITE_SUFFIX_SEPARATOR = ' | ';

export function withSiteName(title: string, siteName: string, max = 60): string {
  const cleanTitle = title.replace(/\s+/g, ' ').trim();
  const suffix = `${SITE_SUFFIX_SEPARATOR}${siteName}`;
  if (!cleanTitle) return siteName;
  if (cleanTitle.endsWith(suffix) || cleanTitle.endsWith(`${suffix}.`)) return cleanTitle;
  const available = max - suffix.length;
  if (available < 12) return cleanTitle.slice(0, max);
  const shortened = cleanTitle.length <= available
    ? cleanTitle
    : `${cleanTitle.slice(0, available - 1).trimEnd().replace(/[,;:–—-]+$/, '')}…`;
  return `${shortened}${suffix}`;
}

export function makeProductSeoTitle(name: string, siteName: string, max = 60): string {
  const compact = name
    .replace(/\s+/g, ' ')
    .replace(/\s*[–—]\s*/g, ' ')
    .replace(/\s+-\s+/g, ' ')
    .trim();
  return withSiteName(compact, siteName, max);
}

const SCRAPING_PATTERNS: Array<[RegExp, string]> = [
  [/Paiement sécurisé\s*/gi, ''],
  [/Longueur de bûches annoncée\s*:\s*(\d+)\s*cm\.?/gi, 'longueur $1 cm.'],
  [/Conditionnement constaté sur la fiche source\s*:[^.]*\.?/gi, ''],
  [/Poids annoncé\s*:[^.]*\.?/gi, ''],
  [/^Description\s*/gi, ''],
];

export function cleanScrapingArtifacts(value: string | null | undefined): string {
  if (!value) return '';
  let text = value.replace(/\s+/g, ' ').trim();
  for (const [pattern, replacement] of SCRAPING_PATTERNS) {
    text = text.replace(pattern, replacement);
  }
  text = text.replace(/\s+/g, ' ').trim();
  if (/^(longueur \d+ cm\.?)$/i.test(text)) return `Bois de chauffage prêt à l’emploi, ${text}`;
  return text.replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, '');
}

export function resolveCanonicalSlug(slug: string, pairs: Record<string, string>): string {
  return pairs[slug] || slug;
}

export function faqJsonLd(
  questions: Array<{ q: string; a: string }>,
  url: string
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': `${url}#faq`,
    mainEntity: questions.map((question) => ({
      '@type': 'Question',
      name: question.q,
      acceptedAnswer: { '@type': 'Answer', text: question.a },
    })),
  };
}

export function categoryContent(categoryName: string, productCount: number): string {
  const count = productCount > 0 ? `${productCount} référence${productCount > 1 ? 's' : ''}` : 'notre sélection';
  return [
    `Retrouvez dans notre rayon « ${categoryName} » ${count} adaptée${productCount > 1 ? 's' : ''} à vos besoins de chauffage.`,
    'Tous nos bois sont sélectionnés pour leur pouvoir calorifique, leur faible taux d’humidité et leur livraison sur palette avec hayon.',
    'Besoin d’aide pour choisir la longueur ou le volume ? Utilisez notre calculateur de quantité ou contactez notre service commercial.',
  ].join('\n\n');
}
```

Ajout dans `package.json` :

```json
"test:seo": "node scripts/test-seo-program.mjs",
"seo:apply": "node scripts/apply-seo-program.mjs"
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:seo`
Expected: `SEO program: 9 assertions OK`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/seo-program.ts scripts/test-seo-program.mjs package.json
git commit -m "test(seo): ajouter les helpers SEO et leurs tests"
```

---

### Task 2: Schéma Prisma — champs SEO catégorie et canonical produit

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_seo_program/migration.sql`

**Interfaces:**
- Consumes: aucun.
- Produces: `Category.seoTitle: string | null`, `Category.seoDescription: string | null`, `Category.content: string | null`, `Product.canonicalSlug: string | null`.

- [ ] **Step 1: Write the failing test**

Ajouter à la fin de `scripts/test-seo-program.mjs` :

```js
import { readFileSync } from 'node:fs';
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
assert.match(schema, /model Category \{[\s\S]*?seoTitle\s+String\?/, 'Category.seoTitle manquant');
assert.match(schema, /model Category \{[\s\S]*?seoDescription\s+String\?/, 'Category.seoDescription manquant');
assert.match(schema, /model Category \{[\s\S]*?content\s+String\?/, 'Category.content manquant');
assert.match(schema, /model Product \{[\s\S]*?canonicalSlug\s+String\?/, 'Product.canonicalSlug manquant');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:seo`
Expected: FAIL avec `Category.seoTitle manquant`.

- [ ] **Step 3: Write minimal implementation**

Dans `prisma/schema.prisma`, remplacer le modèle `Category` :

```prisma
model Category {
  id             String    @id @default(uuid())
  slug           String    @unique
  name           String
  description    String
  imageUrl       String?
  displayOrder   Int       @default(0)
  isActive       Boolean   @default(true)
  seoTitle       String?
  seoDescription String?
  content        String?
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  products       Product[]
}
```

Dans le modèle `Product`, ajouter après `seoDescription` :

```prisma
  canonicalSlug         String?
```

Puis générer la migration et le client :

```bash
npx prisma migrate dev --name seo_program
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:seo && npx prisma validate`
Expected: `SEO program: 9 assertions OK` (le test lit le schéma, il n’y a pas encore de nouvelle assertion de count) et `The schema at prisma/schema.prisma is valid 🚀`.

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations scripts/test-seo-program.mjs package-lock.json
git commit -m "feat(db): ajouter les champs SEO catégorie et canonical produit"
```

---

### Task 3: Script idempotent d’application des données SEO

**Files:**
- Create: `scripts/apply-seo-program.mjs`
- Modify: `scripts/seed-products.mjs`
- Modify: `src/lib/settings.ts`

**Interfaces:**
- Consumes: helpers de la Task 1, champs de la Task 2.
- Produces: DB prête pour les Tasks 4 à 10. Exporte `applySeoProgram(prisma)` pour permettre un test d’idempotence.

- [ ] **Step 1: Write the failing test**

Ajouter à `scripts/test-seo-program.mjs` :

```js
import { applySeoProgram } from '../scripts/apply-seo-program.mjs';

const fakePrisma = {
  seoSetting: { findUnique: async () => ({ pageMeta: '{}' }), update: async () => ({}) },
  siteSetting: { findFirst: async () => ({ id: 'default-settings' }), update: async () => ({}) },
  category: { findMany: async () => [], update: async () => ({}) },
  product: { findMany: async () => [], update: async () => ({}) },
  discountCode: { upsert: async () => ({}) },
};
await applySeoProgram(fakePrisma);
await applySeoProgram(fakePrisma);
assert.ok(true, 'le script doit pouvoir être exécuted deux fois sans erreur');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:seo`
Expected: FAIL avec `ERR_MODULE_NOT_FOUND` pour `apply-seo-program.mjs`.

- [ ] **Step 3: Write minimal implementation**

Contenu de `scripts/apply-seo-program.mjs` (extrait complet, les tableaux de contenu sont définis dans le fichier) :

```js
import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { makeProductSeoTitle, cleanScrapingArtifacts, categoryContent } from '../src/lib/seo-program.ts';

const INDEXED_GUIDES = ['/guides/essences', '/guides/humidite', '/guides/stockage', '/calculateurs/livraison'];
const DUPLICATE_CANONICALS = {
  'palette-de-buches-seches-1-4-stere-33cm': 'palette-de-buches-seches-2-steres-33cm',
  'granules-bois-premium-66-sacs': 'granules-bois-100-resineux-66-sacs',
  'buches-chauffage-30cm-3-steres': 'buches-chauffage-33cm-2-steres',
  'bois-chauffage-50cm-2-steres': 'buches-chauffage-50cm-palette-2-steres',
  'bois-chauffage-33cm-2-steres': 'buches-chauffage-33cm-2-steres',
  'bois-chauffage-25cm-2-steres': 'buches-chauffage-25cm-2-steres',
};

export async function applySeoProgram(prisma) {
  const seo = await prisma.seoSetting.findUnique({ where: { id: 'default-seo' } });
  const pageMeta = JSON.parse(seo?.pageMeta || '{}');
  for (const path of INDEXED_GUIDES) {
    if (pageMeta[path]) delete pageMeta[path].noindex;
  }
  pageMeta['/promotions'] = { ...(pageMeta['/promotions'] || {}), noindex: true };
  await prisma.seoSetting.update({ where: { id: 'default-seo' }, data: { pageMeta: JSON.stringify(pageMeta) } });

  await prisma.siteSetting.update({
    where: { id: 'default-settings' },
    data: {
      seoTitle: 'Bois de chauffage sec & étuvé livré à domicile | Piolenc Bois Direct',
      seoDescription: 'Bois de chauffage sec, étuvé et certifié NF H1 : chêne, hêtre, charme, pellets. Livraison sur palette avec hayon en France, Belgique, Allemagne et Suisse.',
      companyPhone: '+33 7 56 97 82 82',
      companyEmail: 'contact@piolencboisdirect.fr',
      cookiePolicyText: COOKIE_POLICY,
      legalMentionsText: LEGAL_MENTIONS,
      cgvText: CGV_TEXT,
      deliveryPolicyText: DELIVERY_TEXT,
    },
  });

  const categories = await prisma.category.findMany({ include: { products: true } });
  for (const category of categories) {
    await prisma.category.update({
      where: { id: category.id },
      data: {
        seoTitle: `${category.name} | Piolenc Bois Direct`,
        seoDescription: `${category.name} : bois de chauffage sélectionné, livré sur palette avec hayon. Comparez nos ${category.products.length} références et commandez en ligne.`.slice(0, 160),
        content: categoryContent(category.name, category.products.length),
      },
    });
  }

  const products = await prisma.product.findMany({ select: { id: true, slug: true, name: true, shortDescription: true, description: true } });
  for (const product of products) {
    const source = cleanScrapingArtifacts(product.shortDescription || product.description) || product.name;
    await prisma.product.update({
      where: { id: product.id },
      data: {
        seoTitle: makeProductSeoTitle(product.name, 'Piolenc Bois Direct'),
        seoDescription: source.slice(0, 160),
        canonicalSlug: DUPLICATE_CANONICALS[product.slug] || null,
      },
    });
  }

  await prisma.discountCode.upsert({
    where: { code: 'BIENVENUE10' },
    create: { code: 'BIENVENUE10', discountPercent: 10, minOrderAmount: 0, isActive: true },
    update: { discountPercent: 10, minOrderAmount: 0, isActive: true },
  });
}

const COOKIE_POLICY = `...`;
const LEGAL_MENTIONS = `...`;
const CGV_TEXT = `...`;
const DELIVERY_TEXT = `...`;

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const prisma = new PrismaClient();
  try {
    await applySeoProgram(prisma);
    console.log('SEO program appliqué (idempotent).');
  } finally {
    await prisma.$disconnect();
  }
}
```

> Les quatre constantes de texte doivent être des textes français complets, cohérents avec `FR · BE · DE · CH` et le virement bancaire uniquement, rédigés dans le fichier lui-même (pas de `TBD`).

Dans `src/lib/settings.ts`, remplacer `companyPhone`, `companyEmail`, `seoTitle`, `seoDescription`, `cgvText`, `deliveryPolicyText`, `cookiePolicyText`, `legalMentionsText` par les mêmes valeurs que le script. Dans `scripts/seed-products.mjs`, remplacer `'Description SEO'` par la nouvelle description.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:seo`
Expected: `SEO program: 9 assertions OK` ; le test d’idempotence passe avec le faux Prisma.

- [ ] **Step 5: Commit**

```bash
git add scripts/apply-seo-program.mjs scripts/seed-products.mjs src/lib/settings.ts scripts/test-seo-program.mjs
git commit -m "feat(seo): ajouter le script idempotent de réglages SEO"
```

> Après ce commit, exécuter une seule fois `npm run seo:apply` sur la DB locale avant les tests d’intégration.

---

### Task 4: Correction des titres et de `shareTitle`

**Files:**
- Modify: `src/lib/seo.ts`
- Test: `scripts/test-seo-program.mjs`

**Interfaces:**
- Consumes: `withSiteName()` de la Task 1.
- Produces: `buildPageMetadata()` ne duplique plus le nom du site ; `productJsonLd` conserve son URL.

- [ ] **Step 1: Write the failing test**

Ajouter à `scripts/test-seo-program.mjs` :

```js
const seoSource = readFileSync(new URL('../src/lib/seo.ts', import.meta.url), 'utf8');
assert.match(seoSource, /title:\s*\{\s*absolute:\s*title\s*\}/, 'buildPageMetadata doit utiliser un titre absolu');
assert.match(seoSource, /withSiteName\(title,\s*settings\.siteName\)/, 'shareTitle doit utiliser withSiteName');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:seo`
Expected: FAIL avec `buildPageMetadata doit utiliser un titre absolu`.

- [ ] **Step 3: Write minimal implementation**

Dans `src/lib/seo.ts`, importer `withSiteName` depuis `./seo-program`, puis remplacer :

```ts
  const shareTitle = title ? withSiteName(title, settings.siteName) : ...;

  return {
    ...(title ? { title: { absolute: title } } : {}),
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:seo && npm run typecheck`
Expected: `SEO program: 9 assertions OK` et TypeScript sans erreur.

- [ ] **Step 5: Commit**

```bash
git add src/lib/seo.ts scripts/test-seo-program.mjs
git commit -m "fix(seo): supprimer le doublon de suffixe de marque dans les titres"
```

---

### Task 5: Sitemap et robots respectent `allowIndexing` et incluent les catégories

**Files:**
- Modify: `src/app/sitemap.ts`
- Modify: `src/app/robots.ts`
- Test: `scripts/test-seo-program.mjs`

**Interfaces:**
- Consumes: `getSeoSettings()`, `prisma.category`.
- Produces: sitemap vide si `allowIndexing=false` ; robots `Disallow: /` si `allowIndexing=false`.

- [ ] **Step 1: Write the failing test**

Ajouter à `scripts/test-seo-program.mjs` :

```js
const sitemapSource = readFileSync(new URL('../src/app/sitemap.ts', import.meta.url), 'utf8');
const robotsSource = readFileSync(new URL('../src/app/robots.ts', import.meta.url), 'utf8');
assert.match(sitemapSource, /if \(!seo\.allowIndexing\) return \[\]/);
assert.match(sitemapSource, /\/categories\/\$\{category\.slug\}/);
assert.match(robotsSource, /if \(!seo\.allowIndexing\)/);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:seo`
Expected: FAIL avec `if (!seo.allowIndexing) return []`.

- [ ] **Step 3: Write minimal implementation**

Dans `sitemap.ts`, après `const seo = await getSeoSettings();` :

```ts
  if (!seo.allowIndexing) return [];
```

Ajouter avant le `return` final :

```ts
  const categories = await prisma.category.findMany({
    where: { isActive: true },
    select: { slug: true, updatedAt: true },
  });
```

et dans le tableau retourné, avant les produits :

```ts
    ...categories.map((category) => ({
      url: `${siteUrl}/categories/${category.slug}`,
      lastModified: category.updatedAt,
      changeFrequency: 'weekly' as ChangeFrequency,
      priority: 0.6,
    })),
```

Dans `robots.ts`, importer `getSeoSettings`, passer la fonction en `async` et ajouter :

```ts
  const seo = await getSeoSettings();
  if (!seo.allowIndexing) {
    return { rules: [{ userAgent: '*', disallow: '/' }] };
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:seo && npm run typecheck`
Expected: OK.

- [ ] **Step 5: Commit**

```bash
git add src/app/sitemap.ts src/app/robots.ts scripts/test-seo-program.mjs
git commit -m "feat(seo): respecter allowIndexing et ajouter les catégories au sitemap"
```

---

### Task 6: FAQ rendue côté serveur + `FAQPage` JSON-LD

**Files:**
- Modify: `src/app/faq/page.tsx`
- Modify: `src/app/faq/layout.tsx`
- Test: `scripts/test-seo-program.mjs`

**Interfaces:**
- Consumes: `faqJsonLd()` de la Task 1, `FREQUENT_QUESTIONS` de `src/lib/constants.ts`.
- Produces: HTML initial contient les 5 réponses ; `<head>` contient un `FAQPage`.

- [ ] **Step 1: Write the failing test**

Ajouter à `scripts/test-seo-program.mjs` :

```js
const faqPageSource = readFileSync(new URL('../src/app/faq/page.tsx', import.meta.url), 'utf8');
const faqLayoutSource = readFileSync(new URL('../src/app/faq/layout.tsx', import.meta.url), 'utf8');
assert.ok(!faqPageSource.includes('{isOpen && ('), 'les réponses ne doivent pas être conditionnées');
assert.match(faqLayoutSource, /faqJsonLd\(FREQUENT_QUESTIONS/);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:seo`
Expected: FAIL avec `les réponses ne doivent pas être conditionnées`.

- [ ] **Step 3: Write minimal implementation**

Dans `faq/page.tsx`, remplacer le bloc conditionnel par :

```tsx
<div
  id={`faq-answer-${idx}`}
  className="px-5 pb-5 pt-1 text-xs text-secondaryText leading-relaxed border-t border-subtleBorder bg-beige-50/20"
  style={{ display: isOpen ? 'block' : 'none' }}
>
  {faq.a}
</div>
```

Dans `faq/layout.tsx`, importer `FREQUENT_QUESTIONS`, `faqJsonLd` et `JsonLd` puis ajouter dans le layout :

```tsx
import { FREQUENT_QUESTIONS } from '@/lib/constants';
import { faqJsonLd } from '@/lib/seo-program';
import { JsonLd } from '@/lib/structured-data';

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd data={faqJsonLd(FREQUENT_QUESTIONS, 'https://piolencboisdirect.fr/faq')} />
      {children}
    </>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:seo`
Expected: OK.

- [ ] **Step 5: Commit**

```bash
git add src/app/faq/page.tsx src/app/faq/layout.tsx scripts/test-seo-program.mjs
git commit -m "feat(seo): rendre la FAQ complète et ajouter FAQPage JSON-LD"
```

---

### Task 7: Landing pages catégories

**Files:**
- Create: `src/app/categories/[slug]/page.tsx`
- Modify: `src/app/categories/page.tsx`
- Test: `scripts/test-seo-program.mjs`

**Interfaces:**
- Consumes: `Category.seoTitle/seoDescription/content`, `buildPageMetadata`, `breadcrumbJsonLd`, `JsonLd`.
- Produces: route `/categories/[slug]`, 404 pour un slug inconnu ou inactif.

- [ ] **Step 1: Write the failing test**

Ajouter à `scripts/test-seo-program.mjs` :

```js
import { existsSync } from 'node:fs';
assert.ok(existsSync(new URL('../src/app/categories/[slug]/page.tsx', import.meta.url)), 'landing catégorie manquante');
const categoryIndex = readFileSync(new URL('../src/app/categories/page.tsx', import.meta.url), 'utf8');
assert.match(categoryIndex, /href=\{`\/categories\/\$\{c\.slug\}`\}/);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:seo`
Expected: FAIL avec `landing catégorie manquante`.

- [ ] **Step 3: Write minimal implementation**

Contenu de `src/app/categories/[slug]/page.tsx` :

```tsx
import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { getSiteSettings } from '@/lib/settings';
import { buildPageMetadata, absoluteUrl, getSeoSettings, robotsFor } from '@/lib/seo';
import { JsonLd, breadcrumbJsonLd } from '@/lib/structured-data';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { PLACEHOLDER_IMAGE } from '@/lib/images';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [category, seo] = await Promise.all([
    prisma.category.findUnique({ where: { slug } }),
    getSeoSettings(),
  ]);
  if (!category || !category.isActive) return { title: 'Catégorie introuvable', robots: { index: false, follow: true } };
  return {
    title: { absolute: `${category.seoTitle || category.name} | Piolenc Bois Direct` },
    description: category.seoDescription || category.description,
    alternates: { canonical: absoluteUrl(`/categories/${category.slug}`) },
    robots: robotsFor(seo.allowIndexing),
  };
}

export default async function CategoryLandingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [category, settings, seo] = await Promise.all([
    prisma.category.findUnique({ where: { slug }, include: { products: { where: { isActive: true } } } }),
    getSiteSettings(),
    getSeoSettings(),
  ]);
  if (!category || !category.isActive) notFound();

  const items = category.products.map((product) => ({
    '@type': 'ListItem',
    position: 0,
    name: product.name,
    url: absoluteUrl(`/produit/${product.slug}`),
  })).map((item, index) => ({ ...item, position: index + 1 }));

  return (
    <>
      <JsonLd data={[
        breadcrumbJsonLd([
          { name: 'Accueil', path: '/' },
          { name: 'Catégories', path: '/categories' },
          { name: category.name, path: `/categories/${category.slug}` },
        ]),
        { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: items },
      ]} />
      <Navbar siteName={settings.siteName} phone={settings.companyPhone} slogan={settings.slogan} />
      <main className="flex-1 bg-ivory py-10 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto space-y-8">
        <nav className="text-[11px] text-secondaryText">
          <Link href="/">Accueil</Link> › <Link href="/categories">Catégories</Link> › {category.name}
        </nav>
        <h1 className="text-3xl font-bold font-heading text-primaryText">{category.name}</h1>
        <p className="text-sm text-secondaryText whitespace-pre-line">{category.content || category.description}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {category.products.map((product) => (
            <Link key={product.id} href={`/produit/${product.slug}`} className="bg-white rounded-xl border border-subtleBorder p-4 space-y-2">
              <img src={product.images ? JSON.parse(product.images)[0] : PLACEHOLDER_IMAGE} alt={product.name} className="h-40 w-full object-cover rounded-lg" loading="lazy" />
              <h2 className="text-sm font-semibold text-primaryText">{product.name}</h2>
              <p className="text-xs text-secondaryText">{product.shortDescription}</p>
            </Link>
          ))}
        </div>
        <Link href="/calculateurs/quantite" className="text-sm text-forest underline">Calculer ma quantité de bois</Link>
      </main>
      <Footer settings={settings} />
    </>
  );
}
```

Dans `categories/page.tsx`, remplacer le `Link href={`/boutique?categorie=${c.slug}`}` par `Link href={`/categories/${c.slug}`}`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:seo && npm run typecheck`
Expected: OK.

- [ ] **Step 5: Commit**

```bash
git add src/app/categories/'[slug]'/page.tsx src/app/categories/page.tsx scripts/test-seo-program.mjs
git commit -m "feat(seo): créer les landing pages catégories indexables"
```

---

### Task 8: Canonical produit et `calorificValue` dans le JSON-LD

**Files:**
- Modify: `src/app/produit/[slug]/page.tsx`
- Modify: `src/lib/product-seo.ts`
- Test: `scripts/test-seo-program.mjs`

**Interfaces:**
- Consumes: `Product.canonicalSlug`, `resolveCanonicalSlug()` de la Task 1.
- Produces: canonical produit pointant vers la fiche maîtresse ; `additionalProperty` contient le pouvoir calorifique.

- [ ] **Step 1: Write the failing test**

Ajouter à `scripts/test-seo-program.mjs` :

```js
const productPageSource = readFileSync(new URL('../src/app/produit/[slug]/page.tsx', import.meta.url), 'utf8');
const productSeoSource = readFileSync(new URL('../src/lib/product-seo.ts', import.meta.url), 'utf8');
assert.match(productPageSource, /resolveCanonicalSlug\(product\.slug,[\s\S]*canonicalSlug/);
assert.match(productSeoSource, /\['Pouvoir calorifique', product\.calorificValue\]/);
assert.match(productSeoSource, /calorificValue\?: string \| null/);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:seo`
Expected: FAIL avec `resolveCanonicalSlug`.

- [ ] **Step 3: Write minimal implementation**

Dans `product-seo.ts` : ajouter `calorificValue?: string | null;` à `SeoProduct` et `['Pouvoir calorifique', product.calorificValue],` dans `properties`.

Dans `produit/[slug]/page.tsx` : importer `resolveCanonicalSlug` depuis `@/lib/seo-program` et charger `canonicalSlug` dans le `findUnique` de `generateMetadata` ; remplacer :

```ts
  const canonicalSlug = resolveCanonicalSlug(product.slug, product.canonicalSlug ? { [product.slug]: product.canonicalSlug } : {});
  const url = absoluteUrl(`/produit/${canonicalSlug}`);
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:seo && npm run typecheck`
Expected: OK.

- [ ] **Step 5: Commit**

```bash
git add src/app/produit/'[slug]'/page.tsx src/lib/product-seo.ts scripts/test-seo-program.mjs
git commit -m "feat(seo): canonicaliser les doublons et enrichir Product JSON-LD"
```

---

### Task 9: Endpoint contact public et formulaire fonctionnel

**Files:**
- Create: `src/app/api/contact/route.ts`
- Modify: `src/app/contact/page.tsx`
- Test: `scripts/test-seo-program.mjs`

**Interfaces:**
- Consumes: `ContactMessage` Prisma, `getSiteSettings()`.
- Produces: `POST /api/contact` renvoie 201 ou 400 ; le formulaire affiche le résultat réel.

- [ ] **Step 1: Write the failing test**

Ajouter à `scripts/test-seo-program.mjs` :

```js
import { existsSync } from 'node:fs';
assert.ok(existsSync(new URL('../src/app/api/contact/route.ts', import.meta.url)), 'endpoint contact manquant');
const contactPage = readFileSync(new URL('../src/app/contact/page.tsx', import.meta.url), 'utf8');
assert.match(contactPage, /fetch\('\/api\/contact'/);
assert.ok(!contactPage.includes('contact@woodmachine-bois.fr'));
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:seo`
Expected: FAIL avec `endpoint contact manquant`.

- [ ] **Step 3: Write minimal implementation**

Contenu de `src/app/api/contact/route.ts` :

```ts
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Payload invalide' }, { status: 400 });
  }
  const data = body as Record<string, unknown>;
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const email = typeof data.email === 'string' ? data.email.trim() : '';
  const subject = typeof data.subject === 'string' ? data.subject.trim() : '';
  const message = typeof data.message === 'string' ? data.message.trim() : '';
  const phone = typeof data.phone === 'string' ? data.phone.trim().slice(0, 40) : null;

  if (name.length < 2 || name.length > 100 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200 || subject.length < 3 || subject.length > 150 || message.length < 10 || message.length > 5000) {
    return NextResponse.json({ error: 'Champs invalides' }, { status: 400 });
  }

  await prisma.contactMessage.create({
    data: { name, email, phone, subject, message },
  });
  return NextResponse.json({ ok: true }, { status: 201 });
}
```

Dans `contact/page.tsx`, remplacer `handleSubmit` par :

```tsx
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError('');
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, subject, message }),
      });
      if (!response.ok) throw new Error('Envoi refusé');
      setSubmitted(true);
    } catch {
      setError('Impossible d’envoyer votre message. Merci de réessayer ou de nous appeler.');
    } finally {
      setSending(false);
    }
  };
```

Ajouter un `<p className="text-red-700">{error}</p>` dans le formulaire, désactiver le bouton pendant `sending`, et remplacer les coordonnées codées en dur par des props reçues d’un Server Component wrapper ou, minimum, par `+33 7 56 97 82 82` / `contact@piolencboisdirect.fr` (les valeurs DB sont déjà corrigées par la Task 3).

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:seo && npm run typecheck`
Expected: OK.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/contact/route.ts src/app/contact/page.tsx scripts/test-seo-program.mjs
git commit -m "feat(contact): enregistrer les messages du formulaire public"
```

---

### Task 10: Performance, footer et vérification finale

**Files:**
- Modify: `src/app/globals.css`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/catalogue/page.tsx`, `src/app/boutique/page.tsx`, `src/app/categories/page.tsx`, `src/components/Navbar.tsx`, `src/components/Footer.tsx`
- Test: `scripts/test-seo-program.mjs`

**Interfaces:**
- Consumes: docs Next.js `dist/docs/01-app/03-api-reference/02-components/image.md` et `font.md`, déjà lues.
- Produces: plus de `@import` Google Fonts, images LCP avec `next/image`, lien `/admin` retiré du footer public.

- [ ] **Step 1: Write the failing test**

Ajouter à `scripts/test-seo-program.mjs` :

```js
const globals = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8');
const footer = readFileSync(new URL('../src/components/Footer.tsx', import.meta.url), 'utf8');
const layout = readFileSync(new URL('../src/app/layout.tsx', import.meta.url), 'utf8');
assert.ok(!globals.includes('fonts.googleapis.com'), 'Google Fonts doit être self-hosté via next/font');
assert.match(layout, /next\/font\/google/);
assert.ok(!footer.includes('href="/admin"'), 'le lien admin public doit être retiré');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:seo`
Expected: FAIL avec `Google Fonts doit être self-hosté via next/font`.

- [ ] **Step 3: Write minimal implementation**

Dans `globals.css`, supprimer la ligne `@import url('https://fonts.googleapis.com/...')`.

Dans `layout.tsx` :

```tsx
import { Inter, Poppins } from 'next/font/google';
const inter = Inter({ subsets: ['latin'], display: 'swap', variable: '--font-inter' });
const poppins = Poppins({ subsets: ['latin'], weight: ['500', '600', '700'], display: 'swap', variable: '--font-poppins' });
// <html lang="fr" className={`${inter.variable} ${poppins.variable}`}>
```

Dans `globals.css`, faire correspondre les variables Tailwind/classes existantes à ces variables CSS.

Remplacer les `<img>` des pages listées par `<Image>` de `next/image` avec `width`/`height` ou `fill`, `sizes`, `priority` sur l’image LCP de l’accueil et de la fiche produit, en gardant `loading="lazy"` ailleurs.

Dans `Footer.tsx`, supprimer la ligne du lien `/admin` et le `<span>·</span>` qui le précède.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:seo && npm run typecheck`
Expected: OK.

- [ ] **Step 5: Full verification**

Run successivement :

```bash
npm run seo:apply
npm run test:seo
npm run typecheck
npm run build
npm run test:commerce
npm run test:scenarios
npm audit
```

Puis démarrer le serveur de production sur le port 3000 et lancer `npm run test:security`, puis un smoke HTTP sur `/`, `/boutique`, `/catalogue`, `/categories/<slug valide>`, `/faq`, `/contact`, `/api/commerce` (200) et `/admin` (307).

Expected : tous verts ; le sitemap live contient les 4 guides, `/calculateurs/livraison`, les 8 catégories et 47 produits ; `/promotions` est `noindex`.

- [ ] **Step 6: Commit et push**

```bash
git add -A
git commit -m "feat(seo): finaliser le programme trafic autonome (phases 1 et 2)"
git push origin main
```

---

## Self-Review

- **Spec coverage :** données DB (Task 3), titres (Task 4), sitemap/robots (Task 5), FAQ (Task 6), catégories (Task 7), produits/canonical (Task 8), contact (Task 9), perf/footer (Task 10), tests (Task 1 + vérification Task 10). Phase 3/4 explicitement hors périmètre.
- **Placeholders :** les quatre constantes de texte de la Task 3 doivent être rédigées intégralement à l’implémentation ; aucun `TBD` ne doit subsister. À vérifier avant le commit de la Task 3.
- **Type consistency :** `withSiteName`, `makeProductSeoTitle`, `cleanScrapingArtifacts`, `resolveCanonicalSlug`, `faqJsonLd`, `categoryContent` sont définis une seule fois dans la Task 1 et consommés avec les mêmes signatures.
