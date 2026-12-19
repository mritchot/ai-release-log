/** The site's routes, through the entry module. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { database } from './db.mjs';
import './runtime.mjs';

const { Site } = await import('../src/index.ts');
const { FAMILIES, PRODUCTS } = await import('../src/families.ts');
const { SOURCES } = await import('../src/labs.ts');

const site = new Site({}, { DB: database().DB, SITE_URL: 'https://aireleaselog.com' });
const get = (path) => site.fetch(new Request(`https://aireleaselog.com${path}`));

test('every followed lab, model family and product resolves through its route', async () => {
  for (const lab of new Set(SOURCES.map((s) => s.lab))) assert.equal((await get(`/labs/${lab}/`)).status, 200, lab);
  for (const family of FAMILIES) assert.equal((await get(`/models/${family.id}/`)).status, 200, family.id);
  // a product has no page; its route is the filter, and an unknown one is refused
  for (const product of PRODUCTS) assert.equal((await get(`/feed.xml?scope=all&product=${product.id}`)).status, 200, product.id);
  assert.equal((await get('/feed.xml?scope=all&product=no-such-product')).status, 400);
  // only an id in the map is answered
  for (const path of ['/models/a.y/', '/models/A.X/', '/models/a%2Ex/', '/models/a.x/x/', '/labs/openai.x/']) assert.equal((await get(path)).status, 404, path);
});
