import { NextResponse } from 'next/server';
import { buildCatalogueArchive } from '@/lib/catalogue-snapshot';
import { verifyBackupToken } from '@/lib/backup-link';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
/** Une archive complète demande quelques dizaines de secondes : on garde la marge maximale. */
export const maxDuration = 60;

/**
 * Téléchargement de l'archive complète depuis le lien de la sauvegarde
 * hebdomadaire.
 *
 * Pas de session ici, volontairement : le lien part par e-mail et doit
 * fonctionner depuis n'importe quel appareil. L'autorisation vient du jeton
 * signé (voir `backup-link.ts`), qui porte sa date d'expiration et ne peut pas
 * être fabriqué sans `NEXTAUTH_SECRET`.
 */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get('token');
  const verdict = verifyBackupToken(token);

  if (!verdict.ok) {
    return NextResponse.json({ error: verdict.reason }, { status: verdict.status });
  }

  try {
    const archive = await buildCatalogueArchive();
    return new NextResponse(new Uint8Array(archive.archive), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${archive.fileName}"`,
        'Content-Length': String(archive.bytes),
        // Une sauvegarde n'a rien à faire dans un cache partagé.
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Construction de l’archive impossible' },
      { status: 500 }
    );
  }
}
