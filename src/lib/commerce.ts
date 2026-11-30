import { prisma } from './prisma';
import {
  COMMERCE_SETTINGS_ID,
  DEFAULT_COMMERCE_SETTINGS,
  VAT_MODES,
  type CommerceSettingsData,
  type VatMode,
} from './commerce-types';

/**
 * Lecture des réglages commerciaux. Ne lève jamais : si la migration n'est pas
 * appliquée ou si la base est injoignable, le site garde les valeurs neutres.
 */
export async function getCommerceSettings(): Promise<CommerceSettingsData> {
  try {
    const row = await prisma.commerceSetting.findUnique({ where: { id: COMMERCE_SETTINGS_ID } });
    if (!row) return DEFAULT_COMMERCE_SETTINGS;
    return {
      freeShippingEnabled: row.freeShippingEnabled,
      vatMode: VAT_MODES.includes(row.vatMode as VatMode) ? (row.vatMode as VatMode) : 'PER_PRODUCT',
      globalVatRate: row.globalVatRate,
    };
  } catch {
    return DEFAULT_COMMERCE_SETTINGS;
  }
}
