import type { APIRoute } from 'astro';
import { deletePhotoRow, EDITABLE_FIELDS, getPhoto, setPhotoCoords, updatePhoto, type EditableField } from '../../../../lib/db';
import { isValidCoord } from '../../../../lib/map';
import { storage } from '../../../../lib/storage';

const MAX_LEN: Record<EditableField, number> = { caption: 280, camera: 80, location: 120, manual_taken_at: 10 };

const isValidDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

export const PATCH: APIRoute = async ({ params, request }) => {
  const photo = getPhoto(params.id!);
  if (!photo) return Response.json({ error: 'Foto tidak ditemukan' }, { status: 404 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  // Titik peta: { coords: { lat, lng } } untuk menyimpan, { coords: null } untuk menghapus
  if ('coords' in body) {
    const c = body.coords as { lat?: unknown; lng?: unknown } | null;
    if (c === null) {
      setPhotoCoords(photo.id, null);
      return Response.json({ ok: true, coords: null });
    }
    if (!c || !isValidCoord(c.lat, c.lng)) return Response.json({ error: 'Koordinat tidak valid' }, { status: 400 });
    const coords = { lat: Math.round((c.lat as number) * 1e4) / 1e4, lng: Math.round((c.lng as number) * 1e4) / 1e4 };
    setPhotoCoords(photo.id, coords);
    return Response.json({ ok: true, coords });
  }
  const fields: Partial<Record<EditableField, string | null>> = {};
  for (const key of EDITABLE_FIELDS) {
    if (!(key in body)) continue;
    const value = String(body[key] ?? '').trim().slice(0, MAX_LEN[key]);
    if (key === 'manual_taken_at') {
      if (photo.taken_at) {
        return Response.json({ error: 'Tanggal dari EXIF tidak bisa diubah' }, { status: 400 });
      }
      if (value && !isValidDate(value)) {
        return Response.json({ error: 'Format tanggal tidak valid' }, { status: 400 });
      }
    }
    // caption wajib string; device & lokasi kosong disimpan sebagai NULL
    fields[key] = key === 'caption' ? value : value || null;
  }
  if (!Object.keys(fields).length) return Response.json({ error: 'Tidak ada yang diubah' }, { status: 400 });

  updatePhoto(photo.id, fields);
  return Response.json({ ok: true, ...fields });
};

export const DELETE: APIRoute = async ({ params }) => {
  const photo = getPhoto(params.id!);
  if (!photo) return Response.json({ error: 'Foto tidak ditemukan' }, { status: 404 });

  const keys = new Set([photo.original_key, photo.public_original_key, photo.grid_key, photo.full_key].filter((k): k is string => !!k));
  await Promise.allSettled([...keys].map((k) => storage.remove(k)));
  deletePhotoRow(photo.id);
  return Response.json({ ok: true });
};
