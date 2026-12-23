import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { readJson } from './db.ts';
import { safeUrl } from '../src/lib/text.ts';

export interface Asset { id: string; title: string; subject: string; alt: string; communityId: string; creator: string; license: string; licenseUrl: string; source: string; retrieved: string; verified: string; changes: string }
const OK = /^(CC0|Public domain|CC BY(-SA)? \d\.\d)$/;
export function checkAssets(a = readJson<Asset[]>('registry/assets.json')): string[] {
  return a.flatMap((x) => [!OK.test(x.license) && `${x.id}: licence "${x.license}" is not one we can use`, !x.creator && `${x.id}: no creator`, !x.alt && `${x.id}: no alt text`, !safeUrl(x.source) && `${x.id}: no source page`].filter((m): m is string => !!m));
}
/** Resized copies for the site. Only photos with a complete credit are ever written out. */
export async function buildPhotos(root: string) {
  const bad = checkAssets(); if (bad.length) throw new Error(bad.join('\n'));
  const out = path.join(root, 'public/photos'); fs.mkdirSync(out, { recursive: true });
  const sizes: Record<string, [number, number]> = {};
  for (const a of readJson<Asset[]>('registry/assets.json')) {
    const src = path.join(root, `src/assets/photos/${a.id}.jpg`), m = await sharp(src).metadata(); sizes[a.id] = [m.width!, m.height!];
    for (const w of [480, 960]) { const f = path.join(out, `${a.id}-${w}.webp`); if (!fs.existsSync(f)) await sharp(src).resize({ width: w }).webp({ quality: 76 }).toFile(f); }
  }
  return sizes;
}
