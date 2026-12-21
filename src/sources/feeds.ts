/** RSS and Atom feeds with real titles that labs publish themselves. */
import { flight, item, objects, parseFeed, present } from '../parse.ts';
import type { RawItem, Source } from '../types.ts';
import { rec, str } from './shared.ts';

type Parse = Source['parse'];

/** Adds the feed's missing labels, read from the title. They come first, so
 *  they win over the feed's own. */
const tagged =
  (...rules: [RegExp, string][]): Parse =>
  (body, source) =>
    parseFeed(body, source).map((i) => ({ ...i, tags: [...rules.filter(([re]) => re.test(i.title)).map(([, tag]) => tag), ...i.tags] }));

/** The feed without its descriptions, for feeds that fill them with the same
 *  line or with test text. */
const untold = (parse: Parse): Parse => (body, source) => parse(body, source).map((i) => ({ ...i, summary: '' }));

const hasTag = (i: RawItem, ...tags: string[]): boolean => tags.some((t) => i.tags.includes(t));

// --- one lab each ---

const IBM_AI = ['ai', 'ai models', 'generative ai', 'agentic ai'];

/** The feed's links carry tracking parameters. */
function ibmResearch(body: string, source: Source): RawItem[] {
  return parseFeed(body, source).map((i) => ({ ...i, url: i.url.replace(/\?[^#]*/, '') }));
}

/** Old posts were imported in batches and carry the second of the import. */
export function withoutBatches(body: string, source: Source): RawItem[] {
  const items = parseFeed(body, source);
  const at = new Map<number, number>();
  for (const i of items) at.set(i.published, (at.get(i.published) ?? 0) + 1);
  return items.filter((i) => (at.get(i.published) ?? 0) < 3);
}

/** The blog has no feed; its page carries the list as data. */
export function cursorBlog(body: string, source: Pick<Source, 'url'>): RawItem[] {
  return present(
    objects(flight(body), /\{"slug":"[^"]+","href":"\/blog\//g)
      .map(rec)
      .map((o) => item({ url: str(o.href), title: str(o.title), date: str(o.date).slice(0, 10), tags: [str(o.categoryValue)].filter(Boolean) }, source.url)),
  );
}

// --- Google's Keyword blog, one feed per topic ---

const KEYWORD_LAUNCH = /\b(?:introducing|announcing|launch\w*|now available|rolling out|now on|can now|try|technical report|new|upgrade)\b/i;
/** Round-ups, tips, customers, contests and other products. Model launches and
 *  API features come from the DeepMind blog and the API changelog. */
const KEYWORD_SKIP =
  /\btips\b|prompts to try|\btrends?\b|AI (?:news|updates) we announced|\bways to\b|see what \d+|^\d+ |\b\d+ new\b|\bhow\b|ICYMI|\b(?:genie|lyria|nano banana|gemini) \d|\bin the gemini api\b|\byear-end\b|\b(?:artists|filmmakers|producers|builders|organizations|fans|fellowship|hackathon|course|intensive|domains|credits|eligible|android \d+|best inventions)\b/i;
const keyword = (short: string, topic: string, path: string): Source => ({
  id: `google-keyword-${short}`,
  lab: 'google',
  name: `The Keyword: ${topic}`,
  url: `https://blog.google/${path}/rss/`,
  page: `https://blog.google/${path}/`,
  parse: parseFeed,
  type: 'product',
  hosts: ['blog.google'],
  keep: (i) => KEYWORD_LAUNCH.test(i.title) && !KEYWORD_SKIP.test(i.title),
});

// --- the Hugging Face blog, where many labs post under /blog/{organization}/ ---

/** Guides and posts about running models on a platform. */
const HF_GUIDE = /\bguide\b|\bhow to\b|\btutorial\b|^(?:build|accelerating|run ai|record, train)\b|\bon foundry\b|\bone click\b|^profiling\b/i;
/** One organization's posts. The pages give no description of their own, so
 *  there is nothing to fetch for a summary. */
const hfBlog = (lab: string, org: string, type: Source['type'], keep: (i: RawItem) => boolean = (i) => !HF_GUIDE.test(i.title)): Source => ({
  id: `${lab}-hf-${org.toLowerCase()}`,
  lab,
  name: `Posts by ${org} on the Hugging Face blog`,
  url: 'https://huggingface.co/blog/feed.xml',
  page: `https://huggingface.co/blog/${org}`,
  parse: parseFeed,
  type,
  hosts: ['huggingface.co'],
  keep: (i) => new URL(i.url).pathname.startsWith(`/blog/${org}/`) && keep(i),
});

/** Hugging Face's own posts share the address form of some guests' posts, so
 *  they are known by what they name. */
const HF_OWN =
  /\b(?:hugging ?face|transformers|tokenizers|diffusers|lerobot|gradio|smol\w*|kernels|hub|reachy|trl|safetensors|harness adapters|torchtpu|torchneuron|anylanguagemodel|anyspeechrecognizer|llama\.cpp|leaderboard|grabette|security incident|state of open)\b/i;
const HF_SKIP =
  /^welcome (?!rl\b)|\bguide\b|\bhow\b|\b(?:tutorial|training|fine-?tuning|finetuning|profiling|measured|rebuilding|deploy it|entirely on|experimenting|accelerating|reproducible|result|results|joins? the|adds its|benchmark dashboard)\b|\bon hugging face inference providers\b|\bin one (?:click|command)\b|\bpowers?\b|\bweek\b|\bcloud\b|\bpushing\b|\bwith (?:trl|skypilot)\b|\bwith strands\b|\bwith sentence transformers\b|\bcerebras\b/i;

// --- the list ---

const META_ENGINEERING = /\b(?:AI|LLMs?|GEM|foundation models?|recommendation models?)\b/;
const NVIDIA_MODEL = /\b(?:nemotron|cosmos|gr00t|alpamayo|bionemo|clara|open models?)\b/i;
const SARASHINA =
  /^(?:国産LLM ?)?Sarashina ?[\d.]+v?(?: [\w.-]+)* ?(?:[:：]|の(?:紹介|安全性))|^Sarashina Image\b|(?:公開(?:しました)?|リリース(?:しました)?)$|モデルの開発$/;

export const FEEDS: readonly Source[] = [
  // Snowflake's feed is mostly product marketing; its AI research posts name Arctic
  // the feed redirects to Snowflake's own Adobe Experience Manager host
  { id: 'snowflake-blog', lab: 'snowflake', name: 'Arctic research posts', url: 'https://www.snowflake.com/feed/', page: 'https://www.snowflake.com/en/engineering-blog/', parse: parseFeed, type: 'research', hosts: ['snowflake.com', 'publish-p57963-e462109.adobeaemcloud.com'], keep: (i) => /\barctic\b|\bswiftkv\b|\bai research\b/i.test(`${i.title} ${i.summary}`) },
  // Frontier labs
  {
    id: 'anthropic-articles', lab: 'anthropic', name: 'Claude articles, launches', url: 'https://claude.com/resources/articles/rss.xml', page: 'https://claude.com/resources/articles', parse: parseFeed, type: 'product', hosts: ['claude.com'], describe: true,
    // the changelog has the smaller launches, the rest are guides and customers
    keep: (i) => /^(?:introducing|bringing)\b/i.test(i.title),
  },
  keyword('app', 'Gemini app', 'innovation-and-ai/products/gemini-app'),
  keyword('labs', 'Google Labs', 'innovation-and-ai/models-and-research/google-labs'),
  keyword('developers', 'Developer tools', 'innovation-and-ai/technology/developers-tools'),
  {
    id: 'meta-engineering', lab: 'meta', name: 'Engineering at Meta, AI research', url: 'https://engineering.fb.com/category/ai-research/feed/', page: 'https://engineering.fb.com/category/ai-research/', parse: parseFeed, type: 'research', hosts: ['engineering.fb.com'],
    keep: (i) => META_ENGINEERING.test(i.title),
  },

  // Labs already followed, by another feed
  {
    id: 'nvidia-press', lab: 'nvidia', name: 'Press releases on models', url: 'https://nvidianews.nvidia.com/cats/press_release.xml', page: 'https://nvidianews.nvidia.com/news', parse: parseFeed, type: 'company', hosts: ['nvidianews.nvidia.com'],
    keep: (i) => NVIDIA_MODEL.test(i.title),
  },
  hfBlog('nvidia', 'nvidia', 'model'),
  {
    id: 'microsoft-foundry', lab: 'microsoft', name: 'Foundry blog, Microsoft’s own models', url: 'https://devblogs.microsoft.com/foundry/feed/', page: 'https://devblogs.microsoft.com/foundry/', parse: parseFeed, type: 'model', hosts: ['devblogs.microsoft.com'],
    keep: (i) => /\b(?:MAI-\w+|Phi-\d|VibeVoice|Speech LLM)\b/i.test(i.title),
  },
  {
    // with a trailing slash this address redirects to itself
    id: 'microsoft-source', lab: 'microsoft', name: 'Microsoft Source, AI launches', url: 'https://news.microsoft.com/source/topics/ai/feed', page: 'https://news.microsoft.com/source/topics/ai/', parse: untold(parseFeed), type: 'company', hosts: ['news.microsoft.com'],
    keep: (i) => /\b(?:introducing|announc\w+|launch\w*|unveil\w*)\b/i.test(i.title),
  },
  hfBlog('microsoft', 'microsoft', 'research'),

  // Labs on the leaderboard
  {
    id: 'ibm-research', lab: 'ibm', name: 'IBM Research blog, AI posts', url: 'https://research.ibm.com/rss', page: 'https://research.ibm.com/blog', parse: ibmResearch, type: 'research', hosts: ['research.ibm.com'],
    keep: (i) => hasTag(i, ...IBM_AI) && !hasTag(i, 'explainer', 'semiconductors', 'quantum software') && !/^remembering\b/i.test(i.title),
  },
  hfBlog('ibm', 'ibm-granite', 'model'),
  hfBlog('ibm', 'ibm-research', 'research'),
  {
    id: 'sarvam-ai-blog', lab: 'sarvam-ai', name: 'Blog', url: 'https://www.sarvam.ai/rss.xml', page: 'https://www.sarvam.ai/blogs', type: 'company', hosts: ['sarvam.ai'], describe: true,
    keep: (i) => !/^how we\b/i.test(i.title),
    parse: tagged([/\bSarvam-\d+B|\b(?:Bulbul|Saaras|Saarika|Mayura) V\d|\bSarvam Vision \d/i, 'model'], [/\bMXFP8\b|\bbenchmark\b/i, 'research']),
  },
  {
    id: 'sk-telecom-news', lab: 'sk-telecom', name: 'Newsroom, AI press releases', url: 'https://news.sktelecom.com/en/feed', page: 'https://news.sktelecom.com/en', parse: tagged([/\bA\.X K?\d/i, 'model']), type: 'company', hosts: ['news.sktelecom.com'],
    keep: (i) => hasTag(i, 'press release') && /\bA\.X\b|\bAI\b/.test(i.title),
  },
  {
    id: 'sk-telecom-news-ko', lab: 'sk-telecom', name: 'Newsroom, AI press releases (in Korean)', url: 'https://news.sktelecom.com/feed', page: 'https://news.sktelecom.com/', parse: parseFeed, type: 'company', hosts: ['news.sktelecom.com'],
    keep: (i) => hasTag(i, '보도자료') && /A\.X|에이닷|파운데이션 ?모델/.test(i.title),
  },
  hfBlog('servicenow-ai', 'ServiceNow-AI', 'research'),
  hfBlog('multiverse-computing', 'MultiverseComputingCAI', 'research'),
  hfBlog('swiss-ai-initiative', 'swiss-ai', 'model'),
  hfBlog('baidu', 'PaddlePaddle', 'model'),
  { id: 'technology-innovation-institute-blog', lab: 'technology-innovation-institute', name: 'Falcon blog', url: 'https://falcon-lm.github.io/blog/index.xml', page: 'https://falcon-lm.github.io/blog/', parse: parseFeed, type: 'model', hosts: ['falcon-lm.github.io'] },
  hfBlog('technology-innovation-institute', 'tiiuae', 'model'),

  // Labs outside the leaderboard
  {
    id: 'hugging-face-blog', lab: 'hugging-face', name: 'Blog, Hugging Face’s own posts', url: 'https://huggingface.co/blog/feed.xml', page: 'https://huggingface.co/blog', parse: parseFeed, type: 'product', hosts: ['huggingface.co'],
    keep: (i) => /^\/blog\/(?:huggingface\/)?[^/]+$/.test(new URL(i.url).pathname) && HF_OWN.test(i.title) && !HF_SKIP.test(i.title),
  },
  {
    id: 'cursor-blog', lab: 'cursor', name: 'Blog', url: 'https://cursor.com/blog', parse: cursorBlog, type: 'company', hosts: ['cursor.com'], describe: true,
    // product posts repeat the changelog, and Grok is SpaceX’s own news
    keep: (i) => hasTag(i, 'research', 'company') && !/\bgrok\b|\bmalicious\b|\beconomics\b|\bcertification\b|^how we\b/i.test(i.title),
  },
  { id: 'cursor-changelog', lab: 'cursor', name: 'Changelog', url: 'https://cursor.com/changelog/rss.xml', page: 'https://cursor.com/changelog', parse: parseFeed, type: 'product', hosts: ['cursor.com'] },
  { id: 'superwhisper-blog', lab: 'superwhisper', name: 'Blog', url: 'https://superwhisper.com/blog/feed.xml', page: 'https://superwhisper.com/blog', parse: parseFeed, type: 'product', hosts: ['superwhisper.com'] },
  {
    id: 'suno-blog', lab: 'suno', name: 'Blog', url: 'https://suno.com/blog/rss.xml', page: 'https://suno.com/blog', parse: tagged([/^(?:introducing )?v\d/i, 'model'], [/./, 'product']), type: 'product', hosts: ['suno.com'],
    keep: (i) => hasTag(i, 'product updates', 'announcements', 'partnerships') && !/\bholiday\b/i.test(i.title),
  },
  { id: 'stability-ai-news', lab: 'stability-ai', name: 'News', url: 'https://stability.ai/news-updates?format=rss', page: 'https://stability.ai/news-updates', parse: parseFeed, type: 'company', hosts: ['stability.ai'] },
  {
    id: 'pika-blog', lab: 'pika', name: 'Blog', url: 'https://pika.art/blog/feed.xml', page: 'https://pika.art/blog', type: 'product', hosts: ['pika.art'],
    parse: tagged([/^(?:introducing|say hello to|now hear this:) pika (?:h\d|music|sfx|soundtrack|speech)/i, 'model']),
    keep: (i) => hasTag(i, 'new release', 'research'),
  },
  { id: 'zyphra-work', lab: 'zyphra', name: 'Our work', url: 'https://www.zyphra.com/our-work/rss.xml', page: 'https://www.zyphra.com/our-work', parse: parseFeed, type: 'research', hosts: ['zyphra.com'] },
  {
    id: 'h-company-blog', lab: 'h-company', name: 'Blog', url: 'https://hcompany.ai/rss.xml', page: 'https://hcompany.ai/blog', parse: tagged([/^holo\d/i, 'model']), type: 'company', hosts: ['hcompany.ai'],
    keep: (i) => !hasTag(i, 'builder', 'business insights'),
  },
  // its blog has the Holo posts
  hfBlog('h-company', 'Hcompany', 'model', (i) => !/\bholo/i.test(i.title)),
  { id: 'eleutherai-blog', lab: 'eleutherai', name: 'Blog', url: 'https://blog.eleuther.ai/index.xml', page: 'https://blog.eleuther.ai/', parse: parseFeed, type: 'research', hosts: ['blog.eleuther.ai'] },
  {
    id: 'salesforce-ai-research-blog', lab: 'salesforce-ai-research', name: 'Blog, research posts', url: 'https://www.salesforce.com/blog/category/ai-research/feed/', page: 'https://www.salesforce.com/blog/category/ai-research/', parse: parseFeed, type: 'research', hosts: ['salesforce.com'],
    // the category also takes in surveys and advice for small businesses
    keep: (i) => !i.url.includes('/small-business/') && (/^[A-Z](?=[\w-]*:)[a-z\d_-]*[A-Z]/.test(i.title) || /\b(?:BLIP|xGen|xLAM|CodeGen|Moirai|A2X|benchmark|introducing|open[- ]sourc\w+)\b/i.test(i.title)),
  },
  {
    id: 'prismml-news', lab: 'prismml', name: 'News', url: 'https://prismml.com/news/rss.xml', page: 'https://prismml.com/news', parse: parseFeed, type: 'model', hosts: ['prismml.com'],
    // each launch is also a press release, and press coverage is listed too
    keep: (i) => /^(?:Introducing|Announcing) |^PrismML (?:Brings|Partners|Raises) /.test(i.title),
  },
  {
    id: 'ai-singapore-blog', lab: 'ai-singapore', name: 'SEA-LION blog', url: 'https://sea-lion.ai/feed/', page: 'https://sea-lion.ai/blog/', type: 'research', hosts: ['sea-lion.ai'],
    parse: tagged([/\bSEA-LION[ -](?:v\d|OCR|Guard)|\bSEA-GULL\b/i, 'model']),
    keep: (i) => !hasTag(i, 'developer', 'language summit') && !/\brecap\b/i.test(i.title),
  },
  {
    id: 'jetbrains-ai', lab: 'jetbrains', name: 'AI blog, releases', url: 'https://blog.jetbrains.com/ai/feed/', page: 'https://blog.jetbrains.com/ai/', parse: tagged([/\bMellum ?\d/i, 'model'], [/./, 'product']), type: 'product', hosts: ['blog.jetbrains.com'],
    keep: (i) => hasTag(i, 'release', 'releases', 'new-products', 'mellum') && !hasTag(i, 'webinars', 'how-tos'),
  },
  {
    id: 'sb-intuitions-blog', lab: 'sb-intuitions', name: 'Tech blog, models and research (in Japanese)', url: 'https://www.sbintuitions.co.jp/blog/feed', page: 'https://www.sbintuitions.co.jp/blog/', type: 'research', hosts: ['sbintuitions.co.jp'],
    parse: tagged([/の安全性/, 'safety'], [/^(?:国産LLM ?)?Sarashina ?(?:[\d.]+|Image)/, 'model'], [/Editor/, 'product']),
    keep: (i) => !hasTag(i, 'sarashina cookbook') && (hasTag(i, 'creativevision') || SARASHINA.test(i.title)),
  },
  {
    id: 'kakao-tech', lab: 'kakao', name: 'Tech blog, Kanana posts (in Korean)', url: 'https://tech.kakao.com/feed', page: 'https://tech.kakao.com/blog', parse: parseFeed, type: 'model', hosts: ['tech.kakao.com'],
    keep: (i) => /Kanana/i.test(i.title),
  },
  { id: 'llm-jp-blog', lab: 'llm-jp', name: 'Blog', url: 'https://llmc.nii.ac.jp/en/llm-jp/blog/feed/', page: 'https://llmc.nii.ac.jp/en/llm-jp/blog/', parse: tagged([/\breleas\w(?:(?!\breleas\w).)*\bmodels?\b/i, 'model']), type: 'research', hosts: ['llmc.nii.ac.jp'] },
  { id: 'krafton-ai-news', lab: 'krafton-ai', name: 'News', url: 'https://krafton.ai/en/feed/', page: 'https://krafton.ai/en/', parse: untold(tagged([/\bmodel\b/i, 'model'])), type: 'company', hosts: ['krafton.ai'] },
  {
    id: 'speakleash-blog', lab: 'speakleash', name: 'Bielik blog', url: 'https://www.bielik.ai/en/rss.xml', page: 'https://www.bielik.ai/en/blog', parse: tagged([/\bBielik \d+B/i, 'model']), type: 'product', hosts: ['bielik.ai'],
    keep: (i) => !/^how to\b|\be-book\b|\binterview\b/i.test(i.title),
  },
  {
    id: 'gradium-blog', lab: 'gradium', name: 'Blog', url: 'https://gradium.ai/blog/feed.xml', page: 'https://gradium.ai/blog', type: 'company', hosts: ['gradium.ai'],
    parse: tagged([/\bphonon\b(?:(?!\bphonon\b).)*\bmodels?\b|\bnew text-to-speech model\b|\bgradium tts\b|^launching gradium translate/i, 'model'], [/^phonon tts now\b/i, 'product']),
    keep: (i) => hasTag(i, 'announcement', 'product', 'research') && !/^how\b|^open-sourcing\b|\bwhy\b|^which\b|\bhow we\b|\bbest voice\b|\bpartner\w*\b|\bkeenable\b|\bpowers\b|\b(?:now|live) (?:available )?(?:for free )?on\b|\ba closer look\b/i.test(i.title),
  },
  {
    id: 'inworld-blog', lab: 'inworld', name: 'Blog', url: 'https://inworld.ai/blog/rss.xml', page: 'https://inworld.ai/blog', type: 'company', hosts: ['inworld.ai'],
    parse: tagged([/\btts-\d:|^introducing sava\b/i, 'model'], [/\bupdates\b/i, 'product']),
  },
  {
    id: 'voyage-ai-blog', lab: 'voyage-ai', name: 'Blog', url: 'https://blog.voyageai.com/feed/', page: 'https://blog.voyageai.com/', parse: tagged([/^(?:voyage|rerank)-[\w-]+/i, 'model']), type: 'research', hosts: ['blog.voyageai.com'],
    keep: (i) => !/\bhow to\b/i.test(i.title),
  },
  {
    id: 'mixedbread-blog', lab: 'mixedbread', name: 'Blog', url: 'https://www.mixedbread.com/blog/feed.xml', page: 'https://www.mixedbread.com/blog', parse: tagged([/^mxbai-|^introducing toast\b/i, 'model']), type: 'research', hosts: ['mixedbread.com'],
    keep: (i) => hasTag(i, 'research') || !hasTag(i, 'engineering'),
  },
  {
    id: 'wayve-thinking', lab: 'wayve', name: 'Thinking', url: 'https://wayve.ai/wp-content/themes/wayve/rss-feed.php', page: 'https://wayve.ai/thinking/', parse: tagged([/^GAIA-\d/, 'model']), type: 'research', hosts: ['wayve.ai'],
    keep: (i) => !/\btender offer\b/i.test(i.title),
  },
  {
    id: 'lila-sciences-news', lab: 'lila-sciences', name: 'News', url: 'https://www.lila.ai/news/rss.xml', page: 'https://www.lila.ai/news', parse: withoutBatches, type: 'company', hosts: ['lila.ai'], describe: true,
    keep: (i) => !/\bmedia coverage\b|\bnamed\b|\bjoin our\b|\bneurips\b|\bworkshop\b/i.test(i.title),
  },
  { id: 'discovery-loop-blog', lab: 'discovery-loop', name: 'Blog', url: 'https://www.discoveryloop.com/blog/feed.xml', page: 'https://www.discoveryloop.com/blog/', parse: parseFeed, type: 'company', hosts: ['discoveryloop.com'] },
  {
    id: 'unconventional-ai-blog', lab: 'unconventional-ai', name: 'Blog', url: 'https://unconv.ai/blog/rss.xml', page: 'https://unconv.ai/blog', parse: parseFeed, type: 'company', hosts: ['unconv.ai'],
    keep: (i) => !/\bgrant winners\b/i.test(i.title),
  },
];

