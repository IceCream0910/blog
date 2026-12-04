import { fetchNotionAttempt, fetchNotionJson, retryNotionRequest } from './notion-fetch';

export async function getDatabase(databaseId, body = {}, signal?: AbortSignal, { restartOnThrottle = false } = {}) {
    if (!databaseId) {
        throw new Error('Database ID is required');
    }

    const fetchPage = restartOnThrottle ? fetchNotionAttempt : fetchNotionJson;
    const url = `https://api.notion.com/v1/databases/${databaseId}/query`;
    const traverse = async () => {
        const results = [];
        const rowStartedAt = new Map<any, number>();
        let cursor = null;
        let hasMore = true;
        const cursors = new Set<string>();
        let startedAt: number;
        while (hasMore) {
            const requestBody = {
                ...body,
                page_size: 100,
                ...(cursor && { start_cursor: cursor }),
            };

            const options = {
                method: 'POST',
                signal,
                headers: {
                    'Notion-Version': '2022-06-28',
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${process.env.NOTION_API_KEY}`,
                },
                body: JSON.stringify(requestBody),
            };

            signal?.throwIfAborted();
            const attemptStartedAt = Date.now();
            startedAt ??= attemptStartedAt;
            const data = await fetchPage(url, options);
            if (!Array.isArray(data?.results) || ((restartOnThrottle || data.has_more != null) && typeof data.has_more !== 'boolean') ||
                (data.has_more && (typeof data.next_cursor !== 'string' || !data.next_cursor || cursors.has(data.next_cursor)))) {
                throw new Error('Incomplete Notion database response');
            }

            for (const row of data.results) {
                results.push(row);
                if (restartOnThrottle) rowStartedAt.set(row, attemptStartedAt);
            }

            hasMore = data.has_more;
            cursor = data.next_cursor;
            if (hasMore) cursors.add(cursor);
        }

        return { results, startedAt, rowStartedAt };
    };
    // A retry must not splice an older successful prefix into a newer catalog.
    return restartOnThrottle ? retryNotionRequest(traverse, signal) : traverse();
}
