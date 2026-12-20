#!/usr/bin/env node
// Reads every source once and prints what each gives. Pass ids to limit it;
// --all prints every item. Use it when a source fails or before adding one.
import { accept, get, onHost } from '../src/collect.ts';
import { classify } from '../src/classify.ts';
import { SOURCES } from '../src/sources.ts';

const args = process.argv.slice(2);
const all = args.includes('--all');
const ids = args.filter((a) => !a.startsWith('--'));
const now = Math.floor(Date.now() / 1000);
let failed = 0;

for (const s of SOURCES.filter((x) => ids.length === 0 || ids.some((i) => x.id.includes(i)))) {
  try {
    // both addresses are read as the collector reads them, with its checks
    let res = await get(s.url, s);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    let body = await res.text();
    if (s.follow) {
      const next = s.follow(body);
      if (!next || !onHost(next, s)) throw new Error('the page no longer points to its list');
      res = await get(next, s);
      if (!res.ok) throw new Error(`HTTP ${res.status} for the list`);
      body = await res.text();
    }
    const parsed = s.parse(body, s);
    const items = accept(parsed, s, now);
    if (parsed.length === 0) failed += 1;
    console.log(`\n${parsed.length === 0 ? 'EMPTY' : 'ok'} ${s.id}: ${parsed.length} parsed, ${items.length} kept, ${Math.round(body.length / 1024)} KB`);
    for (const i of all ? items : items.slice(0, 4)) {
      const c = classify(i, s);
      console.log(`  ${new Date(i.published * 1000).toISOString().slice(0, 16)} [${c.type}${c.stage ? ` ${c.stage}` : ''}${c.weights ? ` ${c.weights}` : ''}] ${i.title}\n      ${i.url}\n      ${i.summary.slice(0, 110)}`);
    }
  } catch (err) {
    failed += 1;
    console.log(`\nFAIL ${s.id}: ${err.message} ${err.cause?.code ?? ''}`);
  }
}
process.exit(failed > 0 ? 1 : 0);
