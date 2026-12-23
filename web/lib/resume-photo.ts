import 'server-only';
import { deflateSync } from 'node:zlib';
import { unzipEntries } from '@/lib/xlsx-read';

// Пошук фото кандидата в резюме: Word (.docx) — перше «портретне» зображення в документі,
// PDF — найбільше «портретне» зображення на першій сторінці.

export type Photo = { data: Uint8Array; ext: 'jpg' | 'png'; type: 'image/jpeg' | 'image/png' };

function imageSize(b: Uint8Array): { w: number; h: number; ext: 'jpg' | 'png' } | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b.length > 24) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { w: v.getUint32(16), h: v.getUint32(20), ext: 'png' };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      const len = (b[i + 2] << 8) | b[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], ext: 'jpg' };
      }
      i += 2 + len;
    }
  }
  return null;
}

// Схоже на фото людини: не крихітне, квадратне або вертикальне
const portrait = (w: number, h: number) => w >= 80 && h >= 80 && h / w >= 0.75 && h / w <= 2.2;

export function photoFromDocx(buf: Buffer): Photo | null {
  const files = unzipEntries(buf, (n) => n === 'word/document.xml' || n === 'word/_rels/document.xml.rels' || /^word\/media\/[^/]+\.(jpe?g|png)$/i.test(n), 10 * 1024 * 1024);
  const doc = files.get('word/document.xml')?.toString('utf8') ?? '';
  const rels = files.get('word/_rels/document.xml.rels')?.toString('utf8') ?? '';
  const target = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(m[0])?.[1];
    const t = /Target="([^"]+)"/.exec(m[0])?.[1];
    if (id && t) target.set(id, `word/${t.replace(/^\.?\//, '').replace(/^word\//, '')}`);
  }
  // Зображення в порядку появи в документі, далі — решта з папки media
  const ordered = [...doc.matchAll(/r:embed="([^"]+)"/g)].map((m) => target.get(m[1])).filter(Boolean) as string[];
  const names = [...new Set([...ordered, ...[...files.keys()].filter((k) => k.startsWith('word/media/'))])];
  for (const name of names) {
    const data = files.get(name);
    if (!data || data.length < 2000) continue;
    const size = imageSize(data);
    if (size && portrait(size.w, size.h)) return { data: new Uint8Array(data), ext: size.ext, type: size.ext === 'png' ? 'image/png' : 'image/jpeg' };
  }
  return null;
}

// ---- PNG з «сирих» пікселів (для зображень із PDF) ----
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(parts: Uint8Array[]): number {
  let c = 0xffffffff;
  for (const p of parts) for (let i = 0; i < p.length; i++) c = CRC[(c ^ p[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32([t, data]));
  return Buffer.concat([len, t, Buffer.from(data), crc]);
}
export function encodePng(pixels: Uint8Array | Uint8ClampedArray, width: number, height: number, channels: 1 | 3 | 4): Uint8Array {
  const colorType = channels === 1 ? 0 : channels === 3 ? 2 : 6;
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(pixels.subarray(y * stride, y * stride + stride), y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  return new Uint8Array(
    Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]),
  );
}

// Більші зображення (скан сторінки) не розпаковуємо взагалі: одне таке займає десятки мегабайтів пам'яті
const MAX_PIXELS = 4_000_000;

export async function photoFromPdf(bytes: Uint8Array): Promise<Photo | null> {
  let close: (() => Promise<unknown>) | null = null;
  try {
    const { extractImages, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(bytes), { maxImageSize: MAX_PIXELS });
    close = () => pdf.loadingTask.destroy();
    const images = await extractImages(pdf, 1);
    const best = images
      .filter((i) => portrait(i.width, i.height) && i.width * i.height <= MAX_PIXELS && [1, 3, 4].includes(i.channels))
      .sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (!best) return null;
    return { data: encodePng(best.data, best.width, best.height, best.channels as 1 | 3 | 4), ext: 'png', type: 'image/png' };
  } catch {
    return null;
  } finally {
    await close?.().catch(() => undefined); // звільняємо пам'ять pdf.js
  }
}

export async function photoFromResume(bytes: Uint8Array, ext: string): Promise<Photo | null> {
  if (ext === 'docx') {
    try {
      return photoFromDocx(Buffer.from(bytes));
    } catch {
      return null;
    }
  }
  if (ext === 'pdf') return photoFromPdf(bytes);
  if (['jpg', 'jpeg', 'png'].includes(ext)) return null; // фото-резюме цілком — не аватар
  return null;
}
