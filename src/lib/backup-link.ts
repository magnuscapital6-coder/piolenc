/**
 * Lien de téléchargement d'une sauvegarde, valable sans connexion.
 *
 * La sauvegarde hebdomadaire part par e-mail : le lien qu'elle contient doit
 * fonctionner sur un téléphone ou une autre machine, sans session ouverte dans
 * le backoffice. Le jeton est donc autonome et signé (HMAC-SHA256 avec
 * `NEXTAUTH_SECRET`) : il porte sa date d'expiration, et le serveur refuse tout
 * jeton expiré ou fabriqué ailleurs. Aucun secret ne circule dans l'e-mail.
 */

import crypto from 'node:crypto';

/** Durée de validité du lien : le temps de couvrir une semaine d'absence. */
export const BACKUP_LINK_TTL_DAYS = 7;

const TOKEN_PREFIX = 'catalogue-backup';

function secret(): string | null {
  const value = process.env.NEXTAUTH_SECRET;
  return value && value.length > 0 ? value : null;
}

function signature(expiresAtSeconds: number, key: string): string {
  return crypto
    .createHmac('sha256', key)
    .update(`${TOKEN_PREFIX}:${expiresAtSeconds}`)
    .digest('hex');
}

export interface BackupToken {
  token: string;
  expiresAt: Date;
}

/** Fabrique un jeton signé expirant dans `ttlDays` jours. */
export function createBackupToken(now = new Date(), ttlDays = BACKUP_LINK_TTL_DAYS): BackupToken {
  const key = secret();
  if (!key) {
    throw new Error('NEXTAUTH_SECRET est requis pour signer le lien de sauvegarde');
  }
  const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000);
  const expiresAtSeconds = Math.floor(expiresAt.getTime() / 1000);
  return {
    token: `${expiresAtSeconds}.${signature(expiresAtSeconds, key)}`,
    expiresAt,
  };
}

export type BackupTokenVerdict =
  | { ok: true; expiresAt: Date }
  | { ok: false; status: 400 | 401 | 403 | 503; reason: string };

/** Vérifie un jeton : présent, bien formé, non expiré, signature valide. */
export function verifyBackupToken(token: string | null, now = new Date()): BackupTokenVerdict {
  const key = secret();
  if (!key) {
    return { ok: false, status: 503, reason: 'Lien de sauvegarde indisponible : NEXTAUTH_SECRET non configuré.' };
  }
  if (!token) {
    return { ok: false, status: 400, reason: 'Jeton de téléchargement manquant.' };
  }

  const separator = token.indexOf('.');
  if (separator <= 0) {
    return { ok: false, status: 401, reason: 'Lien de téléchargement invalide.' };
  }

  const expiresAtSeconds = Number(token.slice(0, separator));
  const provided = token.slice(separator + 1);
  if (!Number.isFinite(expiresAtSeconds) || !/^[0-9a-f]{64}$/i.test(provided)) {
    return { ok: false, status: 401, reason: 'Lien de téléchargement invalide.' };
  }

  const expected = signature(Math.floor(expiresAtSeconds), key);
  const expectedBuffer = Buffer.from(expected, 'hex');
  const providedBuffer = Buffer.from(provided, 'hex');
  const sameLength = expectedBuffer.length === providedBuffer.length;
  if (!sameLength || !crypto.timingSafeEqual(expectedBuffer, providedBuffer)) {
    return { ok: false, status: 401, reason: 'Lien de téléchargement invalide.' };
  }

  const expiresAt = new Date(expiresAtSeconds * 1000);
  if (expiresAt.getTime() <= now.getTime()) {
    return { ok: false, status: 403, reason: 'Ce lien de sauvegarde a expiré : la prochaine sauvegarde hebdomadaire en fournira un nouveau.' };
  }

  return { ok: true, expiresAt };
}

/** Adresse publique du téléchargement, telle qu'elle apparaît dans l'e-mail. */
export function buildBackupDownloadUrl(token: string, origin: string): string {
  return `${origin.replace(/\/+$/, '')}/api/catalogue-backup/download?token=${encodeURIComponent(token)}`;
}
