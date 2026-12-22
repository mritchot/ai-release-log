import { FAMILIES, modelIn } from './families.ts';
import { LAB_BY_ID } from './labs.ts';
import type { EntryType, RawItem, Source, Stage, Weights } from './types.ts';

/** Families whose weights the lab publishes. A model named here is open. */
const OPEN =
  /\b(?:gpt-oss(?:-safeguard)?|whisper|gemma|\w*gemma\b|timesfm|magenta|llama|muse spark open|muse glimmer|chronos|mitra|ergo|deepseek[- ](?:v|r|ocr|math|prover|coder|vl)[\w.-]*|minimax[- ]m\d|minimax[- ]h\d|qwen-image(?!-(?:3|[\d.]+-(?:pro|max|plus)))|kimi[- ]k\d|step-?3|step[- ]5[- ]preview|glm-\d|nemotron|phi-\d|olmo|molmo|tulu|ling-|ring-|ming-|inkling|beam|mimo|mistral 5|nemochonks?)/i;

/** Products and families offered only through the lab's own service. */
const CLOSED =
  /\b(?:claude (?:fable|opus|sonnet|haiku|mythos)|gpt-\d|gpt-(?:realtime|image|audio|live|transcribe)|gpt (?:live )?transcribe|sora \d|o[1-9](?:-mini|-pro)?\b|gpt-rosalind|gemini omni|gemini(?: [a-z]+){0,2} \d|veo|imagen|lyria|nano banana|muse (?:wonder|spark|ember|image|video)|grok(?: (?:voice|imagine|build|transcribe)){0,2}[ -]\d|images \d|imagine (?:image|video|voice) \d|gemini titanium|genie \d|nova(?: \d| act| sonic| lite| pro| micro| premier| omni| canvas| reel)|titan|step 5|step-5|stepaudio|speech-\d|hailuo|qwen[\w.]*[- ](?:omni[- ])?(?:max|plus|turbo|flash)|qwen-image-(?:3|[\d.]+-(?:pro|max|plus))|qwen-audio|qwen[\d.]*-(?:livetranslate|svg)|happywan|happyoyster|wan ?3)/i;

/** Announced with open weights that are not out yet. Once the weights are on
 *  Hugging Face, `resolve` marks the model open whatever this says. */
const PENDING = /\b(?:glm-5\.4|minimax[- ]m4)\b/i;
/** Named like a closed family, with weights published under another name. */
const OPEN_EXACT = /\b(?:qwen3\.8-max(?!-)|qwen3\.8-flash-next|minimax music[- ]3|music-3\.0|muse spark open|step[- ]5[- ]preview)\b/i;
const SAYS_OPEN = /\bopen[- ](?:weights?|sourc\w+|models?)\b|\bweights (?:are|now) (?:available|open)\b|hugging ?face|开源/i;

/** Labs with one answer for every model they have released. */
const LAB_WEIGHTS: Record<string, Weights> = { anthropic: 'closed', deepseek: 'open', elevenlabs: 'closed', decart: 'closed' };

/** The labs whose models OPEN and CLOSED name. */
const NAMED_LABS = new Set(['anthropic', 'openai', 'google', 'meta', 'minimax', 'kimi', 'alibaba', 'zai', 'decart', 'deepseek', 'stepfun', 'amazon', 'spacexsi', 'ai2', 'cohere', 'elevenlabs', 'inclusionai', 'microsoft', 'mistral', 'nvidia', 'reflection', 'tencent', 'thinking-machines', 'xiaomi']);

const RETIRED = /\b(?:deprecat\w*|retir(?:e|ed|es|ing|ement)|sunset\w*|shut(?:ting)? ?down|discontinu\w*|end of (?:life|support)|no longer (?:available|supported)|(?:has|have) been removed|[’']ve removed|remov(?:al|ed)$)\b|下线/i;
const PREVIEW = /\b(?:(?:public|private|limited|open|closed|research|early|developer|experimental)[- ](?:preview|beta)|(?:private|limited|early|developer) access|in (?:preview|beta)|preview(?:ing)?|beta)\b/i;
/** What a reader can do, not how far a launch is: "Preview files in Claude
 *  Cowork", "browse and preview voices". Not "Preview access to dots" or "you
 *  can now preview the model". */
const PREVIEW_VERB =
  /(^|[.!?:,] |- |\b(?:and|or|to|can|now|you) )[Pp]review,? (?=[a-z])(?!\S*\d|(?:(?:the|our|an?|its) (?:new(?:est)?|(?:[\w-]+ ){0,2}(?:models?|versions?))|access|adds|as|at|availability|available|begins|builds?|channels?|coming|customers|endpoints?|ends|expands|features?|flags?|for|from|has|in|is|launch(?:es)?|lets|limited|mode|models?|now|of|on|only|open (?:for|to)|opens|participants|partners|period|phase|pricing|programs?|quality|releases?|rolling|rollout|snapshot|starting|starts|status|support|testers|this (?:week|month|year)|through|tier|to|today|until|update|users|versions?|via|waitlist|was|weights|will|with)\b)/g;
const OUT = /\b(?:out of|leaves|leaving|exits) (?:[a-z]+ )?(?:beta|preview)\b/i;
const GA = /\b(?:general(?:ly)? availab(?:le|ility)|GA\b|now available|available (?:now|today)|out of (?:beta|preview))/i;

const MODEL_NAME =
  /\b(?:claude (?:fable|opus|sonnet|haiku|mythos)(?: [\d.]+)?|gemini titanium|(?:chatgpt )?images \d[\d.]*|imagine (?:image|video|voice) \d[\d.]*|gpt-(?:\d[\w.]*|oss|live|image|realtime|transcribe|audio)[\w.-]*|gpt (?:live )?transcribe|o\d(?:-\w+)?|gemini(?: [a-z]+){0,2}[ -]\d[\w.]*|gemini omni(?: flash)?|\w*gemma\b|magenta|timesfm|veo|imagen|lyria|nano banana(?: \d)?(?: (?:lite|pro))?|muse (?:wonder|spark|ember|glimmer|image|video)(?: [\d.]+)?|llama|minimax[- ](?:[mh]\d|speech|music|hailuo)[\w.-]*|genie \d|alphagenome \d|weathernext \d|hailuo|speech-\d|music-\d|kimi[- ]k\d\S*|qwen[\d.]+\S*|qwq\S*|qwen-(?!(?:agent|chat|code|studio)(?![\w-]))\S+|happywan\S*|qwen\b(?= ?\d| (?:audio|coder|drive|flash|image|max|mt|omni|plus|svg|tts|turbo|vl[ao]?)\b)|wan ?\d[\w.]*|glm-\S+|cog(?:view|video|agent|vlm)\w*|deepseek[- ](?:v|r)\S+|step[- ]?\d[\w.]*|stepaudio|nova(?: \d| act| sonic| lite| pro| micro| premier| omni| canvas| reel)|ergo|grok(?: (?:voice|imagine|build|transcribe|image|video)){0,2}[ -]\d[\w.]*|chronos-\d|mitra-v\d|olmo\w* ?\d|molmo ?\d|mistral \w+ \d|(?:(?:magi|code|dev|lean|robo|shield|time|lid)s|(?:vox|pix))tral(?: \d[\d.]*)?|cohere (?:transcribe|parse|embed|rerank)|(?:embed|rerank|parse|transcribe) \d[\d.]*|north small|command [ar]\b|nemotron)\b/i;
const RELEASE = /\b(?:introduc\w+|announc\w+|launch\w*|releas\w+|meet|unveil\w*|debut\w*|new model|now available|is here|available (?:now|today|in)|official(?:ly)? releas\w+|general(?:ly)? availab\w+|open[- ]sources?|preview\w*)\b|发布|推出|开源|上线|発表|提供開始|公開|공개|출시/i;

/** Someone else's platform, so the news is where to find the model. */
const PLATFORM = /\b(?:on|in|to|from) (?:microsoft|aws|the eu\b|azure|foundry|amazon bedrock|github|gemini enterprise|vertex|google cloud|openrouter|snowflake|databricks|oracle|mistral cloud|vercel|cursor)\b/i;

/** The platforms above that belong to a lab on this site. Amazon skips the whole
 *  test instead, because its feed has many posts about a region. */
const OWN_PLATFORM: Readonly<Record<string, RegExp>> = { cursor: /cursor/i, google: /gemini enterprise|google cloud|vertex/i, microsoft: /azure|foundry|github|microsoft/i, mistral: /mistral cloud/i, snowflake: /snowflake/i };
/** What a model's name can go on with: "Gemini 5" with " Flash-Lite", "Arctic"
 *  with " Embed 3". */
const NAME_REST = /^(?:-[\w.]+| (?:(?=[\w.]*\d)[\w.]+|argon|asr|audio|base|carbon|code|creative|cyber|deep|duplex|embed|embedding|er|experimental|extended|family|fast|flash|hydrogen|image|instruct|large|lite|live|max|medium|mini|models?|multimodal|nano|native|navigate|neon|omni|preview|pro|realtime|reasoning|series|small|think|thinking|titanium|transcribe|translate|tts|turbo|ultra|video|vision|xs|[sml])\b)*/i;
/** What stands right before a model that is launched: "Introducing", "Microsoft
 *  launches the", "Announcing our new image model,". */
const LAUNCHES = /\b(?:introduc\w+|announc\w+|launch\w*|releas\w+|meet|unveil\w*|debut\w*|previewing|new model):?(?: (?:the|our|an?|\S*[’']s)(?: (?:[\w-]*new(?:est)?|first|latest|(?:[\w-]+,? ){1,5}model[,:]?))?)?$/i;

/** News about a model that is already out. */
const UPKEEP = /\bpric(?:e|es|ing)\b|\b(?:rate|usage) limits?\b|\bservice tier\b|\bunder the hood\b|\b(?:ultra)?fast mode\b|\brouting\b|\badds\b|\b(?:API|language) support\b|\boutput formats?\b|\btraining code\b/i;
/** What something costs, or how much of it a plan includes. */
const PRICING = /\bcosts? (?:\$|\d+%|half)|\bpric(?:ing|es?)\b(?![- ]performance)|\b(?:rate|usage|ramp|spend\w*) limits?\b|\busage tiers?\b|\bservice tiers?\b|\bAPI credits\b|\b(?:new|changes? to|updates? to|cheaper|annual|monthly) (?:[\w-]+ )?(?:subscriptions?|plans?|seats)\b|\bmore (?:[\w-]+ ){0,3}usage\b|\bpay as you go\b|\bnew billing\b|\bPro \d{3}\b/i;
/** A tool for models, or news about models that are already out. */
const AROUND = /\b(?:harness|markup language|community|puts? it to work)\b|\bbrings\b(?:(?!\bbrings\b).)*\bmodels to\b/i;
/** The opening words of a launch whose model this file does not know. */
const OUR_MODEL = /\b(?:our|a) (?:new|first|latest|next|most capable|flagship)(?:-[\w-]+(?: [\w-]+){0,4}|(?: [\w-]+){0,5}) model\b/i;

/** A title that says a model is new without naming it. */
const NEW_MODEL = /^(?:our |the world[’']s )?(?:new|first) (?:default )?(?:[\w-]+ ){1,3}model\b|\bopen[- ]sources? (?:[\w-]+ ){0,4}model\b/i;

const SAFETY = /\b(?:safety|safeguards?|alignment|misuse|red[- ]team\w*|system card|model card|threat|cyber(?:security)?|biosecurity|responsible scaling|responsibly|preparedness|frontier (?:safety|compliance)|child safety|election|policy|regulat\w+|governance|transparency|welfare)\b/i;
const RESEARCH = /\b(?:research|paper|study|benchmark|evaluat\w+|interpretab\w+|technical report|theorem|proof|arxiv|dataset|science|scientif\w+)\b/i;
/** A summary that reports the lab's own study. */
const STUDY = /\b(?:new|our) (?:[\w-]+ )?(?:research|analysis|study|survey)\b|\bresearch (?:reveals|shows|estimates|finds)\b|\bdata shows\b/i;
const COMPANY = /\b(?:partner(?:s|ship|ing)?|acqui\w+|fund(?:ing|raise)|series [a-h]\b|invest\w*|appoint(?:s|ed)?|joins? (?:as|the board)|board of|office|hiring|headquarters|quarter\w*|results|ipo|public offering|roadshow|donat\w+|openai for (?:countries|chile|germany|greece|australia|ireland|india|korea|norway|argentina)|data cent(?:er|re)s?|gigawatts?|compute (?:deal|agreement)|collaborat(?:ion|ing)|agreement|expand\w*|memorandum)\b/i;

/** News about another company, whatever else the text mentions. */
const DEAL = /\b(?:partners? with|partnering with|partnership|collaborates? with|acquires?|is acquiring|to acquire|raises? (?:an? )?(?:\$|€|£|series)|series [a-h]\b|(?:is|are) joining|joins? forces|our work with)\b|\$\d+(?:\.\d+)?[MB] commitment\b/i;
const JOINS = /\bjoins \p{Lu}/u;

const TAG_TYPE: Record<string, EntryType> = {
  'claude platform': 'api', research: 'research', engineering: 'research', publication: 'research', science: 'research', 'economic research': 'research', interpretability: 'research',
  alignment: 'safety', safety: 'safety', security: 'safety', policy: 'safety', 'societal impacts': 'research', 'how people use ai': 'research', 'frontier red team': 'safety', 'safety and alignment': 'safety',
  model: 'model', models: 'model', 'model release': 'model',
  company: 'company', announcements: 'company', product: 'product', 'product releases': 'product', api: 'api', api_platform: 'api',
};

const OPENING = /^(?:introducing|announcing|meet|previewing|releasing|launching)\s+/i;

/** The first model a title names: one of the well-known names, or one of the
 *  lab's families. */
function nameIn(lab: string, title: string): { name: string; index: number } | null {
  const known = MODEL_NAME.exec(title);
  const own = modelIn(lab, title);
  if (known && (!own || known.index <= own.index)) return { name: own && own.index === known.index && own.name.length > known[0].length ? own.name : known[0], index: known.index };
  return own;
}

const firstWord = (name: string): string => name.toLowerCase().split(/[ -]/, 1)[0] ?? '';
const OWN_WORDS: ReadonlySet<string> = new Set(FAMILIES.map((f) => `${f.lab} ${firstWord(f.name)}`));
/** Whether a name is one of the lab's own. A version that is not listed yet
 *  counts too: "Gemini 5". */
const isOwn = (lab: string, name: string): boolean => modelIn(lab, name) !== null || OWN_WORDS.has(`${lab} ${firstWord(name)}`);

/** A title that launches one of the lab's models on the lab's own platform, cut
 *  before that platform: "Introducing Composer 3" for "Introducing Composer 3, now
 *  available in Cursor". Null for every other title. That can be about a part of
 *  the model, "Introducing Gemini 5 Batch API on Vertex AI", or about where to find
 *  it, "Composer 3 is now available in Cursor". */
export function launchAtHome(lab: string, title: string): string | null {
  const at = PLATFORM.exec(title);
  const name = at && OWN_PLATFORM[lab]?.test(at[0]) ? nameIn(lab, title) : null;
  if (!at || !name || name.index > at.index || !isOwn(lab, name.name)) return null;
  const before = title.slice(0, name.index).replace(LAB_BY_ID.get(lab)?.name ?? '', '').trim();
  // the pattern of a family can take in the word after the name: "Gemini 4 Live and"
  const own = name.name.replace(/ (?:and|with|generally|&|\()$/i, '');
  const after = title.slice(name.index + own.length, at.index);
  const more = NAME_REST.exec(after)?.[0] ?? '';
  const rest = after.slice(more.length).trim();
  const launch = LAUNCHES.test(before) && !/\b(?:behind|how|why)\b/i.test(before)
    // another word after the name makes the title about a part
    ? /^(?:$|[^\w\s’']|(?:and|as|for|ga|in|now|on|to|with)\b|(?:[\w-]+ ){1,2}models?\b)/i.test(rest)
    // "Mistral Small 5 released on ...", "MAI Image 3: Frontier quality in ...", but
    // not "MAI Image 3: now in ..."
    : before === '' && (/^released\b/i.test(rest) || (/\d/.test(own + more) && /^[:：—–-]\s*(?!(?:available|coming|generally|how|in|live|now|on|out|what|why)\b)\S/i.test(rest)));
  return launch ? title.slice(0, at.index).replace(/,? \(?(?:now )?(?:(?:generally )?available )?$/i, '') : null;
}

/** Whether a text is a model's name and at most three more words. */
const bare = (lab: string, text: string): boolean => {
  const name = nameIn(lab, text);
  return name?.index === 0 && text.slice(name.name.length).split(/\s+/).filter(Boolean).length <= 3;
};

function typeOf(item: RawItem, source: Source): EntryType {
  const t = item.title;
  if (source.openWeights) return 'model';
  const name = nameIn(source.lab, t);
  const retired = RETIRED.test(t);
  if (/\btechnical report\b/i.test(t)) return 'research';
  if (!retired && (source.type === 'api' || source.type === 'product' || name || /\blower (?:prices|pricing)\b/i.test(t)) && PRICING.test(t)) return 'pricing';
  if (!name && (DEAL.test(t) || JOINS.test(t))) return 'company';
  if (name && !retired && !UPKEEP.test(t) && !AROUND.test(t)) {
    if (PLATFORM.test(t) && source.lab !== 'amazon') return launchAtHome(source.lab, t) ? 'model' : 'api';
    // "Claude Mythos 5 is now available in Claude Security"
    if (/\bnow available (?:in|on)\b/i.test(t)) return source.type === 'api' ? 'api' : 'product';
    const before = t.slice(0, name.index).replace(LAB_BY_ID.get(source.lab)?.name ?? '', '');
    const after = t.slice(name.index + name.name.length);
    // "Aleph 2.0 Is Now in Figma Weave", "Higgs Realtime in Pipecat"
    if (before.trim() === '' && /^(?: is)?(?: now)? (?:in|on) (?!chatgpt|codex|the api|(?:[a-z]+ )?(?:preview|beta)|general)[a-z]/i.test(after)) return source.type === 'api' ? 'api' : 'product';
    const extra = `${before} ${after.replace(/\([^)]*(\))?/g, (m, close?: string) => (close ? ' ' : m)).replace(/\bgenerally available\b/i, ' ')}`.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean).length;
    // "Claude Fable 5.1 and Claude Mythos 5.1"
    const two = /^(.+?)(?:,? and |, | & )(.+)$/.exec(t.replace(/ (?:are )?(?:now )?(?:generally available|in (?:public )?preview)\b.*$/i, '').replace(OPENING, ''));
    if (two && [two[1], two[2]].every((half) => bare(source.lab, half ?? ''))) return 'model';
    // "Muse Ember 1.1", "GPT-6.3 Astra: ...", "Introducing Claude Opus 5"
    if (extra <= 2) return 'model';
    // "Gemini Decision 1 and the Decisions API", "Released Gemini Decision 1 ..."
    if (before.trim() === '' && /\d/.test(name.name) && /^(?:released|introducing|we[’']re rolling out) /i.test(item.summary) && item.summary.replace(/^(?:released|introducing|we[’']re rolling out) /i, '').startsWith(name.name)) return 'model';
    // "Muse Wonder: A Frontier Model For ..."
    if (before.trim() === '' && /^[:：] (?:an?|our|the)\b.{0,40}\bmodel\b/i.test(after)) return 'model';
    // "Mistral 5. Nano and Flash"
    if (before.trim() === '' && /^\.?(?: [A-Z][\w.]*)? and [A-Z][\w.]*$/.test(after)) return 'model';
    // in a research feed a name without a version is often a subject: "AlphaFold Kinome: ..."
    const versioned = /\d/.test(t.split(/[:：]/, 1)[0] ?? '') || (source.type !== 'research' && !item.tags.some((tag) => TAG_TYPE[tag] === 'safety'));
    if (before.trim() === '' && versioned && /^(?: [\w.-]+){0,2}(?:[:：]| [—–] )/.test(after)) return 'model';
    // "GPT-6.2 Astra and Sol in ChatGPT Work and Codex"
    if (before.trim() === '' && /^(?: [A-Z][\w.]*)?(?: and [A-Z][\w.]*)? in (?:ChatGPT|Codex|the API)\b/.test(after)) return 'model';
    if (before.trim() === '' && /^(?: [\w.-]+)?,? (?:brings|lets|arrives|accelerates|says hello|is (?:here|now|out|available))\b/i.test(after)) return 'model';
    if (RELEASE.test(`${before} ${after.slice(0, 60)}`) && !/\b(?:with|using|how|why|in|for|behind)\b/i.test(before)) return 'model';
    // "Advancing cyber defense with Gemini Titanium", "Gemini Titanium is our ... model"
    if (source.type !== 'api' && after.trim() === '' && new RegExp(`^${name.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} is (?:our|a|the)\\b.{0,60}\\bmodel\\b`, 'i').test(item.summary)) return 'model';
    // a title that only sets the scene, above text that announces the model
    if (source.type !== 'api' && /\d/.test(name.name) && !/\b(?:behind|how|why)\b/i.test(before) && /\b(?:introduc|announc|releas|launch|unveil)\w*\b.{0,60}$/i.test(item.summary.slice(0, Math.max(0, item.summary.indexOf(name.name))).slice(0, 120))) return 'model';
  }
  if (!name && !retired && OPENING.test(t) && (OUR_MODEL.test(t) || OUR_MODEL.test(item.summary.slice(0, 160)) )) return 'model';
  if (!name && !retired && (NEW_MODEL.test(t) || (item.summary.startsWith(`${t} is `) && /^(?:an?|our) new (?:[\w-]+ ){0,3}models?\b/i.test(item.summary.slice(t.length + 4))))) return 'model';
  if (source.type === 'model') return retired ? 'api' : AROUND.test(t) ? 'product' : 'model';
  // the lab's own name says nothing: "LG AI Research"
  const about = t.replace(LAB_BY_ID.get(source.lab)?.name ?? '', ' ');
  if (!retired && source.type !== 'api' && !/\b(?:[Hh]arness|API|SDK|app)\b/.test(t) && item.tags.some((tag) => TAG_TYPE[tag] === 'model') && !item.tags.some((tag) => TAG_TYPE[tag] === 'safety')) return 'model';
  if (SAFETY.test(about) && source.type !== 'api' && !item.tags.includes('api_platform')) return 'safety';
  for (const tag of item.tags) {
    const mapped = TAG_TYPE[tag];
    if (mapped && mapped !== 'company' && mapped !== 'model') return mapped;
  }
  if (source.type === 'api' || source.type === 'safety') return source.type;
  if (/\bbenchmark$|\baccording to new data\b|\bwe learned from\b/i.test(t)) return 'research';
  if (source.type !== 'product' && RESEARCH.test(about)) return 'research';
  if (source.type === 'company' && STUDY.test(item.summary)) return 'research';
  if (source.type !== 'product' && COMPANY.test(t)) return 'company';
  if (source.type === 'company' && (RELEASE.test(t) || /\bnew\b(?:(?!\bnew\b).)*\b(?:features?|tools?|apps?)\b/i.test(t))) return 'product';
  return source.type;
}

function stageOf(item: RawItem): Stage | null {
  const lead = item.summary.slice(0, 200);
  if (OUT.test(item.title)) return 'ga';
  // the source's own label wins
  for (const tag of item.tags) {
    if (/deprecat|retired|sunset/.test(tag)) return 'retired';
    if (/preview|beta/.test(tag)) return 'preview';
    if (/general(?:ly)? availab|^ga$/.test(tag)) return 'ga';
  }
  if (RETIRED.test(item.title)) return 'retired';
  if (PREVIEW.test(item.title.replace(PREVIEW_VERB, '$1'))) return 'preview';
  if (/\bofficial release\b/i.test(item.title)) return 'ga';
  if (GA.test(item.title)) return 'ga';
  if (OUT.test(lead)) return 'ga';
  // a feature of the thing, or the thing it comes before, is not the thing
  // a clause with no beta in it is kept whole, but for its "preview of"
  const aside = lead.replace(/\b(?:support\w*|with|including|plus)\b(?:[^.]*?\bin (?:beta|preview)\b|([^.]*))|\bpreview of\b/gi, (m, kept?: string) => (kept === undefined ? ' ' : m.replace(/\bpreview of\b/gi, ' ')));
  if (PREVIEW.test(aside.replace(PREVIEW_VERB, '$1'))) return 'preview';
  return GA.test(lead) ? 'ga' : null;
}

/** Whether a released model can be downloaded. Other announcements have no
 *  answer. */
function weightsOf(item: RawItem, source: Source, type: EntryType): Weights | null {
  if (source.openWeights) return 'open';
  if (type !== 'model') return null;
  // in other labs' announcements these names belong to the competition
  if (!NAMED_LABS.has(source.lab)) return SAYS_OPEN.test(`${item.title} ${item.summary}`) ? 'open' : LAB_BY_ID.get(source.lab)?.openness === 'closed' ? 'closed' : null;
  for (const text of [item.title, item.summary]) {
    if (OPEN_EXACT.test(text)) return 'open';
    if (PENDING.test(text)) return 'closed';
    if (SAYS_OPEN.test(text)) return 'open';
    const open = OPEN.exec(text);
    const closed = CLOSED.exec(text);
    if (open && (!closed || open.index <= closed.index)) return 'open';
    if (closed) return 'closed';
  }
  return LAB_WEIGHTS[source.lab] ?? null;
}

/** Type, launch stage, and weights, from the title first and the summary after
 *  it. The source's own labels decide the type only when neither announces a
 *  model. They decide the stage before the title does, unless the title says
 *  that a beta is over. They say nothing about the weights. Null means that the
 *  source does not say. */
export function classify(item: RawItem, source: Source): { type: EntryType; stage: Stage | null; weights: Weights | null } {
  const type = typeOf(item, source);
  return { type, stage: stageOf(item), weights: weightsOf(item, source, type) };
}
