import crypto from 'node:crypto';
import path from 'node:path';
import type { APIRoute } from 'astro';
import { MAX_UPLOAD_MB } from 'astro:env/server';
import { processImage } from '../../../lib/images';
import { publicOriginal } from '../../../lib/privacy';
import { PRIVATE_PREFIX, storage } from '../../../lib/storage';
import { insertPhoto, type Photo } from '../../../lib/db';

const MIME: Record<string, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  tiff: 'image/tiff',
  heif: 'image/heic',
};

export const POST: APIRoute = async ({ request }) => {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: 'Data upload tidak valid' }, { status: 400 });
  }

  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ error: 'Tidak ada file' }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    return Response.json({ error: `File lebih dari ${MAX_UPLOAD_MB} MB` }, { status: 413 });
  }

  const original = Buffer.from(await file.arrayBuffer());

  let processed;
  try {
    processed = await processImage(original);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memproses foto';
    return Response.json({ error: msg }, { status: 422 });
  }

  const id = crypto.randomBytes(6).toString('base64url');
  const ext = (path.extname(file.name).slice(1).toLowerCase() || processed.format).replace(/[^a-z0-9]/g, '');
  const mime = MIME[processed.format] ?? (file.type || 'application/octet-stream');

  // File asli yang membawa data lokasi disimpan privat; website memakai salinan tanpa lokasi
  const pub = await publicOriginal(original, processed.format);
  const publicKey = `originals/${id}.${ext}`;

  const photo: Photo = {
    id,
    original_key: pub.kind === 'same' ? publicKey : `${PRIVATE_PREFIX}${id}.${ext}`,
    public_original_key: pub.kind === 'none' ? null : publicKey,
    grid_key: `grid/${id}.webp`,
    full_key: `full/${id}.webp`,
    original_name: file.name,
    mime,
    size_bytes: file.size,
    width: processed.width,
    height: processed.height,
    color: processed.color,
    caption: String(form.get('caption') ?? '').trim().slice(0, 280),
    taken_at: processed.takenAt,
    camera: processed.camera,
    lens: processed.lens,
    settings: processed.settings,
    location: String(form.get('location') ?? '').trim().slice(0, 120) || null,
    manual_taken_at: null,
    lat: processed.lat,
    lng: processed.lng,
    created_at: new Date().toISOString(),
  };

  try {
    // File asli disimpan byte-per-byte, persis seperti yang diupload.
    await storage.put(photo.original_key, original, { contentType: mime, downloadName: file.name });
    if (pub.kind === 'scrubbed') await storage.put(publicKey, pub.body, { contentType: mime, downloadName: file.name });
    await storage.put(photo.grid_key, processed.grid, { contentType: 'image/webp' });
    await storage.put(photo.full_key, processed.full, { contentType: 'image/webp' });
  } catch (err) {
    console.error('Gagal menyimpan file', err);
    await Promise.allSettled([photo.original_key, publicKey, photo.grid_key, photo.full_key].map((k) => storage.remove(k)));
    return Response.json({ error: 'Gagal menyimpan file ke penyimpanan' }, { status: 502 });
  }

  insertPhoto(photo);
  return Response.json({ photo: { ...photo, grid_url: storage.url(photo.grid_key) } }, { status: 201 });
};
