import assert from 'node:assert/strict';

const base = process.env.TEST_BASE_URL || 'http://localhost:3000';
const publicRes = await fetch(`${base}/api/commerce`);
assert.equal(publicRes.status, 200);
const publicData = await publicRes.json();
assert.equal(typeof publicData.freeShippingEnabled, 'boolean');
assert.ok(['PER_PRODUCT', 'GLOBAL', 'DISABLED'].includes(publicData.vatMode));

const denied = await fetch(`${base}/api/admin/commerce`, { method: 'GET' });
assert.equal(denied.status, 403);
console.log(' Commerce API: 3 assertions OK');
