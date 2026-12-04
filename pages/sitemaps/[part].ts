import { sitemapXml } from '../../utils/blog-discovery';
import { publicDiscoveryResponse } from '../../utils/public-catalog-response';
import { getSitemapPosts } from '../../utils/public-posts';
import { sitemapSliceIds } from '../../utils/sitemap-slices';

export const getServerSideProps = publicDiscoveryResponse('application/xml', async (params) => {
  const part = params?.part;
  if (part === '1') return sitemapXml([]);
  const ids = sitemapSliceIds(part);
  if (!ids) return null;
  return sitemapXml((await getSitemapPosts(ids)).map(({ post }) => post), false);
});

export default function SitemapPart() { return null; }
