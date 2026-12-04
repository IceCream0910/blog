import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { NextApiRequest, NextApiResponse } from 'next';
import { ImageResponse } from 'next/og';
import * as React from 'react';
import { BLOG_DESCRIPTION, BLOG_TITLE, notionId } from '../../utils/blog-urls';
import { getNotionPage } from '../../utils/get-notion-page';

type SocialPage = {
  properties?: {
    이름?: { title?: { plain_text: string }[] };
    설명?: { rich_text?: { plain_text: string }[] };
    태그?: { multi_select?: { name: string }[] };
  };
  icon?: { type: string; file?: { url: string }; external?: { url: string } };
};

let fonts: Promise<Buffer[]> | undefined;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).end();
  }

  try {
    const id = notionId(req.query.id);
    fonts ??= Promise.all([
      readFile(join(process.cwd(), 'public/fonts/Pretendard-Black.woff')),
      readFile(join(process.cwd(), 'public/fonts/Pretendard-Regular.woff')),
    ]);
    const [fontBlack, fontRegular] = await fonts;

    const page: SocialPage = id && process.env.NOTION_API_KEY
      ? await getNotionPage(id, { forMarkdown: true, signal: AbortSignal.timeout(4000) })
        .then(() => fetch(`https://api.notion.com/v1/pages/${id}`, {
          headers: {
            Authorization: `Bearer ${process.env.NOTION_API_KEY}`,
            'Notion-Version': '2022-06-28',
          },
          signal: AbortSignal.timeout(4000),
        }))
        .then(response => response.ok ? response.json() : {})
        .catch(() => ({}))
      : {};
    const { properties, icon } = page;
    const title = properties?.['이름']?.title?.[0]?.plain_text || BLOG_TITLE;
    const description = properties?.['설명']?.rich_text?.[0]?.plain_text || "";
    const tags = (properties?.['태그']?.multi_select || []).map(tag => tag.name);
    const iconUrl = icon?.type === 'file' ? icon.file?.url : icon?.type === 'external' ? icon.external?.url : undefined;
    const render = (postIcon?: string) => new ImageResponse(
      (
        <div
          style={{
            display: 'flex',
            padding: '46px',
            background: 'linear-gradient(-45deg, #1a1b1e 30%,rgb(61, 71, 130))',
            color: 'white',
            width: '100%',
            height: '100%',
            justifyContent: 'space-between'
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              flex: 1,
              height: '100%',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <b><h1 style={{ fontSize: '56px', fontWeight: 'bold', paddingTop: '24px', fontFamily: '"Black"' }}>{title}</h1></b>
              {description && <p style={{ fontSize: '24px', opacity: 0.8, fontFamily: '"Regular"' }}>{description}</p>}
              <div style={{ display: 'flex', fontSize: '22px', opacity: 0.6, fontFamily: '"Regular"' }}>
                {tags.map((tag: string, i) => (
                  <div
                    key={tag}
                    style={{ display: 'flex', marginRight: tags.length === i + 1 ? '' : '10px' }}
                  >
                    #{tag}
                  </div>
                ))}
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '100px',
                  height: '100px',
                  borderRadius: '50%',
                  marginRight: '16px',
                  backgroundColor: '#343f7a',
                  fontFamily: 'Black',
                  fontSize: '42px',
                }}
              >태</div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column', fontFamily: '"Regular"'
                }}
              >
                <div style={{ fontSize: '32px', opacity: 0.8 }}>{BLOG_TITLE}</div>
                <div style={{ fontSize: '20px', opacity: 0.8 }}>{BLOG_DESCRIPTION}</div>
              </div>
            </div>
          </div>

          {postIcon && (
            <img
              src={postIcon}
              style={{
                width: '200px',
                height: '200px',
                position: 'absolute',
                bottom: '60px',
                right: '70px',
              }}
            />
          )}

        </div>
      ),
      {
        width: 1200,
        height: 630,
        fonts: [
          {
            name: 'Black',
            data: fontBlack,
            style: 'normal',
          },
          {
            name: 'Regular',
            data: fontRegular,
            style: 'normal',
          },
        ],
      },
    ).arrayBuffer();

    const png = await render(iconUrl).catch(error => {
      if (!iconUrl) throw error;
      return render();
    });
    if (!png.byteLength) throw new Error('Image renderer returned an empty PNG');
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Length', png.byteLength);
    // A temporary Notion failure may produce the generic card for an article.
    res.setHeader('Cache-Control', id && !properties ? 'no-store' : 'public, max-age=0, s-maxage=300');
    return res.status(200).end(req.method === 'HEAD' ? undefined : Buffer.from(png));
  } catch (error) {
    console.error('Failed to generate social image:', error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(500).send('Failed to generate the image');
  }
}
