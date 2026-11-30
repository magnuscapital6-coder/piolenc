-- Visuels du catalogue restaurés depuis une archive de sauvegarde.
--
-- Les photos livrées avec le site restent des fichiers de `public/images/`
-- servis en statique : cette table ne contient que les visuels absents du
-- déploiement, conservés sous la clé de leur URL (`images/products/photo.webp`)
-- et servis par `GET /media/<clé>`.
CREATE TABLE "CatalogImage" (
    "path" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "bytes" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogImage_pkey" PRIMARY KEY ("path")
);

CREATE INDEX "CatalogImage_updatedAt_idx" ON "CatalogImage"("updatedAt");
