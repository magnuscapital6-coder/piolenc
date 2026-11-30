# SEO traffic program — design

Date : 2026-11-30
Statut : design approuvé oralement, en attente de relecture du spec écrit

## Contexte

La boutique `piolencboisdirect.fr` (Next.js 16, App Router, Prisma) dispose d'un socle SEO technique solide : canonicals cohérents, sitemap dynamique, robots.txt valide, JSON-LD Produit/Organisation, flux Google Merchant de 47 références, tunnel de commande complet.

Elle ne génère toutefois pas de trafic organique autonome satisfaisant car :
- les trois guides éditoriaux et le calculateur de livraison sont marqués `noindex` et exclus du sitemap ;
- les métadonnées d'accueil sont abîmées (`seoDescription = "Description SEO"`, marque en minuscules) et les titres de pages souffrent d'un doublon de suffixe de marque ;
- `/promotions`, `/cookies`, `/mentions-legales` et une catégorie de test sont des contenus fins ou vides indexés ;
- la FAQ ne rend qu'une réponse dans le HTML initial et n'émet pas de `FAQPage` JSON-LD ;
- il n'existe aucune landing de catégorie, aucun contenu de longue traîne (essence, longueur, volume, certification, pays), aucun avis client (0 avis pour 236 commandes), et le formulaire de contact est factice ;
- les performances sont dégradées (`force-dynamic` partout, `<img>` sans dimensions, Google Fonts via `@import`).

## Objectif

Exécuter les phases 1 et 2 du plan SEO validé : débloquer l'indexation, réparer les métadonnées, créer des pages catégories indexables, nettoyer les données produit, activer la preuve sociale, rendre le contact fonctionnel et améliorer les Core Web Vitals. La phase 3 (SEO programmatique de longue traîne) reste hors périmètre de cette livraison mais les fondations posées la rendent immédiatement réalisable.

## Approches envisagées

1. **Quick wins uniquement** — faible effort, effet rapide sur l'indexation, mais ne crée aucun nouvelle page captable de trafic. Rejeté au profit de l'option 2 sur demande explicite de l'utilisateur.
2. **Programme complet (phases 1 + 2)** — retenu. Traite à la fois les blocages techniques et les fondations éditoriales/conversion. Effort plus élevé, verification obligatoire par les suites de tests existantes.
3. **Programme complet + phase 3 en une passe** — rejeté : générer 30 à 150 pages programmatiques sans données validées ni gabarit qualitatif produirait du thin content et diluerait le signal.

## Architecture et changements

### Données (Prisma / DB)

- `SeoSetting.pageMeta` : retirer `noindex` pour `/guides/essences`, `/guides/humidite`, `/guides/stockage`, `/calculateurs/livraison` ; ajouter `noindex` pour `/promotions`.
- `SiteSetting` : remplacer `seoTitle` / `seoDescription` par des valeurs réelles et cohérentes avec `siteName`, téléphone et e-mail uniques.
- `SeoSetting.allowIndexing` : faire respecter l'interrupteur global par `sitemap.ts` et `robots.ts`.
- `Category` : ajouter `seoTitle`, `seoDescription`, `content` (Markdown/HTML simple) pour alimenter les landing pages.
- `Product` : ajouter `canonicalSlug` optionnel pour signaler la fiche maîtresse des doublons sans supprimer de référence du catalogue.
- `DiscountCode` : créer `BIENVENUE10` (10 %, actif) pour aligner le checkout sur la page `/promotions`.
- `ContactMessage` : modèle existant, utilisé par le nouveau endpoint public `/api/contact`.
- Un script idempotent `scripts/apply-seo-program.mjs` applique ces changements de données et peut être relancé sans duplication.

### Code

- `src/lib/seo.ts` : `buildPageMetadata()` utilise `title: { absolute: title }` pour empêcher le template racine d'ajouter une seconde fois le nom du site ; `shareTitle` n'ajoute le nom du site que s'il n'est pas déjà présent.
- `src/app/sitemap.ts` : court-circuit si `!seo.allowIndexing`, ajout des URLs `/categories/[slug]`, `lastModified` sur les pages éditoriales.
- `src/app/robots.ts` : `Disallow: /` si l'indexation globale est désactivée.
- `src/app/faq/page.tsx` : toutes les réponses restent dans le DOM (masquées via `display:none` quand repliées) ; `src/app/faq/layout.tsx` émet un `FAQPage` JSON-LD aligné sur `FREQUENT_QUESTIONS`.
- `src/app/categories/[slug]/page.tsx` (nouveau) : landing indexable avec H1, contenu DB, produits liés, fil d'Ariane et `ItemList` JSON-LD. `categories/page.tsx` pointe vers ces URLs au lieu de `/boutique?categorie=`.
- `src/app/contact/page.tsx` : envoi réel vers `/api/contact`, coordonnées lues depuis `SiteSetting`.
- `src/app/api/contact/route.ts` (nouveau) : validation serveur, persistance `ContactMessage`, réponse JSON, aucune donnée sensible exposée.
- `src/app/produit/[slug]/page.tsx` : canonical basé sur `canonicalSlug` si renseigné ; `product-seo.ts` inclut `calorificValue` dans `additionalProperty`.
- `src/components/Footer.tsx` : retrait du lien public vers `/admin`.
- Performance : remplacement des `<img>` critiques par `next/image` avec dimensions et `priority`, migration vers `next/font/google`, `revalidate` ciblé sur les pages de contenu (le catalogue et le compte restent dynamiques).

### Contenu

Réécriture des textes légaux (`cookies`, `mentions-legales`, `cgv`, `livraison-et-retours`) avec les coordonnées et zones de livraison réelles : virement bancaire uniquement, FR·BE·DE·CH, aucun moyen de paiement non implémenté. Les valeurs par défaut de `src/lib/settings.ts` et `scripts/seed-products.mjs` sont corrigées pour ne pas réintroduire « Description SEO ».

## Tests et vérification

 Suite existante à faire passer sans régression : `npm run typecheck`, `npm run build`, `npm run test:commerce`, `npm run test:scenarios`, `npm run test:security`, `npm audit`, smoke HTTP production (pages 200, `/admin` 307, `/api/commerce` 200).

 Nouveaux tests à écrire **avant** le code (TDD) :
- titres générés sans suffixe de marque dupliqué, y compris quand la valeur DB contient déjà le nom du site ;
- `robotsFor()` et sitemap/robots respectent `allowIndexing = false` ;
- la landing catégorie renvoie 404 pour un slug inconnu et affiche les produits liés pour un slug valide ;
- `/api/contact` rejette un payload invalide (400) et accepte un payload valide (201) sans exposer les champs internes ;
- le canonical produit utilise `canonicalSlug` quand il existe ;
- le script d'application des données SEO est idempotent.

## Hors périmètre

- Création des 30 à 150 pages de longue traîne (phase 3).
- Traduction réelle `/de` / `/nl` et `hreflang` multiples (phase 4).
- Refonte visuelle complète du site.
- Configuration du compte Merchant Center (action externe à documenter, pas à coder).

## Risques et mitigations

- **Données de production** : le script d'application est idempotent et n'écrase que les champs SEO explicitement listés. Une sauvegarde de la DB est effectuée avant exécution.
- **Cannibalisation** : les doublons sont canonicalisés vers une fiche maîtresse au lieu d'être supprimés, afin de ne pas réduire le catalogue ni casser les tests.
- **Performance** : `next/image` est appliqué d'abord aux images LCP et aux grilles produits ; les images externes restent en `<img>` si leur hôte n'est pas maîtrisé.
- **Contact public** : validation longueur/email et réponse générique, sans détail d'infrastructure.
