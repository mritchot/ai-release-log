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

test('two models in one title, a general availability line, a retired model', () => {
  assert.equal(of('anthropic-changelog', 'Claude Fable 5.1 and Claude Mythos 5.1', '', ['claude platform']), 'model - closed');
  assert.equal(of('google-api', 'Gemini 4 Neon (gemini-4-neon) generally available (GA)'), 'model ga closed');
  assert.equal(of('alibaba-models', 'qwen4-max-preview retired').split(' ').slice(0, 2).join(' '), 'api retired');
  assert.notEqual(of('mistral-news', 'Modernizing complex legacy code with AI agents.').split(' ')[1], 'retired');
});

test('labels that the first review found wrong', () => {
  const cases = [
    ['openai-news', 'Introducing GPT-6.3 Astra', '', 'model - closed'],
    ['openai-news', 'Introducing GPT-6.1 Sol', 'Our new model. It supports Multi-agent in beta.', 'model - closed'],
    ['openai-chatgpt', 'Composer predictions for ChatGPT Pro', 'Composer predictions are now out of beta.', 'product ga -'],
    ['openai-chatgpt', 'Connect your lab results and find healthcare appointments in ChatGPT', '', 'product - -'],
    ['anthropic-news', 'Anthropic launches roadshow for proposed initial public offering', '', 'company - -'],
    ['anthropic-changelog', 'Claude Mythos 5 is now available in Claude Security', '', 'product ga closed'],
    ['alibaba-qwen', 'Qwen-Image-3.0: Rich Content, Authentic Details, Deep Knowledge', '', 'model - closed'],
    ['alibaba-qwen', 'Qwen-Image-2.1: Compact, Efficient, and Unified Image Creation', '', 'model - open'],
    ['alibaba-qwen', 'Qwen3.8-Max: A New Bar for Coding and Cowork', '', 'model - open'],
  ];
  for (const [source, title, summary, expected] of cases) assert.equal(of(source, title, summary), expected, title);
});
