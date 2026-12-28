// Run after building with blog-seo-notion.cjs preloaded.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createHash, randomUUID } = require('node:crypto');
const { createServer } = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');
const { resolve, join } = require('node:path');
const { tmpdir } = require('node:os');
const { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } = require('node:fs');
const fixture = require('./blog-seo-notion.cjs');
const { post, fallback, forest, recap, privatePost, wrongParent, archived, divergent } = fixture;

async function runAgainstServer(failure, check, stateFile = '', ordering) {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((done) => socket.close(done));
  const child = spawn(process.execPath, [
    '--require', resolve('tests/fixtures/blog-seo-notion.cjs'),
    ...(ordering ? ['--require', resolve('tests/fixtures/blog-seo-ordering-gate.cjs')] : []),
    require.resolve('next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', String(port),
  ], {
    env: { ...process.env, NOTION_API_KEY: 'fixture', BLOG_SEO_FIXTURE: '1', BLOG_SEO_FIXTURE_BUILD: '0',
      BLOG_SEO_FIXTURE_FAIL: failure, BLOG_SEO_FIXTURE_STATE: stateFile,
      ...(ordering ? { BLOG_SEO_ORDERING_GATE: ordering.gate, BLOG_SEO_ORDERING_KIND: ordering.kind } : {}) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = once(child, 'exit');
  let output = '';
  child.stdout.on('data', (data) => { output += data; });
  child.stderr.on('data', (data) => { output += data; });
  const request = (path, options) => fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'manual', ...options });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 100 && child.exitCode === null; attempt++) {
      const response = await request('/robots.txt').catch(() => null);
      if (response?.ok) { ready = true; break; }
      await delay(100);
    }
    assert.ok(ready, output);
    return await check(request);
  } catch (error) {
    console.error(output);
    throw error;
  } finally {
    child.kill();
    await closed;
  }
}

const locs = (xml) => [...xml.matchAll(/<loc>https:\/\/blog\.yuntae\.in([^<]+)<\/loc>/g)].map((match) => match[1]);
const sitemapPaths = async (request) => locs(await (await request('/sitemap.xml')).text());
const readSlice = async (request, path) => {
  const response = await request(path);
  assert.equal(response.status, 200, path);
  assert.match(response.headers.get('content-type'), /^application\/xml/);
  return locs(await response.text());
};

async function verifyScale() {
  let previousIndex;
  for (let origin = 1; origin <= 2; origin++) {
    await runAgainstServer('scale', async (request) => {
      const index = await request('/sitemap.xml');
      assert.equal(index.status, 200);
      const paths = locs(await index.text());
      assert.equal(paths.length, 14);
      assert.equal(paths[0], '/sitemap-1.xml');
      assert.ok(paths.slice(1).every((path) => /^\/sitemap-v1-[\w-]+\.xml$/.test(path)));
      if (previousIndex) assert.deepEqual(paths, previousIndex);
      previousIndex = [...paths];
      const all = [];
      // A crawler may fetch the leaves in any order.
      for (const path of origin === 1 ? paths : paths.reverse()) {
        const response = await request(path);
        assert.equal(response.status, 200);
        const found = locs(await response.text());
        assert.ok(found.filter((path) => path !== '/').length <= 12);
        all.push(...found);
      }
      assert.deepEqual(all.sort(), ['/', ...fixture.scaleIds.map((id) => `/${id}`)]);
      const html = await waitForHomepage(request, fixture.scaleIds);
      assert.ok(fixture.scaleIds.every((id) => html.includes(`href="/${id}"`)));
      assert.doesNotMatch(html, /href="\/posts\/page\//);
      assert.equal((await request('/posts/page/13')).status, 404);
      for (const path of ['/rss.xml', '/llms.txt']) {
        const response = await request(path);
        assert.equal(response.status, 200);
        const text = await response.text();
        assert.ok(fixture.scaleIds.slice(0, 25).every((id) => text.includes(id)));
        assert.ok(fixture.scaleIds.slice(25).every((id) => !text.includes(id)));
      }
      assert.equal((await request('/sitemap-14.xml')).status, 404);
    });
  }
  await runAgainstServer('poison', async (request) => {
    assert.equal((await request('/sitemap.xml')).status, 200);
    for (const path of [previousIndex[1], '/rss.xml', '/llms.txt']) {
      const response = await request(path);
      assert.equal(response.status, 503);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    assert.deepEqual(await readSlice(request, previousIndex[2]), fixture.scaleIds.slice(12, 24).map((id) => `/${id}`));
    assert.equal((await request('/posts/page/2')).status, 404);
  });
  await runAgainstServer('scale-removed', async (removed) => {
    await runAgainstServer('scale-added', async (added) => {
      const removedPaths = await sitemapPaths(removed);
      const addedPaths = await sitemapPaths(added);
      for (const [paths, firstOrigin, secondOrigin, expected] of [
        [previousIndex, added, removed, fixture.scaleIds],
        [previousIndex, removed, added, fixture.scaleIds.slice(1)],
        [removedPaths, added, removed, fixture.scaleIds.slice(1)],
        [addedPaths, added, removed, [fixture.addedScaleId, ...fixture.scaleIds]],
      ]) {
        const all = [];
        for (const [i, path] of paths.entries()) all.push(...await readSlice(i <= 1 ? firstOrigin : secondOrigin, path));
        assert.deepEqual(all.sort(), ['/', ...expected.map((id) => `/${id}`).sort()]);
      }
    });
  });
  await runAgainstServer('scale-144', async (smaller) => {
    const paths = await sitemapPaths(smaller);
    assert.equal(paths.length, 13);
    await runAgainstServer('scale', async (larger) => {
      const last = await readSlice(larger, paths.at(-1));
      assert.deepEqual(last, fixture.scaleIds.slice(132, 144).map((id) => `/${id}`));
    });
  });
  await runAgainstServer('scale-empty', async (request) => {
    assert.deepEqual(await sitemapPaths(request), previousIndex);
    assert.deepEqual(await readSlice(request, previousIndex[2]), []);
    const badToken = previousIndex[1].replace(/v1-(.)/, (_, char) => `v1-${char === 'A' ? 'B' : 'A'}`);
    assert.equal((await request(badToken)).status, 404);
  });
  console.log('Two 151-post origins passed mixed catalog ordering, overflow, empty XML, and independent slice failure.');
}

async function verifyIndexability() {
  const dir = mkdtempSync(join(tmpdir(), 'blog-seo-state-'));
  const state = join(dir, 'state');
  writeFileSync(state, '');
  try {
    const canonical = `/${post}`;
    const onDemand = `/${fallback}`;
    const robots = async (request, path, directive) => {
      const response = await request(path);
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.match(html, new RegExp(`name="robots" content="${directive},follow"`));
      if (directive === 'noindex') assert.doesNotMatch(html, /application\/ld\+json|text\/markdown/);
      return { cache: response.headers.get('x-nextjs-cache'), html };
    };
    const refresh = async (request, path, before, after = before) => {
      assert.equal((await robots(request, path, before)).cache, 'STALE');
      for (let attempt = 0; attempt < 30; attempt++) {
        await delay(100);
        const response = await request(path);
        if (response.headers.get('x-nextjs-cache') !== 'HIT') continue;
        assert.equal(response.status, 200);
        assert.match(await response.text(), new RegExp(`name="robots" content="${after},follow"`));
        return;
      }
      assert.fail(`ISR did not settle for ${path}`);
    };
    await runAgainstServer('catalog429', async (request) => {
      assert.ok((await robots(request, canonical, 'index')).html.includes(fixture.body));
      await delay(11_000);
      await refresh(request, canonical, 'index');
      const unknown = `/cold-${randomUUID().slice(0, 8)}-${fallback}`;
      const cold = await robots(request, unknown, 'noindex');
      assert.equal(cold.cache, 'MISS');
      assert.ok(cold.html.includes(fixture.fallbackBody));
      assert.equal((await request(`/markdown/${fallback}`)).status, 503);
    });
    await runAgainstServer('', async (request) => robots(request, onDemand, 'index'));
    await delay(11_000);
    await runAgainstServer('catalog429', async (request) => {
      assert.equal((await robots(request, onDemand, 'index')).cache, 'STALE');
      // A disk-restored fallback has no manifest lifetime, so it can keep
      // returning STALE after a failed regeneration.
      for (let check = 0; check < 3; check++) {
        await delay(350);
        assert.ok((await robots(request, onDemand, 'index')).html.includes(fixture.fallbackBody));
      }
    });

    await runAgainstServer('', async (request) => {
      const run = randomUUID().slice(0, 8);
      const alias = `/known-good-review-${run}-${post.replaceAll('-', '')}`;
      const response = await request(alias);
      assert.equal(response.headers.get('x-nextjs-cache'), 'MISS');
      assert.match(await response.text(), /name="robots" content="index,follow"/);
      writeFileSync(state, 'catalog429');
      await delay(11_000);
      assert.equal((await request(alias)).headers.get('x-nextjs-cache'), 'STALE');
      await delay(750);
      const refreshed = await request(alias);
      assert.equal(refreshed.headers.get('x-nextjs-cache'), 'HIT');
      assert.match(await refreshed.text(), /name="robots" content="index,follow"/);
      const anotherAlias = await request(`/same-known-id-${run}-${post.replaceAll('-', '')}`);
      assert.match(await anotherAlias.text(), /name="robots" content="index,follow"/);
      const cold = await request(`/unknown-review-${run}-${fallback.replaceAll('-', '')}`);
      assert.equal(cold.status, 200);
      assert.match(await cold.text(), /name="robots" content="noindex,follow"/);
      writeFileSync(state, 'removed');
      const removed = await request(`/observed-removal-review-${run}-${post.replaceAll('-', '')}`);
      assert.match(await removed.text(), /name="robots" content="noindex,follow"/);
      writeFileSync(state, 'catalog429');
      await delay(11_000);
      await request(alias);
      await delay(750);
      assert.match(await (await request(alias)).text(), /name="robots" content="noindex,follow"/);
      await refresh(request, canonical, 'index', 'noindex');
    }, state);
    await delay(11_000);
    await runAgainstServer('catalog429', (request) => refresh(request, canonical, 'noindex'));
    await delay(11_000);
    await runAgainstServer('denied', async (request) => {
      await robots(request, canonical, 'noindex');
      await delay(750);
      assert.equal((await request(canonical)).status, 404);
    });
    await runAgainstServer('catalog429-denied', async (request) => {
      const denied = await request(`/denied-${randomUUID().slice(0, 8)}-${post}`);
      assert.equal(denied.status, 404);
      assert.doesNotMatch(await denied.text(), /REVIEW-RESTRICTED-200-BODY/);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log('Prebuilt and on-demand ISR survived a cold 429, then honored removal and explicit denial.');
}

async function verifyRemovalPrecedence() {
  const canonical = `/${post}`;
  const onDemand = `/${fallback}`;
  const alias = (id) => `/removal-${randomUUID().slice(0, 8)}-${id}`;
  const inspect = async (request, path, marker) => {
    const response = await request(path);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.ok(html.includes(marker));
    return {
      directive: html.match(/name="robots" content="([^"]+)"/)?.[1],
      cache: response.headers.get('x-nextjs-cache'),
    };
  };
  const settle = async (request, path, marker, directive) => {
    const observed = new Set();
    for (let attempt = 0; attempt < 110; attempt++) {
      const result = await inspect(request, path, marker);
      observed.add(`200 ${result.cache} ${result.directive}`);
      if (result.directive === directive && result.cache === 'HIT') {
        console.log(path, [...observed].join(' -> '));
        return result;
      }
      await delay(120);
    }
    assert.fail(`${path} never settled as ${directive}. Observed ${[...observed].join(' -> ')}`);
  };
  const observeThroughAlias = () => runAgainstServer('removed', async (request) => {
    assert.deepEqual(await inspect(request, alias(post), fixture.body), { cache: 'MISS', directive: 'noindex,follow' });
  });
  await Promise.all([observeThroughAlias(), observeThroughAlias()]);
  console.log('Concurrent aliases on two origins observed removal as 200 MISS noindex; the exact canonical was untouched.');
  await runAgainstServer('catalog429', async (request) => {
    const results = await Promise.all([
      settle(request, canonical, fixture.body, 'noindex,follow'),
      inspect(request, alias(fallback), fixture.fallbackBody),
    ]);
    assert.deepEqual(results.map(({ directive }) => directive), ['noindex,follow', 'noindex,follow']);
    assert.equal((await request(`/markdown/${post}`)).status, 503);
    console.log('Fresh 429 origin regenerated the prebuilt canonical as 200 HIT noindex and served the unknown alias readable noindex.');
  });
  await runAgainstServer('', async (request) => {
    const [restored, persisted, sitemap] = await Promise.all([
      settle(request, canonical, fixture.body, 'index,follow'),
      inspect(request, onDemand, fixture.fallbackBody),
      request('/sitemap.xml'),
    ]);
    assert.equal(restored.directive, 'index,follow');
    assert.deepEqual(persisted, { directive: 'index,follow', cache: 'MISS' });
    assert.equal(sitemap.status, 200);
    console.log('A healthy origin restored canonical indexability and wrote the on-demand canonical as 200 MISS index.');
  });
  await runAgainstServer('removed-fallback', async (request) => {
    const index = await request('/sitemap.xml');
    assert.equal(index.status, 200);
    const paths = locs(await index.text());
    assert.deepEqual(await readSlice(request, paths[1]), [canonical]);
    console.log('A discovery origin observed on-demand removal without requesting its detail route.');
  });
  await runAgainstServer('catalog429', async (request) => {
    const results = await Promise.all([
      settle(request, onDemand, fixture.fallbackBody, 'noindex,follow'),
      inspect(request, canonical, fixture.body),
      inspect(request, alias(fallback), fixture.fallbackBody),
    ]);
    assert.deepEqual(results.map(({ directive }) => directive), ['noindex,follow', 'index,follow', 'noindex,follow']);
    console.log('Fresh 429 origin settled the persisted canonical as 200 HIT noindex and preserved the restored canonical as index.');
  });
  await runAgainstServer('denied', async (request) => {
    const response = await request(alias(post));
    assert.equal(response.status, 404);
    assert.doesNotMatch(await response.text(), /REVIEW-RESTRICTED-200-BODY/);
  });
  await runAgainstServer('catalog429', async (request) => {
    await settle(request, canonical, fixture.body, 'noindex,follow');
    console.log('An explicit alias body denial survived restart and vetoed indexing when the body became readable again during a catalog 429.');
  });
}

async function verifyObservationOrdering(kind) {
  const gate = mkdtempSync(join(tmpdir(), 'blog-seo-ordering-'));
  const canonical = `/${post}`;
  const catalog = kind.startsWith('catalog');
  const retried = kind.endsWith('-retry');
  const laterPage = kind.startsWith('catalog-ineligible');
  const missingTail = kind === 'catalog-missing-tail';
  const discovery = kind === 'catalog-ineligible-discovery';
  const newerVeto = kind === 'persist' || retried || laterPage;
  const olderAlias = `/older-${randomUUID().slice(0, 8)}-${post}`;
  const inspect = async (request) => {
    const response = await request(canonical);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.ok(html.includes(fixture.body));
    const props = JSON.parse(html.match(/<script id="__NEXT_DATA__"[^>]*>([^<]*)<\/script>/)[1]).props.pageProps;
    return { cache: response.headers.get('x-nextjs-cache'),
      robots: html.match(/name="robots" content="([^"]+)"/)?.[1], verifiedAt: props.catalogVerifiedAt };
  };
  const settle = async (request, accept) => {
    let result;
    for (let attempt = 0; attempt < 110; attempt++) {
      result = await inspect(request);
      if (result.cache === 'HIT' && accept(result)) return result;
      await delay(120);
    }
    assert.fail(`Unexpected canonical after ordered observations: ${JSON.stringify(result)}`);
  };
  const oldRequest = runAgainstServer(catalog ? 'removed' : 'denied', async (request) => {
    if (discovery) {
      const response = await request('/sitemap.xml');
      assert.equal(response.status, 200);
      assert.match(await response.text(), /<sitemapindex/);
      return;
    }
    const response = await request(olderAlias);
    assert.equal(response.status, catalog ? 200 : 404);
    if (catalog) assert.match(await response.text(), /name="robots" content="noindex,follow"/);
  }, '', { kind, gate });
  oldRequest.catch(() => {}); // The main flow awaits it after releasing the gate.
  try {
    let older;
    for (let i = 0; i < 100 && !older; i++) {
      try { older = Number(readFileSync(join(gate, 'ready'), 'utf8')); } catch { await delay(100); }
    }
    assert.ok(older, 'The older observation reached its gate');
    const healthy = await runAgainstServer('', (request) =>
      settle(request, (result) => result.robots === 'index,follow' && result.verifiedAt > older));
    console.log(kind, { older, healthy });
    if (kind === 'persist') {
      await runAgainstServer('denied', async (request) => {
        const response = await request(`/newer-denial-${randomUUID().slice(0, 8)}-${post}`);
        assert.equal(response.status, 404);
      });
    }
    writeFileSync(join(gate, 'release'), '');
    await oldRequest;
    const hash = createHash('sha256').update(`blog-catalog-observations/v1/${post}`).digest('hex');
    const legacyFile = resolve('.next/cache/blog-catalog-observations', hash);
    const journal = `${legacyFile}.observations`;
    let files;
    try { files = readdirSync(journal); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (files) assert.equal(files.length, 1, 'Only the greatest committed observation remains');
    const stored = JSON.parse(readFileSync(files ? join(journal, files[0]) : legacyFile, 'utf8')).at;
    console.log(kind, { stored, retainedNewerVeto: stored > healthy.verifiedAt });
    if (retried) {
      const retry = JSON.parse(readFileSync(join(gate, 'retry'), 'utf8'));
      console.log(kind, { retry });
      assert.equal(retry.status, 200);
      assert.ok(retry.sentAt > healthy.verifiedAt);
    }
    if (laterPage || missingTail) {
      const page = JSON.parse(readFileSync(join(gate, 'later-page'), 'utf8'));
      console.log(kind, { page });
      assert.equal(page.id, missingTail ? null : post);
      assert.equal(page.hasMore, false);
      assert.ok(page.sentAt > healthy.verifiedAt);
    }
    await delay(11_000);
    await runAgainstServer('catalog429', async (request) => {
      const stale = await inspect(request);
      assert.equal(stale.cache, 'STALE');
      assert.equal(stale.robots, 'index,follow');
      const settled = await settle(request, (result) => result.robots === (newerVeto ? 'noindex,follow' : 'index,follow'));
      console.log(kind, { stale, settled });
    });
    assert.equal(stored > healthy.verifiedAt, newerVeto);
  } finally {
    writeFileSync(join(gate, 'release'), '');
    await oldRequest.catch(() => {});
    rmSync(gate, { recursive: true, force: true });
  }
}

async function verifyMalformedMembership() {
  const canonical = `/${post}`;
  const alias = () => `/malformed-${randomUUID().slice(0, 8)}-${post}`;
  const hash = createHash('sha256').update(`blog-catalog-observations/v1/${post}`).digest('hex');
  const veto = resolve('.next/cache/blog-catalog-observations', hash);
  const inspect = async (request, path, body = fixture.body) => {
    const response = await request(path);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.ok(html.includes(body));
    const robots = html.match(/name="robots" content="([^"]+)"/)?.[1];
    if (robots === 'noindex,follow') assert.doesNotMatch(html, /application\/ld\+json|text\/markdown/);
    return { cache: response.headers.get('x-nextjs-cache'), robots };
  };
  const refresh = async (request, expected) => {
    let observed = await inspect(request, canonical);
    assert.equal(observed.robots, 'index,follow');
    if (observed.cache === 'HIT') {
      await delay(11_000);
      observed = await inspect(request, canonical);
    }
    assert.deepEqual(observed, { cache: 'STALE', robots: 'index,follow' });
    console.log('Canonical before refreshing malformed catalog:', observed);
    for (let attempt = 0; attempt < 30; attempt++) {
      await delay(120);
      const settled = await inspect(request, canonical);
      if (settled.cache === 'HIT') {
        console.log('Canonical after refreshing malformed catalog:', settled);
        assert.equal(settled.robots, expected);
        return;
      }
    }
    assert.fail('Malformed catalog ISR did not settle');
  };
  await runAgainstServer('malformed', async (request) => {
    const coldAlias = await inspect(request, alias());
    assert.deepEqual(coldAlias, { cache: 'MISS', robots: 'noindex,follow' });
    console.log('Cold alias:', coldAlias);
    assert.equal((await request(`/markdown/${post}`)).status, 404);
    for (const path of ['/rss.xml', '/llms.txt']) {
      const response = await request(path);
      assert.equal(response.status, 200);
      const body = await response.text();
      assert.ok(body.includes(fallback) && !body.includes(post));
    }
    const paths = await sitemapPaths(request);
    assert.deepEqual(await readSlice(request, paths[1]), [`/${fallback}`]);
    await refresh(request, 'index,follow');
  });
  assert.ok(!existsSync(veto) && !existsSync(`${veto}.observations`));
  await runAgainstServer('catalog429', async (request) => {
    const restarted = await inspect(request, canonical);
    console.log('Restart after malformed refresh on 429:', restarted);
    assert.equal(restarted.robots, 'index,follow');
  });
  await runAgainstServer('malformed-unknown', async (request) => {
    const unknown = await inspect(request, `/${fallback}`, fixture.fallbackBody);
    console.log('Cold exact canonical with indeterminate catalog:', unknown);
    assert.deepEqual(unknown, { cache: 'MISS', robots: 'noindex,follow' });
  });
  await runAgainstServer('removed', async (request) => {
    assert.deepEqual(await inspect(request, alias()), { cache: 'MISS', robots: 'noindex,follow' });
  });
  assert.ok(existsSync(`${veto}.observations`));
  await runAgainstServer('malformed', (request) => refresh(request, 'noindex,follow'));
  await runAgainstServer('catalog429', async (request) => {
    const restarted = await inspect(request, canonical);
    console.log('Restart after authoritative removal on 429:', restarted);
    assert.equal(restarted.robots, 'noindex,follow');
  });
}

async function main() {
  const manifest = require(resolve('.next/prerender-manifest.json'));
  const prebuilt = new Set(Object.keys(manifest.routes));
  assert.equal(manifest.dynamicRoutes['/[pageId]'].fallback, null);
  assert.equal(manifest.dynamicRoutes['/embed/[pageId]'].fallback, null);
  if (process.argv.includes('--bootstrap')) {
    assert.ok(!prebuilt.has(`/${post}`) && !prebuilt.has(`/${fallback}`));
    await runAgainstServer('catalog429', async (request) => {
      const paths = [`/${fallback}`, `/throttle-review-${fallback.replaceAll('-', '')}?theme=dark`];
      for (const path of paths) {
        const article = await request(path);
        assert.equal(article.status, 200);
        assert.equal(article.headers.get('x-nextjs-cache'), 'MISS');
        const html = await article.text();
        assert.ok(html.includes(fixture.fallbackBody));
        assert.ok(html.includes(`https://blog.yuntae.in/${fallback}`));
        assert.match(html, /name="robots" content="noindex,follow"/);
        assert.doesNotMatch(html, /application\/ld\+json|text\/markdown/);
      }
      assert.equal((await request(`/markdown/${fallback}`)).status, 503);
    });
    await runAgainstServer('public429', async (request) => {
      const homepage = await request('/');
      const html = await homepage.text();
      assert.doesNotMatch(html, /게시물 목록을 불러오지 못했어요/);
      assert.match(html, /name="robots" content="noindex,follow"/);
      assert.ok(!html.includes(`href="/${post}"`));
      assert.doesNotMatch(html, /application\/rss\+xml/);
      assert.equal((await request('/sitemap.xml')).status, 200);
      for (const path of [(await sitemapPaths(request))[1], '/rss.xml', '/llms.txt']) {
        const response = await request(path);
        assert.equal(response.status, 503);
        assert.equal(response.headers.get('cache-control'), 'no-store');
      }
    });
    await runAgainstServer('', async (request) => assert.match(await waitForHomepage(request), /name="robots" content="index,follow"/));
    console.log('Throttled build, cold article fallbacks and homepage ISR recovery passed.');
    return;
  }
  if (process.argv.includes('--slices')) {
    await verifyIndexability();
    await verifyScale();
    return;
  }
  if (process.argv.includes('--removal')) {
    await verifyRemovalPrecedence();
    return;
  }
  if (process.argv.includes('--malformed')) {
    await verifyMalformedMembership();
    return;
  }
  const ordering = process.argv.find((arg) => arg.startsWith('--ordering='));
  if (ordering) {
    const kind = ordering.slice('--ordering='.length);
    assert.ok(['catalog', 'persist', 'body', 'catalog-retry', 'body-retry',
      'catalog-ineligible', 'catalog-ineligible-discovery', 'catalog-missing-tail'].includes(kind));
    await verifyObservationOrdering(kind);
    return;
  }
  assert.ok(prebuilt.has(`/${post}`) && prebuilt.has(`/embed/${post}`));
  for (const id of [fallback, forest, recap, privatePost, wrongParent, archived]) {
    assert.ok(!prebuilt.has(`/${id}`) && !prebuilt.has(`/embed/${id}`));
  }
  await runAgainstServer('', async (request) => {
    const homeHtml = await waitForHomepage(request);
    for (const id of [post, fallback]) assert.ok(homeHtml.includes(`href="/${id}"`));
    for (const id of [forest, recap, privatePost, wrongParent, archived]) assert.ok(!homeHtml.includes(id));

    const legacyPath = `/old-${post.replaceAll('-', '').toUpperCase()}?theme=dark#anchor`;
    for (const path of [`/${post}`, legacyPath]) {
      const article = await request(path);
      assert.equal(article.status, 200);
      const html = await article.text();
      assert.match(html, /<h1(?:\s|>)/);
      assert.equal(html.match(/<main(?:\s|>)/g)?.length, 1);
      assert.match(html, /<article>/);
      assert.ok(html.includes(fixture.body));
      assert.ok(html.includes(`href="/${fallback}?theme=dark#anchor"`));
      assert.ok(html.includes(`<link rel="canonical" href="https://blog.yuntae.in/${post}"`));
      assert.match(html, /property="og:type" content="article"/);
      assert.match(html, /property="article:modified_time" content="2025-02-08T09:10:11.000Z"/);
      const structuredData = html.match(/<script type="application\/ld\+json"[^>]*>([^<]*)<\/script>/)?.[1];
      assert.ok(structuredData);
      assert.equal(JSON.parse(structuredData).headline, fixture.title);
      assert.match(html, /차트 데이터 \(2\/2행\)/);
      assert.match(html, /class="notion-article-paragraph"/);
      const body = html.match(/<article>[\s\S]+?<\/article>/)?.[0];
      assert.ok(body);
      assert.doesNotMatch(body, /MISMATCHED-PARENT|NESTED-PRIVATE|style="[^"]*opacity:0(?:[;}"])/);
      const hydration = JSON.parse(html.match(/<script id="__NEXT_DATA__"[^>]*>([^<]*)<\/script>/)[1]);
      const recordMap = hydration.props.pageProps.recordMap;
      assert.deepEqual(recordMap.signed_urls, { [fixture.assetId]: fixture.signedAsset });
      assert.match(JSON.stringify(recordMap), /컬렉션 공개 값/);
      assert.match(body, /Visible board card/);
      assert.match(body, /Visible board value/);
      assert.doesNotMatch(JSON.stringify(recordMap), /MISMATCHED-PARENT|UNREACHABLE|NESTED-PRIVATE|RESTRICTED-|SECRET-URL|UNRELATED-SIGNED|HIDDEN-VIEW|HIDDEN-BOARD/);
    }
    const skippedPost = await request(`/${fallback}`);
    assert.equal(skippedPost.status, 200);
    assert.match(await skippedPost.text(), /application\/ld\+json/);

    for (const id of [forest, recap, wrongParent, archived]) {
      const standalone = await request(`/${id}`);
      assert.equal(standalone.status, 200);
      const html = await standalone.text();
      assert.match(html, /name="robots" content="noindex,follow"/);
      assert.doesNotMatch(html, /application\/ld\+json|text\/markdown/);
      assert.equal((await request(`/markdown/${id}`)).status, 404);
    }
    assert.equal((await request(`/${privatePost}`)).status, 404);
    assert.equal((await request(`/markdown/${privatePost}`)).status, 404);
    for (const prefix of ['/embed', '/api/forest', '/api/recap']) {
      const denied = await request(`${prefix}/${privatePost}`);
      assert.equal(denied.status, 404);
      assert.doesNotMatch(await denied.text(), /REVIEW-RESTRICTED-200-BODY/);
    }
    assert.equal((await request('/markdown/INVALID')).status, 404);
    const embed = await request(`/embed/${post}?theme=dark`);
    assert.equal(embed.status, 200);
    assert.match(await embed.text(), /name="robots" content="noindex,follow"/);
    for (const page of ['/forest', '/recap']) assert.equal((await request(page)).status, 200);

    const markdown = await request(`/markdown/${post}`);
    assert.equal(markdown.status, 200);
    assert.match(markdown.headers.get('content-type'), /^text\/markdown/);
    assert.equal(markdown.headers.get('link'), `<https://blog.yuntae.in/${post}>; rel="canonical"`);
    assert.doesNotMatch(await markdown.text(), /REACT-SOURCE|NESTED-PRIVATE|MISMATCHED-PARENT|SECRET-URL|SIGNED-ASSET|RESTRICTED-/);
    const index = await request('/sitemap.xml');
    assert.match(await index.text(), /<sitemapindex[\s\S]*\/sitemap-1.xml/);
    for (const path of [(await sitemapPaths(request))[1], '/rss.xml', '/llms.txt']) {
      const response = await request(path);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('cache-control'), /s-maxage=60/);
      const content = await response.text();
      assert.ok(content.includes(post) && content.includes(fallback));
      for (const id of [forest, recap, privatePost, wrongParent, archived]) assert.ok(!content.includes(id));
    }
    const manual = await request('/manual_sitemap.xml');
    assert.equal(manual.status, 308);
    assert.equal(manual.headers.get('location'), '/sitemap.xml');
    assert.equal(await (await request('/robots.txt')).text(),
      'User-agent: *\nAllow: /\nDisallow: /api/*\nAllow: /api/social-image\n\nSitemap: https://blog.yuntae.in/sitemap.xml\n');

    const socialImages = [];
    for (const query of ['', `?id=${post}`, `?id=${fallback}`, `?id=${privatePost}`]) {
      const response = await request(`/api/social-image${query}`);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/png');
      const image = Buffer.from(await response.arrayBuffer());
      assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
      assert.equal(image.readUInt32BE(16), 1200);
      assert.equal(image.readUInt32BE(20), 630);
      assert.equal(Number(response.headers.get('content-length')), image.length);
      if (query.includes(fallback) || query.includes(privatePost)) assert.equal(response.headers.get('cache-control'), 'no-store');
      socialImages.push(image);
    }
    assert.notDeepEqual(socialImages[0], socialImages[1]);
    assert.deepEqual(socialImages[0], socialImages[2]);
    assert.deepEqual(socialImages[0], socialImages[3]);
    const socialImageHead = await request('/api/social-image', { method: 'HEAD' });
    assert.equal(socialImageHead.status, 200);
    assert.equal(Number(socialImageHead.headers.get('content-length')), socialImages[0].length);
  });
  await runAgainstServer('catalog', async (request) => {
    for (const path of ['/sitemap.xml', '/rss.xml', '/llms.txt', `/markdown/${post}`]) {
      const response = await request(path);
      assert.equal(response.status, 503);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('retry-after'), '60');
      assert.doesNotMatch(await response.text(), /<urlset|<rss|<!DOCTYPE html>/i);
    }
  });
  await runAgainstServer('public', async (request) => {
    const response = await request((await sitemapPaths(request))[1]);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  });
  await runAgainstServer('divergent', async (request) => {
    assert.equal((await request(`/${divergent}`)).status, 404);
    assert.equal((await request(`/markdown/${divergent}`)).status, 404);
    for (const path of [(await sitemapPaths(request))[1], '/rss.xml', '/llms.txt']) {
      const response = await request(path);
      assert.equal(response.status, 200);
      const payload = await response.text();
      assert.ok(payload.includes(post));
      assert.ok(!payload.includes(divergent));
    }
  });
  console.log('Production smoke checks passed.');
}

async function waitForHomepage(request, ids = [post, fallback]) {
  for (let attempt = 0; attempt < 25; attempt++) {
    const homepage = await request('/');
    assert.equal(homepage.status, 200);
    const html = await homepage.text();
    if (ids.every((id) => html.includes(`href="/${id}"`))) return html;
    await delay(1_000);
  }
  assert.fail('Homepage ISR did not publish the reverified catalog');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
