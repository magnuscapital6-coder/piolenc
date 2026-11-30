import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { buildCatalogueSnapshot } from '@/lib/catalogue-snapshot';
import { BACKUP_LINK_TTL_DAYS, buildBackupDownloadUrl, createBackupToken } from '@/lib/backup-link';
import { dispatchTransactionalEmail } from '@/lib/email';
import { getSiteSettings } from '@/lib/settings';
import { getSiteUrl } from '@/lib/site-url';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Sauvegarde hebdomadaire automatique du catalogue, déclenchée par le cron de
 * l'hébergement (voir `vercel.json`).
 *
 * L'e-mail emporte le CSV en pièce jointe — quelques dizaines de Ko, toujours
 * accepté — et un lien signé vers l'archive complète, images comprises. Les
 * 33 Mo de visuels ne peuvent pas passer en pièce jointe (Gmail s'arrête à
 * 25 Mo, et l'encodage base64 gonfle encore le message) : le lien évite un
 * échec silencieux le jour où le catalogue grossit.
 *
 * La tâche est protégée par `CRON_SECRET` : sans lui, n'importe qui pourrait
 * déclencher des envois d'e-mails en série. Absent de l'environnement, la route
 * refuse de s'exécuter plutôt que de s'ouvrir.
 */

/** Comparaison à durée constante : un secret ne se devine pas caractère par caractère. */
function sameSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Lundi de la semaine en cours (UTC) : une seule sauvegarde par semaine. */
function weekStamp(now: Date): string {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const weekday = day.getUTCDay() || 7;
  day.setUTCDate(day.getUTCDate() - (weekday - 1));
  return day.toISOString().slice(0, 10);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      {
        error:
          'CRON_SECRET n’est pas configuré : la sauvegarde hebdomadaire refuse de s’exécuter. Renseignez la variable dans l’environnement puis redéployez.',
      },
      { status: 503 }
    );
  }

  const authorization = request.headers.get('authorization') || '';
  if (!sameSecret(authorization, `Bearer ${secret}`)) {
    return NextResponse.json({ error: 'Accès interdit : jeton de tâche planifiée attendu.' }, { status: 401 });
  }

  const now = new Date();
  try {
    const settings = await getSiteSettings();
    const recipient = process.env.BACKUP_EMAIL?.trim() || settings.adminNotificationEmail?.trim();
    if (!recipient) {
      return NextResponse.json(
        { error: 'Aucun destinataire : renseignez BACKUP_EMAIL ou l’e-mail de notification du backoffice.' },
        { status: 503 }
      );
    }

    const snapshot = await buildCatalogueSnapshot(now);
    const localImages = snapshot.imageUrls.filter((url) => !/^https?:\/\//i.test(url) && !url.startsWith('//'));
    const remoteImages = snapshot.imageUrls.length - localImages.length;

    const { token, expiresAt } = createBackupToken(now, BACKUP_LINK_TTL_DAYS);
    const downloadUrl = buildBackupDownloadUrl(token, getSiteUrl());
    const dateLabel = now.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
    const csvKb = formatBytes(Buffer.byteLength(snapshot.csv, 'utf8'));

    const subject = `Sauvegarde hebdomadaire du catalogue — ${dateLabel}`;
    const textContent = [
      `Sauvegarde du catalogue ${settings.siteName} du ${dateLabel}.`,
      '',
      `${snapshot.productCount} fiche(s) produit, ${localImages.length} image(s) référencée(s).`,
      `Le fichier ${snapshot.csvFileName} (${csvKb}) est joint à cet e-mail : il se réimporte tel quel.`,
      '',
      `Archive complète (images comprises) : ${downloadUrl}`,
      `Ce lien reste valable ${BACKUP_LINK_TTL_DAYS} jours, jusqu’au ${expiresAt.toLocaleString('fr-FR')}, sans connexion au backoffice.`,
      '',
      'Restauration : Backoffice → Catalogue & Stocks → Import de produits →',
      'choisir l’archive .zip → « Restaurer la sauvegarde (contenus + images) ».',
      ...(remoteImages > 0
        ? ['', `${remoteImages} image(s) sont hébergées sur un autre site et ne sont pas incluses dans l’archive.`]
        : []),
    ].join('\n');

    const htmlContent = `
      <div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#1f2937;line-height:1.55;max-width:600px">
        <h2 style="color:#14532d;margin:0 0 8px">Sauvegarde du catalogue</h2>
        <p style="margin:0 0 16px;color:#4b5563">${dateLabel} — ${settings.siteName}</p>
        <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 16px">
          <tr><td style="padding:4px 12px 4px 0;color:#4b5563">Fiches produit</td><td><strong>${snapshot.productCount}</strong></td></tr>
          <tr><td style="padding:4px 12px 4px 0;color:#4b5563">Images référencées</td><td><strong>${localImages.length}</strong></td></tr>
          <tr><td style="padding:4px 12px 4px 0;color:#4b5563">Pièce jointe</td><td><strong>${snapshot.csvFileName}</strong> (${csvKb})</td></tr>
        </table>
        <p style="margin:0 0 12px">
          <a href="${downloadUrl}" style="display:inline-block;background:#14532d;color:#ffffff;text-decoration:none;padding:11px 18px;border-radius:6px;font-weight:600">
            Télécharger l’archive complète
          </a>
        </p>
        <p style="margin:0 0 16px;color:#6b7280;font-size:13px">
          Archive ZIP avec le CSV et les fichiers d’images. Lien valable ${BACKUP_LINK_TTL_DAYS} jours,
          jusqu’au <strong>${expiresAt.toLocaleString('fr-FR')}</strong>, sans connexion au backoffice.
        </p>
        <p style="margin:0;color:#6b7280;font-size:13px">
          Le fichier CSV joint se réimporte tel quel : Backoffice → Catalogue &amp; Stocks → Import de produits.
        </p>
        ${
          remoteImages > 0
            ? `<p style="margin:12px 0 0;color:#92400e;font-size:13px">${remoteImages} image(s) hébergées sur un autre site ne sont pas incluses dans l’archive.</p>`
            : ''
        }
      </div>
    `.trim();

    const email = await dispatchTransactionalEmail({
      // Identifiant hors des 9 modèles de commande : cet envoi n'est rattaché à aucune commande.
      templateId: 20,
      recipientEmail: recipient,
      subject,
      htmlContent,
      textContent,
      // Une seule sauvegarde par semaine, même si la tâche est relancée.
      idempotencyKey: `catalogue-backup-${weekStamp(now)}`,
      attachments: [
        {
          filename: snapshot.csvFileName,
          content: Buffer.from(snapshot.csv, 'utf8'),
          contentType: 'text/csv; charset=utf-8',
        },
      ],
    });

    return NextResponse.json(
      {
        success: email.success,
        recipient,
        products: snapshot.productCount,
        images: localImages.length,
        remoteImages,
        csvBytes: Buffer.byteLength(snapshot.csv, 'utf8'),
        linkExpiresAt: expiresAt.toISOString(),
        email: { status: email.status, message: email.message },
        ...(email.error ? { error: email.error } : {}),
      },
      { status: email.success ? 200 : 500 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Sauvegarde hebdomadaire impossible' },
      { status: 500 }
    );
  }
}
