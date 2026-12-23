export const norm = (s: string) =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’‘]/g, '').replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
export const slugify = (s: string, max = 60) => norm(s).replace(/ /g, '-').slice(0, max).replace(/-+$/, '');

/** Only web links ever become hrefs. Anything else (javascript:, data:, relative) is dropped. */
export function safeUrl(u: unknown): string | undefined {
  if (typeof u !== 'string' || /[\s<>"]/.test(u.trim())) return undefined;
  try {
    const x = new URL(u.trim());
    return (x.protocol === 'https:' || x.protocol === 'http:') && x.hostname.includes('.') && !x.username ? x.href : undefined;
  } catch { return undefined; }
}
export const host = (u?: string) => { try { return new URL(u!).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** Same page, same key: drops tracking parameters, fragments, www and trailing slashes. */
export function canonicalUrl(u: string): string {
  try {
    const x = new URL(u);
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_|ref$|cmpid)/i.test(k)) x.searchParams.delete(k);
    x.searchParams.sort();
    const q = x.searchParams.toString();
    return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}${q ? '?' + q : ''}`.toLowerCase();
  } catch { return u.toLowerCase(); }
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…', eacute: 'é', agrave: 'à' };
export const decode = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff)))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
/** Plain text from untrusted markup. The result is still escaped wherever it is rendered. A quoted attribute may hold a ">", so whole tags go first. */
export const plain = (s: unknown, max = 400) => {
  const t = decode(String(s ?? '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[/!]?[a-z](?:[^>"']|"[^"]*"|'[^']*')*>/gi, ' ').replace(/<[^>]*>/g, ' '))
    .replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : t;
};
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-CA')} ${n === 1 ? one : many}`;
