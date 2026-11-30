/**
 * Restauration d'une sauvegarde du catalogue depuis son archive ZIP, en une
 * seule opération côté opérateur.
 *
 * Déroulé : l'archive est lue dans le navigateur, les visuels **absents du
 * site** sont envoyés par lots au serveur (qui les conserve en base), les URL
 * d'images du CSV sont réécrites vers `/media/…` pour ces visuels, puis le CSV
 * est confié à l'import de produits existant — celui-là même qui sait mettre à
 * jour une fiche au lieu d'en créer une copie.
 *
 * Les visuels déjà livrés avec le site ne sont ni envoyés ni réécrits : leurs
 * fichiers font partie du déploiement, et c'est eux qui servent les pages.
 */

import { imageTargetFromArchivePath, isRemoteImageUrl, type ArchiveImageTarget } from './catalog-image';
import { readZipArchive, type ZipReadFailure } from './zip-read';

export type RestorePhase = 'lecture' | 'images' | 'catalogue';

export interface RestoreProgress {
  phase: RestorePhase;
  done: number;
  total: number;
  current: string;
}

export interface RestoreOptions {
  archive: Uint8Array;
  /** Origine absolue pour les appels (utile aux tests) ; vide = URLs relatives. */
  origin?: string;
  fetchImpl?: typeof fetch;
  onProgress?: (progress: RestoreProgress) => void;
}

export interface RestoreReport {
  csvName: string;
  archiveBytes: number;
  images: {
    inArchive: number;
    /** Visuels déjà servis par un fichier du déploiement. */
    alreadyDelivered: string[];
    /** Visuels déjà conservés sur le serveur (seule l'adresse du CSV change). */
    alreadyStored: string[];
    /** Visuels enregistrés par cette restauration. */
    restored: { path: string; url: string; byteSize: number }[];
    rejected: { path: string; reason: string }[];
    /** Images citées par le CSV qu'on ne peut ni servir ni restaurer. */
    missing: string[];
    /** Images hébergées sur un autre site, jamais présentes dans l'archive. */
    remote: string[];
    /** Images de l'archive que le CSV ne réclame pas : laissées de côté. */
    ignored: string[];
  };
  products: {
    created: number;
    updated: number;
    failed: number;
    categories: string[];
    results: any[];
  };
  /** Entrées d'archive illisibles (fichier corrompu, compression inconnue...). */
  failures: ZipReadFailure[];
  notes: string[];
}

/** Marge sous la limite de corps de requête de l'hébergement (4,5 Mo). */
export const MAX_BATCH_BYTES = 3 * 1024 * 1024;
export const MAX_BATCH_FILES = 40;

const CSV_PATTERN = /\.csv$/i;
const PREFERRED_CSV_PATTERN = /^catalogue-produits.*\.csv$/i;
const IMAGE_REFERENCE_PATTERN = /\/(?:images|media)\/[^\s|;"'<>()]+\.(?:webp|jpe?g|png|avif|gif)/gi;

function resolveUrl(origin: string, path: string): string {
  if (!origin) return path;
  return `${origin.replace(/\/+$/, '')}${path}`;
}

/**
 * Le visuel d'origine répond-il déjà, servi par un fichier du déploiement ?
 *
 * Une erreur réseau ou un 5xx isolé ne doit pas faire passer une image présente
 * pour introuvable (le rapport annoncerait alors des visuels manquants sur un
 * site qui les sert très bien) : on retente une fois. Un 404, lui, est ferme.
 */
async function isAlreadyServed(doFetch: typeof fetch, url: string): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await doFetch(url, { method: 'HEAD' });
      if (response.ok) return true;
      if (response.status !== 429 && response.status < 500) return false;
    } catch {
      /* réseau indisponible : seconde tentative */
    }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return false;
}

export async function restoreCatalogueBackup(options: RestoreOptions): Promise<RestoreReport> {
  const doFetch = options.fetchImpl ?? fetch;
  const origin = options.origin ?? '';
  const progress = options.onProgress;

  progress?.({ phase: 'lecture', done: 0, total: 1, current: 'archive' });
  const { entries, failures } = await readZipArchive(options.archive);

  // Le cœur d'une sauvegarde est son CSV : sans lui, il n'y a rien à restaurer.
  const csvEntry =
    entries.find((entry) => !entry.path.includes('/') && PREFERRED_CSV_PATTERN.test(entry.path)) ??
    entries.find((entry) => PREFERRED_CSV_PATTERN.test(entry.path)) ??
    entries.find((entry) => !entry.path.includes('/') && CSV_PATTERN.test(entry.path)) ??
    entries.find((entry) => CSV_PATTERN.test(entry.path));

  if (!csvEntry) {
    throw new Error(
      'Aucun fichier CSV de catalogue dans cette archive : attendu, à la racine, le fichier produit par « Sauvegarde complète (.zip) »'
    );
  }
  progress?.({ phase: 'lecture', done: 1, total: 1, current: csvEntry.path });

  const csvText = new TextDecoder('utf-8').decode(csvEntry.data);
  const referenced = new Set<string>([...csvText.matchAll(IMAGE_REFERENCE_PATTERN)].map((match) => match[0]));

  // Un même visuel peut apparaître plusieurs fois (plusieurs fiches, plusieurs
  // tailles d'archive) : la dernière entrée gagne. Seules les images que le CSV
  // réclame sont restaurées : le reste de l'archive (visuels d'anciennes fiches
  // supprimées) n'a pas à encombrer le serveur.
  const targetByKey = new Map<string, ArchiveImageTarget>();
  const targetByUrl = new Map<string, ArchiveImageTarget>();
  const dataByKey = new Map<string, Uint8Array>();
  const ignored: string[] = [];
  for (const entry of entries) {
    const target = imageTargetFromArchivePath(entry.path);
    if (!target) continue;
    const url = referenced.has(target.originalUrl) ? target.originalUrl : referenced.has(target.storedUrl) ? target.storedUrl : null;
    if (!url) {
      ignored.push(entry.path);
      continue;
    }
    targetByKey.set(target.key, target);
    targetByUrl.set(url, target);
    dataByKey.set(target.key, entry.data);
  }

  // On interroge **toutes** les URL citées, pas seulement celles de l'archive :
  // une image peut manquer de l'archive (sous-dossier non embarqué par une
  // ancienne sauvegarde) tout en étant parfaitement servie par le site. Elle ne
  // doit alors être ni renvoyée, ni annoncée comme introuvable.
  const total = referenced.size;
  const alreadyDelivered: string[] = [];
  const alreadyStored: string[] = [];
  const missing: string[] = [];
  const pending: { target: ArchiveImageTarget; data: Uint8Array }[] = [];
  const rejected: { path: string; reason: string }[] = [];

  for (const [index, url] of [...referenced].entries()) {
    progress?.({ phase: 'images', done: index, total, current: url });
    if (await isAlreadyServed(doFetch, resolveUrl(origin, url))) {
      alreadyDelivered.push(url);
      continue;
    }

    const target = targetByUrl.get(url);
    if (!target) {
      missing.push(url);
      continue;
    }

    // Déjà en base sous la même clé (restauration précédente, même visuel
    // réimporté) : inutile de retéléverser les octets, il suffit de réécrire
    // l'adresse du CSV pour que la fiche pointe vers le visuel déjà servi.
    if (url !== target.storedUrl && (await isAlreadyServed(doFetch, resolveUrl(origin, target.storedUrl)))) {
      alreadyStored.push(url);
      continue;
    }

    const data = dataByKey.get(target.key);
    if (data) pending.push({ target, data });
    else missing.push(url);
  }

  const restored: { path: string; url: string; byteSize: number }[] = [];
  for (let index = 0; index < pending.length; ) {
    const batch: typeof pending = [];
    let batchBytes = 0;
    while (index < pending.length && batch.length < MAX_BATCH_FILES) {
      const candidate = pending[index];
      if (batch.length > 0 && batchBytes + candidate.data.length > MAX_BATCH_BYTES) break;
      batch.push(candidate);
      batchBytes += candidate.data.length;
      index += 1;
    }

    const form = new FormData();
    form.append('paths', JSON.stringify(batch.map((item) => item.target.key)));
    for (const item of batch) {
      form.append('files', new Blob([item.data as BlobPart], { type: item.target.mimeType }), item.target.key);
    }

    let response: Response;
    try {
      response = await doFetch(resolveUrl(origin, '/api/admin/catalog-images'), { method: 'POST', body: form });
    } catch (error: any) {
      throw new Error(
        `Envoi des images interrompu (${restored.length} image(s) déjà restaurée(s)) : ${
          error?.message || 'réseau injoignable'
        }`
      );
    }

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(
        (payload && payload.error) ||
          `Envoi des images refusé (HTTP ${response.status})${restored.length ? ` après ${restored.length} image(s)` : ''}`
      );
    }

    restored.push(...(payload.stored ?? []));
    rejected.push(...(payload.rejected ?? []));
    progress?.({
      phase: 'images',
      done: Math.min(total, alreadyDelivered.length + alreadyStored.length + restored.length + rejected.length),
      total,
      current: batch[batch.length - 1]?.target.originalUrl ?? 'lot envoyé',
    });
  }

  // Réécriture des seules URL dont les octets vivent désormais sur le serveur :
  // les visuels du déploiement gardent l'adresse écrite par l'export, donc les
  // exports suivants restent stables.
  const rewrites: { from: string; to: string }[] = [];
  for (const image of restored) {
    const target = targetByKey.get(image.path);
    if (target) rewrites.push({ from: target.originalUrl, to: target.storedUrl });
  }
  for (const url of alreadyStored) {
    const target = targetByUrl.get(url);
    if (target) rewrites.push({ from: target.originalUrl, to: target.storedUrl });
  }
  let rewritten = csvText;
  for (const rewrite of rewrites) {
    rewritten = rewritten.split(rewrite.from).join(rewrite.to);
  }

  progress?.({ phase: 'catalogue', done: 0, total: 1, current: csvEntry.path });
  let products: RestoreReport['products'];
  try {
    const response = await doFetch(resolveUrl(origin, '/api/admin/products-import'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv: rewritten }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error((payload && payload.error) || `Import du catalogue refusé (HTTP ${response.status})`);
    }
    products = {
      created: payload.created ?? 0,
      updated: payload.updated ?? 0,
      failed: payload.failed ?? 0,
      categories: payload.categories ?? [],
      results: payload.results ?? [],
    };
  } catch (error: any) {
    throw new Error(
      `Images traitées (${restored.length} restaurée(s)) mais catalogue non importé : ${error?.message || 'échec de l’import'}`
    );
  }
  progress?.({ phase: 'catalogue', done: 1, total: 1, current: csvEntry.path });

  // `missing` a été rempli pendant la vérification : ce sont les URL citées par
  // le CSV qu'on n'a ni sur le site, ni dans l'archive.
  const remote = missing.filter(isRemoteImageUrl);

  const notes: string[] = [];
  if (targetByUrl.size === 0) {
    notes.push('Aucune image dans l’archive : seuls les contenus du catalogue ont été restaurés.');
  }
  if (alreadyDelivered.length > 0) {
    notes.push(
      `${alreadyDelivered.length} image(s) sont déjà livrées avec le site : elles n’ont pas été réimportées (les fichiers du déploiement font foi).`
    );
  }
  if (alreadyStored.length > 0) {
    notes.push(
      `${alreadyStored.length} image(s) étaient déjà enregistrées sur le serveur : seules leurs adresses ont été réécrites.`
    );
  }
  if (rejected.length > 0) {
    notes.push(`${rejected.length} image(s) n’ont pas pu être restaurées.`);
  }
  if (missing.length > 0) {
    notes.push(
      `${missing.length} image(s) citée(s) par le CSV restent introuvables (absentes de l’archive et du site).`
    );
  }
  if (ignored.length > 0) {
    notes.push(
      `${ignored.length} fichier(s) d’image de l’archive ne sont réclamés par aucune fiche du CSV : laissés de côté.`
    );
  }

  return {
    csvName: csvEntry.path,
    archiveBytes: options.archive.length,
    images: {
      inArchive: targetByUrl.size,
      alreadyDelivered,
      alreadyStored,
      restored,
      rejected,
      missing: missing.slice(0, 50),
      remote,
      ignored: ignored.slice(0, 50),
    },
    products,
    failures,
    notes,
  };
}
