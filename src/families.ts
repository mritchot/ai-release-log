/** Model families and products an announcement can be about. The ids are in
 *  addresses that readers save and subscribe to: never change one. A family
 *  is matched only in its own lab's announcements. */
import type { Entry, Kind } from './types.ts';

export interface Topic {
  id: string;
  lab: string;
  name: string;
  pattern: RegExp;
}
export interface Family extends Topic {
  kind: Kind;
}

const MODEL_LIST: Readonly<Record<string, readonly (readonly [id: string, name: string, kind: Kind, pattern: RegExp])[]>> = {
  anthropic: [
    ['claude-fable', 'Claude Fable', 'text', /\bfable\b(?: ?\d)?/i],
    ['claude-mythos', 'Claude Mythos', 'text', /\bmythos\b/i],
    ['claude-opus', 'Claude Opus', 'text', /\bopus\b/i],
    ['claude-sonnet', 'Claude Sonnet', 'text', /\bsonnet\b/i],
    ['claude-haiku', 'Claude Haiku', 'text', /\bhaiku\b/i],
  ],
  openai: [
    ['gpt-6', 'GPT-6', 'text', /\bgpt-6(?:\.\d)?\b(?![. -]*rosalind)/i],
    ['gpt-5', 'GPT-5', 'text', /\bgpt-5(?:\.\d)?\b/i],
    ['gpt-4', 'GPT-4', 'text', /\bgpt-4(?:\.\d|o)?\b/i],
    ['gpt-live', 'GPT-Live', 'audio', /\bgpt-live(?!-transcribe)/i],
    ['gpt-realtime', 'GPT-Realtime', 'audio', /\bgpt-realtime/i],
    ['gpt-transcribe', 'GPT-Transcribe', 'audio', /\bgpt[- ](?:live[- ])?transcribe/i],
    ['gpt-image', 'GPT Image', 'image', /\bgpt-image|\bimages \d\.\d|\bchatgpt images\b/i],
    ['gpt-rosalind', 'GPT-Rosalind', 'text', /\brosalind\b/i],
    ['gpt-red', 'GPT-Red', 'text', /\bgpt-red\b/i],
    ['gpt-oss', 'gpt-oss', 'text', /\bgpt-oss/i],
    ['sora', 'Sora', 'video', /\bsora\b/i],
  ],
  google: [
    ['gemini-4', 'Gemini 4', 'text', /\bgemini[ -]4\b(?![ -]live)/i],
    ['gemini-3', 'Gemini 3', 'text', /\bgemini[ -]3(?:\.\d)?\b(?!\.\d)(?![ -](?:(?:flash(?:-lite)?[ -])?(?:tts|live|image)|text-to-speech|transcribe))|^3\.\d flash/i],
    ['gemini-2', 'Gemini 2', 'text', /\bgemini[ -]2(?:\.\d)?\b/i],
    ['gemini-live', 'Gemini Live', 'audio', /\bgemini[ -](?:\d(?:\.\d)?[ -])?live (?:duplex )?(?:\d|translate|and|with|&|generally|\()|\bgemini[ -]\d(?:\.\d)?[ -]live\b/i],
    ['gemini-tts', 'Gemini TTS', 'audio', /\bgemini[ -][\d.]+[ -](?:flash(?:-lite)?[ -])?(?:tts|text-to-speech)/i],
    ['gemini-transcribe', 'Gemini Transcribe', 'audio', /\b[Gg]emini[ -](?:[\d.]+[ -](?:flash[ -])?[Tt]|T)ranscribe/],
    ['gemini-omni', 'Gemini Omni', 'video', /\bgemini[ -]omni/i],
    ['gemini-robotics', 'Gemini Robotics', 'other', /\bgemini robotics/i],
    ['gemini-decision', 'Gemini Decision', 'text', /\bgemini[ -]decision/i],
    ['gemini-embedding', 'Gemini Embedding', 'other', /\bgemini[ -]embedding/i],
    ['gemini-titanium', 'Gemini Titanium', 'text', /\bgemini titanium/i],
    ['gemini-nano', 'Gemini Nano', 'text', /\bgemini nano\b(?! banana)/i],
    ['nano-banana', 'Nano Banana', 'image', /\bnano[ -]banana\b|\bgemini-3\.1-flash(?:-lite)?-image/i],
    ['lyria', 'Lyria', 'audio', /\blyria\b/i],
    ['veo', 'Veo', 'video', /\bveo\b/i],
    ['imagen', 'Imagen', 'image', /\bimagen\b/i],
    ['genie', 'Genie', 'other', /\bgenie\b/i],
    ['gemma', 'Gemma', 'text', /\b\w*gemma\b/i],
    ['alphagenome', 'AlphaGenome', 'other', /\balphagenome\b/i],
    ['alphafold', 'AlphaFold', 'other', /\balphafold\b/i],
    ['alphaproof', 'AlphaProof', 'other', /\balphaproof\b/i],
    ['weathernext', 'WeatherNext', 'other', /\bweathernext\b/i],
    ['timesfm', 'TimesFM', 'other', /\btimesfm\b/i],
    ['tabfm', 'TabFM', 'other', /\btabfm\b/i],
    ['magenta', 'Magenta', 'audio', /\bmagenta\b/i],
  ],
  meta: [
    ['muse-spark', 'Muse Spark', 'text', /\bmuse spark\b/i],
    ['muse-wonder', 'Muse Wonder', 'text', /\bmuse wonder\b/i],
    ['muse-ember', 'Muse Ember', 'text', /\bmuse ember\b/i],
    ['muse-glimmer', 'Muse Glimmer', 'text', /\bmuse[ -]glimmer\b/i],
    ['muse-image', 'Muse Image', 'image', /\bmuse image\b/i],
    ['muse-video', 'Muse Video', 'video', /\bmuse (?:image and )?video\b/i],
    ['llama', 'Llama', 'text', /\bllama\b/i],
  ],
  spacexsi: [
    ['grok-4', 'Grok 4', 'text', /\bgrok[ -]4(?:\.\d)?\b/i],
    ['grok-build-model', 'Grok Build (model)', 'text', /\bgrok-build-\d/i],
    ['grok-voice', 'Grok Voice', 'audio', /\bgrok[ -]voice[ -](?:\d|transcribe)/i],
    ['grok-imagine', 'Grok Imagine', 'image', /\bgrok[ -]imagine|\bimagine (?:image|video) \d/i],
  ],
  alibaba: [
    ['qwen', 'Qwen', 'text', /\bqwen ?\d[\w.]*(?!.{0,4}(?:ubtree))|\bqwen-(?:flash|plus|max|turbo)/i],
    ['qwen-audio', 'Qwen-Audio', 'audio', /\bqwen-audio/i],
    ['qwen-image', 'Qwen-Image', 'image', /\bqwen-(?:mt-)?image/i],
    ['qwen-svg', 'Qwen-SVG', 'image', /\bqwen-svg/i],
    ['qwen-drive', 'Qwen-Drive', 'other', /\bqwen-drive/i],
    ['qwen-agentworld', 'Qwen-AgentWorld', 'other', /\bqwen-agentworld/i],
    ['wan', 'Wan', 'video', /\bwan ?\d/i],
    ['happywan', 'HappyWan', 'video', /\bhappywan/i],
    ['happyoyster', 'HappyOyster', 'other', /\bhappyoyster/i],
  ],
  deepseek: [
    ['deepseek-v4', 'DeepSeek V4', 'text', /\bdeepseek[- ]v4/i],
    ['deepseek-other', 'DeepSeek V3 and R1', 'text', /\bdeepseek[- ](?:v3|r\d)/i],
  ],
  kimi: [
    ['kimi-k3', 'Kimi K3', 'text', /\bkimi[- ]k3/i],
    ['kimi-k2', 'Kimi K2', 'text', /\bkimi[- ]k2/i],
  ],
  zai: [
    ['glm', 'GLM', 'text', /\bglm[- ]\d/i],
  ],
  minimax: [
    ['minimax-m', 'MiniMax M', 'text', /\bminimax[- ]m\d/i],
    ['minimax-h', 'MiniMax H', 'video', /\bminimax[- ]h\d|\bthe h3 family/i],
    ['minimax-music', 'MiniMax Music', 'audio', /\bminimax music|^music-\d/i],
  ],
  stepfun: [
    ['step', 'Step', 'text', /\bstep[- ]\d/i],
  ],
  amazon: [
    ['nova', 'Nova', 'text', /\bnova \w+|\bamazon nova/i],
    ['ergo', 'Ergo', 'text', /\bergo\b/i],
    ['chronos', 'Chronos', 'other', /\bchronos\b/i],
    ['mitra', 'Mitra', 'other', /\bmitra\b/i],
  ],
  mistral: [
    ['mistral-large', 'Mistral Large', 'text', /\bmistral large\b|\ble chonk\b/i],
    ['mistral-5', 'Mistral 5', 'text', /\bmistral 5\b|\bnemochonks?\b/i],
    ['mistral-small', 'Mistral Small/Medium', 'text', /\bmistral (?:small|medium)\b/i],
    ['voxtral', 'Voxtral', 'audio', /\bvoxtral\b/i],
    ['mistral-ocr', 'Mistral OCR', 'text', /\b(?:mistral )?ocr \d|\bmistral ocr\b/i],
    ['mistral-embed', 'Mistral Embed', 'other', /\bmistral multimodal embed\b/i],
    ['leanstral', 'Leanstral', 'text', /\bleanstral\b/i],
    ['robostral', 'Robostral', 'other', /\brobostral\b/i],
    ['shieldstral', 'Shieldstral', 'text', /\bshieldstral\b/i],
    ['timestral', 'Timestral', 'other', /\btimestral\b/i],
    ['lidstral', 'LIDstral', 'audio', /\blidstral\b/i],
    ['devstral', 'Codestral and Devstral', 'text', /\b(?:code|dev)stral\b/i],
  ],
  snowflake: [['arctic', 'Arctic', 'text', /\barctic\b|\bswiftkv\b/i]],
  cohere: [
    ['embed', 'Cohere Embed', 'other', /\bembed \d/i],
    ['rerank', 'Cohere Rerank', 'other', /\brerank \d/i],
    ['cohere-transcribe', 'Cohere Transcribe', 'audio', /\bcohere transcribe|\btranscribe \d/i],
    ['cohere-parse', 'Cohere Parse', 'text', /\bcohere parse|\bparse \d|\bintroducing parse\b/i],
    ['north', 'North', 'text', /\bnorth (?:small|micro|mini)\b/i],
    ['command', 'Command', 'text', /\bcommand [ar]\b/i],
    ['aya', 'Aya', 'text', /\baya\b/i],
  ],
  ai2: [
    ['olmo', 'Olmo', 'text', /\bolmo(?:hybrid)? ?\d?\b|\bolmicro\b/i],
    ['molmo', 'Molmo', 'text', /\bmolmo\w*/i],
    ['olmoearth', 'OlmoEarth', 'other', /\bolmoearth\b/i],
    ['olmocr', 'olmOCR', 'text', /\bolmocr\b/i],
    ['tulu', 'Tulu', 'text', /\btulu ?\d*\b/i],
    ['specter', 'SPECTER', 'other', /\bspecter ?\d/i],
    ['vernier', 'Vernier', 'other', /\bvernier\b/i],
    ['hiro', 'HiRO-ACE', 'other', /\bhiro-ace/i],
  ],
  nvidia: [
    ['nemotron', 'Nemotron', 'text', /\bnemotron\b/i],
    ['cosmos', 'Cosmos', 'video', /\bcosmos\b/i],
    ['gr00t', 'GR00T', 'other', /\bgr00t\b/i],
    ['alpamayo', 'Alpamayo', 'other', /\balpamayo\b/i],
    ['parakeet', 'Parakeet', 'audio', /\bparakeet\b/i],
  ],
  'thinking-machines': [
    ['inkling', 'Inkling', 'text', /\binkling\b/i],
  ],
  reflection: [
    ['beam', 'Beam', 'text', /\bbeam\b/i],
    ['iris', 'Iris', 'text', /\biris (?:content|cyber)/i],
  ],
  xiaomi: [
    ['mimo', 'MiMo', 'text', /\bmimo\b/i],
  ],
  inclusionai: [
    ['llada', 'LLaDA', 'text', /\bllada/i],
    ['ling', 'Ling', 'text', /\bling \d/i],
    ['ming', 'Ming', 'text', /\bming[ -]/i],
    ['lingsante', 'LingSante', 'text', /\blingsante\b/i],
    ['duo', 'Duo', 'text', /\bduo 1/i],
    ['singvl', 'SingVL', 'text', /\bsingvl\b/i],
    ['zwz', 'ZwZ', 'text', /\bzwz\d/i],
  ],
  tencent: [
    ['hy', 'Hy (Hunyuan)', 'text', /\bhy ?(?:embodied|mt\d|simulmt|memory|nomas|\d)|\bhunyuan/i],
    ['wevis', 'WeVis', 'text', /\bwevis/i],
    ['wemm', 'WeMM', 'other', /\bwemm\b/i],
  ],
  sakana: [
    ['fugu', 'Fugu', 'text', /\bfugu\b/i],
    ['namazu', 'Namazu', 'text', /\bnamazu\b/i],
  ],
  elevenlabs: [
    ['eleven', 'Eleven models', 'audio', /\beleven (?:v\d|dubbing|music|realtime)|\bvoice design v\d/i],
    ['scribe', 'Scribe', 'audio', /\bscribe v\d/i],
    ['eleven-music', 'Eleven Music', 'audio', /\bmusic v\d|\beleven music\b/i],
    ['eleven-sfx', 'Eleven SFX', 'audio', /\bsfx v\d/i],
  ],
  'ai21-labs': [
    ['jamba', 'Jamba', 'text', /\bjamba/i],
  ],
  apodex: [
    ['apodex', 'Apodex', 'text', /\bapodex[ -]?\d/i],
  ],
  'arcee-ai': [
    ['trinity', 'Trinity', 'text', /\btrinity\b/i],
    ['genesis-science', 'Genesis-Science', 'text', /\bgenesis-science/i],
  ],
  baidu: [
    ['ernie', 'ERNIE', 'text', /\bernie\b/i],
    ['paddleocr', 'PaddleOCR', 'text', /\bpaddleocr\b|\bpp-?\s?ocr|\bunlimited (?:ocr|svg)/i],
  ],
  celeris: [
    ['celeris', 'Celeris', 'text', /\bceleris-?\d/i],
  ],
  'deep-cogito': [
    ['cogito', 'Cogito', 'text', /\bcogito[ -]?v?\d/i],
  ],
  ibm: [
    ['granite', 'Granite', 'text', /\bgranite\b/i],
  ],
  inception: [
    ['mercury', 'Mercury', 'text', /\bmercury\b/i],
  ],
  'institute-of-foundation-models': [
    ['k2-ifm', 'K2', 'text', /\bk2\b/i],
    ['jais', 'Jais', 'text', /\bjais\b/i],
    ['pan', 'PAN', 'video', /\b(?:fast)?pan ?\d/i],
  ],
  'joy-future-academy': [
    ['joyai', 'JoyAI', 'text', /\bjoyai\b/i],
  ],
  kt: [
    ['midm', 'Mi:dm', 'text', /\bmi:?dm\b/i],
  ],
  kuaishou: [
    ['kling', 'Kling', 'video', /\bkling\b(?! ai\b)/i],
    ['kat-coder', 'KAT Coder', 'text', /\bkat[ -]coder/i],
    ['keye', 'Keye', 'text', /\bkeye\b/i],
  ],
  'lg-ai-research': [
    ['exaone', 'EXAONE', 'text', /\bexaone/i],
  ],
  'liquid-ai': [
    ['lfm', 'LFM', 'text', /\blfm\d/i],
    ['liquid-d1', 'Liquid d1', 'text', /\bd1\b/i],
  ],
  longcat: [
    ['longcat', 'LongCat', 'text', /\blongcat\b/i],
  ],
  microsoft: [
    ['mai', 'MAI', 'text', /\bmai-?\s?(?:\d|image|voice|transcribe|realtime|code|cyber|ds)/i],
    ['phi', 'Phi', 'text', /\bphi-?\s?\d/i],
    ['fara', 'Fara', 'text', /\bfara\s?-?\d/i],
    ['vibevoice', 'VibeVoice', 'audio', /\bvibevoice\b/i],
    ['mage-vl', 'Mage VL', 'text', /\bmage[ -]vl/i],
  ],
  'motif-technologies': [
    ['motif', 'Motif', 'text', /\bmotif (?:\d|audio|vision)/i],
  ],
  'multiverse-computing': [
    ['quasar', 'Quasar', 'text', /\bquasar\b/i],
    ['ash', 'Ash', 'other', /\bash\b/i],
  ],
  'nanbeige-llm-lab': [
    ['nanbeige', 'Nanbeige', 'text', /\bnanbeige/i],
  ],
  naver: [
    ['hyperclova-x', 'HyperCLOVA X', 'text', /\bhyperclova/i],
  ],
  'nous-research': [
    ['hermes', 'Hermes', 'text', /\bhermes\b/i],
  ],
  openbmb: [
    ['minicpm', 'MiniCPM', 'text', /\bminicpm/i],
  ],
  perplexity: [
    ['pplx-decider', 'pplx-decider and Guardian', 'text', /\bpplx[ -]decider|\bguardian \d/i],
    ['pplx-embed', 'pplx-embed', 'other', /\bpplx[ -]embed/i],
    ['perplexity-hydra', 'Hydra', 'text', /\bhydra \d/i],
    ['sonar', 'Sonar', 'text', /\bsonar\b/i],
  ],
  'prime-intellect': [
    ['intellect', 'INTELLECT', 'text', /\bintellect-\d/i],
  ],
  'reka-ai': [
    ['reka', 'Reka models', 'text', /\breka (?:flash|core|edge\w*|inverse)|\brho-\d/i],
  ],
  'sk-telecom': [
    ['a.x', 'A.X', 'text', /\ba\.x\b/i],
  ],
  'sarvam-ai': [
    ['sarvam', 'Sarvam', 'text', /\bsarvam[ -](?:\d+b|vision)/i],
    ['bulbul', 'Bulbul', 'audio', /\bbulbul\b/i],
    ['saaras', 'Saaras', 'audio', /\bsaaras\b/i],
  ],
  'servicenow-ai': [
    ['apriel', 'Apriel', 'text', /\bapriel\b/i],
  ],
  'shanghai-innovation-institute': [
    ['nex', 'Nex', 'text', /\bnex[ -](?:n\d|ic\b)/i],
    ['innospark', 'InnoSpark', 'text', /\binnospark/i],
    ['tau-0', 'τ0', 'other', /\btau 0\b/i],
  ],
  'swiss-ai-initiative': [
    ['apertus', 'Apertus', 'text', /\bapertus\b/i],
  ],
  'technology-innovation-institute': [
    ['falcon', 'Falcon', 'text', /\bfalcon\b/i],
  ],
  'trillion-labs': [
    ['gravity', 'Gravity', 'text', /\b\w*gravity(?:ocr)?\b/i],
    ['zoro', 'Zoro', 'text', /\bzoro\b/i],
  ],
  upstage: [
    ['solar', 'Solar', 'text', /\bsolar (?:\w+ ?\d|open)/i],
  ],
  'bytedance-seed': [
    ['seedream', 'Seedream', 'image', /\bseedream\b/i],
    ['seedance', 'Seedance', 'video', /\bseedance\b/i],
    ['seed-audio', 'Seed Audio', 'audio', /\bseed[ -]?audio\b|\bseedrealtime\b/i],
    ['seed3d', 'Seed3D', 'other', /\bseed3d\b/i],
    ['seed', 'Seed', 'text', /\bseed ?\d\.\d|\bseed-oss/i],
  ],
  'hugging-face': [
    ['smollm', 'SmolLM', 'text', /\bsmol(?:lm|vlm)/i],
  ],
  'black-forest-labs': [
    ['flux', 'FLUX', 'image', /\bflux\b/i],
  ],
  runway: [
    ['runway-gen', 'Gen', 'video', /\bgen-\d/i],
    ['aleph', 'Aleph', 'video', /\baleph\b/i],
    ['praxis', 'Praxis', 'other', /\bpraxis-?\d/i],
    ['gwm', 'GWM', 'video', /\bgwm\b/i],
    ['solaris', 'Solaris', 'video', /\bsolaris\b/i],
  ],
  suno: [
    ['suno', 'Suno v models', 'audio', /\bv\d(?:\.\d)?\b/i],
  ],
  'shanghai-ai-laboratory': [
    ['sage', 'Sage', 'text', /\bsage\b/i],
    ['intern', 'Intern', 'text', /\bintern(?:lm|vl|lumina)?[ -]?(?:s\d|\d|u\d|decision)/i],
  ],
  'typesafe-ai': [
    ['jev', 'Jev', 'text', /\bjev\b/i],
  ],
  'physical-intelligence': [
    ['pi', 'π', 'other', /\bpi ?\d|π/i],
  ],
  'luma-ai': [
    ['ray', 'Ray', 'video', /\bray ?\d/i],
  ],
  'stability-ai': [
    ['stable-audio', 'Stable Audio', 'audio', /\bstable audio\b/i],
    ['stable-diffusion', 'Stable Diffusion', 'image', /\bstable diffusion\b/i],
  ],
  huawei: [
    ['openpangu', 'openPangu', 'text', /\bopenpangu\b/i],
  ],
  sensetime: [
    ['sensenova', 'SenseNova', 'text', /\bsensenova\b/i],
    ['kairos', 'Kairos', 'other', /\bkairos\b/i],
  ],
  baai: [
    ['arex', 'AREX', 'text', /\barex\b/i],
    ['bge', 'BGE', 'other', /\bbge\b/i],
    ['innata', 'Innata', 'other', /\binnata\b/i],
  ],
  poolside: [
    ['laguna', 'Laguna', 'text', /\blaguna\b/i],
  ],
  cognition: [
    ['swe', 'SWE', 'text', /\bswe-\d/i],
  ],
  writer: [
    ['palmyra', 'Palmyra', 'text', /\bpalmyra\b/i],
  ],
  'h-company': [
    ['holo', 'Holo', 'text', /\bholo(?:tron)?\d/i],
    ['neomme', 'NeoMME', 'other', /\bneomme\b/i],
  ],
  zyphra: [
    ['zaya', 'ZAYA', 'text', /\bzaya\d/i],
    ['zonos', 'ZONOS', 'audio', /\bzonos\d/i],
    ['zuna', 'ZUNA', 'other', /\bzuna\d/i],
  ],
  'aleph-alpha': [
    ['bienenelfe', 'Bienenelfe', 'text', /\bbienenelfe\b/i],
  ],
  'salesforce-ai-research': [
    ['blip', 'BLIP', 'text', /\bblip\b/i],
    ['moirai', 'Moirai', 'other', /\bmoirai\b/i],
  ],
  rakuten: [
    ['rakutenai', 'RakutenAI', 'text', /\brakutenai\b/i],
  ],
  'preferred-networks': [
    ['plamo', 'PLaMo', 'text', /\bplamo\b/i],
  ],
  kakao: [
    ['kanana', 'Kanana', 'text', /\bkanana\b/i],
  ],
  'ai-singapore': [
    ['sea-lion', 'SEA-LION', 'text', /\bsea[ -]lion\b/i],
  ],
  yandex: [
    ['alice-ai', 'Alice AI', 'text', /\balice ?ai (?:foundation|t5|llm|\d)/i],
  ],
  sber: [
    ['gigachat', 'GigaChat', 'text', /\bgigachat/i],
    ['gigaam', 'GigaAM', 'audio', /\bgigaam\b/i],
    ['giga-embeddings', 'Giga Embeddings', 'other', /\bgiga[ -]embeddings/i],
  ],
  kyutai: [
    ['moshi', 'Moshi', 'audio', /\bmoshi\b/i],
    ['pocket-tts', 'Pocket TTS', 'audio', /\bpocket tts\b/i],
  ],
  'skywork-ai': [
    ['matrix-game', 'Matrix Game', 'video', /\bmatrix[ -]game/i],
  ],
  lightricks: [
    ['ltx', 'LTX', 'video', /\bltx-?\s?\d/i],
  ],
  ideogram: [
    ['ideogram', 'Ideogram', 'image', /\bideogram \d/i],
  ],
  pixverse: [
    ['pixverse-v', 'PixVerse V', 'video', /\bv\d(?:\.\d)?\b/i],
    ['pixverse-r', 'PixVerse R', 'video', /\br\d\b/i],
  ],
  pika: [
    ['pika', 'Pika', 'video', /\bpika (?:h?\d|music|sfx|speech|soundtrack|enact)/i],
  ],
  deepgram: [
    ['deepgram-nova', 'Nova', 'audio', /\bnova-\d/i],
    ['deepgram-flux', 'Flux', 'audio', /\bflux\b/i],
  ],
  assemblyai: [
    ['universal', 'Universal', 'audio', /\buniversal-\d|\bassemblyai-stt/i],
    ['assemblyai-tts', 'AssemblyAI-TTS', 'audio', /\bassemblyai-tts/i],
  ],
  cartesia: [
    ['sonic', 'Sonic', 'audio', /\bsonic-\d/i],
    ['ink', 'Ink', 'audio', /\bink-(?:\d|preview)/i],
  ],
  'fish-audio': [
    ['fish-s', 'Fish S models', 'audio', /\bs\d-?(?:pro|mini)?\b/i],
    ['fish-realtime', 'Fish Realtime', 'audio', /\brealtime\d/i],
  ],
  recursive: [
    ['flint', 'Flint', 'text', /\bflint\b/i],
  ],
  humans: [
    ['ampersand', 'Ampersand', 'text', /\bampersand\b/i],
  ],
  odyssey: [
    ['odyssey', 'Odyssey', 'video', /\bodyssey-\d/i],
  ],
  'generalist-ai': [
    ['generalist-gen', 'GEN', 'other', /\bgen-\d/i],
  ],
  'skild-ai': [
    ['skild-s', 'Skild S1', 'other', /\bs1\b/i],
  ],
  figure: [
    ['helix', 'Helix', 'other', /\bhelix\b/i],
  ],
  wayve: [
    ['gaia', 'GAIA', 'other', /\bgaia-\d/i],
  ],
  jetbrains: [
    ['mellum', 'Mellum', 'text', /\bmellum/i],
  ],
  teleai: [
    ['xing', 'Xing', 'text', /\bxing ?(?:\d|vl|audio)/i],
  ],
  openmoss: [
    ['moss', 'MOSS', 'text', /\bmoss\b/i],
    ['eta0', 'ETA0', 'text', /\beta0\b/i],
  ],
  'bilibili-index': [
    ['index', 'Index', 'text', /\bindex ?(?:translate|echo|homura|nailong|tts)/i],
  ],
  'sb-intuitions': [
    ['sarashina', 'Sarashina', 'text', /\bsarashina ?(?:\d|image)/i],
  ],
  'llm-jp': [
    ['llm-jp', 'LLM-jp', 'text', /\bllm[ -]jp[ -](?:\d|moshi)/i],
  ],
  elyza: [
    ['elyza', 'ELYZA', 'text', /\belyza (?:thinking|llm|\d)/i],
  ],
  stockmark: [
    ['stockmark', 'Stockmark', 'text', /\bstockmark\b/i],
  ],
  'krafton-ai': [
    ['raon', 'Raon', 'text', /\braon\b/i],
  ],
  bharatgen: [
    ['param', 'Param', 'text', /\bparam ?\d/i],
    ['patram', 'Patram', 'text', /\bpatram/i],
  ],
  'soket-ai': [
    ['eka', 'EKA', 'text', /\beka[ -]\d/i],
  ],
  typhoon: [
    ['typhoon', 'Typhoon', 'text', /\btyphoon\b/i],
  ],
  eurollm: [
    ['eurollm', 'EuroLLM', 'text', /\beurollm/i],
  ],
  'barcelona-supercomputing-center': [
    ['alia', 'ALIA', 'text', /\balia\b/i],
    ['salamandra', 'Salamandra', 'text', /\bsalamandra\b/i],
  ],
  speakleash: [
    ['bielik', 'Bielik', 'text', /\bbielik[ -](?:\d|one|splade|v\d)/i],
  ],
  pleias: [
    ['pleias', 'Pleias', 'text', /\bpleias[ -](?:ocr|slm|\d)/i],
    ['baguettotron', 'Baguettotron', 'text', /\b(?:medi)?baguett\w+/i],
  ],
  lighton: [
    ['lightonocr', 'LightOnOCR', 'text', /\blightonocr\b/i],
    ['lighton-search', 'LightOn retrieval models', 'other', /\bm?(?:slide|late|dense)on\b|\blighton[ -]rerank/i],
  ],
  't-tech': [
    ['t-decision', 'T-Decision', 'text', /\bt[ -]decision/i],
  ],
  prismml: [
    ['bonsai', 'Bonsai', 'text', /\bbonsai\b/i],
  ],
  krea: [
    ['krea', 'Krea', 'image', /\bkrea \d/i],
  ],
  recraft: [
    ['recraft', 'Recraft', 'image', /\brecraft v\d/i],
  ],
  bria: [
    ['fibo', 'FIBO', 'image', /\bfibo\b/i],
    ['rmbg', 'RMBG', 'image', /\brmbg\b/i],
  ],
  'sand-ai': [
    ['magi', 'MAGI', 'video', /\bmagi[ -]\d/i],
  ],
  vidu: [
    ['vidu', 'Vidu', 'video', /\bvidu (?:q|s)?\d/i],
  ],
  vast: [
    ['tripo', 'Tripo', 'other', /\btripo ?\w*\d/i],
  ],
  gradium: [
    ['phonon', 'Phonon', 'audio', /\bphonon\b/i],
    ['gradium-tts', 'Gradium TTS', 'audio', /\bgradium[ -]tts\b/i],
    ['gradium-translate', 'Gradium Translate', 'audio', /\bgradium translate\b/i],
  ],
  inworld: [
    ['inworld-tts', 'Inworld TTS', 'audio', /\btts-\d/i],
    ['sava', 'SAVA', 'audio', /\bsava\b/i],
  ],
  soniox: [
    ['omnio', 'Soniox Omnio', 'audio', /\bomnio\b/i],
  ],
  'boson-ai': [
    ['higgs', 'Higgs', 'audio', /\bhiggs (?:tts|realtime|audio|asr)/i],
  ],
  'hume-ai': [
    ['octave', 'Octave', 'audio', /\boctave\b/i],
  ],
  'resemble-ai': [
    ['chatterbox', 'Chatterbox', 'audio', /\bchatterbox\b/i],
  ],
  speechmatics: [
    ['oak', 'Oak', 'audio', /\boak\b/i],
  ],
  'smallest-ai': [
    ['lightning', 'Lightning', 'audio', /\blightning v?\d/i],
    ['electron', 'Electron', 'text', /\belectron\b/i],
    ['smallest-hydra', 'Hydra', 'audio', /\bhydra\b/i],
  ],
  'twelve-labs': [
    ['pegasus', 'Pegasus', 'video', /\bpegasus\b/i],
    ['marengo', 'Marengo', 'video', /\bmarengo\b/i],
    ['arkle', 'Arkle', 'video', /\barkle\b/i],
  ],
  cursor: [
    ['composer', 'Composer', 'text', /\bcomposer \d/i],
  ],
  superwhisper: [
    ['superwhisper-s', 'Superwhisper S', 'audio', /\bs[12](?:[- ](?:voice|language|mini|bonk))?\b/i],
  ],
  'jina-ai': [
    ['jina-embeddings', 'Jina Embeddings', 'other', /\bjina[- ]embeddings?\b/i],
    ['jina-reranker', 'Jina Reranker', 'other', /\bjina[- ]reranker\b/i],
  ],
  'voyage-ai': [
    ['voyage', 'Voyage', 'other', /\bvoyage-[a-z\d]+-?\d*/i],
    ['voyage-rerank', 'Voyage rerank', 'other', /\brerank-\d/i],
  ],
  mixedbread: [
    ['mxbai', 'mxbai', 'other', /\bmxbai-/i],
    ['toast', 'Toast', 'other', /\btoast \d/i],
  ],
  decart: [
    ['lucy', 'Lucy', 'video', /\blucy\b/i],
    ['oasis', 'Oasis', 'video', /\boasis\b/i],
  ],
  'world-labs': [
    ['marble', 'Marble', 'video', /\bmarble\b/i],
    ['atlas', 'Atlas', 'video', /\batlas\b/i],
  ],
  'unconventional-ai': [
    ['un-0', 'Un-0', 'image', /\bun-0\b/i],
  ],
};

const PRODUCT_LIST: Readonly<Record<string, readonly (readonly [id: string, name: string, pattern: RegExp])[]>> = {
  openai: [
    ['chatgpt', 'ChatGPT', /\bchatgpt\b|\bgpts\b/i],
    ['codex', 'Codex', /\bcodex\b/i],
    ['openai-api', 'OpenAI API', /\bopenai (?:api|platform)\b|\b(?:responses|agents|decisions|realtime|live|images?|batch|assistants) api\b|\bapi_platform\b/i],
    ['sora-app', 'Sora app', /\bsora app\b|\bsora\b(?! ?\d)/i],
  ],
  anthropic: [
    ['claude-code', 'Claude Code', /\bclaude code\b/i],
    ['claude-cowork', 'Claude Cowork', /\bcowork\b/i],
    ['claude-enterprise', 'Claude Enterprise', /\bclaude (?:for )?enterprise\b|\benterprise plans?\b/i],
    ['claude-platform', 'Claude Platform and API', /\bclaude (?:api|(?:developer )?platform|console|managed agents)\b/i],
    ['claude-security', 'Claude Security', /\bclaude security\b/i],
    ['claude-tag', 'Claude Tag', /\bclaude tag\b/i],
  ],
  google: [
    ['gemini-app', 'Gemini app', /\bgemini (?:app|spark)\b|\bgemini (?:on|in) (?:mac|your|chrome|android)\b/i],
    ['gemini-api', 'Gemini API and AI Studio', /\bgemini api\b|\bai studio\b|\binteractions api\b/i],
    ['antigravity', 'Antigravity', /\bantigravity\b/i],
    ['google-flow', 'Google Flow', /\bgoogle flow\b/i],
  ],
  meta: [['muse-app', 'Muse app', /\bmuse\b(?![ -](?:spark|wonder|ember|glimmer|image|video|charm|and|models?\b))/i]],
  spacexsi: [
    ['grok-bot', 'Grok Bot', /\bgrok bots?\b/i],
    ['grok-build', 'Grok Build', /\bgrok build\b/i],
  ],
  kimi: [['kimi-code', 'Kimi Code', /\bkimi code\b/i]],
  elevenlabs: [
    ['elevenagents', 'ElevenAgents', /\belevenagents\b/i],
    ['elevencreative', 'ElevenCreative', /\belevencreative\b/i],
    ['elevenapi', 'ElevenAPI', /\belevenapi\b/i],
  ],
};

export const FAMILIES: readonly Family[] = Object.entries(MODEL_LIST).flatMap(([lab, list]) => list.map(([id, name, kind, pattern]) => ({ id, lab, name, kind, pattern })));
export const PRODUCTS: readonly Topic[] = Object.entries(PRODUCT_LIST).flatMap(([lab, list]) => list.map(([id, name, pattern]) => ({ id, lab, name, pattern })));
export const FAMILY_BY_ID: ReadonlyMap<string, Family> = new Map(FAMILIES.map((f) => [f.id, f]));
export const PRODUCT_BY_ID: ReadonlyMap<string, Topic> = new Map(PRODUCTS.map((p) => [p.id, p]));

const byLab = <T extends Topic>(list: readonly T[]): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const t of list) out.set(t.lab, [...(out.get(t.lab) ?? []), t]);
  return out;
};
const FAMILIES_OF = byLab(FAMILIES);
const PRODUCTS_OF = byLab(PRODUCTS);

const named = (list: readonly Topic[], text: string): string[] => list.filter((t) => t.pattern.test(text)).map((t) => t.id);

/** The lab's model families a text names. */
export const familiesIn = (lab: string, text: string): string[] => named(FAMILIES_OF.get(lab) ?? [], text);

/** The first of the lab's models a title names, with its version. */
export function modelIn(lab: string, text: string): { name: string; index: number } | null {
  let best: { name: string; index: number } | null = null;
  for (const f of FAMILIES_OF.get(lab) ?? []) {
    const m = f.pattern.exec(text);
    if (!m || (best && best.index <= m.index)) continue;
    const version = /^[\w.]*(?:[ -](?:v?\d[\w.]*|[A-Z]\d[\w.]*))*/.exec(text.slice(m.index + m[0].length))?.[0] ?? '';
    best = { name: `${m[0]}${version}`.replace(/\.$/, ''), index: m.index };
  }
  return best;
}

/** Sources about one product. */
const SOURCE_PRODUCT: Readonly<Record<string, string>> = { 'google-app': 'gemini-app', 'google-api': 'gemini-api' };

/** What an announcement is about: the lab's own labels and the title decide,
 *  and the summary only when they name nothing. */
export function topics(e: Pick<Entry, 'lab' | 'title' | 'summary' | 'tags'> & { source?: string }): { models: string[]; products: string[] } {
  const labels = e.tags.map((t) => t.replace(/^model:/, '')).join(' | ');
  const find = (list: readonly Topic[]): string[] => {
    const first = named(list, `${e.title} | ${labels}`);
    return first.length > 0 ? first : named(list, e.summary);
  };
  const own = SOURCE_PRODUCT[e.source ?? ''];
  const products = find(PRODUCTS_OF.get(e.lab) ?? []);
  return { models: find(FAMILIES_OF.get(e.lab) ?? []), products: own && !products.includes(own) ? [...products, own] : products };
}

/** Labs that make one kind of model. */
const LAB_KIND: Readonly<Record<string, Kind>> = {
  elevenlabs: 'audio',
  suno: 'audio',
  deepgram: 'audio',
  assemblyai: 'audio',
  cartesia: 'audio',
  'fish-audio': 'audio',
  gradium: 'audio',
  soniox: 'audio',
  'boson-ai': 'audio',
  'hume-ai': 'audio',
  'resemble-ai': 'audio',
  speechmatics: 'audio',
  'smallest-ai': 'audio',
  kyutai: 'audio',
  runway: 'video',
  'luma-ai': 'video',
  pika: 'video',
  pixverse: 'video',
  vidu: 'video',
  'sand-ai': 'video',
  lightricks: 'video',
  decart: 'video',
  'twelve-labs': 'video',
  'black-forest-labs': 'image',
  midjourney: 'image',
  ideogram: 'image',
  recraft: 'image',
  krea: 'image',
  bria: 'image',
  'physical-intelligence': 'other',
  'generalist-ai': 'other',
  'skild-ai': 'other',
  figure: 'other',
  wayve: 'other',
  'isomorphic-labs': 'other',
  vast: 'other',
  'world-labs': 'other',
  odyssey: 'other',
};

/** The words that tell a kind, tried in this order. */
const KIND_WORDS: readonly (readonly [Kind, RegExp])[] = [
  ['other', /\b(?:embed\w*|rerank\w*|ranking model|robot\w*|3d model|world models?|weather|protein|genom\w+|molecul\w+|time[- ]series|forecasting|tabular|physics|driving|vision-language-action|vla)\b/i],
  ['audio', /\b(?:text-to-speech|speech|tts|asr|voices?|music|songs?|audio model|text-to-audio|transcri\w+|dubbing|sound effects?)\b/i],
  ['video', /\b(?:video (?:model|generation)|text-to-video|image-to-video|avatars?)\b/i],
  ['image', /\b(?:image (?:model|generation|editing)|text-to-image|typography|vector graphics)\b/i],
  ['text', /\b(?:language models?|llms?|text model|multimodal|vision and language|reasoning|coding|agentic|instruct|moe|mixture[- ]of[- ]experts|tokens?|chat|ocr|translat\w+)\b/i],
];

/** A bare word in a model's name: "FLUX 3 Video", "LFM3 Audio", "Pika SFX". */
const NAME_WORD: Readonly<Record<string, Kind>> = { image: 'image', video: 'video', audio: 'audio', music: 'audio', speech: 'audio', sfx: 'audio', soundtrack: 'audio', livetranslate: 'audio', action: 'other', timeseries: 'other' };
function kindInName(lab: string, title: string): Kind | undefined {
  const at = modelIn(lab, title)?.index;
  if (at === undefined) return undefined;
  const name = title.slice(at).split(/[:：|]|\s(?:with|for|in|on)\s/i)[0] ?? '';
  return NAME_WORD[/\b(?:image|video|audio|music|speech|sfx|soundtrack|livetranslate|action|timeseries)\b/i.exec(name)?.[0].toLowerCase() ?? ''];
}

/** The kind of model a release is, or null when nothing tells. */
export function kindOf(e: Pick<Entry, 'lab' | 'title' | 'summary'>, models: readonly string[]): Kind | null {
  // the task Hugging Face gives an upload opens its summary
  const task = / weights on Hugging Face$/.test(e.title) ? TASK_KIND[/^(.+?) with downloadable weights/.exec(e.summary)?.[1] ?? ''] : undefined;
  const said = (text: string): Kind | undefined => KIND_WORDS.find(([, words]) => words.test(text))?.[0];
  const family = FAMILY_BY_ID.get(familiesIn(e.lab, e.title)[0] ?? models[0] ?? '');
  // a lab's language model family often lends its name to a speech or an
  // image model: "Granite Speech 5.0"
  const own = family?.kind === 'text' ? (said(e.title) ?? 'text') : family?.kind;
  return kindInName(e.lab, e.title) ?? task ?? own ?? said(e.title) ?? LAB_KIND[e.lab] ?? said(e.summary) ?? null;
}

const TASK_KIND: Readonly<Record<string, Kind>> = {
  'Text model': 'text', 'Vision and language model': 'text', 'Multimodal model': 'text',
  'Image model': 'image', 'Image editing model': 'image', 'Video model': 'video',
  'Speech model': 'audio', 'Speech recognition model': 'audio', 'Audio model': 'audio',
  'Embedding model': 'other', 'Ranking model': 'other', 'Robotics model': 'other', '3D model': 'other',
};
