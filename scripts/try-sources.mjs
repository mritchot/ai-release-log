#!/usr/bin/env node
// Reads every source once and prints what each gives. Pass ids to limit it;
// --all prints every item. Use it when a source fails or before adding one.
import { accept } from '../src/collect.ts';
import { classify } from '../src/classify.ts';
import { SOURCES } from '../src/sources.ts';
import { USER_AGENT } from '../src/site.ts';

const args = process.argv.slice(2);
const all = args.includes('--all');
const ids = args.filter((a) => !a.startsWith('--'));
const now = Math.floor(Date.now() / 1000);
const ua = { 'user-agent': USER_AGENT };
let failed = 0;

for (const s of SOURCES.filter((x) => ids.length === 0 || ids.some((i) => x.id.includes(i)))) {
  try {
    let res = await fetch(s.url, { ...(s.post ? { method: 'POST', body: s.post } : {}), headers: { ...ua, ...(s.post ? { 'content-type': 'application/json' } : {}) }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // the collector refuses a redirect to a host the source does not list
    const to = new URL(res.url).hostname;
    if (to !== new URL(s.url).hostname && !s.hosts.some((h) => to === h || to.endsWith(`.${h}`))) throw new Error(`redirected to ${to}`);
    let body = await res.text();
    if (s.follow) {
      const next = s.follow(body);
      if (!next) throw new Error('no address to follow');
      res = await fetch(next, { headers: ua, signal: AbortSignal.timeout(20_000) });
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
