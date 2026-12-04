import { notionId } from "../../../utils/blog-urls";
import { getNotionPage, isNotionNotFound } from "../../../utils/get-notion-page";

export default async function handler(req, res) {
  const rawId = Array.isArray(req.query.pageId) ? req.query.pageId[0] : req.query.pageId;
  const pageId = notionId(rawId);
  if (!pageId || rawId.length !== 36) {
    return res.status(400).json({ error: "Invalid page id" });
  }

  try {
    const recordMap = await getNotionPage(pageId);

    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
    return res.status(200).json(recordMap);
  } catch (error) {
    if (isNotionNotFound(error)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(404).json({ error: "Document not found" });
    }
    console.error(`Failed to fetch forest document ${pageId}:`, error);
    return res.status(502).json({ error: "Failed to fetch document" });
  }
}
