import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classify } from '../src/classify.ts';
import { SOURCES } from '../src/sources.ts';

const source = (id) => SOURCES.find((s) => s.id === id) ?? assert.fail(id);
const of = (id, title, summary = '', tags = []) => {
  const c = classify({ url: 'https://x.test/', title, summary, published: 0, hasTime: false, tags }, source(id));
  return [c.type, c.stage, c.weights].map((v) => v ?? '-').join(' ');
};

test('model releases, with the weights of the model named', () => {
  assert.equal(of('google-deepmind', 'Introducing Gemini 4 Neon'), 'model - closed');
  assert.equal(of('google-deepmind', 'EmbeddingGemma 2: an open, lightweight multimodal embedding model'), 'model - open');
  assert.equal(of('google-api', 'Gemini Live 1 (gemini-live-1) generally available (GA)'), 'model ga closed');
  assert.equal(of('meta-research', 'Introducing Muse Spark Open, The Most Capable US Open‑Weight Model to Date'), 'model - open');
  assert.equal(of('meta-research', 'Muse Ember 1.1: Pushing the Intelligence-Efficiency Frontier'), 'model - closed');
  assert.equal(of('deepseek-updates', 'DeepSeek-V4.1-Flash-1214 Update'), 'model - open');
  assert.equal(of('anthropic-changelog', 'Claude Opus 5.5', '', ['generally available']), 'model ga closed');
  assert.equal(of('alibaba-qwen', 'Qwen-Image-2.1: Compact Image Creation', 'We are excited to open-source Qwen-Image-2.1.'), 'model - open');
  assert.equal(of('meta-hub-meta-models', 'Muse Glimmer 30B weights on Hugging Face'), 'model - open');
});

test('news about a released model is not a release', () => {
  assert.equal(of('spacexsi-news', 'Grok 4.6 on Microsoft Foundry').split(' ')[0], 'api');
  assert.notEqual(of('google-api', 'Gemini 4 Carbon and Gemini 4 Argon standard pricing').split(' ')[0], 'model');
  assert.notEqual(of('google-deepmind', 'How Gemini 4 is helping scientists accelerate their research').split(' ')[0], 'model');
  assert.notEqual(of('minimax-news', 'Behind MiniMax M4’s RL and MOPD').split(' ')[0], 'model');
  assert.equal(of('google-api', 'Gemini 4 Argon deprecation'), 'api retired closed');
});

test('announcements that name no model have no weights', () => {
  assert.equal(of('anthropic-changelog', 'Sign in to plugins with your Claude account', '', ['beta', 'claude']), 'product preview -');
  assert.equal(of('anthropic-changelog', 'Rust SDK for the Claude API is now available', '', ['beta', 'claude platform']), 'api preview -');
  assert.equal(of('openai-news', 'How we measure alignment', '', ['safety and alignment']), 'safety - -');
  assert.equal(of('anthropic-changelog', 'Claude Duet is out of research preview', '', ['claude duet']), 'product ga -');
});
