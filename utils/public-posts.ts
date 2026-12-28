import { NotionAPI } from 'notion-client';
import { blockValue } from './backlink-graph';
import { notionId } from './blog-urls';
import { getDatabase } from './get-database';
import { getPublicPageRoot, isNotionNotFound } from './get-notion-page';
import { deniesRead, hasReadRole } from './public-notion-records';
import { catalogCache, catalogDenies, isKnownCatalogId, rememberCatalogDenial, rememberCatalogMembership } from './blog-catalog-observations';

export const POST_DATABASE_ID = '1a346171ed574b0a9c1c3f5a29b39919';
const DATABASE_UUID = notionId(POST_DATABASE_ID);
const REVALIDATE_MS = 10_000;

export type BlogPost = {
  id: string;
  title: string;
  category: string;
  tags: string[];
  published: string | null;
  modified: string | null;
};

export function notionDate(value: unknown): string | null {
  if (typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)) return null;
  const day = new Date(value.slice(0, 10));
  const time = new Date(value);
  if (!Number.isFinite(time.valueOf()) || day.toISOString().slice(0, 10) !== value.slice(0, 10)) return null;
  return value.length === 10 ? value : time.toISOString();
}

function catalogPageId(row: any) {
  const id = notionId(row?.id);
  return id && row.object === 'page' && row.parent?.type === 'database_id' &&
    notionId(row.parent.database_id) === DATABASE_UUID ? id : undefined;
}

function catalogTitle(row: any) {
  const parts = row.properties?.이름?.title;
  if (!Array.isArray(parts)) return;
  const text = parts.map((part) => part?.plain_text ?? part?.text?.content);
  if (text.some((part) => typeof part !== 'string')) return;
  return text.join('').trim();
}

export function blogRow(row: any): BlogPost | null {
  const id = catalogPageId(row);
  if (!id || row.archived || row.in_trash) return null;
  const props = row.properties;
  const title = catalogTitle(row);
  if (!title) return null;
  return {
    id,
    title,
    category: props.카테고리?.select?.name || '',
    tags: Array.isArray(props.태그?.multi_select) ? props.태그.multi_select.map((tag) => tag?.name).filter(Boolean) : [],
    published: notionDate(props.작성일?.date?.start),
    modified: notionDate(row.last_edited_time),
  };
}

export function isBlogRoot(recordMap: any, id: string, collectionId?: string) {
  const entry = recordMap?.block?.[id];
  const root = blockValue(entry);
  const parentId = notionId(root?.parent_id);
  if (!hasReadRole(entry) || notionId(root?.id) !== id || root.type !== 'page' || root.alive === false ||
    root.parent_table !== 'collection' || !parentId) return false;
  if (parentId === DATABASE_UUID || parentId === collectionId) return true;
  const collection = blockValue(recordMap.collection?.[parentId]);
  return notionId(collection?.id) === parentId && collection.alive !== false &&
    collection.parent_table === 'block' && notionId(collection.parent_id) === DATABASE_UUID;
}

type CatalogEntry = { row: any; post: BlogPost; startedAt: number };
export const BLOG_PAGE_SIZE = 12;
const RECENT_LIMIT = 25;
const PROBE_CONCURRENCY = 3;
const PROOF_MS = 300_000;
const positive = new Map<string, { post: BlogPost; parentId: string; expires: number; verifiedAt: number }>();
let latestCatalog: ReturnType<typeof catalogSnapshot>;
export type PublicPostCard = BlogPost & { cover: any; icon: any };
export const postCard = ({ row, post }: CatalogEntry): PublicPostCard =>
  ({ ...post, cover: row.cover ?? null, icon: row.icon ?? null });

export function getBlogRows(signal?: AbortSignal) {
  return getDatabase(POST_DATABASE_ID, {
    sorts: [{ property: 'cwqu', direction: 'descending' }],
  }, signal, { restartOnThrottle: true });
}

export function catalogEntries(rows: any[], rowStartedAt: Map<any, number>) {
  return catalogSnapshot(rows, rowStartedAt, 0).rows;
}

export function catalogSnapshot(rows: any[], rowStartedAt: Map<any, number>, catalogStartedAt: number) {
  const entries = new Map<string, CatalogEntry>();
  const represented = new Set<string>();
  const explicitIneligibleAt = new Map<string, number>();
  for (const row of rows) {
    const id = notionId(row?.id);
    if (!id) continue;
    represented.add(id);
    const post = blogRow(row);
    const startedAt = rowStartedAt.get(row);
    if (post) {
      if (!entries.has(id)) entries.set(id, { post, row, startedAt });
    } else if (catalogPageId(row) && (row.archived === true || row.in_trash === true || catalogTitle(row) === '') &&
      Number.isFinite(startedAt)) {
      explicitIneligibleAt.set(id, Math.max(explicitIneligibleAt.get(id) ?? 0, startedAt));
    }
  }
  const eligible = [...entries.values()].sort((left, right) =>
    (right.post.published ?? '').localeCompare(left.post.published ?? '') || left.post.id.localeCompare(right.post.id));
  return {
    rows: eligible,
    byId: entries,
    denialAt(id: string) {
      // Pagination can repeat a row across revisions. A valid eligible entry
      // wins within this traversal, preserving existing deduplication.
      if (entries.has(id)) return;
      return explicitIneligibleAt.get(id) ?? (represented.has(id) ? undefined : catalogStartedAt);
    },
  };
}

function cacheCatalog<T>(load: () => Promise<T>) {
  let cached: { catalog: T; expires: number } | undefined;
  let pending: Promise<T> | undefined;
  return () => {
    if (cached && Date.now() < cached.expires) return Promise.resolve(cached.catalog);
    pending ??= load().then((catalog) => {
      cached = { catalog, expires: Date.now() + REVALIDATE_MS };
      return catalog;
    }).finally(() => { pending = undefined; });
    return pending;
  };
}

const getCatalog = cacheCatalog(async () => {
  const cache = catalogCache();
  const catalog = await getBlogRows(AbortSignal.timeout(10_000));
  const snapshot = catalogSnapshot(catalog.results, catalog.rowStartedAt, catalog.startedAt);
  latestCatalog = snapshot;
  const observedAt = Date.now();
  for (const [id, proof] of positive) {
    const deniedAt = snapshot.denialAt(id);
    if ((deniedAt !== undefined && proof.verifiedAt <= deniedAt) || proof.expires <= observedAt) positive.delete(id);
  }
  await rememberCatalogMembership(cache, new Set(snapshot.byId.keys()), catalog.startedAt, snapshot.denialAt);
  return { ...snapshot, observedAt };
});

export async function resolveBlogCollectionId(signal: AbortSignal) {
  const notion = new NotionAPI();
  const result = await notion.getBlocks([DATABASE_UUID], { signal, retry: 0 });
  if (!result?.recordMap?.block) throw new Error('Incomplete public Notion database response');
  const entry = result.recordMap.block[DATABASE_UUID];
  const database = blockValue(entry);
  const id = notionId(database?.format?.collection_pointer?.id ?? database?.collection_id);
  if (!hasReadRole(entry) || database?.id !== DATABASE_UUID || database.alive === false ||
    !['collection_view_page', 'collection_view'].includes(database.type) || !id) {
    throw new Error('Unverified public Notion database collection');
  }
  return id;
}

let latestCollection: string | undefined;
export const getBlogCollectionId = cacheCatalog(async () => {
  const id = await resolveBlogCollectionId(AbortSignal.timeout(10_000));
  if (latestCollection && latestCollection !== id) positive.clear();
  latestCollection = id;
  return id;
});

async function checkBlogPost(id: string, recordMap: any, cache = catalogCache(), bodyStartedAt = Date.now()) {
  const { byId, observedAt, denialAt } = await getCatalog();
  const entry = byId.get(id);
  if (!entry) {
    const deniedAt = denialAt(id);
    if (deniedAt === undefined) return { post: null, verifiedAt: 0, indeterminate: true };
    if (recordMap) await revokeBlogPost(id, cache, deniedAt);
    return null;
  }
  const { post, startedAt } = entry;
  if (!recordMap) return await catalogDenies(cache, id, startedAt) ? null : { post, verifiedAt: startedAt };
  const verifiedAt = Math.min(bodyStartedAt, startedAt);
  if (!isBlogRoot(recordMap, id) && !isBlogRoot(recordMap, id, await getBlogCollectionId())) {
    await revokeBlogPost(id, cache, bodyStartedAt);
    return null;
  }
  if (await catalogDenies(cache, id, verifiedAt)) return null;
  if (latestCatalog.byId !== byId) return checkBlogPost(id, recordMap, cache, bodyStartedAt);
  const parentId = notionId(blockValue(recordMap.block[id]).parent_id);
  const proof = { post, parentId, expires: observedAt + PROOF_MS, verifiedAt };
  if (parentId) positive.set(id, proof);
  return proof;
}

export async function findBlogPost(id: string, recordMap?: any, bodyStartedAt?: number) {
  return (await checkBlogPost(id, recordMap, undefined, bodyStartedAt))?.post ?? null;
}

export async function revokeBlogPost(id: string, cache = catalogCache(), at = Date.now()) {
  const proof = positive.get(id);
  if (proof && proof.verifiedAt <= at) positive.delete(id);
  const known = latestCatalog?.byId.has(id) || await isKnownCatalogId(cache, id).catch((error) => {
    console.error('Cannot check prior blog membership:', error);
    return false;
  });
  if (known) await rememberCatalogDenial(cache, id, at);
}

export function isTransientBlogMetadataError(error: any) {
  const status = error?.status ?? error?.statusCode ?? error?.response?.status;
  return status === 429 || (status >= 500 && status < 600) ||
    error?.name === 'TimeoutError' || error?.name === 'AbortError' || error instanceof TypeError;
}

export function matchesPriorBlogRoot(id: string, recordMap: any, priorMap: any, verifiedAt: number) {
  const parentId = notionId(blockValue(priorMap?.block?.[id])?.parent_id);
  const deniedAt = latestCatalog?.denialAt(id);
  return !!parentId && (deniedAt === undefined || deniedAt < verifiedAt) &&
    notionId(blockValue(recordMap.block[id])?.parent_id) === parentId &&
    isBlogRoot(recordMap, id, latestCollection ?? parentId);
}

export async function findIndexableBlogPost(id: string, recordMap: any, cache = catalogCache(), bodyStartedAt = Date.now()) {
  try {
    return await checkBlogPost(id, recordMap, cache, bodyStartedAt);
  } catch (error) {
    const transient = isTransientBlogMetadataError(error);
    const proof = positive.get(id);
    const sameBodyParent = proof && isBlogRoot(recordMap, id, proof.parentId) &&
      notionId(blockValue(recordMap.block[id]).parent_id) === proof.parentId;
    if (transient && sameBodyParent && proof.expires > Date.now()) {
      if (await catalogDenies(cache, id, proof.verifiedAt)) return null;
      return proof;
    }
    if (!sameBodyParent || !transient) positive.delete(id);
    throw error;
  }
}

async function verifySlice(rows: CatalogEntry[]) {
  if (!rows.length) return [];
  const collectionId = await getBlogCollectionId();
  const signal = AbortSignal.timeout(12_000);
  const cache = catalogCache();
  const posts: CatalogEntry[] = [];
  for (let start = 0; start < rows.length; start += PROBE_CONCURRENCY) {
    const results = await Promise.allSettled(rows.slice(start, start + PROBE_CONCURRENCY).map(async (entry) => {
      const id = entry.post.id;
      const bodyStartedAt = Date.now();
      try {
        const recordMap = await getPublicPageRoot(id, signal);
        if (!hasReadRole(recordMap.block[id])) throw new Error('Unverified public Notion page role');
        if (isBlogRoot(recordMap, id, collectionId)) return entry;
      } catch (error) {
        if (!isNotionNotFound(error)) throw error;
      }
      await revokeBlogPost(id, cache, bodyStartedAt);
      return null;
    }));
    for (const result of results) {
      if (result.status === 'rejected') throw result.reason;
      if (result.value) posts.push(result.value);
    }
  }
  return posts;
}

export async function getPublicPosts() {
  return verifySlice((await getCatalog()).rows.slice(0, RECENT_LIMIT));
}

export async function getSitemapCandidates() {
  return [...(await getCatalog()).byId.keys()].sort();
}

export async function getSitemapPosts(ids: string[]) {
  const { byId } = await getCatalog();
  return verifySlice(ids.flatMap((id) => byId.get(id) ?? []));
}

// The home lists every catalog row. Probing each page with loadPageChunk sent
// one anonymous request per post on every ISR refresh, tripping Notion's 429
// and the shared cooldown. syncRecordValues returns the same anonymous root
// records (role, parent, alive) for many pages in a single request.
const HOME_BATCH_SIZE = 100;

async function verifyHomeRows(rows: CatalogEntry[]) {
  if (!rows.length) return [];
  const collectionId = await getBlogCollectionId();
  const signal = AbortSignal.timeout(12_000);
  const cache = catalogCache();
  const notion = new NotionAPI();
  const posts: CatalogEntry[] = [];
  for (let start = 0; start < rows.length; start += HOME_BATCH_SIZE) {
    const slice = rows.slice(start, start + HOME_BATCH_SIZE);
    const bodyStartedAt = Date.now();
    // retry: 0 — notion-client otherwise waits out a 60s cooldown on 429.
    const result = await notion.getBlocks(slice.map(({ post }) => post.id), { signal, retry: 0 });
    const block = result?.recordMap?.block;
    if (!block) throw new Error('Incomplete public Notion block response');
    for (const entry of slice) {
      const id = entry.post.id;
      const record = block[id];
      const root = blockValue(record);
      if (deniesRead(record) || root?.alive === false) {
        await revokeBlogPost(id, cache, bodyStartedAt);
        continue;
      }
      if (!hasReadRole(record)) throw new Error('Unverified public Notion page role');
      if (root?.id !== id || root.type !== 'page') throw new Error(`Incomplete Notion page response: ${id}`);
      if (isBlogRoot({ block }, id, collectionId)) posts.push(entry);
      else await revokeBlogPost(id, cache, bodyStartedAt);
    }
  }
  return posts;
}

export async function getHomePosts() {
  return verifyHomeRows((await getCatalog()).rows);
}
