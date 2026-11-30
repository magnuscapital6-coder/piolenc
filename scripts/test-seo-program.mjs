import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

console.log('SEO program: 17 assertions OK');
