// Run the status page script without a browser.
//
// How it works:
// 1. A stub `document` has one plain object for each element ID of `status_page.html`.
//    An ID that the HTML file does not have is an error.
// 2. A stub `fetch` answers each request from a map that the test owns.
// 3. `node:vm` runs `status_page.js` with these stubs. The script starts the first refresh.
// 4. The handler of the "Refresh now" button starts each later refresh.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const script = fs.readFileSync(new URL('../src/status_page.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../src/status_page.html', import.meta.url), 'utf8');
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
// The answer of a server that does not have the address. It has no JSON body.
const NOT_FOUND = Symbol('not found');

function element() {
  return {
    textContent: '', hidden: false, href: '', className: '', dataset: {}, children: [],
    classList: { toggle() {} }, setAttribute() {}, removeAttribute() {},
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    addEventListener(type, handler) { this[`on${type}`] = handler; },
  };
}

// Start the page script. `answers` maps a path to a JSON body, or to `NOT_FOUND`.
// A path without an answer gives a failed request.
async function openPage(answers) {
  const elements = new Map(ids.map((id) => [id, element()]));
  const $ = (id) => {
    if (!elements.has(id)) throw new Error(`status_page.html has no element with the ID "${id}"`);
    return elements.get(id);
  };
  $('contribute').hidden = true; // As in the HTML file.
  $('phases').children = ['Setup', 'Phase2Contribute', 'Phase2Beacon', 'Closed'].map((phase) => ({ ...element(), dataset: { phase } }));
  const requests = [];
  const fetch = async (path) => {
    requests.push(path);
    if (!answers[path]) throw new Error('request failed');
    if (answers[path] === NOT_FOUND) return { status: 404, json: async () => { throw new SyntaxError('no JSON body'); } };
    return { status: 200, json: async () => answers[path] };
  };
  vm.runInNewContext(script, {
    document: { getElementById: $, createElement: element }, fetch, AbortSignal,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0,
  });
  // The stub answers at once. One turn of the event loop completes the first refresh.
  await new Promise((resolve) => setImmediate(resolve));
  return { $, requests, refresh: () => $('refresh').onclick() };
}

function status({ phase = 'Phase2Contribute', permissioned = true, name = 'zklogin-v2', recent = [], chainLength = recent.length } = {}) {
  return {
    ok: true, asOf: Date.now(), network: 'testnet', ceremonyId: '0x1', name, title: null,
    attestor: { state: 'waiting', detail: '', stale: false, startedAt: 1, activityAt: 1, lastChainReadAt: 1, error: null },
    ceremony: { phase, permissioned, chainLength, slot: { state: 'Open', address: null, name: '', reportedName: '', until: null }, recent },
  };
}

test('the contribute panel shows only during the contributions and with a ceremony name', async () => {
  const answers = { '/status.json': status() };
  const page = await openPage(answers);
  assert.equal(page.$('contribute').hidden, false);
  assert.equal(page.$('contribute-access').textContent, 'You need an invitation from the organizer.');
  assert.equal(page.$('contribute-link').href, 'https://github.com/MystenLabs/groth16-ceremony/blob/main/ceremonies/zklogin-v2/README.md');

  answers['/status.json'] = status({ permissioned: false });
  await page.refresh();
  assert.equal(page.$('contribute').hidden, false);
  assert.equal(page.$('contribute-access').textContent, 'Any person can contribute.');

  for (const hiddenCase of [{ phase: 'Setup' }, { phase: 'Phase2Beacon' }, { phase: 'Closed' }, { name: null }]) {
    answers['/status.json'] = status(hiddenCase);
    await page.refresh();
    assert.equal(page.$('contribute').hidden, true, JSON.stringify(hiddenCase));
  }
});

// Make `count` rows, newest first, in the form of `/contributions.json`.
function rows(count) {
  return Array.from({ length: count }, (_, i) => ({ index: count - i, name: `contributor-${count - i}`, address: '0xa', acceptedAt: 0, blobId: '0xb' }));
}

test('the table shows all contributions and loads them again only when the count changes', async () => {
  const answers = { '/status.json': status({ recent: rows(25).slice(0, 20), chainLength: 25 }), '/contributions.json': { contributions: rows(25) } };
  const page = await openPage(answers);
  assert.equal(page.$('contributions').children.length, 25);
  assert.equal(page.$('contributions').children[0].children[1].textContent, 'contributor-25');
  assert.equal(page.$('contributions-note').textContent, 'All 25 · newest first');
  assert.equal(page.$('empty').hidden, true);

  await page.refresh();
  assert.deepEqual(page.requests, ['/status.json', '/contributions.json', '/status.json']);

  answers['/status.json'] = status({ recent: rows(26).slice(0, 20), chainLength: 26 });
  answers['/contributions.json'] = { contributions: rows(26) };
  await page.refresh();
  assert.equal(page.$('contributions').children.length, 26);
  assert.equal(page.$('contributions-note').textContent, 'All 26 · newest first');
});

test('the table shows the latest rows from the status when the full list is not available', async () => {
  const answers = { '/status.json': status({ recent: rows(25).slice(0, 20), chainLength: 25 }) };
  const page = await openPage(answers);
  assert.equal(page.$('contributions').children.length, 20);
  assert.equal(page.$('contributions-note').textContent, 'Latest 20 · newest first');
  // The page is not marked as unavailable, and it tries the full list again at the next refresh.
  assert.equal(page.$('health').dataset.tone, 'good');
  answers['/contributions.json'] = { contributions: rows(25) };
  await page.refresh();
  assert.equal(page.$('contributions-note').textContent, 'All 25 · newest first');
});

test('the page works with an old attestor, which gives no ceremony name and no list of contributions', async () => {
  const oldStatus = status({ recent: rows(25).slice(0, 20), chainLength: 25 });
  delete oldStatus.name;
  const page = await openPage({ '/status.json': oldStatus, '/contributions.json': NOT_FOUND });
  assert.equal(page.$('contribute').hidden, true);
  assert.equal(page.$('contributions').children.length, 20);
  assert.equal(page.$('contributions-note').textContent, 'Latest 20 · newest first');
  assert.equal(page.$('health').dataset.tone, 'good');
});
