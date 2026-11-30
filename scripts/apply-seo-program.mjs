/**
 * Applique la partie données du programme SEO (phases 1 et 2).
 *
 * Idempotent : les mêmes valeurs sont réécrites à chaque exécution, sans
 * duplication ni suppression. Les colonnes ajoutées par la migration
 * `20261130130000_seo_program` sont créées si elles manquent, car la base Neon
 * n'est pas mise à jour automatiquement par `prisma migrate deploy` ici.
 *
 *   npm run seo:apply
 */
for (const file of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // fichier absent : on passe au suivant
  }
}

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import {
  categoryContent,
  cleanScrapingArtifacts,
  makeProductSeoTitle,
  withSiteName,
} from '../src/lib/seo-program.ts';
import {
  CGV_TEXT,
  COOKIE_POLICY,
  COMPANY_EMAIL,
  COMPANY_PHONE,
  DELIVERY_TEXT,
  DELIVERY_ZONES_TEXT,
  LEGAL_MENTIONS,
  SEO_DESCRIPTION,
  SEO_TITLE,
  SITE_NAME,
} from '../src/lib/seo-copy.ts';

const SITE_URL = 'https://piolencboisdirect.fr';

/** Anciens réglages qui masquaient les pages éditoriales à Google. */
const INDEXED_PAGES = [
  '/guides/essences',
  '/guides/humidite',
  '/guides/stockage',
  '/calculateurs/livraison',
];

/**
 * Fiches équivalentes : le doublon reste visible au catalogue mais son
 * canonical pointe vers la fiche maîtresse. Aucune chaîne ni aucun cycle.
 */
const DUPLICATE_CANONICALS = {
  'bois-de-chauffage-palette-2-steres-25cm': 'buches-chauffage-25cm-2-steres',
  'bois-chauffage-25cm-2-steres': 'buches-chauffage-25cm-2-steres',
  'bois-chauffage-33cm-2-steres': 'buches-chauffage-33cm-2-steres',
  'palette-de-buches-seches-2-steres-33cm': 'buches-chauffage-33cm-2-steres',
  'bois-chauffage-50cm-2-steres': 'buches-chauffage-50cm-palette-2-steres',
  'bois-chauffage-sec-30cm-3-steres': 'buches-chauffage-30cm-3-steres',
  'granules-bois-100-resineux-66-sacs': 'granules-bois-premium-66-sacs',
  'granules-bois-premium-65-sacs': 'granules-bois-premium-66-sacs',
};

function parsePageMeta(raw) {
  try {
    const parsed = typeof raw === 'string' && raw.trim() ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function prettifyProductName(name) {
  const flat = String(name || '').replace(/\s+/g, ' ').trim();
  const uppercased = flat === flat.toUpperCase();
  const readable = uppercased ? flat.toLowerCase() : flat;
  return readable.charAt(0).toUpperCase() + readable.slice(1);
}

function buildProductDescription(product) {
  const cleaned = cleanScrapingArtifacts(product.shortDescription || product.description);
  const name = prettifyProductName(product.name);
  const usable = cleaned && cleaned.toLowerCase() !== name.toLowerCase() ? cleaned : '';
  const details = [
    product.species,
    product.woodType,
    product.logLength,
    product.unit,
    product.humidityRate,
  ]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter(Boolean)
    .join(', ');
  const fallback = `${name}. ${details ? `${details}. ` : ''}Livraison sur palette avec hayon : France, Belgique, Allemagne et Suisse.`;
  return (usable || fallback).slice(0, 160);
}

async function ensureColumns(prisma) {
  if (typeof prisma.$executeRawUnsafe !== 'function') return;
  await prisma.$executeRawUnsafe('ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "seoTitle" TEXT');
  await prisma.$executeRawUnsafe('ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "seoDescription" TEXT');
  await prisma.$executeRawUnsafe('ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "content" TEXT');
  await prisma.$executeRawUnsafe('ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "canonicalSlug" TEXT');
}

async function backupAffectedRows(prisma) {
  const safeFindMany = (delegate) =>
    delegate && typeof delegate.findMany === 'function' ? delegate.findMany() : Promise.resolve([]);
  const [seo, site, categories, products, discountCodes] = await Promise.all([
    safeFindMany(prisma.seoSetting),
    safeFindMany(prisma.siteSetting),
    safeFindMany(prisma.category),
    safeFindMany(prisma.product),
    safeFindMany(prisma.discountCode),
  ]);
  return {
    createdAt: new Date().toISOString(),
    database: 'Neon PostgreSQL (production)',
    seoSettings: seo,
    siteSettings: site,
    categories,
    products,
    discountCodes,
  };
}

/** Exporté pour permettre le test d'idempotence sans base de données. */
export async function applySeoProgram(prisma) {
  await ensureColumns(prisma);

  const seo = await prisma.seoSetting.findUnique({ where: { id: 'default-seo' } });
  const pageMeta = parsePageMeta(seo?.pageMeta);
  for (const path of INDEXED_PAGES) {
    if (pageMeta[path]) delete pageMeta[path].noindex;
  }
  pageMeta['/promotions'] = { ...(pageMeta['/promotions'] || {}), noindex: true };
  const pageMetaJson = JSON.stringify(pageMeta);
  if (seo) {
    await prisma.seoSetting.update({ where: { id: seo.id }, data: { pageMeta: pageMetaJson } });
  } else {
    await prisma.seoSetting.create({ data: { id: 'default-seo', pageMeta: pageMetaJson } });
  }

  const site = await prisma.siteSetting.findFirst({ select: { id: true } });
  if (site) {
    await prisma.siteSetting.update({
      where: { id: site.id },
      data: {
        seoTitle: SEO_TITLE,
        seoDescription: SEO_DESCRIPTION,
        siteName: SITE_NAME,
        companyPhone: COMPANY_PHONE,
        companyEmail: COMPANY_EMAIL,
        deliveryZonesText: DELIVERY_ZONES_TEXT,
        cookiePolicyText: COOKIE_POLICY,
        legalMentionsText: LEGAL_MENTIONS,
        cgvText: CGV_TEXT,
        deliveryPolicyText: DELIVERY_TEXT,
      },
    });
  }

  const categories = await prisma.category.findMany({
    include: { products: { select: { id: true } } },
  });
  for (const category of categories) {
    const count = category.products?.length ?? 0;
    await prisma.category.update({
      where: { id: category.id },
      data: {
        seoTitle: withSiteName(category.name, SITE_NAME, 80),
        seoDescription: `${category.name} : bois de chauffage sélectionné, livré sur palette avec hayon. Comparez nos ${count} références et commandez en ligne.`.slice(0, 160),
        content: categoryContent(category.name, count),
      },
    });
  }

  const products = await prisma.product.findMany({
    select: {
      id: true,
      slug: true,
      name: true,
      shortDescription: true,
      description: true,
      species: true,
      woodType: true,
      logLength: true,
      unit: true,
      humidityRate: true,
    },
  });
  for (const product of products) {
    await prisma.product.update({
      where: { id: product.id },
      data: {
        seoTitle: makeProductSeoTitle(prettifyProductName(product.name), SITE_NAME),
        seoDescription: buildProductDescription(product),
        canonicalSlug: DUPLICATE_CANONICALS[product.slug] || null,
      },
    });
  }

  await prisma.discountCode.upsert({
    where: { code: 'BIENVENUE10' },
    create: { code: 'BIENVENUE10', discountPercent: 10, minOrderAmount: 0, isActive: true },
    update: { discountPercent: 10, minOrderAmount: 0, isActive: true },
  });

  return { siteUrl: SITE_URL, pagesUnhidden: INDEXED_PAGES.length };
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === resolve(fileURLToPath(import.meta.url))) {
  const prisma = new PrismaClient();
  try {
    await ensureColumns(prisma);
    const backup = await backupAffectedRows(prisma);
    const backupDir = resolve('backups');
    mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = resolve(backupDir, `seo-program-before-${stamp}.json`);
    writeFileSync(backupPath, JSON.stringify(backup, null, 2), 'utf8');
    console.log(`Sauvegarde écrite : ${backupPath}`);

    const result = await applySeoProgram(prisma);
    console.log(
      `SEO program appliqué (idempotent) : ${result.pagesUnhidden} guides réindexés, ` +
        `${backup.products.length} produits et ${backup.categories.length} catégories traités.`
    );
  } finally {
    await prisma.$disconnect();
  }
}
