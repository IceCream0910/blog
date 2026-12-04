import { llmsText } from '../utils/blog-discovery';
import { publicCatalogResponse } from '../utils/public-catalog-response';

export const getServerSideProps = publicCatalogResponse('text/plain', llmsText);
export default function Llms() { return null; }
