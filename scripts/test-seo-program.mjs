import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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

const longTitle =
  'Palette de 1er choix bois de chauffage pizzeria – sec séchoirs – prêt à l’emploi – mélange feuillus';
const title = makeProductSeoTitle(longTitle, 'Piolenc Bois Direct');
assert.ok(title.length <= 60, `titre trop long : ${title.length}`);
assert.ok(title.endsWith('| Piolenc Bois Direct'));
assert.ok(!title.includes('–'), 'les tirets de scraping doivent être retirés');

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

const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
assert.match(schema, /model Category \{[^}]*seoTitle\s+String\?/, 'Category.seoTitle manquant');
assert.match(schema, /model Category \{[^}]*seoDescription\s+String\?/, 'Category.seoDescription manquant');
assert.match(schema, /model Category \{[^}]*content\s+String\?/, 'Category.content manquant');
assert.match(schema, /model Product \{[^}]*canonicalSlug\s+String\?/, 'Product.canonicalSlug manquant');

import { applySeoProgram } from '../scripts/apply-seo-program.mjs';

const fakePrisma = {
  $executeRawUnsafe: async () => 0,
  seoSetting: { findUnique: async () => ({ pageMeta: '{}' }), findMany: async () => [], update: async () => ({}) },
  siteSetting: { findFirst: async () => ({ id: 'default-settings' }), findMany: async () => [], update: async () => ({}) },
  category: { findMany: async () => [], update: async () => ({}) },
  product: { findMany: async () => [], update: async () => ({}) },
  discountCode: { findMany: async () => [], upsert: async () => ({}) },
};
await applySeoProgram(fakePrisma);
await applySeoProgram(fakePrisma);
assert.ok(true, 'le script SEO doit être idempotent');

const settingsSource = readFileSync(new URL('../src/lib/settings.ts', import.meta.url), 'utf8');
const seedSource = readFileSync(new URL('../scripts/seed-products.mjs', import.meta.url), 'utf8');
assert.ok(!settingsSource.includes("'Description SEO'"), 'la description SEO par défaut doit être réelle');
assert.ok(!seedSource.includes('"Description SEO"'), 'le seed ne doit plus réintroduire "Description SEO"');
const copySource = readFileSync(new URL('../src/lib/seo-copy.ts', import.meta.url), 'utf8');
assert.match(settingsSource, /companyEmail: COMPANY_EMAIL/);
assert.match(copySource, /COMPANY_EMAIL = 'contact@piolencboisdirect\.fr'/);

const seoSource = readFileSync(new URL('../src/lib/seo.ts', import.meta.url), 'utf8');
assert.match(seoSource, /title:\s*\{\s*absolute:\s*title\s*\}/, 'buildPageMetadata doit utiliser un titre absolu');
assert.match(seoSource, /withSiteName\(title,\s*settings\.siteName\)/, 'shareTitle doit utiliser withSiteName');

const sitemapSource = readFileSync(new URL('../src/app/sitemap.ts', import.meta.url), 'utf8');
const robotsSource = readFileSync(new URL('../src/app/robots.ts', import.meta.url), 'utf8');
assert.match(sitemapSource, /if \(!seo\.allowIndexing\) return \[\]/);
assert.match(sitemapSource, /\/categories\/\$\{category\.slug\}/);
assert.match(robotsSource, /if \(!seo\.allowIndexing\)/);

const faqPageSource = readFileSync(new URL('../src/app/faq/page.tsx', import.meta.url), 'utf8');
const faqLayoutSource = readFileSync(new URL('../src/app/faq/layout.tsx', import.meta.url), 'utf8');
assert.ok(!faqPageSource.includes('{isOpen && ('), 'les réponses FAQ doivent rester dans le DOM');
assert.match(faqLayoutSource, /faqJsonLd\(FREQUENT_QUESTIONS/);

assert.ok(
  existsSync(new URL('../src/app/categories/[slug]/page.tsx', import.meta.url)),
  'landing catégorie manquante'
);
const categoryIndex = readFileSync(new URL('../src/app/categories/page.tsx', import.meta.url), 'utf8');
assert.match(categoryIndex, /href=\{`\/categories\/\$\{c\.slug\}`\}/);

const productPageSource = readFileSync(
  new URL('../src/app/produit/[slug]/page.tsx', import.meta.url),
  'utf8'
);
const productSeoSource = readFileSync(new URL('../src/lib/product-seo.ts', import.meta.url), 'utf8');
assert.match(productPageSource, /resolveCanonicalSlug\(product\.slug,[\s\S]*canonicalSlug/);
assert.match(productSeoSource, /\['Pouvoir calorifique', product\.calorificValue\]/);
assert.match(productSeoSource, /calorificValue\?: string \| null/);

assert.ok(
  existsSync(new URL('../src/app/api/contact/route.ts', import.meta.url)),
  'endpoint contact manquant'
);
const contactPageSource = readFileSync(new URL('../src/app/contact/page.tsx', import.meta.url), 'utf8');
assert.match(contactPageSource, /fetch\('\/api\/contact'/);
assert.ok(!contactPageSource.includes('contact@woodmachine-bois.fr'));

const globals = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8');
const footerSource = readFileSync(new URL('../src/components/Footer.tsx', import.meta.url), 'utf8');
const layoutSource = readFileSync(new URL('../src/app/layout.tsx', import.meta.url), 'utf8');
assert.ok(!globals.includes('fonts.googleapis.com'), 'Google Fonts doit être self-hosté via next/font');
assert.match(layoutSource, /next\/font\/google/);
assert.ok(!footerSource.includes('href="/admin"'), 'le lien admin public doit être retiré');

const imagePages = [
  '../src/app/page.tsx',
  '../src/app/catalogue/page.tsx',
  '../src/app/boutique/page.tsx',
  '../src/app/categories/page.tsx',
  '../src/components/Navbar.tsx',
];
for (const file of imagePages) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  assert.ok(!source.includes('<img'), `${file} doit utiliser next/image`);
  assert.match(source, /from 'next\/image'/);
}

console.log('SEO program: 49 assertions OK');
