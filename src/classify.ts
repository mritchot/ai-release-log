import type { EntryType, RawItem, Source, Stage, Weights } from './types.ts';

/** Families whose weights the lab publishes. A model named here is open. */
const OPEN =
  /\b(?:gpt-oss(?:-safeguard)?|whisper|gemma|\w*gemma\b|timesfm|magenta|llama|muse spark open|muse glimmer|chronos|mitra|ergo|deepseek[- ](?:v|r|ocr|math|prover|coder|vl)[\w.-]*|minimax[- ]m\d|minimax[- ]h\d|qwen-image|kimi[- ]k\d|step-?3|step[- ]5[- ]preview|glm-\d|nemotron|phi-\d|olmo|molmo|tulu|ling-|ring-|ming-|inkling|beam|mimo)/i;

/** Products and families offered only through the lab's own service. */
const CLOSED =
  /\b(?:claude (?:fable|opus|sonnet|haiku|mythos)|gpt-\d|gpt-(?:realtime|image|audio|live|transcribe)|sora \d|o[1-9](?:-mini|-pro)?\b|gemini(?: [a-z]+){0,2} \d|veo|imagen|lyria|nano banana|muse (?:wonder|spark|ember|image|video)|grok(?: (?:voice|imagine|build))?[ -]\d|nova(?: \d| act| sonic| lite| pro| micro| premier| omni| canvas| reel)|titan|step 5|step-5|stepaudio|speech-\d|hailuo|qwen[\w.]*[- ](?:max|plus|turbo|flash))/i;

/** Announced with open weights that are not out yet. Once the weights are on
 *  Hugging Face, `resolve` marks the model open whatever this says. */
const PENDING = /\b(?:glm-5\.4|minimax[- ]m4)\b/i;
const OPEN_EXACT = /\b(?:muse spark open|step[- ]5[- ]preview)\b/i;
const SAYS_OPEN = /\bopen[- ](?:weights?|sourc\w+|models?)\b|\bweights (?:are|now) (?:available|open)\b|hugging ?face|开源/i;

/** Labs with one answer for every model they have released. */
const LAB_WEIGHTS: Record<string, Weights> = { anthropic: 'closed', deepseek: 'open', elevenlabs: 'closed' };

const RETIRED = /\b(?:deprecat\w*|retir(?:e|ed|es|ing|ement)|sunset\w*|shut(?:ting)? ?down|discontinu\w*|end of (?:life|support)|no longer (?:available|supported)|legacy)\b|下线/i;
const PREVIEW = /\b(?:(?:public|private|limited|open|closed|research|early|developer|experimental)[- ](?:preview|beta|access)|in (?:preview|beta)|preview|beta|early access)\b/i;
const OUT = /\b(?:out of|leaves|leaving|exits) (?:[a-z]+ )?(?:beta|preview)\b/i;
const GA = /\b(?:general(?:ly)? availab(?:le|ility)|GA\b|now available|available (?:now|today)|out of (?:beta|preview))/i;

const MODEL_NAME =
  /\b(?:claude (?:fable|opus|sonnet|haiku|mythos)|gpt-(?:\d[\w.]*|oss|live|image|realtime|transcribe|audio)[\w.-]*|o\d(?:-\w+)?|gemini(?: [a-z]+){0,2}[ -]\d[\w.]*|\w*gemma\b|magenta|timesfm|veo|imagen|lyria|nano banana(?: \d)?(?: (?:lite|pro))?|muse (?:wonder|spark|ember|glimmer|image|video)(?: [\d.]+)?|llama|minimax[- ](?:[mh]\d|speech|music|hailuo)[\w.-]*|genie \d|alphagenome \d|weathernext \d|hailuo|speech-\d|music-\d|kimi[- ]k\d\S*|qwen[\d.]+\S*|qw[qe]\S*|qwen-[\w-]+[\d.]*|happywan\S*|qwen\b(?= ?\d)|wan ?\d[\w.]*|glm-\S+|cog\w+|deepseek[- ](?:v|r)\S+|step[- ]?\d[\w.]*|stepaudio|nova(?: \d| act| sonic| lite| pro| micro| premier| omni| canvas| reel)|ergo|grok(?: (?:voice|imagine|build))?[ -]\d[\w.]*|chronos-\d|mitra-v\d|olmo\w* ?\d|molmo ?\d|mistral \w+ \d|magistral|codestral|devstral|voxtral|nemotron)\b/i;
const RELEASE = /\b(?:introduc\w+|announc\w+|launch\w*|releas\w+|meet|unveil\w*|debut\w*|new model|now available|is here|available (?:now|today|in)|open[- ]sourc\w+|preview)\b|发布|推出|开源/i;

/** Someone else's platform, so the news is where to find the model. */
const PLATFORM = /\b(?:on|in|to|from) (?:microsoft|aws|the eu\b|azure|foundry|amazon bedrock|github|gemini enterprise|vertex|google cloud|openrouter|snowflake|databricks|oracle|mistral cloud|vercel|cursor)\b/i;

/** News about a model that is already out. */
const UPKEEP = /\bpric(?:e|es|ing)\b|\b(?:rate|usage) limits?\b|\bservice tier\b/i;

const SAFETY = /\b(?:safety|safeguards?|alignment|misuse|red[- ]team\w*|system card|model card|threat|cyber(?:security)?|biosecurity|responsible scaling|preparedness|frontier (?:safety|compliance)|child safety|election|policy|regulat\w+|governance|transparency|welfare)\b/i;
const RESEARCH = /\b(?:research|paper|study|benchmark|evaluat\w+|interpretab\w+|technical report|theorem|proof|arxiv|dataset|science|scientif\w+)\b/i;
const COMPANY = /\b(?:partner\w*|acqui\w+|fund(?:ing|raise)|series [a-h]\b|invest\w*|appoint\w*|joins? (?:as|the board)|board of|office|hiring|headquarters|quarter\w*|results|ipo|data cent(?:er|re)s?|gigawatts?|compute (?:deal|agreement)|collaborat\w+|agreement|expand\w*|memorandum)\b/i;

const TAG_TYPE: Record<string, EntryType> = {
  'claude platform': 'api', research: 'research', engineering: 'research', publication: 'research', science: 'research', 'economic research': 'research', interpretability: 'research',
  alignment: 'safety', safety: 'safety', security: 'safety', policy: 'safety', 'societal impacts': 'safety', 'frontier red team': 'safety', 'safety and alignment': 'safety',
  company: 'company', announcements: 'company', product: 'product', 'product releases': 'product', api: 'api',
};

function typeOf(item: RawItem, source: Source): EntryType {
  const t = item.title;
  if (source.openWeights) return 'model';
  const name = MODEL_NAME.exec(t);
  const retired = RETIRED.test(t);
  if (name && !retired && !UPKEEP.test(t)) {
    if (PLATFORM.test(t) && source.lab !== 'amazon') return 'api';
    const before = t.slice(0, name.index);
    const after = t.slice(name.index + name[0].length);
    const extra = `${before} ${after.replace(/\([^)]*\)/g, ' ')}`.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean).length;
    // "Muse Ember 1.1", "GPT-6.3 Astra: ...", "Introducing Claude Opus 5"
    if (extra <= 2 || /^(?: [\w.-]+){0,2}[:：]/.test(after) && before.trim() === '') return 'model';
    if (before.trim() === '' && /^(?: [\w.-]+)?,? (?:brings|lets|arrives|accelerates|says hello|is (?:here|now|out|available))\b/i.test(after)) return 'model';
    if (RELEASE.test(`${before} ${after.slice(0, 60)}`) && !/\b(?:with|using|how|why|in|for|behind)\b/i.test(before)) return 'model';
    // a title that only sets the scene, above text that announces the model
    if (source.type !== 'api' && /\d/.test(name[0]) && !/\b(?:behind|how|why)\b/i.test(before) && /\b(?:introduc|announc|releas|launch|unveil)\w*\b.{0,60}$/i.test(item.summary.slice(0, Math.max(0, item.summary.indexOf(name[0]))).slice(0, 120))) return 'model';
  }
  if (source.type === 'model') return 'model';
  if (SAFETY.test(t) && source.type !== 'api') return 'safety';
  for (const tag of item.tags) {
    const mapped = TAG_TYPE[tag];
    if (mapped && mapped !== 'company') return mapped;
  }
  if (source.type === 'api' || source.type === 'safety') return source.type;
  if (source.type !== 'product' && RESEARCH.test(t)) return 'research';
  if (COMPANY.test(t)) return 'company';
  if (source.type === 'company' && (RELEASE.test(t) || /\bnew\b.*\b(?:features?|tools?|apps?)\b/i.test(t))) return 'product';
  return source.type;
}

function stageOf(item: RawItem): Stage | null {
  if (OUT.test(item.title)) return 'ga';
  // the source's own label wins
  for (const tag of item.tags) {
    if (/deprecat|retired|sunset/.test(tag)) return 'retired';
    if (/preview|beta/.test(tag)) return 'preview';
    if (/general(?:ly)? availab|^ga$/.test(tag)) return 'ga';
  }
  if (RETIRED.test(item.title)) return 'retired';
  if (PREVIEW.test(item.title)) return 'preview';
  if (GA.test(item.title)) return 'ga';
  const lead = item.summary.slice(0, 200);
  if (PREVIEW.test(lead)) return 'preview';
  return GA.test(lead) ? 'ga' : null;
}

/** Whether the model an announcement names can be downloaded. Announcements
 *  that name no model have no answer. */
function weightsOf(item: RawItem, source: Source, type: EntryType): Weights | null {
  if (source.openWeights) return 'open';
  if (type !== 'model' && type !== 'api' && type !== 'product') return null;
  const texts = type === 'model' ? [item.title, item.summary] : [item.title];
  for (const text of texts) {
    if (OPEN_EXACT.test(text)) return 'open';
    if (PENDING.test(text)) return 'closed';
    if (SAYS_OPEN.test(text) && type === 'model') return 'open';
    const open = OPEN.exec(text);
    const closed = CLOSED.exec(text);
    if (open && (!closed || open.index <= closed.index)) return 'open';
    if (closed) return 'closed';
  }
  return type === 'model' ? (LAB_WEIGHTS[source.lab] ?? null) : null;
}

/** Type, launch stage and weights, from the title, the source's own labels
 *  and the summary, in that order. Null means the source does not say. */
export function classify(item: RawItem, source: Source): { type: EntryType; stage: Stage | null; weights: Weights | null } {
  const type = typeOf(item, source);
  return { type, stage: stageOf(item), weights: weightsOf(item, source, type) };
}
