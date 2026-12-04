import { rssXml } from '../utils/blog-discovery';
import { publicCatalogResponse } from '../utils/public-catalog-response';

export const getServerSideProps = publicCatalogResponse('application/rss+xml', rssXml);
export default function Rss() { return null; }
