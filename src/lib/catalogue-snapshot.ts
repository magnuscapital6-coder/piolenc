/**
 * Sauvegarde du catalogue côté serveur, pour les tâches planifiées.
 *
 * La sauvegarde manuelle se construit dans le navigateur (voir
 * `catalogue-backup.ts`) : c'est ce qui permet de rapatrier 33 Mo d'images sans
 * faire travailler une fonction serverless. Une tâche hebdomadaire n'a pas de
 * navigateur, d'où ce module : il assemble le même CSV et la même archive, à
 * partir de la base et des images réellement servies par le site.
 *
 * L'archive complète reste téléchargée à la demande (lien signé) : 33 Mo ne
 * peuvent pas transiter par une pièce jointe d'e-mail (Gmail plafonne à 25 Mo,
 * et l'encodage base64 gonfle encore le message).
 */

import { prisma } from './prisma';
import { csvRowFromProduct, serialiseProductsToCsv } from './product-csv';
import { archivePathFor } from './catalogue-backup';
import { isRemoteImageUrl } from './catalog-image';
import { createZip, type ZipEntry } from './zip';
import { getSiteUrl } from './site-url';

/** Garde-fou mémoire : même plafond que la sauvegarde du navigateur. */
export const MAX_ARCHIVE_BYTES = 300 * 1024 * 1024;
/** Téléchargements simultanés d'images : assez pour aller vite, assez peu pour ne pas saturer. */
const FETCH_CONCURRENCY = 6;

export interface CatalogueSnapshot {
  csv: string;
  csvFileName: string;
  productCount: number;
  imageUrls: string[];
}

export interface CatalogueArchive {
  archive: Uint8Array;
  fileName: string;
  bytes: number;
  storedImages: number;
  remoteImages: string[];
  missingImages: string[];
}

/** Date du jour au format `AAAA-MM-JJ` (UTC, pour ne pas changer de nom selon le fuseau). */
function dateStamp(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** URL des visuels d'une fiche, tolérante aux valeurs historiques du champ JSON. */
export function imageUrlsOf(product: { images: string }): string[] {
  try {
    const parsed = JSON.parse(product.images || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((url): url is string => typeof url === 'string' && url.trim().length > 0);
  } catch {
    return [];
  }
}

/** CSV réimportable du catalogue complet, et les visuels qu'il cite. */
export async function buildCatalogueSnapshot(now = new Date()): Promise<CatalogueSnapshot> {
  const products = await prisma.product.findMany({
    include: { category: { select: { name: true, slug: true } } },
    orderBy: [{ category: { name: 'asc' } }, { name: 'asc' }],
  });

  const csv = serialiseProductsToCsv(products.map((product) => csvRowFromProduct(product)));
  const imageUrls = [...new Set(products.flatMap((product) => imageUrlsOf(product)).map((url) => url.trim()))];

  return {
    csv,
    csvFileName: `catalogue-produits-${dateStamp(now)}.csv`,
    productCount: products.length,
    imageUrls,
  };
}

/**
 * Archive complète : le CSV **et** les fichiers d'images. Les visuels sont
 * demandés à leurs adresses publiques — celles du déploiement (`/images/…`)
 * comme celles restaurées en base (`/media/…`) — pour que l'archive contienne
 * exactement ce que le site sert aujourd'hui.
 */
export async function buildCatalogueArchive(
  options: {
    now?: Date;
    origin?: string;
    fetchImpl?: typeof fetch;
    snapshot?: CatalogueSnapshot;
  } = {}
): Promise<CatalogueArchive> {
  const now = options.now ?? new Date();
  const origin = (options.origin ?? getSiteUrl()).replace(/\/+$/, '');
  const doFetch = options.fetchImpl ?? fetch;
  const snapshot = options.snapshot ?? (await buildCatalogueSnapshot(now));

  const localUrls = snapshot.imageUrls.filter((url) => !isRemoteImageUrl(url));
  const remoteImages = snapshot.imageUrls.filter(isRemoteImageUrl);

  const fetched = new Map<string, Uint8Array>();
  const missingImages: string[] = [];
  let totalBytes = 0;

  const queue = [...localUrls];
  const worker = async () => {
    for (;;) {
      const url = queue.shift();
      if (!url) return;
      try {
        const response = await doFetch(`${origin}${url.startsWith('/') ? url : `/${url}`}`, {
          signal: AbortSignal.timeout(20000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.length === 0) throw new Error('fichier vide');
        totalBytes += bytes.length;
        if (totalBytes > MAX_ARCHIVE_BYTES) throw new Error('archive trop volumineuse');
        fetched.set(url, bytes);
      } catch {
        missingImages.push(url);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(FETCH_CONCURRENCY, queue.length) }, worker));

  const entries: ZipEntry[] = [
    { path: snapshot.csvFileName, data: new TextEncoder().encode(snapshot.csv), date: now },
  ];
  for (const [url, data] of fetched) {
    entries.push({ path: archivePathFor(url), data, date: now });
  }

  entries.push({
    path: 'LISEZ-MOI.txt',
    data: new TextEncoder().encode(
      [
        `Sauvegarde du catalogue — ${now.toLocaleString('fr-FR')}`,
        '',
        `- ${snapshot.csvFileName} : ${snapshot.productCount} fiche(s) du catalogue.`,
        `- public/… : ${fetched.size} fichier(s) d'images référencés par ces fiches.`,
        '',
        'Restauration : Backoffice → Catalogue & Stocks → Import de produits → choisir',
        'cette archive .zip → « Restaurer la sauvegarde (contenus + images) ».',
        '',
        ...(remoteImages.length
          ? [`${remoteImages.length} image(s) hébergées sur un autre site n'ont pas été téléchargées :`, ...remoteImages.map((url) => `  - ${url}`), '']
          : []),
        ...(missingImages.length
          ? [`${missingImages.length} image(s) n'ont pas pu être lues :`, ...missingImages.map((url) => `  - ${url}`), '']
          : []),
      ].join('\n')
    ),
    date: now,
  });

  const archive = createZip(entries);
  return {
    archive,
    fileName: `sauvegarde-catalogue-${dateStamp(now)}.zip`,
    bytes: archive.length,
    storedImages: fetched.size,
    remoteImages,
    missingImages,
  };
}
