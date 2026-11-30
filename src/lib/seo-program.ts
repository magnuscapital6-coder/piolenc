/**
 * Helpers purs du programme SEO : aucune base de données, aucun React.
 *
 * Ils sont partagés entre les scripts d'application des réglages, les routes
 * Next.js et les tests Node (Node 26 sait retirer les types des fichiers `.ts`).
 */

const SITE_SUFFIX_SEPARATOR = ' | ';

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Ajoute le nom du site sans jamais le doubler, même quand la valeur en base
 * contient déjà le suffixe (cas rencontré sur le site live).
 */
export function withSiteName(title: string, siteName: string, max = 60): string {
  const cleanTitle = normalizeWhitespace(title);
  const suffix = `${SITE_SUFFIX_SEPARATOR}${siteName}`;
  if (!cleanTitle) return siteName;
  if (cleanTitle.endsWith(suffix) || cleanTitle.endsWith(`${suffix}.`)) return cleanTitle;

  const available = max - suffix.length;
  if (available < 12) return cleanTitle.slice(0, max);

  const shortened =
    cleanTitle.length <= available
      ? cleanTitle
      : `${cleanTitle.slice(0, available - 1).trimEnd().replace(/[,;:–—-]+$/, '')}…`;
  return `${shortened}${suffix}`;
}

/** Titre produit lisible, sans tirets de scraping et sous la limite Google. */
export function makeProductSeoTitle(name: string, siteName: string, max = 60): string {
  const compact = normalizeWhitespace(name)
    .replace(/\s*[–—]\s*/g, ' ')
    .replace(/\s+-\s+/g, ' ');
  return withSiteName(compact, siteName, max);
}

const SCRAPING_PATTERNS: Array<[RegExp, string]> = [
  [/Paiement sécurisé\s*/gi, ''],
  [/Longueur de bûches annoncée\s*:\s*(\d+)\s*cm\.?/gi, 'longueur $1 cm.'],
  [/Conditionnement constaté sur la fiche source\s*:[^.]*\.?/gi, ''],
  [/Poids annoncé\s*:[^.]*\.?/gi, ''],
  [/^Description\s*/gi, ''],
];

/** Nettoie les traces de scraping importées dans certaines fiches produit. */
export function cleanScrapingArtifacts(value: string | null | undefined): string {
  if (!value) return '';
  let text = normalizeWhitespace(value);
  for (const [pattern, replacement] of SCRAPING_PATTERNS) {
    text = text.replace(pattern, replacement);
  }
  text = normalizeWhitespace(text);
  if (/^longueur \d+ cm\.?$/i.test(text)) {
    return `Bois de chauffage prêt à l’emploi, ${text}`;
  }
  return text.replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, '');
}

/** Renvoie le slug de la fiche maîtresse quand le produit est un doublon. */
export function resolveCanonicalSlug(slug: string, pairs: Record<string, string>): string {
  return pairs[slug] || slug;
}

/** Données structurées FAQ, alignées sur les questions affichées sur la page. */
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

/** Contenu éditorial minimal mais utile d'une landing catégorie. */
export function categoryContent(categoryName: string, productCount: number): string {
  const count = productCount > 0
    ? `${productCount} référence${productCount > 1 ? 's' : ''}`
    : 'notre sélection';
  return [
    `Retrouvez dans notre rayon « ${categoryName} » ${count} adaptée${productCount > 1 ? 's' : ''} à vos besoins de chauffage.`,
    'Tous nos bois sont sélectionnés pour leur pouvoir calorifique, leur faible taux d’humidité et leur livraison sur palette avec hayon.',
    'Besoin d’aide pour choisir la longueur ou le volume ? Utilisez notre calculateur de quantité ou contactez notre service commercial.',
  ].join('\n\n');
}
