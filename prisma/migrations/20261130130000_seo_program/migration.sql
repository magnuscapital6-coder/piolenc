-- Champs SEO des landing pages catégories et canonical des fiches doublons.
-- additive et idempotente : le script scripts/apply-seo-program.mjs rejoue ce SQL
-- avant d'écrire les données, car la base Neon n'est pas mise à jour par
-- `prisma migrate deploy` dans ce projet.
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "seoTitle" TEXT;
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "seoDescription" TEXT;
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "content" TEXT;
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "canonicalSlug" TEXT;
