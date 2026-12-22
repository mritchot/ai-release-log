/** The filter script, `public/changelog.js`, on a page that has only the
 *  parts it touches. The test moves the clock, so that an answer can come
 *  later than the reader's next step. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const SCRIPT = readFileSync(new URL('../public/changelog.js', import.meta.url), 'utf8');

/** An element, or anything else with listeners. */
const part = (more = {}) => {
  const on = {};
  return {
    on,
    addEventListener: (type, run) => (on[type] = run),
    dispatchEvent() {},
    matches: () => false,
    contains: () => true,
    getAttribute: () => 'false',
    setAttribute() {},
    removeAttribute() {},
    replaceWith() {},
    getBoundingClientRect: () => ({ top: 0 }),
    querySelector: () => part(),
    querySelectorAll: () => [],
    ...more,
  };
};

/** The changelog open at the last of `entries`, the tab's history. Each
 *  answer to the script takes `wait` milliseconds. */
function open(t, wait, entries = ['/']) {
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let at = entries.length - 1;
  const here = () => new URL(entries[at], 'https://aireleaselog.com');
  const box = part({ name: 'q', value: here().searchParams.get('q') ?? '' });
  const form = part({ elements: { namedItem: () => box } });
  const window = part();
  runInNewContext(SCRIPT, {
    window,
    document: part({ activeElement: box, getElementById: (id) => (id === 'filters' ? form : part()), querySelector: () => null }),
    // the visit counter stops here
    navigator: { webdriver: true },
    location: {
      get pathname() { return here().pathname; },
      get search() { return here().search; },
      set href(url) { assert.fail(`the script left for ${url}`); },
    },
    history: {
      pushState: (state, title, url) => entries.splice(++at, Infinity, url),
      replaceState: (state, title, url) => (entries[at] = url),
    },
    fetch: (url, { signal }) =>
      new Promise((resolve, reject) => {
        setTimeout(() => resolve({ ok: true, text: async () => '' }), wait);
        signal.addEventListener('abort', () => reject(signal.reason));
      }),
    DOMParser: class { parseFromString() { return part({ getElementById: () => part() }); } },
    FormData: class { forEach(each) { each(box.value, 'q'); } },
    AbortController, Event, URLSearchParams, setTimeout, clearTimeout,
  });
  return {
    entries,
    box,
    type: (text) => { box.value = text; form.on.input({ target: box }); },
    enter: () => form.on.submit({ preventDefault() {} }),
    leave: () => box.on.blur(),
    move: (by) => { at += by; window.on.popstate(); },
    pass: async (ms) => {
      for (let i = 0; i < ms; i += 10) {
        t.mock.timers.tick(10);
        await new Promise(setImmediate);
      }
    },
  };
}

test('a search typed with pauses adds one history entry, however slow the answers are', async (t) => {
  for (const wait of [50, 600]) {
    const page = open(t, wait);
    for (const text of ['open', 'open weights', 'open weights on']) {
      page.type(text);
      await page.pass(400);
    }
    await page.pass(1000);
    assert.deepEqual(page.entries, ['/', '/?q=open+weights+on'], `${wait} ms`);
    // the next search gets its own
    page.leave();
    page.type('gemma');
    await page.pass(1000);
    assert.deepEqual(page.entries, ['/', '/?q=open+weights+on', '/?q=gemma'], `${wait} ms`);
  }
  // the reader does something else before the first answer
  const enter = open(t, 600);
  enter.type('open');
  await enter.pass(400);
  enter.enter();
  await enter.pass(1000);
  assert.deepEqual(enter.entries, ['/', '/?q=open']);
  const leave = open(t, 600);
  leave.type('open');
  await leave.pass(400);
  leave.leave();
  await leave.pass(1000);
  leave.type('open weights');
  await leave.pass(1000);
  assert.deepEqual(leave.entries, ['/', '/?q=open', '/?q=open+weights']);
  // words deleted before an answer need no entry, and the next search still gets its own
  const gone = open(t, 600);
  for (const [text, entries] of [['open', ['/']], ['', ['/']], ['gemma', ['/', '/?q=gemma']]]) {
    gone.type(text);
    await gone.pass(text === 'open' ? 400 : 1000);
    assert.deepEqual(gone.entries, entries);
  }
});

test('Back and Forward set the search box, and leave it alone when the reader types before the answer', async (t) => {
  const page = open(t, 600, ['/', '/?q=open']);
  for (const [by, text] of [[-1, ''], [1, 'open']]) {
    page.move(by);
    await page.pass(1000);
    assert.equal(page.box.value, text);
  }
  page.move(-1);
  await page.pass(100);
  page.type('new words');
  await page.pass(1000);
  assert.deepEqual([page.box.value, page.entries], ['new words', ['/', '/?q=new+words']]);
  // and when a second step back or forward cancels the first
  page.move(-1);
  await page.pass(100);
  page.type('gemma');
  page.move(1);
  await page.pass(1000);
  assert.deepEqual([page.box.value, page.entries], ['gemma', ['/', '/?q=new+words', '/?q=gemma']]);
  // and when the answer lands between two keys
  page.move(-1);
  page.type('');
  for (const key of 'open models') {
    page.type(page.box.value + key);
    await page.pass(100);
  }
  await page.pass(1000);
  const entries = ['/', '/?q=new+words', '/?q=open+models'];
  assert.deepEqual([page.box.value, page.entries], ['open models', entries]);
  // words typed before a step are dropped, even when the next step cancels it
  page.type('open models for code');
  page.move(-1);
  await page.pass(100);
  page.move(1);
  await page.pass(1000);
  assert.deepEqual([page.box.value, page.entries], ['open models', entries]);
  // Enter on the words of the list still shown lets the step go on; on others it searches
  for (const [text, box, after] of [['open models', 'new words', entries], ['gemma', 'gemma', ['/', '/?q=gemma']]]) {
    page.move(-1);
    await page.pass(100);
    page.type(text);
    page.enter();
    await page.pass(1000);
    assert.deepEqual([page.box.value, page.entries], [box, after]);
  }
});
