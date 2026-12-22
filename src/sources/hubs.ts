/** The weights labs upload to Hugging Face. Most organizations also upload
 *  training stages, ports, adapters and research checkpoints; the filters here
 *  leave those out. */
import type { RawItem, Source } from '../types.ts';
import { hub } from './shared.ts';

/** The repository's name in lower case, with spaces for hyphens and
 *  underscores. Unlike the title it keeps every suffix. */
const repo = (i: RawItem): string => (i.url.split('/').pop() ?? '').toLowerCase().replace(/[-_]+/g, ' ');

/** Parts, ports, training stages and benchmark fine-tunes of a model. */
const SIDE =
  /\b(?:tokenizer|encoder (?:tiny|medium|mediumplus)|comfy(?:ui)?|diffusers|safetensors|coreml|vllm|sglang|mindspore|ascend|litert|webgpu|llamacpp|audiocpp|transformers|npu|amdnpu|amdgpu|tensorrt|mtp|jlens|loras?|adapter|specdecoder|checkpoints?|ckpt|sft|dpo|rlvr|grpo|midtrain|pre ?train(?:ed)?|pre anneal|intermediate|unpacked|prequantized|untied|legacy|dummy|tiny random|stage ?\d|phase ?\d|libero|droid|robotwin|robocasa\d*|robodojo|so10\d|lerobot|w\da\d+)\b/;

interface Rules {
  /** Families that count. Left out, every upload counts that is no side product. */
  own?: RegExp;
  /** More to leave out. */
  not?: RegExp;
  /** The organization uploads dozens at a time, so read a longer list. */
  long?: boolean;
  /** For a lab's second organization. */
  name?: string;
}

/** An organization's list with only its releases. Patterns see `repo`. */
function releases(lab: string, org: string, { own, not, long, name }: Rules = {}): Source {
  const source = hub(lab, org, {
    keep: (i) => {
      const r = repo(i);
      return !SIDE.test(r) && (!own || own.test(r)) && !not?.test(r);
    },
  });
  return { ...source, ...(name ? { name } : {}), ...(long ? { url: source.url.replace('limit=40', 'limit=150') } : {}) };
}

/** The older models of the Keye team. They are on both of its accounts, on the
 *  organization's with the date of a move in November 2026. */
const OLD_KEYE = /^(?:keye vl (?:2\.0 30b|1 5|8b|671b)|videotemp o3|thyme (?:rl|sft))/;

export const HUBS: readonly Source[] = [
  // on the Artificial Analysis leaderboard
  releases('ai21-labs', 'ai21labs', { own: /jamba/, not: /\btiny\b/ }),
  releases('ai9stars', 'ai9stars'),
  releases('ai2', 'allenai', { own: /^(?:olmo(?:\w* \d|earth| ?hybrid| ?ocr)|olmicro|bolmo|molmo\w*|(?:dr )?tulu|specter\d|tmax|robotracker|emo$)/, not: /\b(?:small|tiny|nano|large|late|ft|tb|warp|zero)\b| rby1/, long: true }),
  releases('apodex', 'apodex'),
  releases('arcee-ai', 'arcee-ai', { own: /^(?:trinity|afm|virtuoso|arcee)/, not: /\b(?:block|kda|truebase|ov)\b/ }),
  releases('baidu', 'baidu'),
  releases('baidu', 'PaddlePaddle', { own: /^(?:paddleocr|pp |ernie|hpd)/, not: / (?:tiny|small) /, name: 'PaddleOCR weights on Hugging Face' }),
  releases('snowflake', 'Snowflake', { own: /arctic|swiftkv/, not: /\bfp8\b/ }),
  releases('cohere', 'CohereLabs', { not: /\bthinker\b/ }),
  releases('deep-cogito', 'deepcogito'),
  releases('ibm', 'ibm-granite', { own: /^granite/, not: /\b(?:mlx|gguf|llmon|nc|ensemble)\b/, long: true }),
  releases('institute-of-foundation-models', 'IFM', { own: /^(?:k2|jais|pan\d?|fastpan\d?)\b/, not: /\b(?:nvfp4|gguf|guardrail)\b/, long: true }),
  releases('joy-future-academy', 'jdopensource', { own: /^joyai/ }),
  releases('kt', 'K-intelligence'),
  releases('kuaishou', 'Kwaipilot', { name: 'KAT coding weights on Hugging Face' }),
  releases('kuaishou', 'Kling-Keye', { not: OLD_KEYE, name: 'Keye weights on Hugging Face' }),
  releases('kuaishou', 'Kling-Keye-Official', { not: OLD_KEYE, name: 'Kling-Keye-Official weights on Hugging Face' }),
  releases('kuaishou', 'KlingTeam', { name: 'Kling research weights on Hugging Face' }),
  releases('lg-ai-research', 'LGAI-EXAONE'),
  releases('liquid-ai', 'LiquidAI', { not: /\b(?:router|linter|spellchecker|diffusion|codec|encoder 230m gguf)\b/, long: true }),
  releases('longcat', 'meituan-longcat', { own: /^longcat/ }),
  releases('microsoft', 'microsoft', { own: /^(?:mai|phi|fara|vibevoice|moge|mage vl|aion|bitnet|bioemu|trellis|florence|rho$|magentic|harrier|skala)/, not: /\b(?:normal|vit[sbl]|baselines|acoustictokenizer)\b/, long: true }),
  releases('motif-technologies', 'Motif-Technologies'),
  // the robot arm named DROID is all its first robotics model comes for
  { ...releases('multiverse-computing', 'MultiverseComputingCAI'), keep: (i) => !/ libero\b/.test(repo(i)) },
  releases('nanbeige-llm-lab', 'Nanbeige'),
  releases('naver', 'naver-hyperclovax'),
  releases('nous-research', 'NousResearch', { not: /^(?:meta|llama|kimi|k2|deepseek|bytedance|qwen|moe)\b|atropos|budget|centralized|huskyholdem/ }),
  releases('openbmb', 'openbmb', { own: /^(?:minicpm|voxcpm|agentcpm)/, not: /\blco\b/, long: true }),
  releases('perplexity', 'perplexity-ai', { not: /binaries|\bcomputer\b/ }),
  releases('prime-intellect', 'PrimeIntellect', { own: /^intellect/ }),
  releases('reka-ai', 'RekaAI', { not: /rekaquant/ }),
  releases('sk-telecom', 'skt', { not: / ve$/ }),
  releases('sarvam-ai', 'sarvamai'),
  releases('servicenow-ai', 'ServiceNow-AI'),
  releases('shanghai-innovation-institute', 'nex-agi', { name: 'Nex weights on Hugging Face' }),
  releases('shanghai-innovation-institute', 'sii-research', { not: /\bproposal\b/, name: 'InnoSpark and robotics weights on Hugging Face' }),
  releases('swiss-ai-initiative', 'swiss-ai', { own: /^apertus/, not: / (?:rl|int\d)\b/ }),
  releases('technology-innovation-institute', 'tiiuae', { own: /^falcon/, not: /\b(?:curriculum|1)$/ }),
  releases('trillion-labs', 'trillionlabs', { own: /gravity|^zoro|^tri\b|^trillion/ }),
  releases('upstage', 'upstage'),
  // not on the leaderboard
  releases('bytedance-seed', 'ByteDance-Seed', { not: /\bclt\b|^(?:ahn|confrover)/ }),
  releases('apple', 'apple', { not: /\b(?:confidence|pdbonly|focal)\b|^depthpro\d? \w+$|^fastframes s$|\bcontext\d+/ }),
  releases('hugging-face', 'HuggingFaceTB', { own: /^smol/, not: /\b(?:gsm8k|config|synthetic|nanotron)\b/, name: 'Smol model weights on Hugging Face' }),
  releases('black-forest-labs', 'black-forest-labs', { own: /^flu[xn]/, not: /\bpup\b/ }),
  releases('runway', 'runwayml', { not: /\byam\b/ }),
  releases('shanghai-ai-laboratory', 'internlm', { not: /autoverifier|memdec/ }),
  releases('sakana', 'SakanaAI', { own: /^(?:tinyswallow|namazu|fugu|evo|sparselm|dreamcubed|doc to|text to|ctm|llama 3 karamaru)/, not: /q4f32/ }),
  releases('physical-intelligence', 'physical-intelligence'),
  releases('stability-ai', 'stabilityai', { not: /\b(?:controlnets?|optimized|ryzen)\b/ }),
  releases('huawei', 'openpangu'),
  releases('sensetime', 'sensenova', { own: /^sensenova/, not: /\b(?:native|tailsteer|infographic|preview)\b/ }),
  releases('iflytek', 'iFlytekOpenSource'),
  releases('baai', 'BAAI', { own: /^(?:bge|emu|robobrain|innata|arex|orca|brainmu|verdi|ursa|openseek|omnigen|video xl)/, not: /originalcmd|\b(?:ibq|fsq)\d+/ }),
  releases('poolside', 'poolside', { own: /^laguna/, not: /\b(?:tiny|speculator)\b/ }),
  releases('h-company', 'Hcompany', { not: /\bst (?:late|dense)\b|predecay/ }),
  releases('zyphra', 'Zyphra', { own: /^(?:zaya|zonos|zac|zuna|zamba)/, not: /\bexperts\b|^zonos1 gguf/ }),
  releases('aleph-alpha', 'Aleph-Alpha'),
  releases('salesforce-ai-research', 'Salesforce', { own: /^(?:x?blip\w* (?!next)|moirai|xgen|gta\d|coda|xrouter|xlam)/, not: /kvcache/ }),
  releases('rakuten', 'Rakuten'),
  releases('preferred-networks', 'pfnet', { own: /^plamo/, not: /\b(?:exp\d|w4afp8)/ }),
  releases('kakao', 'kakaocorp', { own: /^kanana/ }),
  releases('ai-singapore', 'aisingapore', { own: /sea lion/, not: /\b(?:fp8|gguf|int4|int8)\b/, long: true }),
  releases('yandex', 'yandex'),
  releases('sber', 'ai-sage', { own: /^(?:giga|gfusion)/, not: /^gigaedge (?:models|enhance)/ }),
  releases('kyutai', 'kyutai', { own: /^(?:moshi\w*|helium|stt|tts|pocket|hibiki|invincible|mimi|aura [\d.]+b|reki \d+b)\b/, not: /teacher|artifacts|candle|without/, long: true }),
  releases('skywork-ai', 'Skywork', { not: /\b(?:dmd|consistency|cm|grpo|flash|540p|720p)\b/ }),
  releases('lightricks', 'Lightricks', { own: /^ltx/, not: /\bmarking\b/ }),
  releases('ideogram', 'ideogram-ai', { not: /\benhancer\b/ }),
  releases('fish-audio', 'fishaudio', { not: /\batd\b/ }),
  releases('recursive', 'RecursiveSI'),
  releases('unconventional-ai', 'un-ai'),
  releases('jetbrains', 'JetBrains', { own: /^mellum/, not: /\bq\d\b|\bmoe$/ }),
  releases('baichuan', 'baichuan-inc', { not: /\bq4\b/ }),
  releases('teleai', 'XingChen-AGI', { not: /ttsjudge|unifrontend|nvvasr/ }),
  releases('teleai', 'Tele-AI', { name: 'TeleChat and TeleStyle weights on Hugging Face' }),
  releases('openmoss', 'OpenMOSS-Team', { own: /^(?:moss|eta)/, long: true }),
  releases('bilibili-index', 'IndexTeam', { long: true }),
  releases('sb-intuitions', 'sbintuitions', { own: /sarashina|^(?:kana|hikari)/, not: /^diafill/ }),
  releases('llm-jp', 'llm-jp', { own: /^(?:llm jp (?:moshi )?v?\d|kaburi)/, not: /\b(?:gguf|prompted|ft)\b/ }),
  releases('elyza', 'elyza'),
  releases('stockmark', 'stockmark'),
  releases('krafton-ai', 'KRAFTON', { own: /raon/ }),
  releases('bharatgen', 'bharatgenai'),
  releases('soket-ai', 'soketlabs'),
  releases('typhoon', 'typhoon-ai', { not: /\b(?:ctc|ngram)\b/ }),
  releases('eurollm', 'utter-project', { own: /^eurollm/ }),
  releases('barcelona-supercomputing-center', 'BSC-LT', { own: /^(?:salamandra|alia|f5)/, not: /\b(?:test|evo)\b/ }),
  releases('speakleash', 'speakleash', { own: /^bielik/, not: /nvfp4|\b(?:dynamic|static)\b/, long: true }),
  releases('pleias', 'PleIAs'),
  releases('lighton', 'lightonai', { own: /^(?:m?(?:late|dense|slide)on|lighton|orion|colgrep|modern(?:bert|colbert)|colbert)/, not: /supervised|regularized|soup|leaderboard|\b(?:kd only|noprompts|fix|(?:16|32)k)\b/ }),
  releases('t-tech', 't-tech', { own: /^t / }),
  releases('prismml', 'prism-ml', { not: /\bdev\b/ }),
  releases('krea', 'krea', { own: /^krea/ }),
  releases('bria', 'briaai', { own: /^(?:rmbg|fibo|bria)/, not: /analyzer|\bjson\b/ }),
  releases('sand-ai', 'sand-ai'),
  releases('vast', 'VAST-AI'),
  // one model per language and many unnamed experiments
  releases('gradium', 'gradium', { own: /^phonon (?:[\d.]+m (?:multilingual|en)|\d(?:\.\d)?(?: [a-z]+)?)$/, long: true }),
  releases('inworld', 'inworld'),
  releases('boson-ai', 'bosonai', { own: /^(?:higgs|orze)/ }),
  releases('hume-ai', 'HumeAI', { own: /^tada/, not: /\bcodec\b/ }),
  releases('resemble-ai', 'ResembleAI', { own: /^(?:chatterbox|dramabox|resemble)/, not: /multilingual [a-z]{2}\b/ }),
  releases('superwhisper', 'superwhisper', { not: /\bgguf\b/ }),
  releases('jina-ai', 'jinaai', { not: /\b(?:gguf|mlx|nvfp4|mxfp8|fp8|onnx)\b/ }),
  // speculators made for other labs' models stay out
  releases('together-ai', 'togethercomputer', { not: /\baurora spec\b/ }),
  // ports and quantizations of other models stay out
  releases('answer-ai', 'answerdotai', { not: /\b(?:onnx|hqq|readbench|checkpoints)\b/ }),
  releases('essential-ai', 'EssentialAI', { not: /\bgguf\b/ }),
  releases('contextual-ai', 'ContextualAI', { not: /\b(?:fp8|nvfp4)\b/ }),
  releases('arc-institute', 'arcinstitute', { not: /dataset|replogle|\bsavanna\b/ }),
  // fine-tunes of other labs' models stay out
  releases('qihoo-360', 'qihoo360', { not: /\bflux\b/ }),
];
