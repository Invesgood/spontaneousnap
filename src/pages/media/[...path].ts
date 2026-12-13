import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { APIRoute } from 'astro';
import { MEDIA_DIR, PRIVATE_PREFIX, storage } from '../../lib/storage';

const TYPES: Record<string, string> = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.avif': 'image/avif',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
};

// Menyajikan foto dari disk lokal. Tidak dipakai kalau penyimpanan R2 aktif.
export const GET: APIRoute = async ({ params }) => {
  if (storage.kind !== 'local' || !params.path) return new Response('Not found', { status: 404 });

  const file = path.resolve(MEDIA_DIR, params.path);
  if (!file.startsWith(MEDIA_DIR + path.sep)) return new Response('Not found', { status: 404 });
  // File asli yang membawa data lokasi hanya bisa diunduh dari admin.
  // Dibandingkan tanpa peduli huruf besar/kecil (disk macOS tidak membedakannya).
  const rel = path.relative(MEDIA_DIR, file).split(path.sep).join('/').toLowerCase();
  if (rel.startsWith(PRIVATE_PREFIX)) return new Response('Not found', { status: 404 });

  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(file);
    if (!stat.isFile()) throw new Error();
  } catch {
    return new Response('Not found', { status: 404 });
  }

  const stream = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
  return new Response(stream, {
    headers: {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': String(stat.size),
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
};
