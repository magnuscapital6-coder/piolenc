-- Réglages commerciaux pilotés depuis /admin/commerce (livraison offerte et TVA).
-- Table distincte de SiteSetting : la personnalisation réécrit toute sa ligne.
-- Valeurs par défaut neutres : appliquer cette migration ne change rien au site.
CREATE TABLE IF NOT EXISTS "CommerceSetting" (
    "id" TEXT NOT NULL DEFAULT 'default-commerce',
    "freeShippingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "vatMode" TEXT NOT NULL DEFAULT 'PER_PRODUCT',
    "globalVatRate" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommerceSetting_pkey" PRIMARY KEY ("id")
);
