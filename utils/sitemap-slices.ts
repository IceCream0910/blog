import { createCipheriv, createDecipheriv, createHmac } from 'node:crypto';
import { notionId } from './blog-urls';
import { BLOG_PAGE_SIZE } from './public-posts';

const ID_BYTES = 16;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const MAX_TOKEN_LENGTH = Math.ceil((NONCE_BYTES + TAG_BYTES + BLOG_PAGE_SIZE * ID_BYTES) * 4 / 3);

function key(purpose: string) {
  const secret = process.env.NOTION_API_KEY;
  if (!secret) throw new Error('Missing Notion catalog key');
  return createHmac('sha256', secret).update(`blog/sitemap/v1/${purpose}`).digest();
}

// Each link carries its exact candidate slice. The authenticated ciphertext
// lets any origin resolve it without exposing IDs before anonymous verification.
export function sitemapSliceLinks(ids: string[]) {
  const cipherKey = key('cipher');
  const nonceKey = key('nonce');
  const links = ['1'];
  for (let offset = 0; offset < ids.length; offset += BLOG_PAGE_SIZE) {
    const candidates = Buffer.from(ids.slice(offset, offset + BLOG_PAGE_SIZE).join('').replaceAll('-', ''), 'hex');
    // Derive a stable nonce from the entire plaintext with an independent key.
    const nonce = createHmac('sha256', nonceKey).update(candidates).digest().subarray(0, NONCE_BYTES);
    const cipher = createCipheriv('aes-256-gcm', cipherKey, nonce);
    const encrypted = Buffer.concat([cipher.update(candidates), cipher.final()]);
    links.push(`v1-${Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64url')}`);
  }
  return links;
}

export function sitemapSliceIds(part: unknown) {
  if (typeof part !== 'string' || part.length > MAX_TOKEN_LENGTH + 3 || !/^v1-[\w-]+$/.test(part)) return null;
  const token = part.slice(3);
  const bytes = Buffer.from(token, 'base64url');
  const payload = bytes.subarray(NONCE_BYTES + TAG_BYTES);
  const count = payload.length / ID_BYTES;
  if (!Number.isInteger(count) || count < 1 || count > BLOG_PAGE_SIZE || bytes.toString('base64url') !== token) return null;
  const decipher = createDecipheriv('aes-256-gcm', key('cipher'), bytes.subarray(0, NONCE_BYTES));
  decipher.setAuthTag(bytes.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES));
  try {
    const ids = Buffer.concat([decipher.update(payload), decipher.final()]).toString('hex');
    return Array.from({ length: count }, (_, i) => notionId(ids.slice(i * ID_BYTES * 2, (i + 1) * ID_BYTES * 2))!);
  } catch {
    return null; // Unknown or modified link.
  }
}
