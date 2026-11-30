import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { normaliseImageKey } from '@/lib/catalog-image';

export const dynamic = 'force-dynamic';

/**
 * Sert un visuel restauré depuis une archive de sauvegarde.
 *
 * Les photos livrées avec le site restent servies en statique depuis
 * `public/images/` : cette route ne répond que pour les images absentes du
 * déploiement, conservées en base par `POST /api/admin/catalog-images`. Les deux
 * espaces d'URL sont volontairement distincts (`/media/…` contre `/images/…`) :
 * une route attrape-tout placée sous `/images/…` entrerait en concurrence avec
 * les fichiers du dossier public, et rien ne garantit lequel des deux répond.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string[] }> }) {
  const { file } = await params;
  const key = normaliseImageKey((file ?? []).join('/'));
  if (!key) {
    return new NextResponse('Chemin d’image invalide', { status: 400 });
  }

  const image = await prisma.catalogImage.findUnique({
    where: { path: key },
    select: { bytes: true, mimeType: true, byteSize: true, updatedAt: true },
  });

  if (!image) {
    return new NextResponse('Image introuvable', { status: 404 });
  }

  // Copie dans un tableau lié à un `ArrayBuffer` : c'est la forme que la
  // plateforme accepte comme corps de réponse, et elle borne le type renvoyé
  // par Prisma (un `Buffer` partage sa mémoire avec le pool du moteur).
  return new NextResponse(new Uint8Array(image.bytes), {
    status: 200,
    headers: {
      'Content-Type': image.mimeType,
      'Content-Length': String(image.byteSize),
      // Une restauration peut remplacer un visuel sous la même clé : le cache
      // reste court pour que la nouvelle version apparaisse sans purge manuelle.
      'Cache-Control': 'public, max-age=3600',
      'Last-Modified': image.updatedAt.toUTCString(),
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
