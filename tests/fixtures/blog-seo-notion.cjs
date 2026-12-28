// Local-only preload for Next build/start. No Notion or OpenAI request leaves this process.
const realFetch = globalThis.fetch;
const { readFileSync } = require('node:fs');
const scaleIds = Array.from({ length: 151 }, (_, i) => `faceface-1111-4111-8111-${String(i).padStart(12, '0')}`);
const addedScaleId = 'aaaa0000-1111-4111-8111-000000000000';
const post = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const fallback = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const forest = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const privatePost = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const wrongParent = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const archived = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const recap = '77777777-7777-4777-8777-777777777777';
const divergent = '66666666-6666-4666-8666-666666666666';
const database = '1a346171-ed57-4b0a-9c1c-3f5a29b39919';
const collection = '99999999-9999-4999-8999-999999999999';
const forestDatabase = 'ff85c8c8-bc33-45ba-bf2f-7970d86506d4';
const title = '검색 & SEO </script><script>example</script>';
const written = '2025-02-04';
const modified = '2025-02-08T09:10:11.000Z';
const body = '서버에서 보이는 본문과 두 번째 글 링크';
const fallbackBody = '콜드 패스에서 그대로 보이는 공개 본문';
const sampleId = (index) => `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`;
const signedAsset = 'https://cdn.example.test/AUTHORIZED-SIGNED-ASSET?signature=fixture';
const privateAsset = 'https://cdn.example.test/UNRELATED-SIGNED-ASSET?signature=fixture';
const deniedAssetSource = 'attachment:abc:RESTRICTED-IMAGE.png';
const assetId = sampleId(13);
const tableBlock = sampleId(17);
const tableCollection = sampleId(18);
const tableView = sampleId(19);
const tableRow = sampleId(20);
const boardView = sampleId(22);
const boardRow = sampleId(23);
const hiddenBoardRow = sampleId(24);
const compact = (id) => id.replace(/-/g, '').toLowerCase();
const parent = (id) => ({ type: 'database_id', database_id: id });
const titleProp = (text) => ({ type: 'title', title: [{ plain_text: text }] });
const row = (id, name, props = {}) => ({
  object: 'page', id, parent: parent(database), archived: false, in_trash: false,
  last_edited_time: modified, created_time: modified, cover: null, icon: null,
  properties: {
    이름: titleProp(name),
    카테고리: { type: 'select', select: { name: '스터디 & 기술' } },
    태그: { type: 'multi_select', multi_select: [{ id: 'seo', name: 'SEO & XML' }] },
    작성일: { type: 'date', date: { start: written } },
  },
  ...props,
});
const first = row(post, title);
const second = row(fallback, '나중에 렌더되는 공개 글', {
  last_edited_time: 'not-a-date',
  properties: { ...first.properties, 이름: titleProp('나중에 렌더되는 공개 글'), 작성일: { type: 'date', date: null } },
});
const forestRow = row(forest, 'Forest 공개 문서', {
  parent: parent(forestDatabase),
  properties: { 이름: titleProp('Forest 공개 문서'), forest_분류: { select: { name: '문서' } } },
});
const recapRow = row(recap, '월말결산 이전 달', {
  parent: parent(forestDatabase),
  properties: { 이름: titleProp('월말결산 이전 달'), forest_날짜: { date: { start: written } }, forest_분류: { select: { name: '일지' } } },
});

const entry = (value, role = 'reader') => ({ role, value });
const root = (id, title, parent_id = collection) =>
  ({ id, type: 'page', alive: true, parent_table: 'collection', parent_id, properties: { title: [[title]] }, format: {} });
const text = (id, type, title, extra = {}) => ({
  id: sampleId(id), parent_table: 'block', parent_id: post, alive: true,
  type, properties: { title: Array.isArray(title) ? title : [[title]] }, ...extra,
});
const nodes = [
  text(1, 'header', '검색 수집'),
  text(2, 'text', [[body], [': '], ['두 번째 글', [['a', `/${compact(fallback)}?theme=dark#anchor`]]],
    [' 스크립트'], ['위험한 링크', [['a', 'javascript:alert(1)']]],
    [' 원본 스토리지', [['a', 'https://example.s3.amazonaws.com/SECRET-URL?X-Amz-Signature=secret']]]]),
  text(3, 'code', '', { properties: { language: [['JSON']], title: [[JSON.stringify({
    $viz: 1, kind: 'chart', spec: { type: 'line', encoding: { x: 'n', y: 'linear' },
      card: { title: '정적 차트 표' }, data: [{ n: 1, linear: 2, hidden: 'CHART-PRIVATE-FIELD' }, { n: 2, linear: 4 }] },
  })]] } }),
  text(4, 'code', '', { properties: { language: [['TypeScript']], title: [[
    '// @blog-interactive/react v1\nexport default function Fixture() { return <div>REACT-SOURCE-MARKER</div>; }',
  ]] } }),
  text(5, 'code', '', { properties: { language: [['TypeScript']], title: [['const example = "~~~";']] } }),
  text(6, 'toggle', '접을 수 있는 설명', { content: [sampleId(7)] }),
  text(7, 'text', '토글 안의 공개 설명', { parent_id: sampleId(6) }),
  text(8, 'page', 'Linked private page', { content: [sampleId(9)] }),
  text(9, 'text', 'NESTED-PRIVATE-ARTICLE', { parent_id: sampleId(8) }),
  text(10, 'text', 'MISMATCHED-PARENT-TEXT', { parent_id: forest }),
  text(11, 'text', 'UNREACHABLE-RECORD'),
  text(12, 'code', '', { properties: { language: [['JSON']], title: [[JSON.stringify({
    $viz: 1, kind: 'stack', title: '스택 초기 상태', initial: [10, 20, 30],
  })]] } }),
  text(13, 'image', '', { file_ids: [assetId], properties: {
    source: [['attachment:abc:fixture.png']], caption: [['공개 이미지']], alt_text: [['공개 이미지 대체 텍스트']],
  } }),
  text(14, 'text', 'RESTRICTED-CHILD-MARKER'),
  text(15, 'image', '', { file_ids: [sampleId(15)], properties: {
    source: [[deniedAssetSource]], caption: [['RESTRICTED-ASSET-CAPTION']],
  } }),
  text(16, 'image', '', { file_ids: [sampleId(16)], properties: {
    source: [['attachment:abc:UNREACHABLE-IMAGE.png']],
  } }),
  text(17, 'collection_view', '', { collection_id: tableCollection, view_ids: [tableView] }),
  text(21, 'collection_view', '', { collection_id: tableCollection, view_ids: [boardView] }),
];

const roots = {
  [post]: entry({ ...root(post, title), content: [1, 2, 3, 4, 5, 6, 8, 10, 12, 13, 14, 15, 17, 21].map(sampleId) }),
  [fallback]: entry(root(fallback, second.properties.이름.title[0].plain_text)),
  [forest]: entry(root(forest, 'Forest 공개 문서', forestDatabase)),
  [recap]: entry(root(recap, '월말결산 이전 달', forestDatabase)),
  [wrongParent]: entry(root(wrongParent, '다른 부모의 글', forestDatabase)),
  [archived]: entry(root(archived, '아카이브 글')),
  [privatePost]: entry(root(privatePost, '토큰이 있어야 읽히는 글'), 'none'),
  [database]: entry({ ...root(database, 'Blog'), type: 'collection_view_page',
    format: { collection_pointer: { id: collection, table: 'collection' } } }),
  [divergent]: entry(root(divergent, '본문을 읽을 수 없는 익명 응답')),
};

const content = { [fallback]: fallbackBody, [forest]: 'Forest 공개 패널 본문', [recap]: '월말결산 본문 확인' };
for (const [id, text] of Object.entries(content)) {
  const childId = id.replace(/.$/, '1');
  roots[id].value.content = [childId];
  content[id] = { [childId]: entry({ id: childId, alive: true, type: 'text', parent_table: 'block',
    parent_id: id, properties: { title: [[text]] } }) };
}

function bodyEntry(node) {
  if (node.id === sampleId(14) || node.id === sampleId(15)) {
    return { role: 'restricted', value: entry(node, 'reader') };
  }
  return entry(node);
}

function recordMap(block) {
  return { block, notion_user: {}, collection_view: {}, collection: {}, signed_urls: {} };
}

const tableRecord = {
  collection: { [tableCollection]: entry({ id: tableCollection, name: [['공개 컬렉션']], schema: {
    title: { name: '이름', type: 'title' }, exposed: { name: '공개 열', type: 'text' },
    group: { name: '그룹', type: 'select', options: [{ id: 'visible-group', value: '공개 그룹', color: 'blue' }] },
    board: { name: 'Board card field', type: 'text' },
    hidden: { name: 'HIDDEN-VIEW-SCHEMA', type: 'text' },
  } }) },
  collection_view: { [boardView]: entry({ id: boardView, type: 'board', format: {
    board_properties: [{ property: 'board', visible: true }],
    board_columns: [
      { property: 'group', value: { type: 'select', value: 'Hidden' }, hidden: true },
      { property: 'group', value: { type: 'select', value: '공개 그룹' } },
    ],
  } }), [tableView]: entry({ id: tableView, type: 'table', format: {
    table_properties: [{ property: 'exposed', visible: true, width: 270 }, { property: 'hidden', visible: false }],
    collection_group_by: { property: 'group', groupBy: 'option' },
    collection_groups: [{ property: 'group', value: { type: 'select', value: '공개 그룹' } }],
  } }) },
};

if (process.env.BLOG_SEO_FIXTURE === '1') {
  globalThis.fetch = async (input, options) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (['127.0.0.1', 'localhost'].includes(url.hostname)) return realFetch(input, options);
    const request = options?.body ? JSON.parse(options.body) : {};
    const stateFile = process.env.BLOG_SEO_FIXTURE_STATE;
    const mode = stateFile ? readFileSync(stateFile, 'utf8').trim() : process.env.BLOG_SEO_FIXTURE_FAIL;
    if (url.hostname === 'api.notion.com') {
      if (url.pathname.includes('/databases/') && url.pathname.endsWith('/query')) {
        const id = compact(url.pathname.split('/')[3]);
        if (id === compact(database)) {
          if (mode === 'catalog') return Response.json({ code: 'unavailable' }, { status: 503 });
          if (mode === 'catalog429' || mode === 'catalog429-denied') return Response.json({ code: 'rate_limited' }, { status: 429, headers: { 'Retry-After': '120' } });
          if (mode === 'removed') return Response.json({ results: [second], has_more: false });
          if (mode === 'removed-fallback') return Response.json({ results: [first], has_more: false });
          if (mode?.startsWith('scale') || mode === 'poison') {
            const ids = mode === 'scale-removed' ? scaleIds.slice(1) :
              mode === 'scale-added' ? [addedScaleId, ...scaleIds] :
              mode === 'scale-144' ? scaleIds.slice(0, 144) : scaleIds;
            const offset = request.start_cursor ? 100 : 0;
            return Response.json({ results: ids.slice(offset, offset + 100).map((id, i) => row(id, `Archive post ${offset + i + 1}`)),
              has_more: !offset, next_cursor: offset ? null : 'scale-second-page' });
          }
          if (process.env.BLOG_SEO_FIXTURE_BASELINE === '1') return Response.json({ results: [first, second], has_more: false });
          const malformed = (entry) => ({
            ...entry, properties: { ...entry.properties, 이름: { ...entry.properties.이름, title: 'invalid' } },
          });
          const firstRow = mode === 'malformed' ? malformed(first) : first;
          const secondRow = mode === 'malformed-unknown' ? malformed(second) : second;
          if (!request.start_cursor) return Response.json({ results: [firstRow, forestRow, row(privatePost, '토큰이 있어야 읽히는 글')],
            has_more: true, next_cursor: 'fixture-page-2' });
          const anomaly = mode === 'divergent' ? [row(divergent, '본문을 읽을 수 없는 익명 응답')] : [];
          return Response.json({ results: [secondRow, { ...firstRow, id: compact(post).toUpperCase() }, row(wrongParent, '다른 부모의 글'),
            row(archived, '아카이브 글', { archived: true }), { ...first, id: 'bad-id' }, ...anomaly], has_more: false, next_cursor: null });
        }
        const data = request.filter?.select?.equals === '일지' ? recapRow : forestRow;
        return Response.json({ results: [data], has_more: false, next_cursor: null });
      }
      if (url.pathname === `/v1/pages/${post}`) return Response.json(first);
      if (url.pathname === `/v1/pages/${fallback}`) return Response.json({ code: 'unavailable' }, { status: 503 });
      if (url.pathname === `/v1/pages/${privatePost}`) return Response.json(row(privatePost, '비공개 제목'));
      if (url.pathname === '/v1/comments' && options.method === 'GET') return Response.json({ results: [] });
      throw new Error(`Unexpected fixture integration request: ${options?.method} ${url.pathname}`);
    }
    if (url.hostname === 'app.notion.com') {
      if (url.pathname.endsWith('/syncRecordValuesMain')) {
        if (options?.headers?.cookie || options?.headers?.authorization) throw new Error('Public Notion probe sent credentials');
        if (mode === 'public429') return Response.json({ code: 'rate_limited' }, { status: 429, headers: { 'Retry-After': '120' } });
        if (mode === 'public') return Response.json({ code: 'unavailable' }, { status: 503 });
        const scaleRoot = (id) => (mode?.startsWith('scale') || mode === 'poison') &&
          [addedScaleId, ...scaleIds].includes(id) ? entry(root(id, 'Archive post')) : undefined;
        return Response.json({ recordMap: recordMap(Object.fromEntries(request.requests.flatMap(({ id }) => {
          const record = roots[id] ?? scaleRoot(id);
          return record ? [[id, record]] : [];
        }))) });
      }
      if (url.pathname.endsWith('/loadPageChunk')) {
        if (mode?.startsWith('scale') || mode === 'poison') {
          const id = [addedScaleId, ...scaleIds].find((id) => compact(id) === compact(request.pageId));
          if (id) {
            if (mode === 'scale-empty' && scaleIds.slice(12, 24).includes(id)) {
              return Response.json({ code: 'object_not_found' }, { status: 404 });
            }
            const block = mode === 'poison' && id === scaleIds[0] ? {} : { [id]: entry(root(id, 'Archive post')) };
            return Response.json({ recordMap: recordMap(block) });
          }
        }
        const key = Object.keys(roots).find((id) => compact(id) === compact(request.pageId));
        if (!key || key === divergent) {
          return Response.json({ code: 'object_not_found' }, { status: 404 });
        }
        if (key === privatePost || (key === post && ['denied', 'catalog429-denied'].includes(mode))) {
          const childId = '58585858-5858-4585-8585-585858585858';
          const restrictedRoot = { role: 'none', value: entry({ ...roots[key].value, content: [childId] }) };
          const child = entry({ id: childId, alive: true, type: 'text', parent_table: 'block', parent_id: key,
            properties: { title: [['REVIEW-RESTRICTED-200-BODY']] } }, 'restricted');
          return Response.json({ recordMap: recordMap({ [key]: restrictedRoot, [childId]: child }) });
        }
        if (process.env.BLOG_SEO_FIXTURE_BUILD === '1' && key === fallback) {
          return Response.json({ code: 'rate_limited' }, { status: 429, headers: { 'Retry-After': '120' } });
        }
        const block = key === post ? Object.fromEntries(nodes.map((node) => [node.id, bodyEntry(node)])) : (content[key] ?? {});
        // The rendered article must be selected by ID even if related records come first.
        const ordered = process.env.BLOG_SEO_FIXTURE_BASELINE === '1'
          ? { [key]: roots[key], ...block }
          : { ...block, [key]: roots[key] };
        return Response.json({ recordMap: { ...recordMap(ordered), ...(key === post ? tableRecord : {}) } });
      }
      if (url.pathname.endsWith('/queryCollection') && request.collection?.id === tableCollection) {
        const shared = entry({ ...root(tableRow, '공개 컬렉션 행', tableCollection), properties: {
          title: [['공개 컬렉션 행']], exposed: [['컬렉션 공개 값']], hidden: [['HIDDEN-VIEW-FIXTURE-VALUE']],
          group: [['공개 그룹']], board: [['HIDDEN-BOARD-SHARED-FIELD']],
        } });
        if (request.collectionView?.id === boardView) {
          const hiddenRows = [hiddenBoardRow, tableRow];
          return Response.json({
            recordMap: { ...recordMap({
              [tableRow]: shared,
              [boardRow]: entry({ ...root(boardRow, 'Visible board card', tableCollection),
                properties: { title: [['Visible board card']], board: [['Visible board value']] } }),
              [hiddenBoardRow]: entry({ ...root(hiddenBoardRow, 'HIDDEN-BOARD-TITLE', tableCollection),
                properties: { title: [['HIDDEN-BOARD-TITLE']], board: [['HIDDEN-BOARD-VALUE']] } }),
            }), ...tableRecord },
            result: { reducerResults: {
              collection_group_results: { blockIds: [...hiddenRows, boardRow] },
              board_columns: { results: [
                { value: { type: 'select', value: 'Hidden' }, blockIds: hiddenRows },
                { value: { type: 'select', value: '공개 그룹' }, blockIds: [boardRow] },
              ] },
              'results:select:Hidden': { blockIds: hiddenRows },
              'results:select:공개 그룹': { blockIds: [boardRow] },
            } },
          });
        }
        return Response.json({
          recordMap: { ...recordMap({ [tableRow]: shared }), ...tableRecord },
          result: { reducerResults: { 'results:select:공개 그룹': { blockIds: [tableRow] } } },
        });
      }
      if (url.pathname.endsWith('/getSignedFileUrls')) {
        return Response.json({ signedUrls: request.urls.map(({ permissionRecord }) =>
          permissionRecord.id === assetId ? signedAsset : privateAsset) });
      }
      if (url.pathname.endsWith('/getBacklinksForBlockInitial')) return Response.json({ backlinks: [], recordMap: recordMap({}) });
    }
    throw new Error(`Unmapped fixture fetch: ${options?.method || 'GET'} ${url.origin}${url.pathname}`);
  };

  // The official Notion SDK uses node-fetch rather than the global fetch.
  const sdkFetch = require(require.resolve('node-fetch', { paths: [require.resolve('@notionhq/client')] }));
  sdkFetch.default = globalThis.fetch;
}

module.exports = { post, fallback, forest, privatePost, wrongParent, archived, recap, divergent, database, collection, title, body, fallbackBody, content,
  postRecordMap: recordMap({ [post]: roots[post], ...Object.fromEntries(nodes.map((node) => [node.id, bodyEntry(node)])) }),
  first, roots, second, forestRow, assetId, signedAsset, privateAsset, sampleId, scaleIds, addedScaleId, tableBlock };
