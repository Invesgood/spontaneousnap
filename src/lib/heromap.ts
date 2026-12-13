/**
 * Peta bertitik untuk hero yang otomatis di-zoom ke tempat-tempat yang ada fotonya.
 * Proyeksi Mercator. Wilayah ("region") dihitung dari koordinat foto, lalu titik-titik
 * daratan diambil dari bitmap Natural Earth di land-mask.ts. Hanya dipakai di server.
 */
import zlib from 'node:zlib';
import { LAND, LAND_BITS_B64 } from './land-mask';

const RAD = Math.PI / 180;
const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
const invMerc = (y: number) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / RAD;

/** Batas peta dalam satuan Mercator: x = bujur (derajat), y = merc(lintang). */
export interface Region {
  x0: number;
  x1: number;
  y0: number; // bawah
  y1: number; // atas
}

const WORLD: Region = { x0: -180, x1: 180, y0: merc(-58), y1: merc(80) };
/** Rentang rasio lebar/tinggi peta (dalam piksel) yang enak dilihat. HP lebih kotak supaya zoom-nya lebih dekat. */
export const ASPECT = {
  desktop: { min: 1.75, max: 2.2 },
  mobile: { min: 1.05, max: 1.5 },
} as const;
const MIN_SPAN_LNG = 40; // jangan zoom lebih dekat dari ini, supaya tetap terasa "peta"

/** Tinggi satu derajat bujur dalam satuan merc, untuk mengubah rasio lebar/tinggi. */
const yPerDeg = RAD;

export function regionFor(
  coords: { lat: number; lng: number }[],
  aspectRange: { min: number; max: number } = ASPECT.desktop,
): Region {
  if (!coords.length) return WORLD;

  // Bujur dibuat bersambung melewati garis 180° kalau itu membuat bentangnya lebih sempit
  // (mis. Jepang + Selandia Baru + Hawaii), lalu dicari celah terlebar untuk dijadikan tepi peta.
  const lngs = coords.map((c) => c.lng).sort((a, b) => a - b);
  let gapAt = lngs.length - 1;
  let gap = lngs[0] + 360 - lngs[lngs.length - 1];
  for (let k = 0; k < lngs.length - 1; k++) {
    if (lngs[k + 1] - lngs[k] > gap) { gap = lngs[k + 1] - lngs[k]; gapAt = k; }
  }
  let lngMin = lngs[(gapAt + 1) % lngs.length];
  let lngMax = lngs[gapAt];
  if (lngMax < lngMin) lngMax += 360;
  const yMin = Math.min(...coords.map((c) => merc(c.lat)));
  const yMax = Math.max(...coords.map((c) => merc(c.lat)));

  // Ruang di sekeliling titik: 25% dari bentang, minimal beberapa derajat
  const padLng = Math.max((lngMax - lngMin) * 0.25, 10);
  lngMin -= padLng;
  lngMax += padLng;
  let w = Math.max(lngMax - lngMin, MIN_SPAN_LNG);
  let cx = (lngMin + lngMax) / 2;

  const padY = Math.max((yMax - yMin) * 0.08, 5 * yPerDeg);
  let h = yMax - yMin + padY * 2; // dalam satuan merc
  let cy = (yMin + yMax) / 2;

  // Sesuaikan rasio supaya pas di kolom hero
  const aspect = (w * yPerDeg) / h;
  if (aspect < aspectRange.min) w = (aspectRange.min * h) / yPerDeg;
  else if (aspect > aspectRange.max) h = (w * yPerDeg) / aspectRange.max;

  // Lebar maksimal satu keliling dunia; kiri-kanan boleh melewati 180° (peta bersambung).
  // Atas-bawah dijaga di dalam batas lintang.
  w = Math.min(w, 360);
  h = Math.min(h, WORLD.y1 - WORLD.y0);
  if (w >= 360) cx = 0;
  if (cx - w / 2 < -180) cx += 360;
  cy = Math.min(Math.max(cy, WORLD.y0 + h / 2), WORLD.y1 - h / 2);

  const r = (n: number) => Math.round(n * 1000) / 1000;
  return { x0: r(cx - w / 2), x1: r(cx + w / 2), y0: r(cy - h / 2), y1: r(cy + h / 2) };
}

/** lat/lng → posisi persen di atas peta wilayah itu. */
export function projectIn(region: Region, lat: number, lng: number): { x: number; y: number } {
  // Peta bisa melewati 180°: pilih salinan bujur yang jatuh di dalam wilayah
  while (lng < region.x0) lng += 360;
  while (lng - 360 >= region.x0) lng -= 360;
  return {
    x: ((lng - region.x0) / (region.x1 - region.x0)) * 100,
    y: ((region.y1 - merc(lat)) / (region.y1 - region.y0)) * 100,
  };
}

/** Rasio lebar:tinggi peta dalam piksel. */
export const regionAspect = (r: Region) => ((r.x1 - r.x0) * yPerDeg) / (r.y1 - r.y0);

export const regionKey = (r: Region) => [r.x0, r.x1, r.y0, r.y1].join(',');

export function parseRegionKey(key: string | null): Region | null {
  const n = (key ?? '').split(',').map(Number);
  if (n.length !== 4 || n.some((v) => !Number.isFinite(v))) return null;
  const [x0, x1, y0, y1] = n;
  if (x0 < -180 || x0 >= 180 || x1 - x0 > 360.01 || x1 - x0 < 1 || y0 < WORLD.y0 - 0.01 || y1 > WORLD.y1 + 0.01 || y1 - y0 < 0.01) return null;
  return { x0, x1, y0, y1 };
}

// ── Bitmap daratan ───────────────────────────────────────────
let bits: Buffer | null = null;
function isLand(lat: number, lng: number): boolean {
  bits ??= zlib.inflateRawSync(Buffer.from(LAND_BITS_B64, 'base64'));
  const r = Math.floor((LAND.latTop - lat) / LAND.res);
  const c = Math.floor((((((lng + 180) % 360) + 360) % 360)) / LAND.res);
  if (r < 0 || r >= LAND.rows || c < 0 || c >= LAND.cols) return false;
  const i = r * LAND.cols + c;
  return (bits[i >> 3] & (1 << (i & 7))) !== 0;
}

/** Jumlah baris titik; kolom mengikuti rasio peta. Di HP titiknya lebih sedikit tapi lebih besar. */
export const DOT_ROWS = { desktop: 84, mobile: 58 } as const;
const cache = new Map<string, string>();

/** SVG titik-titik daratan untuk wilayah itu. Hasilnya di-cache di memori. */
export function regionSvg(region: Region, ROWS: number = DOT_ROWS.desktop, color = '#aec3b0'): string {
  const key = `${regionKey(region)}|${ROWS}|${color}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const cols = Math.round(ROWS * regionAspect(region));
  const W = region.x1 - region.x0;
  const H = region.y1 - region.y0;
  const parts: string[] = [];
  // 3×3 sampel per titik: titik dianggap daratan kalau ≥ 2 sampel kena daratan.
  // Pulau kecil (mis. Singapura) tetap muncul tanpa membuat garis pantai menggembung.
  const offs = [0.2, 0.5, 0.8];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < cols; c++) {
      let hits = 0;
      for (const oy of offs) {
        const lat = invMerc(region.y1 - ((r + oy) / ROWS) * H);
        for (const ox of offs) {
          if (isLand(lat, region.x0 + ((c + ox) / cols) * W)) hits++;
        }
      }
      if (hits >= 2) parts.push(`M${c + 0.5} ${r + 0.5}h0`);
    }
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cols} ${ROWS}" preserveAspectRatio="none">` +
    `<path d="${parts.join('')}" stroke="${color}" stroke-width=".42" stroke-linecap="round"/></svg>`;

  if (cache.size > 20) cache.delete(cache.keys().next().value!);
  cache.set(key, svg);
  return svg;
}
