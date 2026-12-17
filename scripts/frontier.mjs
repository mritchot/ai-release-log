/** Applies the frontier rule to Epoch's current scores and prints the result:
 *  node scripts/frontier.mjs [YYYY-MM-DD]
 *  Nothing is written. Update src/frontier.ts from what it prints. */
import { FRONTIER } from '../src/frontier.ts';
import { USER_AGENT } from '../src/site.ts';

/** Epoch's names for the labs, and this site's. Others print as they are. */
const LAB = { OpenAI: 'openai', Anthropic: 'anthropic', 'Google DeepMind': 'google', Google: 'google', 'Meta AI': 'meta', Moonshot: 'kimi', Tencent: 'tencent', Alibaba: 'alibaba', DeepSeek: 'deepseek', 'Thinking Machines': 'thinking-machines', Amazon: 'amazon', xAI: 'spacexsi', 'Z.ai (Zhipu AI)': 'zai', 'Mistral AI': 'mistral', MiniMax: 'minimax', Nvidia: 'nvidia', Reflection: 'reflection', ByteDance: 'bytedance-seed', StepFun: 'stepfun' };

/** One line of CSV, with quoted fields. */
const cells = (line) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1] ?? m[2] ?? '').replaceAll('""', '"'));

const day = process.argv[2] ?? new Date().toISOString().slice(0, 10);
const before = `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;
const res = await fetch('https://epoch.ai/data/eci_scores.csv', { headers: { 'user-agent': USER_AGENT } });
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const [head, ...lines] = (await res.text()).trim().split(/\r?\n/);
const names = cells(head);
const rows = lines
  .map((l) => Object.fromEntries(cells(l).map((v, i) => [names[i], v])))
  .map((r) => ({ lab: LAB[r.Organization] ?? r.Organization, model: r['Display name'] || r.Model, date: r.date, score: Number(r.eci), low: Number(r.eci_ci_low), high: Number(r.eci_ci_high) }))
  .filter((r) => r.score > 0 && r.high > 0 && r.date <= day)
  .sort((a, b) => b.score - a.score);
const bar = rows.find((r) => r.date <= before);
if (!bar) throw new Error('no model was out 12 months earlier');
const best = new Map();
for (const r of rows) if (r.date > before && !best.has(r.lab)) best.set(r.lab, r);
const show = (r) => `  ${r.lab.padEnd(18)} ${r.score.toFixed(2)} (${r.low} to ${r.high})  ${r.model}, ${r.date}`;
const pass = [...best.values()].filter((r) => r.high >= bar.score);
console.log(`Review on ${day}. Score to match: ${bar.score}, ${bar.model}, ${bar.date}\n\nPass`);
for (const r of pass) console.log(`${show(r)}${r.score < bar.score ? '  within the margin of error' : ''}`);
console.log('\nNext');
for (const r of [...best.values()].filter((x) => x.high < bar.score).slice(0, 5)) console.log(show(r));
const passed = new Set(pass.map((r) => r.lab));
console.log(`\nJoin: ${[...passed].filter((l) => !(l in FRONTIER)).join(', ') || 'none'}`);
console.log(`Miss: ${Object.keys(FRONTIER).filter((l) => !passed.has(l)).map((l) => `${l} (${(FRONTIER[l].missed ?? 0) + 1} in a row)`).join(', ') || 'none'}`);
