# AI Release Log

Announcements from AI labs collected into one list.

The changelog shows the frontier labs by default. A lab is frontier when its best
model matches or beats every model that was already out 12 months before the review,
within a margin of error. Scores come from the Epoch Capabilities Index, and
the list is reviewed every quarter. The Labs page gives the scores and the
date. "All" shows every lab the collector follows.

## Filters

- **Model weights**: open weights can be downloaded; closed models run only
  on the lab's service or its partners'. "Weights not stated" shows model
  releases whose source does not say. Only new models carry this label.
- **Lab**: the frontier labs first, then the others by name.
- **Model** and **Product**: every announcement about one model family or one
  product.
- **Type**: new model, apps and features, for developers, pricing and limits,
  research, safety, security and policy, or company news.
- **Kind of model**: text and multimodal, image, video, speech and music, or
  other. Only new models carry this label.
- **Launch stage**, **Country** and **Date**.
- **Search** matches every word in the title, the summary and the lab name,
  including former names such as xAI and Zhipu. Hyphens and spaces count as
  the same.

## Feeds

`/feed.xml` is RSS 2.0 and `/atom.xml` is Atom 1.0. Both take the same query
string as the page URL:

    /feed.xml?scope=all&weights=open&type=model
    /atom.xml?lab=deepseek
    /feed.xml?model=claude-opus&stage=retired

A feed holds the last 14 days, with at least 60 announcements and at most 1,000.
An address with an unknown filter or value returns an error.

Each lab and model family also has a page, such as `/labs/anthropic/` or
`/models/claude-opus/`, with its latest announcements and its own feed links.

## Local development

Node 22.19 or later (`.nvmrc`). To make local feeds link to the local server,
put `SITE_URL=http://localhost:8790` in a file named `.dev.vars`.

    npm install
    npm run dev             # http://localhost:8790, with a local database
    npm run collect:local   # read a third of the sources; run it three times
    npm run build           # type check and tests
    npm run frontier        # check the frontier list against Epoch's scores
    node scripts/try-sources.mjs [id ...] [--all]   # read sources, print items

## How it works

On each run, the Worker reads the third of the sources that has waited
longest. The sources are feeds, changelogs, news pages and model lists that
the labs publish:

| File                                   | Holds                                          |
| -------------------------------------- | ---------------------------------------------- |
| `src/sources.ts`                       | Sources for the larger labs, and the full list |
| `src/sources/feeds.ts`                 | RSS and Atom feeds                             |
| `src/sources/dated.ts`                 | Changelogs and release notes                   |
| `src/sources/hubs.ts`                  | Hugging Face model lists                       |
| `src/sources/pages-a.ts`, `pages-b.ts` | News pages without a feed                      |

`src/classify.ts` sets the type, launch stage and weights from the title, the
source's own labels and the summary. `src/families.ts` lists the model
families and products of each lab. New announcements go into the database.
`src/filter.ts` merges one announcement found in several places. The Labs
page shows when each source was last read and which ones fail.

The collector names itself to each site as
`AIReleaseLog/1.0 (+https://aireleaselog.com/contact/)`, set in
`src/site.ts`. A copy of this code must change it to its own name and contact
page.

To add a lab, add it to `src/labs.ts`, its sources to a file above and its
model families to `src/families.ts`. Then run `scripts/try-sources.mjs` with
the new source id.

## License

The code is source-available under the Functional Source License,
FSL-1.1-MIT. See [LICENSE.md](LICENSE.md). You may read, run and change it for
any purpose except a competing product or service. Two years after each
version is published, that version is also available under the MIT license.
How AI was used to build it is in [DILIGENCE.md](DILIGENCE.md). Announcement titles and summaries belong to the
labs that published them. The fonts in `public/fonts` are under the SIL Open
Font License.
