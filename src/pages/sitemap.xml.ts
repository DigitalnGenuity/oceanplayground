import { events, geo, places, worthIndexing } from '../server/data.ts';
import { itemUrl } from '../lib/taxonomy.ts';
export function GET() {
  const u: [string, string?][] = [...['', 'explore/', 'map/', 'my-communities/', 'communities/', 'events/', 'attractions/', 'dining/', 'stays/', 'news/', 'jobs/', 'about/', 'sources/', 'photo-credits/', 'privacy/'].map((p): [string] => [`/${p}`]),
    ...geo.regions.map((r): [string] => [`/region/${r.slug}/`]), ...geo.communities.filter((c) => worthIndexing(c.id)).map((c): [string] => [`/community/${c.slug}/`]),
    ...events.filter((e) => e.status === 'active').map((e): [string, string] => [itemUrl(e), e.updatedAt]), ...places.filter((p) => p.curated).map((p): [string] => [itemUrl(p)])];
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${u.map(([p, d]) => `<url><loc>https://oceanplayground.ca${p}</loc>${d ? `<lastmod>${d}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`, { headers: { 'content-type': 'application/xml' } });
}
