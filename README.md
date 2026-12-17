# AI Labs Changelog

Announcements from AI labs in one list, collected from the labs' own sites.

The default view shows the twelve frontier labs: those whose best model
scored highest on the Artificial Analysis Intelligence Index on the date
given on the Labs page. "All labs" shows every lab the collector follows.

## Filters

- **Model weights**: open weights can be downloaded; closed models run only
  on the lab's service or its partners'. "Weights not stated" shows model
  releases whose source does not say. Other announcements carry a label only
  when their title names a model.
- **Lab**, **Type**, **Launch stage**, **Country** and **Date**.
- **Search** matches every word in the title, the summary and the lab name,
  including former names such as xAI and Zhipu.

Choices in one group widen the list. Choices in different groups narrow it.
The address of the page holds the filters.

## Feeds

`/feed.xml` is RSS 2.0 and `/atom.xml` is Atom 1.0. Both take the same query
string as the page:

    /feed.xml?scope=all&weights=open&type=model
    /atom.xml?lab=deepseek

A feed holds the last 14 days, with at least 60 announcements and at most 300.
An address whose filter value is unknown returns an error.

## Local development

Node 22.12 or later (`.nvmrc`).

    npm install
    npm run dev             # http://localhost:8790, with a local database
    npm run collect:local   # read every source once
    npm run build           # type check and tests
    node scripts/try-sources.mjs [id ...] [--all]   # read sources, print items

## How it works

Every 15 minutes the Worker reads the sources in `src/sources.ts`: feeds,
changelogs, news pages and model lists that the labs publish.
`src/classify.ts` sets the type, launch stage and weights from the title, the
source's own labels and the summary. New announcements go into the database.
`src/filter.ts` merges one announcement found in several places. The Labs
page shows when each source was last read and which ones fail.

To add a lab, add it to `src/labs.ts`, add its sources to `src/sources.ts`,
and run `scripts/try-sources.mjs` with the new id.

## Hosting

A Cloudflare Worker with a D1 database. One collection reads about 60
addresses, which is more than the Workers Free plan allows, so the collector
needs Workers Paid.

## License

MIT. See [LICENSE](LICENSE). Announcement titles and summaries belong to the
labs that published them. The fonts in `public/fonts` are under the SIL Open
Font License.
