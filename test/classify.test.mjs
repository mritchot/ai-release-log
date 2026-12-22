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
  assert.equal(of('mistral-news', 'Mistral 5. Nano and Flash'), 'model - open');
});

test('news about a released model is not a release', () => {
  assert.equal(of('spacexsi-news', 'Grok 4.6 on Microsoft Foundry').split(' ')[0], 'api');
  assert.notEqual(of('google-api', 'Gemini 4 Carbon and Gemini 4 Argon standard pricing').split(' ')[0], 'model');
  assert.notEqual(of('google-deepmind', 'How Gemini 4 is helping scientists accelerate their research').split(' ')[0], 'model');
  assert.notEqual(of('minimax-news', 'Behind MiniMax M4’s RL and MOPD').split(' ')[0], 'model');
  assert.equal(of('google-api', 'Gemini 4 Argon deprecation'), 'api retired -');
});

test("a launch on the lab's own platform is a new model", () => {
  for (const [source, title, expected] of [
    ['cursor-blog', 'Introducing Composer 3 in Cursor', 'model - closed'],
    ['cursor-blog', 'Introducing Composer 3, our new coding model in Cursor', 'model - closed'],
    ['snowflake-blog', 'Introducing Arctic Embed 3 in Snowflake', 'model - -'],
    ['snowflake-blog', 'Introducing Arctic Embed 3: Better retrieval in Snowflake', 'model - -'],
    ['microsoft-ai', 'Introducing MAI-Image-3 in Microsoft Foundry', 'model - -'],
    ['microsoft-ai', 'MAI Image 3: Frontier quality in Microsoft Foundry', 'model - -'],
    ['google-models', 'Introducing Gemini 5 Flash on Vertex AI', 'model - closed'],
    ['google-models', 'Introducing Gemini 5 Live and Gemini 5 Live Translate on Vertex AI', 'model - closed'],
    ['microsoft-ai', 'Introducing Phi-5 Reasoning in Azure AI Foundry', 'model - open'],
    ['microsoft-ai', 'Introducing Phi-5 Multimodal in Azure AI Foundry', 'model - open'],
    ['mistral-notes', 'Mistral Small 5 released on Mistral Cloud', 'model - -'],
    // another lab's model, or a part of the model
    ['microsoft-source', 'Introducing GPT-6 in Microsoft Foundry', 'api - -'],
    ['google-models', 'Introducing Gemini 5 Flash Batch API on Vertex AI', 'api - -'],
    ['google-models', 'Introducing agents built on Gemini 5 Flash on Vertex AI', 'api - -'],
    ['microsoft-ai', 'Introducing Phi-5 Reasoning API in Azure AI Foundry', 'api - -'],
    ['mistral-notes', 'Mistral Small 5 fine-tuning released on Mistral Cloud', 'api - -'],
    ['cursor-changelog', 'Composer 3 Limits in Cursor', 'api - -'],
    ['microsoft-foundry', 'Fine-tune Phi-4 in Azure AI Foundry', 'api - -'],
    // where to find a model, not its launch
    ['cursor-changelog', 'Composer 3 is now available in Cursor', 'api ga -'],
    ['mistral-notes', 'Mistral Large 5 available on Mistral Cloud and the API', 'api - -'],
    ['microsoft-ai', 'MAI-Image-3 in Microsoft Foundry', 'api - -'],
    ['microsoft-ai', 'MAI Image 3: Now in Microsoft Foundry', 'api - -'],
  ]) assert.equal(of(source, title), expected, title);
});

test('Qwen names a model with a version or a series, not an app or a tool', () => {
  for (const title of ['Introducing Qwen Code', 'Qwen Studio', 'Introducing Qwen-Agent', 'QwenCloud', 'Qwen Code and Qwen Studio']) {
    assert.equal(of('alibaba-qwen', title), 'research - -', title);
    assert.equal(of('alibaba-platform', title), 'api - -', title);
  }
  for (const title of ['QwQ-64B', 'qwen4-max', 'Qwen 4', 'Qwen3.8-Max', 'Qwen-Image-3.0', 'Introducing Qwen Image 3.0', 'Qwen Max', 'qwen-audio-3.1-asr-flash-filetrans', 'Introducing Qwen-Agent-14B']) {
    assert.equal(of('alibaba-platform', title).split(' ')[0], 'model', title);
  }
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
    ['openai-release-notes', 'Composer predictions for ChatGPT Pro', 'Composer predictions are now out of beta.', 'product ga -'],
    ['openai-release-notes', 'Connect your lab results and find healthcare appointments in ChatGPT', '', 'product - -'],
    ['anthropic-news', 'Anthropic launches roadshow for proposed initial public offering', '', 'company - -'],
    ['anthropic-changelog', 'Claude Mythos 5 is now available in Claude Security', '', 'product ga -'],
    ['alibaba-qwen', 'Qwen-Image-3.0: Rich Content, Authentic Details, Deep Knowledge', '', 'model - closed'],
    ['alibaba-qwen', 'Qwen-Image-2.1: Compact, Efficient, and Unified Image Creation', '', 'model - open'],
    ['alibaba-qwen', 'Qwen3.8-Max: A New Bar for Coding and Cowork', '', 'model - open'],
  ];
  for (const [source, title, summary, expected] of cases) assert.equal(of(source, title, summary), expected, title);
});

test('OpenAI release notes: the category tells the API from the apps', () => {
  assert.equal(of('openai-release-notes', 'API key creation governance controls', '', ['api_platform']), 'api - -');
  assert.equal(of('openai-release-notes', 'GPT-6.2 Astra and Sol in ChatGPT Work and Codex', '', ['codex']), 'model - closed');
  assert.equal(of('openai-release-notes', 'Video understanding for GPT-6.3 Astra', '', ['chatgpt']), 'product - -');
  assert.equal(of('openai-release-notes', 'Assistants API sunset', '', ['api_platform']), 'api retired -');
  assert.equal(of('openai-release-notes', 'Skydive in the ChatGPT desktop app for Mac', '', ['chatgpt']), 'product - -');
  assert.equal(of('nvidia-blog', 'NVIDIA Nemotron 3.5 Decision Brings Fast, Accurate Decisions to AI Agents', '', ['news']), 'model - open');
});

test('prices and limits have their own type, unless the news is the model', () => {
  for (const [source, title] of [
    ['google-api', 'Gemini 4 Carbon and Gemini 4 Argon standard pricing'],
    ['openai-release-notes', 'Simplified API usage tiers'],
    ['anthropic-changelog', 'Higher API rate limits and three simpler usage tiers'],
    ['anthropic-changelog', 'Cache reads on Claude Sonnet 5.5 now cost half as much'],
  ]) assert.equal(of(source, title).split(' ')[0], 'pricing', title);
  assert.equal(of('openai-news', 'Introducing GPT-9 Sol', 'Lower prices and higher rate limits.').split(' ')[0], 'model');
  assert.equal(of('openai-news', 'Frontier price-performance for enterprises').split(' ')[0], 'company');
});

test('launches that the tag review found under another type', () => {
  for (const [source, title, summary = ''] of [
    ['cohere-changelog', 'Announcing Cohere Parse 5.1'],
    ['cohere-changelog', "Announcing Cohere's Rerank 5 Models"],
    ['google-api', 'Gemini 3.6 Flash and Gemini 3.5 Flash-Lite generally available (GA)'],
    ['google-api', 'Gemini Omni Flash in public preview'],
    ['ai2-blog', 'Introducing Vernier, our new model that learns how the land shapes surface weather'],
    ['mistral-news', 'Voxtral 3'],
    ['mistral-news', 'Introducing Robostral Navigate'],
  ]) assert.equal(of(source, title, summary).split(' ')[0], 'model', title);
  assert.notEqual(of('mistral-news', 'Voxtral Transcribe 3: Under the hood.').split(' ')[0], 'model');
  assert.notEqual(of('openai-release-notes', 'Ultrafast mode for GPT-5.6 Sol').split(' ')[0], 'model');
});

test('a long hyphenated run after "our new" is read in under a second, in a title of 300 characters or in the 160 characters of a summary read', () => {
  for (const [title, summary] of [[`Introducing our new${'-a'.repeat(137)} modelx`, ''], ['Introducing a thing', `Our new${'-'.repeat(153)}`]]) {
    const began = performance.now();
    of('openai-news', title, summary);
    assert.ok(performance.now() - began < 1000, `${title.length} ${summary.length}`);
  }
});

test('fifty company titles of "new" repeated to 20,000 characters are judged in under a second', () => {
  const title = 'new '.repeat(5000);
  const began = performance.now();
  const types = Array.from({ length: 50 }, () => of('anthropic-news', title).split(' ')[0]);
  assert.ok(performance.now() - began < 1000);
  assert.deepEqual(types, Array(50).fill('company'));
});

test('fifty titles of a model name and 20,000 characters of open parentheses are judged in under a second', () => {
  const title = `GPT-5 ${'('.repeat(19_994)}`;
  const began = performance.now();
  const types = Array.from({ length: 50 }, () => of('openai-news', title).split(' ')[0]);
  assert.ok(performance.now() - began < 1000);
  assert.deepEqual(types, Array(50).fill('model'));
});

test("a lab's own study is research, open access is not a preview", () => {
  assert.equal(of('openai-news', 'How ChatGPT adoption has expanded', 'New OpenAI research shows who uses ChatGPT.').split(' ')[0], 'research');
  assert.equal(of('openai-news', 'Your thoughts on AI', '', ['societal impacts']).split(' ')[0], 'research');
  assert.equal(of('elevenlabs-blog', 'Audio for science', 'Open-access papers, read aloud.').split(' ')[1], '-');
  assert.equal(of('openai-news', 'Previewing GPT-5.6 Sol: a next-generation model').split(' ')[1], 'preview');
});

test('a feature that previews something is not itself in preview', () => {
  for (const [source, title, summary, expected] of [
    ['anthropic-changelog', 'Preview files in Claude Cowork', '', 'product - -'],
    ['openai-release-notes', 'Preview and edit pull requests in Codex', '', 'product - -'],
    ['sarvam-ai-changelog', 'Bulbul V4 for Voice Agents', 'Bulbul V4 is now available for Voice Agents. Browse and preview voices, and filter the list.', 'api ga -'],
    ['anthropic-changelog', 'Preview files in Claude Cowork (beta)', '', 'product preview -'],
    ['openai-release-notes', 'Preview access to dots for Enterprise', '', 'product preview -'],
    ['openai-release-notes', 'Linux desktop preview and agent imports', '', 'product preview -'],
    ['openai-release-notes', 'Codex for Linux: preview limited to Pro users', '', 'product preview -'],
    ['openai-release-notes', 'Codex for Linux', 'Available to preview partners in the US today.', 'product preview -'],
    ['google-models', 'Gemini 5 Flash', 'You can now preview the model in AI Studio.', 'model preview closed'],
  ]) assert.equal(of(source, title, summary), expected, title);
});
