/**
 * Types et valeurs par défaut des réglages commerciaux.
 * Ce fichier n'importe pas Prisma : il peut être utilisé dans un composant client.
 */
export type VatMode = 'PER_PRODUCT' | 'GLOBAL' | 'DISABLED';

export const VAT_MODES: readonly VatMode[] = ['PER_PRODUCT', 'GLOBAL', 'DISABLED'] as const;

export interface CommerceSettingsData {
  freeShippingEnabled: boolean;
  vatMode: VatMode;
  globalVatRate: number | null;
}

export const DEFAULT_COMMERCE_SETTINGS: CommerceSettingsData = {
  freeShippingEnabled: false,
  vatMode: 'PER_PRODUCT',
  globalVatRate: null,
};

export const COMMERCE_SETTINGS_ID = 'default-commerce';
