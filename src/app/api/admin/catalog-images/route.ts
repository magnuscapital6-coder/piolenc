import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, hasPermission } from '@/lib/auth';
import { mediaUrlFor, mimeForImagePath, normaliseImageKey } from '@/lib/catalog-image';

export const dynamic = 'force-dynamic';

/**
 * Réception des visuels d'une archive de sauvegarde, par lots.
 *
 * L'archive complète (27 Mo pour le catalogue actuel) ne peut pas être envoyée
 * en une requête : les fonctions de l'hébergement refusent les corps de requête
 * au-delà de 4,5 Mo. Le navigateur lit donc l'archive, n'envoie que les visuels
 * absents du déploiement, et les répartit en lots qui tiennent sous cette
 * limite — d'où plusieurs appels pour une seule opération côté opérateur.
 *
 * Les images arrivent en `multipart/form-data` avec un champ `paths` (JSON, dans
 * le même ordre que les fichiers) et un champ répété `files`, pour éviter
 * l'inflation de 33 % d'un encodage base64.
 */

/** Taille d'une image : les plus lourdes du catalogue pèsent moins de 1 Mo. */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Marge sous la limite de 4,5 Mo imposée aux corps de requête. */
const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
const MAX_IMAGES_PER_REQUEST = 40;

interface StoredImage {
  path: string;
  url: string;
  byteSize: number;
}
interface RejectedImage {
  path: string;
  reason: string;
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user.role, 'products:write')) {
    return NextResponse.json({ error: 'Accès interdit' }, { status: 403 });
  }

  const contentType = request.headers.get('content-type') || '';
  if (!contentType.includes('multipart/form-data')) {
    return NextResponse.json(
      { error: 'Envoi attendu en multipart/form-data (champ « paths » + fichiers)' },
      { status: 400 }
    );
  }

  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (declaredLength > MAX_REQUEST_BYTES) {
    return NextResponse.json(
      { error: `Lot trop volumineux (${Math.round(declaredLength / 1024)} Ko) : répartissez les images en lots plus petits` },
      { status: 413 }
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Formulaire illisible' }, { status: 400 });
  }

  const rawPaths = form.get('paths');
  let paths: unknown;
  try {
    paths = JSON.parse(typeof rawPaths === 'string' ? rawPaths : 'null');
  } catch {
    return NextResponse.json({ error: 'Champ « paths » illisible' }, { status: 400 });
  }
  if (!Array.isArray(paths) || paths.some((entry) => typeof entry !== 'string')) {
    return NextResponse.json({ error: 'Champ « paths » attendu sous forme de liste de chemins' }, { status: 400 });
  }

  const files = form.getAll('files').filter((entry): entry is File => typeof entry === 'object' && entry !== null);
  if (paths.length === 0 || files.length !== paths.length) {
    return NextResponse.json(
      { error: `${paths.length} chemin(s) pour ${files.length} fichier(s) : les deux listes doivent se correspondre` },
      { status: 400 }
    );
  }
  if (files.length > MAX_IMAGES_PER_REQUEST) {
    return NextResponse.json(
      { error: `Lot limité à ${MAX_IMAGES_PER_REQUEST} images` },
      { status: 400 }
    );
  }

  const stored: StoredImage[] = [];
  const rejected: RejectedImage[] = [];
  let totalBytes = 0;

  for (const [index, rawPath] of (paths as string[]).entries()) {
    const key = normaliseImageKey(rawPath);
    if (!key) {
      rejected.push({ path: rawPath, reason: 'chemin refusé (dossier hors catalogue ou format non pris en charge)' });
      continue;
    }

    const file = files[index];
    if (file.size === 0) {
      rejected.push({ path: key, reason: 'fichier vide' });
      continue;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      rejected.push({ path: key, reason: `image trop lourde (${Math.round(file.size / 1024)} Ko)` });
      continue;
    }
    if (totalBytes + file.size > MAX_REQUEST_BYTES) {
      rejected.push({ path: key, reason: 'au-delà de la taille maximale d’un lot' });
      continue;
    }

    try {
      const bytes = Buffer.from(new Uint8Array(await file.arrayBuffer()));
      const mimeType = mimeForImagePath(key);
      if (!mimeType) {
        rejected.push({ path: key, reason: 'format d’image non pris en charge' });
        continue;
      }

      await prisma.catalogImage.upsert({
        where: { path: key },
        create: { path: key, mimeType, byteSize: bytes.length, bytes },
        update: { mimeType, byteSize: bytes.length, bytes },
      });

      totalBytes += bytes.length;
      stored.push({ path: key, url: mediaUrlFor(key), byteSize: bytes.length });
    } catch (error: any) {
      rejected.push({ path: key, reason: error?.message || 'écriture impossible' });
    }
  }

  return NextResponse.json({
    success: rejected.length === 0,
    storedCount: stored.length,
    rejectedCount: rejected.length,
    stored,
    rejected,
  });
}
