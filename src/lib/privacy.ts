/**
 * Menghapus data lokasi dari file foto tanpa meng-encode ulang gambarnya.
 *
 * Untuk JPEG, setiap blok EXIF di file (termasuk gambar tambahan di dalamnya, mis. gain map iPhone)
 * dicari, lalu bagian GPS-nya dikosongkan di tempat: ukurannya tetap sama, jadi data gambar
 * tidak tersentuh sama sekali. Blok XMP yang menyebut GPS juga dikosongkan.
 */
import exifr from 'exifr';

export type PublicOriginal =
  | { kind: 'same' } // tidak ada data lokasi: file asli aman ditampilkan apa adanya
  | { kind: 'scrubbed'; body: Buffer } // salinan tanpa data lokasi
  | { kind: 'none' }; // ada data lokasi tapi formatnya tidak bisa dibersihkan: jangan tampilkan ke publik

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
const EXIF_HEADER = Buffer.from('Exif\0\0', 'latin1');
const XMP_HEADERS = ['http://ns.adobe.com/xap/1.0/\0', 'http://ns.adobe.com/xmp/extension/\0'].map((h) => Buffer.from(h, 'latin1'));
const GPS_TEXT = /GPS(Latitude|Longitude|Altitude|Position|DestLat|DestLong)|exif:GPS|drone-dji:(Gps|Latitude|Longitude)/i;

/** Kosongkan IFD GPS di dalam satu blok TIFF (EXIF). Mengembalikan true kalau ada yang diubah. */
function scrubTiff(buf: Buffer, start: number, end: number): boolean {
  if (end - start < 8) return false;
  const le = buf.toString('latin1', start, start + 2) === 'II';
  if (!le && buf.toString('latin1', start, start + 2) !== 'MM') return false;
  const u16 = (o: number) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o: number) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const inside = (off: number, len: number) => off >= 0 && len >= 0 && start + off + len <= end;

  const ifd0 = u32(start + 4);
  if (!inside(ifd0, 2)) return false;
  const n0 = u16(start + ifd0);
  let changed = false;

  for (let k = 0; k < n0; k++) {
    const entry = ifd0 + 2 + k * 12;
    if (!inside(entry, 12)) break;
    if (u16(start + entry) !== 0x8825) continue; // GPSInfo

    const gps = u32(start + entry + 8);
    if (!inside(gps, 2)) continue;
    const n = u16(start + gps);
    if (!inside(gps, 2 + n * 12 + 4)) continue;

    for (let j = 0; j < n; j++) {
      const e = gps + 2 + j * 12;
      const size = (TYPE_SIZE[u16(start + e + 2)] ?? 1) * u32(start + e + 4);
      // Nilai yang lebih dari 4 byte disimpan di tempat lain: kosongkan juga
      if (size > 4) {
        const off = u32(start + e + 8);
        if (inside(off, size)) buf.fill(0, start + off, start + off + size);
      }
    }
    // IFD GPS jadi kosong: 0 entri, tidak ada IFD berikutnya
    buf.fill(0, start + gps, start + gps + 2 + n * 12 + 4);
    changed = true;
  }
  return changed;
}

/** Bersihkan semua blok APP1 (EXIF & XMP) di file JPEG. */
function scrubJpeg(input: Buffer): { body: Buffer; changed: boolean } {
  const buf = Buffer.from(input); // salinan; file asli tidak diubah
  let changed = false;
  // Cari setiap penanda APP1 (FF E1) di seluruh file, bukan hanya di gambar utama
  for (let i = buf.indexOf(Buffer.from([0xff, 0xe1])); i !== -1 && i + 4 <= buf.length; i = buf.indexOf(Buffer.from([0xff, 0xe1]), i + 2)) {
    const len = buf.readUInt16BE(i + 2);
    const segStart = i + 4;
    const segEnd = Math.min(i + 2 + len, buf.length);
    if (segEnd <= segStart) continue;

    if (buf.subarray(segStart, segStart + 6).equals(EXIF_HEADER)) {
      if (scrubTiff(buf, segStart + 6, segEnd)) changed = true;
      continue;
    }
    const xmp = XMP_HEADERS.find((h) => buf.subarray(segStart, segStart + h.length).equals(h));
    if (xmp && GPS_TEXT.test(buf.toString('latin1', segStart, segEnd))) {
      // Isi XMP diganti spasi (ukuran tetap); pembaca XMP akan menganggapnya kosong
      buf.fill(0x20, segStart + xmp.length, segEnd);
      changed = true;
    }
  }
  return { body: buf, changed };
}

async function hasGps(buf: Buffer): Promise<boolean> {
  const g = await exifr.gps(buf).catch(() => null);
  return Boolean(g && Number.isFinite(g.latitude) && Number.isFinite(g.longitude));
}

/** Tentukan versi file asli yang aman untuk tombol "Original" di website. */
export async function publicOriginal(original: Buffer, format: string): Promise<PublicOriginal> {
  if (format === 'jpeg') {
    const { body, changed } = scrubJpeg(original);
    if (!changed) return (await hasGps(original)) ? { kind: 'none' } : { kind: 'same' };
    // Pastikan benar-benar bersih sebelum dipakai
    if (await hasGps(body)) return { kind: 'none' };
    return { kind: 'scrubbed', body };
  }
  // Format lain jarang membawa GPS. Kalau ada, file asli tidak ditampilkan ke publik.
  if ((await hasGps(original)) || GPS_TEXT.test(original.toString('latin1'))) return { kind: 'none' };
  return { kind: 'same' };
}
