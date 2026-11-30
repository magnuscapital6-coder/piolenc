/**
 * Visuels du catalogue restaurés depuis une archive de sauvegarde.
 *
 * Trois chemins désignent la même photo, et il importe de ne pas les confondre :
 *  - le chemin dans l'archive : `public/images/products/photo.webp` ;
 *  - l'URL écrite dans le CSV : `/images/products/photo.webp`, servie en
 *    statique tant que le fichier est livré avec le site ;
 *  - la clé de stockage en base : `products/photo.webp`, servie par
 *    `/media/products/photo.webp` quand aucun fichier du déploiement ne
 *    répond à l'URL d'origine.
 *
 * Ce module ne contient que ces conversions et la validation associée : il est
 * partagé par la route qui stocke les images, celle qui les sert, et le
 * lecteur d'archive côté navigateur.
 */

/** Types acceptés pour une restauration (le SVG est écarté : un SVG peut porter du script). */
export const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  avif: 'image/avif',
  gif: 'image/gif',
};

/**
 * Préfixes acceptés : les images livrées arrivent par `/images/…`, celles déjà
 * restaurées sont réexportées depuis `/media/…`. Les deux donnent la même clé. */
export const CATALOG_IMAGE_PREFIXES = ['images/', 'media/'] as const;

/** Préfixe public des images restaurées. */
export const MEDIA_URL_PREFIX = '/media/';

export function extensionOf(path: string): string {
  const last = path.split('/').pop() ?? '';
  const dot = last.lastIndexOf('.');
  return dot === -1 ? '' : last.slice(dot + 1).toLowerCase();
}

export function mimeForImagePath(path: string): string | null {
  return IMAGE_MIME_BY_EXTENSION[extensionOf(path)] ?? null;
}

/**
 * Normalise et valide une clé de stockage : ordre des segments conservé, aucune
 * remontée de dossier, aucun segment vide, extension connue. Renvoie `null` pour
 * tout le reste, ce qui permet aux routes de refuser un chemin douteux sans
 * jamais écrire ni lire hors du périmètre prévu.
 */
export function normaliseImageKey(raw: string): string | null {
  if (!raw || raw.length > 240) return null;
  const unified = raw.replace(/\\/g, '/').trim();
  if (unified.startsWith('/')) return null;
  const segments = unified.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return null;
  if (segments.some((segment) => !/^[A-Za-z0-9._@-]+$/.test(segment))) return null;
  if (!mimeForImagePath(unified)) return null;
  return segments.join('/');
}

/** URL publique d'un visuel stocké. */
export function mediaUrlFor(key: string): string {
  return `${MEDIA_URL_PREFIX}${key}`;
}

export interface ArchiveImageTarget {
  /** Clé de stockage en base. */
  key: string;
  /** URL écrite par l'export dans le CSV du catalogue. */
  originalUrl: string;
  /** URL servie une fois l'image restaurée en base. */
  storedUrl: string;
  mimeType: string;
}

/**
 * Chemin d'entrée d'archive → cible de restauration. Le préfixe `public/` est
 * facultatif : une archive recomposée à la main peut ranger les photos sous
 * `images/…` directement.
 */
export function imageTargetFromArchivePath(archivePath: string): ArchiveImageTarget | null {
  const cleaned = archivePath.replace(/\\/g, '/').replace(/^\.\//, '');
  const withoutPublic = cleaned.startsWith('public/') ? cleaned.slice('public/'.length) : cleaned;
  const prefix = CATALOG_IMAGE_PREFIXES.find((candidate) => withoutPublic.startsWith(candidate));
  if (!prefix) return null;
  const key = normaliseImageKey(withoutPublic.slice(prefix.length));
  if (!key) return null;
  return {
    key,
    originalUrl: `/${withoutPublic}`,
    storedUrl: mediaUrlFor(key),
    mimeType: mimeForImagePath(key) as string,
  };
}

/** Vrai pour une adresse hébergée ailleurs : jamais présente dans l'archive. */
export function isRemoteImageUrl(url: string): boolean {
  return /^https?:\/\//i.test(url) || url.startsWith('//');
}
