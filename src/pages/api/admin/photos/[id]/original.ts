import type { APIRoute } from 'astro';
import { getPhoto } from '../../../../../lib/db';
import { storage } from '../../../../../lib/storage';

/** Unduh file asli persis seperti diupload (termasuk data lokasi). Hanya untuk admin (dijaga middleware). */
export const GET: APIRoute = async ({ params }) => {
  const photo = getPhoto(params.id!);
  if (!photo) return new Response('Foto tidak ditemukan', { status: 404 });

  const file = await storage.get(photo.original_key);
  if (!file) return new Response('File asli tidak ditemukan', { status: 404 });

  const headers = new Headers({
    'Content-Type': photo.mime,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(photo.original_name)}`,
    'Cache-Control': 'private, no-store',
  });
  if (file.size != null) headers.set('Content-Length', String(file.size));
  return new Response(file.body, { headers });
};
