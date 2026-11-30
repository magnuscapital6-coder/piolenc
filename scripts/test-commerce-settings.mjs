import assert from 'node:assert/strict';
import {
  calculateShippingFee,
  resolveItemVatRate,
  resolveShippingVatRate,
} from '../src/lib/pricing.ts';

const input = { countryCode: 'FR', postalCode: '75001', itemsCount: 1, totalWeightKg: 900 };
const perProduct = { freeShippingEnabled: false, vatMode: 'PER_PRODUCT', globalVatRate: null };
const global20 = { freeShippingEnabled: false, vatMode: 'GLOBAL', globalVatRate: 20 };
const disabled = { freeShippingEnabled: true, vatMode: 'DISABLED', globalVatRate: null };

assert.equal(calculateShippingFee(input, 100).shippingFeeTTC, 49);
assert.equal(calculateShippingFee(input, 700).shippingFeeTTC, 0);
assert.equal(calculateShippingFee({ ...input, difficultAccess: true }, 100).shippingFeeTTC, 84);
assert.equal(calculateShippingFee({ ...input, countryCode: 'CH', difficultAccess: true }, 100, 650, { freeShippingEnabled: true }).shippingFeeTTC, 0);
assert.equal(calculateShippingFee({ ...input, difficultAccess: true }, 700).shippingFeeTTC, 35);
assert.equal(resolveItemVatRate(5.5, perProduct), 5.5);
assert.equal(resolveItemVatRate(5.5, global20), 20);
assert.equal(resolveItemVatRate(5.5, disabled), 0);
assert.equal(resolveShippingVatRate('FR', perProduct), 20);
assert.equal(resolveShippingVatRate('FR', global20), 20);
assert.equal(resolveShippingVatRate('FR', disabled), 0);
assert.equal(
  calculateShippingFee(input, 100, 650, { vatRateOverride: 20 }).shippingFeeHT,
  40.83
);
assert.equal(
  calculateShippingFee(input, 100, 650, { vatDisabled: true }).shippingFeeHT,
  49
);
console.log(' Commerce settings: 12 assertions OK');
