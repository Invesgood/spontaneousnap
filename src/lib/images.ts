import sharp from 'sharp';
import exifr from 'exifr';

// Hemat RAM di VPS kecil: proses satu foto sekaligus, tanpa cache.
sharp.concurrency(1);
sharp.cache(false);

const SUPPORTED = new Set(['jpeg', 'png', 'webp', 'avif', 'tiff', 'heif']);

export interface Processed {
  grid: Buffer;
  full: Buffer;
  width: number;
  height: number;
  color: string;
  format: string;
  takenAt: string | null;
  camera: string | null;
  lens: string | null;
  settings: string | null;
}

/**
 * Membuat dua versi tampilan dari foto asli. File asli TIDAK diubah sama sekali.
 * - grid: sisi terpanjang 1200px, untuk galeri
 * - full: sisi terpanjang 2560px, untuk lightbox
 * Keduanya WebP quality tinggi, dengan color profile (ICC) asli dipertahankan,
 * jadi warna foto Display P3 (iPhone, kamera modern) tetap seperti aslinya.
 */
export async function processImage(input: Buffer): Promise<Processed> {
  let meta: sharp.Metadata;
  try {
    meta = await sharp(input, { failOn: 'none' }).metadata();
  } catch {
    throw new Error('File ini bukan foto yang bisa dibaca, atau filenya rusak.');
  }
  if (!meta.format || !SUPPORTED.has(meta.format)) {
    throw new Error(`Format "${meta.format ?? 'tidak dikenal'}" tidak didukung. Pakai JPEG, PNG, WebP, AVIF, atau TIFF.`);
  }

  // Orientasi EXIF 5–8 berarti foto diputar 90°, jadi lebar dan tinggi tertukar.
  const rotated = (meta.orientation ?? 1) >= 5;
  const width = (rotated ? meta.height : meta.width) ?? 0;
  const height = (rotated ? meta.width : meta.height) ?? 0;

  const variant = (size: number, quality: number) =>
    sharp(input, { failOn: 'none' })
      .rotate()
      .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
      .keepIccProfile()
      .webp({ quality, smartSubsample: true, effort: 5 })
      .toBuffer();

  let grid: Buffer;
  let full: Buffer;
  try {
    grid = await variant(1200, 90);
    full = await variant(2560, 92);
  } catch (err) {
    if (meta.format === 'heif') {
      throw new Error('Foto HEIC belum bisa diproses. Ubah ke JPEG dulu (di iPhone: Settings → Camera → Formats → Most Compatible).');
    }
    throw err;
  }

  const { dominant } = await sharp(input, { failOn: 'none' }).resize(64, 64, { fit: 'inside' }).stats();
  const hex = (n: number) => n.toString(16).padStart(2, '0');
  const color = `#${hex(dominant.r)}${hex(dominant.g)}${hex(dominant.b)}`;

  const exif = await readExif(input);

  return { grid, full, width, height, color, format: meta.format, ...exif };
}

/** Koordinat GPS dari EXIF (exifr sudah mengubahnya ke desimal), dibulatkan ±11 m. */
function gps(e: Record<string, unknown>): { lat: number | null; lng: number | null } {
  const lat = e.latitude, lng = e.longitude;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return { lat: null, lng: null };
  if (lat === 0 && lng === 0) return { lat: null, lng: null };
  return { lat: Math.round(lat * 1e4) / 1e4, lng: Math.round(lng * 1e4) / 1e4 };
}

async function readExif(input: Buffer) {
  try {
    const e = await exifr.parse(input, {
      pick: ['Make', 'Model', 'LensModel', 'FNumber', 'ExposureTime', 'ISO', 'FocalLength', 'DateTimeOriginal', 'GPSLatitude', 'GPSLatitudeRef', 'GPSLongitude', 'GPSLongitudeRef'],
    });
    if (!e) return { takenAt: null, camera: null, lens: null, settings: null, lat: null, lng: null };

    const make = typeof e.Make === 'string' ? e.Make.trim() : '';
    const model = typeof e.Model === 'string' ? e.Model.trim() : '';
    const camera = model ? (model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`.trim()) : null;

    const parts: string[] = [];
    if (e.FocalLength) parts.push(`${Math.round(e.FocalLength)}mm`);
    if (e.FNumber) parts.push(`f/${Number(e.FNumber).toFixed(1).replace(/\.0$/, '')}`);
    if (e.ExposureTime) parts.push(e.ExposureTime >= 1 ? `${e.ExposureTime}s` : `1/${Math.round(1 / e.ExposureTime)}s`);
    if (e.ISO) parts.push(`ISO ${e.ISO}`);

    const taken = e.DateTimeOriginal instanceof Date && !isNaN(e.DateTimeOriginal.getTime()) ? e.DateTimeOriginal : null;

    return {
      takenAt: taken ? taken.toISOString() : null,
      camera,
      lens: typeof e.LensModel === 'string' ? e.LensModel.trim() : null,
      settings: parts.length ? parts.join(' · ') : null,
      ...gps(e),
    };
  } catch {
    return { takenAt: null, camera: null, lens: null, settings: null, lat: null, lng: null };
  }
}
