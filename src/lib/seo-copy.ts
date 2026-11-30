/**
 * Textes SEO partagés entre les valeurs par défaut, le seed et le script
 * d'application en production. Une seule source évite de réintroduire les
 * anciennes valeurs (« Description SEO », e-mail woodmachine) à un endroit.
 */

export const SITE_NAME = 'Piolenc Bois Direct';
export const COMPANY_PHONE = '+33 7 56 97 82 82';
export const COMPANY_EMAIL = 'contact@piolencboisdirect.fr';
export const DELIVERY_ZONES_TEXT = 'France métropolitaine, Belgique, Allemagne et Suisse';

export const SEO_TITLE =
  'Bois de chauffage sec & étuvé livré à domicile | Piolenc Bois Direct';
export const SEO_DESCRIPTION =
  'Bois de chauffage sec, étuvé et certifié NF H1 : chêne, hêtre, charme, pellets. Livraison sur palette avec hayon en France, Belgique, Allemagne et Suisse.';

export const COOKIE_POLICY = `Nous utilisons des cookies pour mesurer l'audience de {{siteName}}, améliorer votre expérience de navigation et, avec votre consentement, afficher des annonces adaptées. Les cookies nécessaires au fonctionnement du site (panier, session, sécurité) sont toujours actifs. Les cookies de mesure d'audience et de publicité (Google Tag Manager, Google Ads, PostHog) ne sont déposés qu'après votre accord exprès via la bannière affichée à votre première visite. Vous pouvez retirer ou modifier votre consentement à tout moment en vidant les données de navigation de votre navigateur ou en nous écrivant à {{companyEmail}}. Aucun cookie de paiement par carte n'est utilisé : tous nos règlements se font par virement bancaire.`;

export const LEGAL_MENTIONS = `Éditeur du site : {{companyName}}, {{companyAddress}}. Téléphone : {{companyPhone}}. E-mail : {{companyEmail}}. Numéro SIRET : {{companySiret}}. Numéro de TVA intracommunautaire : {{companyVatNumber}}. Directeur de la publication : {{companyName}}. Hébergement et base de données : prestataires d'hébergement utilisés pour l'exploitation du site, dont les coordonnées sont communiquées sur simple demande à {{companyEmail}}. Le contenu du site (textes, visuels, prix et disponibilités) est fourni à titre d'information et peut être modifié à tout moment. Pour toute réclamation relative au site, contactez {{companyName}} à {{companyEmail}}.`;

export const PRIVACY_POLICY = `Nous traitons vos données personnelles uniquement pour gérer vos commandes, votre compte et vos demandes de contact, conformément au RGPD. Vous pouvez demander l’accès, la rectification ou la suppression de vos données en écrivant à {{companyEmail}}.`;

export const CGV_TEXT = `Les présentes conditions générales de vente régissent les commandes passées sur {{siteName}}. Produits : bois de chauffage en bûches, granulés et bûches densifiées, vendus par palette ou par sac, avec les caractéristiques (essence, longueur, humidité, volume, poids) indiquées sur chaque fiche. Prix : les prix affichés sont en euros, toutes taxes comprises ; la TVA applicable au bois de chauffage est de 5,5 % en France. Paiement : le règlement s'effectue exclusivement par virement bancaire sur le compte communiqué après validation de la commande, avec indication de la référence de commande. Aucun paiement par carte, PayPal ou autres moyens n'est accepté. Livraison : France métropolitaine, Belgique, Allemagne et Suisse, par camion équipé d'un hayon et d'un transpalette ; le délai indicatif est de 4 jours ouvrés après réception du virement. Le client doit garantir un accès stable et dégagé. Réservation : les marchandises sont réservées après réception du virement et libérées si le virement n'intervient pas dans le délai indiqué sur la commande. Retours et litiges : en cas de non-conformité constatée à la livraison, signalez-la immédiatement au transporteur et contactez {{companyName}} à {{companyEmail}} avec photos et référence de commande. Les droits légaux du consommateur, dont le droit de rétractation, s'appliquent conformément à la réglementation en vigueur.`;

export const DELIVERY_TEXT = `Nous livrons vos palettes de bois de chauffage en France métropolitaine, en Belgique, en Allemagne et en Suisse. Les palettes sont transportées par camion porteur équipé d'un hayon élévateur et déchargées avec un transpalette au plus près de votre lieu de stockage, sous réserve d'un sol dur, plat et dégagé (goudron, béton ou pavé), sans marche ni pente importante. Le délai indicatif est de 4 jours ouvrés après réception du virement bancaire ; il peut varier selon la zone, la météo et la disponibilité du transporteur. Les frais de livraison sont calculés selon le pays, le code postal, le poids et le volume commandés, et sont affichés avant validation de la commande. Nous vous transmettons un lien de suivi dès la prise en charge. En cas d'absence lors de la livraison, le transporteur vous contacte pour convenir d'une nouvelle date. Pour toute question sur une livraison, appelez {{companyPhone}} ou écrivez à {{companyEmail}}.`;
