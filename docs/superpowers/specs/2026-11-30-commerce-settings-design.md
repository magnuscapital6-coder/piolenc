# Réglages commerciaux : livraison offerte et TVA globale

- Date : 2026-11-30
- Dépôt : `magnuscapital6-coder/piolenc`
- Statut : conception validée, en attente de plan d'implémentation

## Objectif

Permettre à un super-administrateur d'activer depuis l'admin, sans modifier les prix en base :

1. la livraison offerte sur toute la plateforme ;
2. un taux de TVA global, ou la désactivation complète de la TVA (prix considérés comme TTC).

## Hors périmètre

- Réécriture des prix `priceHT`, `priceTTC`, `promoPrice` ou `vatRate` des produits.
- Modification des commandes déjà passées (leurs montants restent des snapshots).
- Modification de la sémantique actuelle selon laquelle `vatTotal` n'inclut pas la TVA de livraison.
- Refonte des tarifs par pays (`ShippingRate`, `COUNTRY_TAX_RULES`).

## Décisions validées

| Sujet | Décision |
|---|---|
| Taux global | Remplace les taux produit et pays partout dans les calculs et l'affichage |
| TVA désactivée | Aucune ligne TVA, `HT = TTC`, `vatTotal = 0` |
| Livraison offerte | 0 € partout (FR/BE/DE/CH), seuil ignoré, supplément accès difficile offert |
| Emplacement | Page admin dédiée + table dédiée (indépendante de `SiteSetting`) |
| Permissions | `SUPER_ADMIN` uniquement |
| Approche technique | Résolveur central dans `src/lib/pricing.ts`, pas de migration des données produits |

## Architecture et données

Nouveau modèle dans `prisma/schema.prisma` (table à une seule ligne, sur le modèle de `SeoSetting`) :

```prisma
model CommerceSetting {
  id                   String   @id @default("default-commerce")
  freeShippingEnabled  Boolean  @default(false)
  vatMode              String   @default("PER_PRODUCT") // PER_PRODUCT | GLOBAL | DISABLED
  globalVatRate        Float?   // obligatoire et compris entre 0 et 100 si vatMode = GLOBAL
  updatedAt            DateTime @updatedAt
  createdAt            DateTime @default(now())
}
```

Migration `prisma/migrations/20261130120000_commerce_setting/migration.sql` : `CREATE TABLE IF NOT EXISTS`, valeurs neutres. Le déploiement ne change donc aucun comportement avant le premier enregistrement admin.

Lecture : `src/lib/commerce.ts` exposes `getCommerceSettings()` et `DEFAULT_COMMERCE_SETTINGS`, en échec ouvert sur les valeurs par défaut si la table est absente ou la base indisponible (motif identique à `src/lib/seo.ts`).

## API

| Route | Accès | Contrat |
|---|---|---|
| `GET /api/admin/commerce` | `SUPER_ADMIN` | `{ settings, tableReady }` ; `tableReady: false` si la table manque |
| `PUT /api/admin/commerce` | `SUPER_ADMIN` | corps `{ freeShippingEnabled, vatMode, globalVatRate }` ; réponse `{ success, settings }` |
| `GET /api/commerce` | public | `{ freeShippingEnabled, vatMode, globalVatRate }` (champs non sensibles uniquement) |

Validation : `vatMode` dans l'énumération ; `GLOBAL` exige un `globalVatRate` numérique dans `[0, 100]` ; `DISABLED` et `PER_PRODUCT` ignorent `globalVatRate`. Codes d'erreur : 401/403 (session ou rôle), 400 (corps invalide), 500 (base). `upsert` par `id = "default-commerce"`. Journal d'audit `COMMERCE_SETTINGS_UPDATED` non bloquant (`.catch(() => undefined)`), comme `/api/admin/seo`.

## Règles de calcul

Résolveur unique `resolveTaxContext()` dans `src/lib/pricing.ts` :

| Mode | TVA articles | TVA livraison | HT affiché | `vatTotal` commande |
|---|---|---|---|---|
| `PER_PRODUCT` | `product.vatRate` (comportement actuel) | taux standard du pays | `TTC / (1 + tauxProduit)` | inchangé |
| `GLOBAL` | `globalVatRate` | `globalVatRate` | `TTC / (1 + tauxGlobal)` | somme des lignes au taux global |
| `DISABLED` | aucune | aucune | `HT = TTC` | `0` |

Le prix TTC reste la source de vérité : il n'est jamais recalculé. `product.priceHT` n'est pas utilisé comme source dans le checkout (comportement actuel conservé).

`calculateShippingFee(input, subtotalTTC, freeShippingThreshold?, options?)` :

- conserve sa signature à 3 arguments (scripts de test existants) ;
- `options.freeShippingEnabled = true` → frais à 0 pour tous les pays, seuil ignoré, supplément accès difficile à 0, `isEligibleForFreeShipping: true` ;
- `options.vatRateOverride` / `options.vatDisabled` pilotent le détail de TVA de livraison.

Checkout serveur (`src/app/api/checkout/route.ts`) : lit `getCommerceSettings()`, calcule les lignes avec le taux effectif, conserve les champs `Order` existants (`subtotalHT`, `subtotalTTC`, `vatTotal`, `shippingFee`, `totalAmount`). `totalAmount` est identique dans tous les modes ; seul le détail HT/TVA varie. Les montants de livraison sont stockés TTC comme aujourd'hui.

Côté client : hook `useCommerceSettings()` consommant `GET /api/commerce`, utilisé par le panier, le tiroir panier, la page commande, l'estimateur de livraison, la fiche produit et les textes « Livraison offerte dès 650 € ». La synchronisation HT ↔ TTC dans l'admin produits (`src/app/admin/produits/page.tsx`, `src/app/api/admin/products/route.ts`, `src/app/api/admin/products-import/route.ts`) utilise le taux effectif pour rester cohérente avec l'affichage.

## Interface admin

Page `/admin/commerce` avec `<AdminLayout>`, entrée « Réglages commerciaux » dans `src/components/AdminLayout.tsx` après « SEO & Google ». Client component suivant le motif de `src/app/admin/seo/page.tsx` :

- carte Livraison : interrupteur, badge d'état, description « tous pays, aucun seuil, accès difficile inclus » ;
- carte TVA : sélecteur `PER_PRODUCT` / `GLOBAL` / `DISABLED`, champ `%` conditionnel, aperçu en direct du type « 100 € TTC → 94,34 € HT + 5,66 € de TVA » ;
- barre d'enregistrement collante avec état de sauvegarde, bandeau `role="status"` succès/erreur, retour en haut après succès ;
- bandeau « lancez `npx prisma migrate deploy` » si `tableReady: false`, message clair sur 403.

## Erreurs et vérification

- Lecture fail-open ; validation stricte ; audit non bloquant ; aucune écriture sur les commandes passées.
- Vérifications : `npm run db:migrate:validate`, `npx prisma migrate deploy`, `npm run typecheck`, `npm run build`, `npm run test:scenarios` (mode par défaut sans régression).
- Contrôle manuel des 3 modes : fiche produit, panier, page commande, commande enregistrée, emails, refus 403 pour un admin non-super.
- Retour arrière : repasser `vatMode = PER_PRODUCT` et `freeShippingEnabled = false` ; aucune migration de données à annuler.
