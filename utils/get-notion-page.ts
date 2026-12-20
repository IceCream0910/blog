import { retryAfterMs } from './notion-prerender-queue';
import { NotionAPI } from 'notion-client';
import { blockValue } from './backlink-graph';
import { assertPublicPage, deniesRead, projectPublicRecordMap } from './public-notion-records';

export function normalizeNotionRecordMap(recordMap: any, pageId: string) {
  assertPublicPage(recordMap, pageId);
  for (const [id, entry] of Object.entries(recordMap.block) as [string, any][]) {
    const role = deniesRead(entry) ? 'none' : entry?.value?.role ?? entry?.role;
    recordMap.block[id] = { ...(role ? { role } : {}), value: blockValue(entry) };
  }
  return recordMap;
}
type BuildRequest = { signal: AbortSignal; beforeRequest: (signal: AbortSignal) => Promise<void> };
type PageRequest = { forMarkdown?: true; signal?: AbortSignal; onRootAttempt?: (startedAt: number) => void };

// Runtime requests share a cooldown within this worker. Builds have their own queue.
let blockedUntil = 0;
async function loadChunk<T>(request: () => Promise<T>): Promise<T> {
  if (Date.now() < blockedUntil) {
    throw Object.assign(new Error('Notion loadPageChunk cooldown'), { status: 429 });
  }
  try {
    return await request();
  } catch (error) {
    const status = error?.response?.status ?? error?.statusCode ?? error?.status;
    if (status === 429 || status === 529) {
      const now = Date.now();
      const delay = retryAfterMs(error.response?.headers?.get('retry-after'), now);
      blockedUntil = Math.max(blockedUntil, now + (delay || 10_000));
    }
    throw error;
  }
}

// Check the anonymous page endpoint even when the database lists the row.
// A readable database block alone does not prove the page is public.
export async function getPublicPageRoot(id: string, signal: AbortSignal) {
  const { recordMap } = await loadChunk(() => new NotionAPI().getPageRaw(id, {
    chunkLimit: 1, ofetchOptions: { signal, retry: 0 },
  }));
  assertPublicPage(recordMap, id);
  return recordMap;
}

// Notion's client starts walking nested chunks at the first record in the map.
// Check the requested root before it signs assets or asks for more blocks.
class PublicNotionAPI extends NotionAPI {
  constructor(private readonly pageId: string, private readonly build: boolean, private readonly onRootAttempt?: PageRequest['onRootAttempt']) {
    super();
  }

  async getPageRaw(pageId: string, options?: Parameters<NotionAPI['getPageRaw']>[1]) {
    if (this.onRootAttempt) {
      const existing = options?.ofetchOptions?.onRequest;
      options = { ...options, ofetchOptions: { ...options?.ofetchOptions, onRequest: [
        ...(Array.isArray(existing) ? existing : existing ? [existing] : []),
        () => this.onRootAttempt(Date.now()),
      ] } };
    }
    const request = () => super.getPageRaw(pageId, options);
    const response = await (this.build ? request() : loadChunk(request));
    assertPublicPage(response?.recordMap, pageId);
    const block = response.recordMap.block;
    response.recordMap.block = { [pageId]: block[pageId], ...block };
    return response;
  }

  async getBlocks(ids: string[], options?: Parameters<NotionAPI['getBlocks']>[1]) {
    const response = await super.getBlocks(ids, options);
    if (!response?.recordMap?.block || ids.some((id) => !Object.hasOwn(response.recordMap.block, id))) {
      throw new Error('Incomplete Notion content response');
    }
    return response;
  }

  async addSignedUrls({ recordMap, ofetchOptions }: Parameters<NotionAPI['addSignedUrls']>[0]) {
    const visible = projectPublicRecordMap(recordMap, this.pageId);
    await super.addSignedUrls({ recordMap: visible, contentBlockIds: Object.keys(visible.block), ofetchOptions });
    recordMap.signed_urls = visible.signed_urls;
  }
}

export async function getNotionPage(pageId: string, options?: BuildRequest | PageRequest) {
  const notion = new PublicNotionAPI(pageId, !!options && 'beforeRequest' in options, options && 'onRootAttempt' in options ? options.onRootAttempt : undefined);
  let rateLimit: { status: number; response: Response } | undefined;
  const build = options && 'beforeRequest' in options ? options : undefined;
  const request = build ? {
    concurrency: 1,
    throwOnCollectionErrors: true,
    ofetchOptions: {
      retry: 0,
      signal: build.signal,
      onRequest: () => build.beforeRequest(build.signal),
      // The client catches signed-URL errors internally, so preserve its rate limits.
      onResponseError: ({ response }) => {
        if (response.status === 429 || response.status === 529) rateLimit = { status: response.status, response };
      },
    },
  } : options && 'forMarkdown' in options && options.forMarkdown ? {
    fetchCollections: false,
    signFileUrls: false,
    ofetchOptions: { retry: 0, signal: options.signal ?? AbortSignal.timeout(10_000) },
  } : { ofetchOptions: { retry: 0, signal: AbortSignal.timeout(15_000) } };
  const recordMap = await notion.getPage(pageId, request);
  if (rateLimit) throw Object.assign(new Error('Notion rate limit'), rateLimit);
  return projectPublicRecordMap(normalizeNotionRecordMap(recordMap, pageId), pageId);
}
export function isNotionNotFound(error: any) {
  return (error?.statusCode || error?.status || error?.response?.status) === 404 || error?.code === 'object_not_found';
}
