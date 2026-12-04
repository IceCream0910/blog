import { notionId } from "../../../utils/blog-urls";
import { getNotionPage, isNotionNotFound } from "../../../utils/get-notion-page";
import { prepareRecapRecordMap } from "../../../utils/recap-record-map";

export default async function handler(req, res) {
  const rawId = Array.isArray(req.query.pageId) ? req.query.pageId[0] : req.query.pageId;
  const pageId = notionId(rawId);
  if (!pageId || rawId.length !== 36) {
    return res.status(400).json({ error: "Invalid page id" });
  }
  try {
    const recap = prepareRecapRecordMap(await getNotionPage(pageId), pageId);
    let narration = { pageId, status: "unavailable", blocks: {} };
    if (process.env.AUDIO_SERVER_URL) {
      const narrationUrl = `${process.env.AUDIO_SERVER_URL.replace(/\/$/, "")}/v1/pages/${pageId}/manifest`;
      try {
        const response = await fetch(narrationUrl, {
          signal: AbortSignal.timeout(2500),
        });
        if (response.ok) {
          narration = await response.json();
        } else {
          console.warn(`Narration manifest responded ${response.status} for ${pageId} from ${new URL(narrationUrl).origin}`);
        }
      } catch (error) {
        const cause = error?.cause;
        console.error("Narration manifest fetch failed", {
          pageId,
          origin: new URL(narrationUrl).origin,
          name: error?.name,
          message: error?.message,
          cause: cause instanceof Error
            ? { name: cause.name, message: cause.message, code: cause.code, errno: cause.errno, syscall: cause.syscall, hostname: cause.hostname, address: cause.address, port: cause.port }
            : cause,
        });
      }
    }
    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
    return res.status(200).json({ ...recap, narration });
  } catch (error) {
    if (isNotionNotFound(error)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(404).json({ error: "Recap not found" });
    }
    console.error(`Failed to fetch recap page ${pageId}:`, error);
    return res.status(502).json({ error: "Failed to fetch recap page" });
  }
}
