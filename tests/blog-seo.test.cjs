const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);

const fixture = require('./fixtures/blog-seo-notion.cjs');
const { legacyPageId, notionId, postUrl } = require('../utils/blog-urls.ts');
const { blogRow, catalogSnapshot, getPublicPosts, isBlogRoot, notionDate } = require('../utils/public-posts.ts');
const { llmsText, rssXml, sitemapXml, xmlText } = require('../utils/blog-discovery.ts');
const { postDescription, postMarkdown } = require('../utils/post-content.ts');
const { projectPublicRecordMap } = require('../utils/public-notion-records.ts');

test('legacy URL parsing accepts compact, dashed, uppercase and suffix forms; catalog IDs stay strict', () => {
  const id = fixture.post;
  for (const raw of [id, id.toUpperCase(), id.replaceAll('-', ''), `legacy-${id.toUpperCase()}`]) {
    assert.equal(legacyPageId(raw), id);
  }
  assert.equal(notionId(`legacy-${id}`), undefined);
  assert.equal(legacyPageId(`${id}/details`), undefined);
  assert.equal(legacyPageId(['id']), undefined);
});

test('publication requires a valid main database row and an exact readable root in its collection', () => {
  const { roots, first, forestRow, collection, post, privatePost, wrongParent } = fixture;
  const recordMap = { block: roots };
  assert.equal(blogRow(first).id, post);
  assert.equal(blogRow(forestRow), null);
  assert.equal(blogRow({ ...first, archived: true }), null);
  assert.equal(blogRow({ ...first, in_trash: true }), null);
  assert.equal(blogRow({ ...first, object: 'database' }), null);
  assert.equal(isBlogRoot(recordMap, post, collection), true);
  assert.equal(isBlogRoot(recordMap, post), false);
  assert.equal(isBlogRoot({ block: { ...roots, [post]: roots[wrongParent] } }, post, collection), false);
  assert.equal(isBlogRoot(recordMap, privatePost, collection), false);
  assert.equal(isBlogRoot(recordMap, wrongParent, collection), false);
  const boxed = { role: 'reader', value: { ...roots[post], role: 'none' } };
  assert.equal(isBlogRoot({ block: { [post]: boxed } }, post, collection), false);
});

test('catalog uses explicit row evidence without letting ambiguous or duplicate rows change eligibility', () => {
  const { first, second, forestRow, post, fallback } = fixture;
  const blank = { ...first, properties: { 이름: { title: [] } } };
  const archived = { ...first, archived: true };
  const trashed = { ...first, in_trash: true };
  const malformed = { ...second, properties: { 이름: { title: 'invalid' } } };
  const foreign = { ...forestRow, id: fallback, archived: true };
  const entries = [blank, archived, trashed, malformed, foreign];
  const starts = new Map(entries.map((row, index) => [row, (index + 2) * 100]));
  const snapshot = catalogSnapshot(entries, starts, 100);
  assert.deepEqual(snapshot.rows, []);
  assert.equal(snapshot.denialAt(post), 400);
  assert.equal(snapshot.denialAt(fallback), undefined);
  assert.equal(snapshot.denialAt(fixture.forest), 100);
  assert.equal(catalogSnapshot([blank], starts, 100).denialAt(post), 200);
  assert.equal(catalogSnapshot([archived], starts, 100).denialAt(post), 300);
  for (const rows of [[first, second, ...entries], [...entries, first, second]]) {
    const duplicate = catalogSnapshot(rows, new Map([...starts, [first, 150], [second, 160]]), 100);
    assert.equal(duplicate.byId.get(post).startedAt, 150);
    assert.equal(duplicate.byId.get(fallback).startedAt, 160);
    assert.equal(duplicate.denialAt(post), undefined);
    assert.equal(duplicate.denialAt(fallback), undefined);
  }
});

test('only root-reachable prose becomes description or Markdown, with safe chart data and ordinary code', () => {
  const post = blogRow(fixture.first);
  const description = postDescription(fixture.postRecordMap, post.id, post);
  const markdown = postMarkdown(fixture.postRecordMap, post);
  assert.ok(description.startsWith(fixture.body));
  assert.doesNotMatch(description, /NESTED-PRIVATE|UNREACHABLE|MISMATCHED-PARENT|REACT-SOURCE/);
  assert.match(markdown, /&lt;\/script&gt;&lt;script&gt;/);
  assert.match(markdown, /## 검색 수집/);
  assert.match(markdown, /토글 안의 공개 설명/);
  assert.match(markdown, /\| n \| linear \|/);
  assert.match(markdown, /초기값: 10, 20, 30/);
  assert.match(markdown, /~~~~typescript\nconst example = "~~~";\n~~~~/);
  assert.ok(markdown.includes(`${postUrl(fixture.fallback)}?theme=dark#anchor`));
  assert.doesNotMatch(markdown, /javascript:|X-Amz-Signature|SECRET-URL|<script>|UNREACHABLE|NESTED-PRIVATE|MISMATCHED-PARENT|REACT-SOURCE|CHART-PRIVATE/);
});

test('public hydration retains visible media and reference labels, and excludes denied or unrelated records', () => {
  const { post, sampleId, assetId, signedAsset, privateAsset } = fixture;
  const projected = projectPublicRecordMap({
    ...fixture.postRecordMap,
    signed_urls: { [assetId]: signedAsset, [sampleId(15)]: privateAsset, [sampleId(16)]: privateAsset },
    unrelated: { secret: 'PRIVATE-METADATA' },
  }, post);
  const json = JSON.stringify(projected);
  assert.deepEqual(projected.signed_urls, { [assetId]: signedAsset });
  assert.ok(projected.block[sampleId(4)].value.properties.title[0][0].includes('REACT-SOURCE-MARKER'));
  assert.ok(projected.block[sampleId(8)].value.properties.title[0][0].includes('Linked private page'));
  assert.equal(projected.block[sampleId(8)].value.content, undefined);
  assert.doesNotMatch(json, /NESTED-PRIVATE|MISMATCHED-PARENT|UNREACHABLE|RESTRICTED-|PRIVATE-METADATA|SECRET-URL|UNRELATED-SIGNED/);
  assert.throws(() => projectPublicRecordMap({
    block: { [post]: { role: 'none', value: fixture.roots[post] } },
  }, post), { status: 404 });
});

test('sitemap uses last edit time, invalid dates are omitted and XML/llms data stays inert', () => {
  const post = blogRow(fixture.first);
  const fallback = blogRow(fixture.second);
  const sitemap = sitemapXml([post, fallback]);
  assert.match(sitemap, /<lastmod>2025-02-08T09:10:11.000Z<\/lastmod>/);
  assert.equal(sitemap.match(/<lastmod>/g).length, 1);
  assert.equal(notionDate('2025-02-31'), null);
  assert.equal(notionDate('2025-13-01'), null);
  const rss = rssXml([post, fallback]);
  assert.match(rss, /검색 &amp; SEO &lt;\/script&gt;&lt;script&gt;/);
  assert.match(rss, /Tue, 04 Feb 2025 00:00:00 GMT/);
  assert.equal(xmlText('🧪 & <\u0000>\ud800'), '🧪 &amp; &lt;�&gt;�');
  const guide = llmsText([{ ...post, title: 'Title]\n# heading [next](https://other.test)' }]);
  assert.ok(guide.includes(`/markdown/${post.id}`));
  assert.doesNotMatch(guide, /\n# heading|\]\(https:\/\/other.test\)/);
});

test('catalog groups requests and retries after errors without publishing partial inventory', async () => {
  const original = global.fetch;
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  const rows = [fixture.first, fixture.forestRow, fixture.second, fixture.first];
  const calls = [];
  let deny = true;
  global.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, body });
    if (url.startsWith('https://api.notion.com')) {
      return Response.json({ results: rows, has_more: false });
    }
    if (url.endsWith('/syncRecordValuesMain')) {
      if (deny) return Response.json({ code: 'unavailable' }, { status: 503 });
      return Response.json({ recordMap: { block: fixture.roots } });
    }
    const id = notionId(body.pageId);
    const recordMap = id === fixture.post ? fixture.postRecordMap : { block: { [id]: fixture.roots[id], ...fixture.content[id] } };
    return Response.json({ recordMap });
  };
  try {
    await assert.rejects(getPublicPosts(), /503/);
    deny = false;
    const rows = await getPublicPosts();
    assert.deepEqual(rows.map(({ post }) => post.id), [fixture.post, fixture.fallback]);
    assert.equal(calls.filter(({ url }) => url.startsWith("https://api.notion.com")).length, 1);
    assert.deepEqual(calls.filter(({ url }) => url.endsWith("/loadPageChunk")).map(({ body }) => body.pageId),
      [fixture.post, fixture.fallback]);
  } finally {
    global.fetch = original;
    Date.now = realNow;
  }
});

function batchedDiscoveryFetch(rows, { divergent = new Set(), throttled = new Set(), deniedRoots = new Set() } = {}) {
  const calls = [];
  const fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, body });
    if (url.startsWith('https://api.notion.com')) return Response.json({ results: rows(), has_more: false });
    if (url.endsWith('/syncRecordValuesMain')) return Response.json({ recordMap: {
      block: Object.fromEntries(body.requests.map(({ id }) => [
        id,
        deniedRoots.has(id) ? { role: 'none', value: fixture.roots[id].value } : fixture.roots[id],
      ])),
    } });
    if (url.endsWith('/loadPageChunk')) {
      const id = notionId(body.pageId);
      if (divergent.has(id)) return Response.json({ code: 'object_not_found' }, { status: 404 });
      if (throttled.has(id)) return Response.json({}, { status: 503 });
      return Response.json({ recordMap: { block: { [id]: fixture.roots[id] } } });
    }
    throw new Error(`unexpected request ${url}`);
  };
  const count = (suffix) => calls.filter(({ url }) => url.endsWith(suffix)).length;
  const probed = () => calls.filter(({ url }) => url.endsWith('/loadPageChunk')).map(({ body }) => notionId(body.pageId));
  return { fetch, calls, count, probed, reset: () => { calls.length = 0; } };
}

async function withBatchedDiscovery(rows, options, run) {
  const modulePath = require.resolve('../utils/public-posts.ts');
  delete require.cache[modulePath];
  const posts = require(modulePath);
  const original = global.fetch;
  const realNow = Date.now;
  const previousKey = process.env.NOTION_API_KEY;
  process.env.NOTION_API_KEY = 'fixture';
  const clock = { now: realNow() };
  Date.now = () => clock.now;
  const mock = batchedDiscoveryFetch(rows, options);
  global.fetch = mock.fetch;
  try {
    await run(posts, mock, clock);
  } finally {
    global.fetch = original;
    Date.now = realNow;
    if (previousKey === undefined) delete process.env.NOTION_API_KEY;
    else process.env.NOTION_API_KEY = previousKey;
  }
}

test('discovery checks roots in one batch and probes page bodies only until proven', async () => {
  let rows = [fixture.first, fixture.forestRow, fixture.second,
    { ...fixture.first, id: fixture.privatePost }, { ...fixture.first, id: fixture.wrongParent }];
  const deniedRoots = new Set();
  await withBatchedDiscovery(() => rows, { deniedRoots }, async ({ getPublicPosts, getSitemapPosts }, mock, clock) => {
    const [rss, llms, sitemap] = await Promise.all([
      getPublicPosts(),
      getPublicPosts(),
      getSitemapPosts([fixture.post, fixture.fallback]),
    ]);
    for (const list of [rss, llms, sitemap]) {
      assert.deepEqual(list.map(({ post }) => post.id), [fixture.post, fixture.fallback]);
    }
    // Private/foreign roots are rejected in batch, and concurrent routes share in-flight probes.
    assert.deepEqual(mock.probed(), [fixture.post, fixture.fallback]);
    mock.reset();
    clock.now += 10_001;
    assert.deepEqual((await getPublicPosts()).map(({ post }) => post.id), [fixture.post, fixture.fallback]);
    assert.equal(mock.count('/loadPageChunk'), 0);
    assert.ok(mock.calls.some(({ url, body }) => url.endsWith('/syncRecordValuesMain') &&
      body.requests.some(({ id }) => id === fixture.post)));
    // Unpublishing is detected immediately by the batched root check even without a last_edited_time change.
    deniedRoots.add(fixture.fallback);
    mock.reset();
    clock.now += 10_001;
    assert.deepEqual((await getPublicPosts()).map(({ post }) => post.id), [fixture.post]);
    assert.equal(mock.count('/loadPageChunk'), 0);
    deniedRoots.delete(fixture.fallback);
    // An edit invalidates only that row's body proof.
    rows = rows.map((row) => row === fixture.first ? { ...row, last_edited_time: '2025-03-01T00:00:00.000Z' } : row);
    mock.reset();
    clock.now += 10_001;
    await getPublicPosts();
    assert.deepEqual(mock.probed(), [fixture.post, fixture.fallback]);
  });
});

test('discovery never lists a readable root whose page endpoint is not found, and fails on unresolved bodies', async () => {
  const rows = () => [fixture.first, fixture.second];
  await withBatchedDiscovery(rows, { divergent: new Set([fixture.fallback]) }, async ({ getPublicPosts }, mock, clock) => {
    assert.deepEqual((await getPublicPosts()).map(({ post }) => post.id), [fixture.post]);
    mock.reset();
    clock.now += 10_001;
    assert.deepEqual((await getPublicPosts()).map(({ post }) => post.id), [fixture.post]);
    assert.equal(mock.count('/loadPageChunk'), 0);
  });
  await withBatchedDiscovery(rows, { throttled: new Set([fixture.fallback]) }, async ({ getPublicPosts }) => {
    await assert.rejects(getPublicPosts(), /503/);
  });
});

test('home probes a bounded number of unproven bodies and still refreshes when probes fail', async () => {
  const rows = () => [fixture.first, fixture.second, { ...fixture.first, id: fixture.privatePost }];
  await withBatchedDiscovery(rows, { throttled: new Set([fixture.post]) }, async ({ getHomePosts }, mock, clock) => {
    assert.deepEqual((await getHomePosts()).map(({ post }) => post.id), [fixture.post, fixture.fallback]);
    assert.ok(mock.count('/loadPageChunk') <= 3);
  });
  await withBatchedDiscovery(rows, { divergent: new Set([fixture.fallback]) }, async ({ getHomePosts }, mock, clock) => {
    assert.deepEqual((await getHomePosts()).map(({ post }) => post.id), [fixture.post]);
    mock.reset();
    clock.now += 10_001;
    assert.deepEqual((await getHomePosts()).map(({ post }) => post.id), [fixture.post]);
    assert.equal(mock.count('/loadPageChunk'), 0);
  });
});

test('only current anonymous membership and an unexpired positive proof survive catalog throttling', async () => {
  const modulePath = require.resolve('../utils/public-posts.ts');
  delete require.cache[modulePath];
  const { findIndexableBlogPost, getSitemapCandidates } = require(modulePath);
  const original = global.fetch;
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  let mode = 'published';
  global.fetch = async (url) => {
    if (url.endsWith('/syncRecordValuesMain')) return Response.json({ recordMap: { block: fixture.roots } });
    if (mode === 'throttled') return Response.json({}, { status: 429, headers: { 'Retry-After': '120' } });
    return Response.json({ results: mode === 'published' ? [fixture.first] : [], has_more: false });
  };
  try {
    const id = fixture.post;
    const map = fixture.postRecordMap;
    assert.equal((await findIndexableBlogPost(id, map)).post.id, id);
    mode = 'throttled';
    now += 10_001;
    assert.equal((await findIndexableBlogPost(id, map)).post.id, id);
    await assert.rejects(findIndexableBlogPost(fixture.fallback, { block: fixture.roots }), /429/);
    now += 300_000;
    await assert.rejects(findIndexableBlogPost(id, map), /429/);
    mode = 'published';
    await findIndexableBlogPost(id, map);
    mode = 'removed';
    now += 10_001;
    await getSitemapCandidates();
    assert.equal(await findIndexableBlogPost(id, map), null);
    mode = 'throttled';
    now += 10_001;
    await assert.rejects(findIndexableBlogPost(id, map), /429/);
  } finally {
    global.fetch = original;
    Date.now = realNow;
  }
});

test('a shared cache veto survives membership refresh and permits only newer verified evidence', async () => {
  const observations = require.resolve('../utils/blog-catalog-observations.ts');
  const { rememberCatalogMembership } = require(observations);
  const storage = new Map();
  const bootstrap = '01000000-0000-4000-8000-000000000001';
  const onDemand = '01000000-0000-4000-8000-000000000002';
  const makeOrigin = () => ({
    hasCustomCacheHandler: true,
    prerenderManifest: { routes: { [`/${bootstrap}`]: {} } },
    async get(key, options) {
      assert.equal(options.kind, 'FETCH');
      return storage.has(key) ? { value: storage.get(key) } : null;
    },
    async set(key, value, options) {
      assert.equal(options.fetchCache, true);
      storage.set(key, value);
    },
  });
  const now = Date.now() - 100;
  await rememberCatalogMembership(makeOrigin(), new Set([bootstrap, onDemand]), now);
  await rememberCatalogMembership(makeOrigin(), new Set(), now + 10);
  await rememberCatalogMembership(makeOrigin(), new Set([bootstrap, onDemand]), now + 20);
  delete require.cache[observations];
  const { catalogDenies } = require(observations);
  for (const id of [bootstrap, onDemand]) {
    const fresh = makeOrigin();
    assert.equal(await catalogDenies(fresh, id, now), true);
    assert.equal(await catalogDenies(fresh, id, now + 10), true);
    assert.equal(await catalogDenies(fresh, id, now + 20), false);
  }
});

test('row fields follow each available view while preserving grouping schema and explicit covers', () => {
  const id = (n) => `91827364-1111-4111-8111-${String(n).padStart(12, '0')}`;
  const [root, container, collection, table, gallery, row, tableOnly] = Array.from({ length: 7 }, (_, n) => id(n));
  const entry = (value) => ({ value, role: 'reader' });
  const rowValue = (id) => entry({ id, type: 'page', parent_id: collection, parent_table: 'collection', properties: {
    title: [['row']], exposed: [['public']], hidden: [['HIDDEN-MARKER']], group: [['GROUP-ROW-MARKER']], cover: [['cover image']],
  } });
  const projected = projectPublicRecordMap({
    block: {
      [root]: entry({ id: root, type: 'page', content: [container] }),
      [container]: entry({ id: container, type: 'collection_view', parent_table: 'block', parent_id: root,
        collection_id: collection, view_ids: [table, gallery] }),
      [row]: rowValue(row),
      [tableOnly]: rowValue(tableOnly),
    },
    collection: { [collection]: entry({ id: collection, schema: {
      title: { name: 'Title' }, exposed: { name: 'Visible' }, hidden: { name: 'HIDDEN-SCHEMA' }, group: { name: 'Grouping' }, cover: { name: 'Cover' },
    } }) },
    collection_view: {
      [table]: entry({ id: table, type: 'table', format: {
        table_properties: [{ property: 'exposed', visible: true, width: 270 }, { property: 'hidden', visible: false }],
      } }),
      [gallery]: entry({ id: gallery, type: 'gallery', format: {
        gallery_properties: [{ property: 'cover', visible: false }],
        gallery_cover: { type: 'property', property: 'cover' },
        collection_groups: [{ property: 'group', value: { type: 'select', value: 'Group A' } }],
      } }),
    },
    collection_query: { [collection]: {
      [table]: { collection_group_results: { blockIds: [row, tableOnly] } },
      [gallery]: { 'results:select:Group A': { blockIds: [row] } },
    } },
  }, root);
  const json = JSON.stringify(projected);
  assert.doesNotMatch(json, /HIDDEN-MARKER|HIDDEN-SCHEMA|GROUP-ROW-MARKER/);
  assert.ok(projected.collection[collection].value.schema.group);
  assert.equal(projected.collection_view[table].value.format.table_properties[0].width, 270);
  assert.deepEqual(projected.collection_query[collection][gallery]['results:select:Group A'].blockIds, [row]);
  assert.deepEqual(projected.block[row].value.properties.cover, [['cover image']]);
  assert.equal(projected.block[tableOnly].value.properties.cover, undefined);
});

test('sitemap slices are independently bounded and fail on unresolved bodies', async () => {
  const modulePath = require.resolve('../utils/public-posts.ts');
  delete require.cache[modulePath];
  const { getSitemapCandidates, getSitemapPosts } = require(modulePath);
  const { sitemapSliceLinks, sitemapSliceIds } = require('../utils/sitemap-slices.ts');
  const original = global.fetch;
  const previousKey = process.env.NOTION_API_KEY;
  process.env.NOTION_API_KEY = 'fixture';
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  const ids = Array.from({ length: 151 }, (_, i) => `faceface-1111-4111-8111-${String(i).padStart(12, '0')}`);
  const callIds = [];
  global.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    if (url.startsWith('https://api.notion.com')) {
      const offset = Number(body.start_cursor ?? 0);
      return Response.json({ results: ids.slice(offset, offset + 100).map((id) => ({ ...fixture.first, id })),
        has_more: offset === 0, next_cursor: offset === 0 ? '100' : null });
    }
    if (url.endsWith('/syncRecordValuesMain')) return Response.json({ recordMap: {
      block: Object.fromEntries(body.requests.map(({ id }) => [id, fixture.roots[id] ??
        { role: 'reader', value: { ...fixture.roots[fixture.fallback].value, id } }])),
    } });
    const id = notionId(body.pageId);
    callIds.push(id);
    if (id === ids[0]) return Response.json({ recordMap: { block: {} } });
    return Response.json({ recordMap: { block: { [id]: { role: 'reader', value: { ...fixture.roots[fixture.fallback].value, id, content: [] } } } } });
  };
  try {
    const links = sitemapSliceLinks(await getSitemapCandidates());
    assert.equal(links.length, 14);
    assert.ok(links.every((link) => !link.includes('faceface')));
    assert.equal(callIds.length, 0);
    await assert.rejects(getSitemapPosts(sitemapSliceIds(links[1])), /Incomplete Notion page response/);
    assert.deepEqual(callIds, ids.slice(0, 3));
    assert.deepEqual((await getSitemapPosts(sitemapSliceIds(links[2]))).map(({ post }) => post.id), ids.slice(12, 24));
    assert.equal(sitemapSliceIds('14'), null);
  } finally {
    global.fetch = original;
    Date.now = realNow;
    if (previousKey === undefined) delete process.env.NOTION_API_KEY;
    else process.env.NOTION_API_KEY = previousKey;
  }
});

test('anonymous list probes request one block and honor loadPageChunk Retry-After across pages', async () => {
  const { getPublicPageRoot, getNotionPage } = require('../utils/get-notion-page.ts');
  const original = global.fetch;
  const realNow = Date.now;
  let calls = 0;
  let now = realNow() - 120_000;
  Date.now = () => now;
  global.fetch = async (url, options) => {
    assert.ok(url.endsWith('/loadPageChunk'));
    assert.equal(JSON.parse(options.body).limit, 1);
    if (++calls === 1) return Response.json({}, { status: 429, headers: { 'Retry-After': '30' } });
    return Response.json({ recordMap: { block: fixture.roots } });
  };
  try {
    const signal = AbortSignal.timeout(2000);
    await assert.rejects(getPublicPageRoot(fixture.post, signal), /429/);
    now += 29_999;
    await assert.rejects(getNotionPage(fixture.fallback), { status: 429 });
    assert.equal(calls, 1);
    now++;
    await getPublicPageRoot(fixture.fallback, signal);
    assert.equal(calls, 2);
  } finally {
    global.fetch = original;
    Date.now = realNow;
  }
});
