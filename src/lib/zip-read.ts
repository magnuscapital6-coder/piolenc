/**
 * Lecture d'archives ZIP, pendant du writer de `zip.ts`.
 *
 * L'archive de sauvegarde est ouverte dans le navigateur : c'est là que se
 * trouve le fichier choisi par l'opérateur, et c'est ce qui permet de n'envoyer
 * au serveur que les visuels réellement manquants (une archive complète fait
 * 27 Mo, au-delà de ce qu'une requête peut porter).
 *
 * Deux méthodes de compression sont acceptées : « stored » (celle que produit
 * notre propre export) et « deflate » (celle des outils du système quand
 * l'archive a été rezippée à la main). ZIP64 est refusé explicitement plutôt que
 * mal interprété.
 */

import { crc32, normaliseZipPath } from './zip';

export interface ZipArchiveEntry {
  /** Chemin normalisé dans l'archive (séparateurs `/`, sans remontée de dossier). */
  path: string;
  data: Uint8Array;
}

export interface ZipReadFailure {
  path: string;
  reason: string;
}

export interface ZipReadResult {
  entries: ZipArchiveEntry[];
  failures: ZipReadFailure[];
}

const END_OF_DIRECTORY_SIGNATURE = 0x06054b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;

const STORED_METHOD = 0;
const DEFLATE_METHOD = 8;

/** Garde-fous : une archive de sauvegarde reste modeste, une archive piégée non. */
const MAX_ENTRIES = 5000;
const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 500 * 1024 * 1024;

function findEndOfDirectory(view: DataView): number {
  const minimum = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let offset = view.byteLength - 22; offset >= minimum; offset -= 1) {
    if (view.getUint32(offset, true) === END_OF_DIRECTORY_SIGNATURE) return offset;
  }
  throw new Error('Fichier non reconnu comme une archive ZIP (fin de répertoire introuvable)');
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Compression « deflate » non prise en charge par ce navigateur');
  }
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readZipArchive(input: Uint8Array): Promise<ZipReadResult> {
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const decoder = new TextDecoder('utf-8');
  const endOfDirectory = findEndOfDirectory(view);

  const entryCount = view.getUint16(endOfDirectory + 10, true);
  const centralSize = view.getUint32(endOfDirectory + 12, true);
  const centralOffset = view.getUint32(endOfDirectory + 16, true);

  if (entryCount === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error('Archive ZIP64 non prise en charge : recompressez-la en ZIP classique');
  }
  if (entryCount > MAX_ENTRIES) {
    throw new Error(`Archive refusée : ${entryCount} entrées (maximum ${MAX_ENTRIES})`);
  }

  const entries: ZipArchiveEntry[] = [];
  const failures: ZipReadFailure[] = [];
  let offset = centralOffset;
  let totalBytes = 0;

  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > input.length || view.getUint32(offset, true) !== CENTRAL_HEADER_SIGNATURE) {
      failures.push({ path: `entrée ${index + 1}`, reason: 'répertoire central illisible' });
      break;
    }

    const method = view.getUint16(offset + 10, true);
    const expectedCrc = view.getUint32(offset + 16, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    // Les outils Windows peuvent écrire des antislashs : on normalise avant de
    // chercher à distinguer un dossier d'un fichier.
    const rawName = decoder.decode(input.subarray(offset + 46, offset + 46 + nameLength)).replace(/\\/g, '/');
    const name = normaliseZipPath(rawName);

    offset += 46 + nameLength + extraLength + commentLength;

    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      failures.push({ path: name, reason: 'entrée ZIP64 non prise en charge' });
      continue;
    }
    // Les entrées de dossier (`…/`) n'ont pas de contenu : certains outils en
    // écrivent une par répertoire, et la normalisation du chemin leur retire
    // justement le `/` final, d'où le test sur le nom d'origine.
    if (!name || rawName.endsWith('/')) continue;

    try {
      if (localOffset + 30 > input.length || view.getUint32(localOffset, true) !== LOCAL_HEADER_SIGNATURE) {
        throw new Error('entête locale illisible');
      }
      const localNameLength = view.getUint16(localOffset + 26, true);
      const localExtraLength = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      if (dataStart + compressedSize > input.length) {
        throw new Error('données tronquées');
      }

      const compressed = input.subarray(dataStart, dataStart + compressedSize);
      let data: Uint8Array;
      if (method === STORED_METHOD) {
        data = new Uint8Array(compressed);
      } else if (method === DEFLATE_METHOD) {
        data = await inflateRaw(compressed);
      } else {
        throw new Error(`compression non prise en charge (méthode ${method})`);
      }

      if (data.length > MAX_ENTRY_BYTES) {
        throw new Error(`entrée trop volumineuse (${Math.round(data.length / 1024)} Ko)`);
      }
      if (uncompressedSize !== data.length) {
        throw new Error(`taille annoncée ${uncompressedSize} octets, contenu réel ${data.length}`);
      }
      if (crc32(data) !== expectedCrc) {
        throw new Error('fichier corrompu (contrôle d’intégrité CRC32 en échec)');
      }

      totalBytes += data.length;
      if (totalBytes > MAX_TOTAL_BYTES) {
        throw new Error(`archive trop volumineuse (plus de ${Math.round(MAX_TOTAL_BYTES / 1024 / 1024)} Mo décompressés)`);
      }

      entries.push({ path: name, data });
    } catch (error: any) {
      failures.push({ path: name, reason: error?.message || 'entrée illisible' });
    }
  }

  if (entries.length === 0 && failures.length === 0) {
    throw new Error('Archive vide : aucun fichier exploitable');
  }

  return { entries, failures };
}
