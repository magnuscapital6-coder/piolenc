/**
 * Applique la migration additive qui crée la table des visuels restaurés
 * (CatalogImage), utilisée par l'import d'une archive de sauvegarde.
 *
 * La base Neon n'est pas mise à jour par `prisma migrate deploy` dans ce
 * projet : cette commande rejoue le SQL de
 *   prisma/migrations/20261027120000_catalog_image/migration.sql
 * de façon idempotente et affiche l'état de la table avant / après.
 * Aucune donnée existante n'est touchée : la table est nouvelle et vide.
 *
 *   node scripts/apply-catalog-image-table.mjs
 */
// Meme ordre de priorite que Next.js : .env.local puis .env.
for (const file of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // fichier absent : on passe au suivant
  }
}

const { PrismaClient } = await import('@prisma/client');
const prisma = new PrismaClient();

const describeTable = () =>
  prisma.$queryRawUnsafe(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'CatalogImage'`
  );

const describeColumns = () =>
  prisma.$queryRawUnsafe(
    `SELECT column_name, data_type, is_nullable
     FROM information_schema.columns
     WHERE table_name = 'CatalogImage'
     ORDER BY ordinal_position`
  );

console.log('=== Table CatalogImage ===');
const before = await describeTable();
console.log('avant :', before.length > 0 ? 'présente' : 'absente');

if (before.length === 0) {
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "CatalogImage" (
    "path" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "bytes" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CatalogImage_pkey" PRIMARY KEY ("path")
  )`);
  console.log('CREATE TABLE exécuté.');
}

// L'index n'a pas de variante « IF NOT EXISTS » portable : on teste le
// catalogue système avant de le créer.
await prisma.$executeRawUnsafe(`DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'CatalogImage_updatedAt_idx'
  ) THEN
    CREATE INDEX "CatalogImage_updatedAt_idx" ON "CatalogImage"("updatedAt");
  END IF;
END $$;`);

const after = await describeTable();
const columns = await describeColumns();
const rows = await prisma.$queryRawUnsafe('SELECT COUNT(*)::int AS total FROM "CatalogImage"');

console.log('après :', after.length > 0 ? 'présente' : 'TOUJOURS ABSENTE');
console.log('colonnes :', columns.map((column) => `${column.column_name}:${column.data_type}${column.is_nullable === 'NO' ? ' NOT NULL' : ''}`).join(', '));
console.log('lignes :', rows[0]?.total ?? 0);

await prisma.$disconnect();
process.exit(after.length > 0 && columns.length === 6 ? 0 : 1);
