import { publicDiscoveryResponse } from '../utils/public-catalog-response';
import { sitemapIndexXml } from '../utils/blog-discovery';
import { getSitemapCandidates } from '../utils/public-posts';
import { sitemapSliceLinks } from '../utils/sitemap-slices';

export const getServerSideProps = publicDiscoveryResponse('application/xml',
  async () => sitemapIndexXml(sitemapSliceLinks(await getSitemapCandidates())));
export default function Sitemap() { return null; }
