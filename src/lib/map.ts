/**
 * Proyeksi untuk peta dunia bertitik di public/world-dots.svg.
 * Peta itu dibuat dengan dotted-map (Mercator, lintang -56..71, bujur -179..179,
 * 189×90 titik, viewBox "-1 -1 190 91"). Fungsi di sini mengubah lat/lng
 * menjadi posisi persen di atas gambar itu, dan sebaliknya.
 */
const LAT_MIN = -56;
const LAT_MAX = 71;
const LNG_MIN = -179;
const LNG_MAX = 179;
const COLS = 189;
const ROWS = 90;
const VB_W = 190;
const VB_H = 91;

export const MAP_ASPECT = `${VB_W} / ${VB_H}`;

const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const M_TOP = merc(LAT_MAX);
const M_BOTTOM = merc(LAT_MIN);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** lat/lng → posisi dalam persen (0–100) dari kiri dan atas gambar peta. */
export function project(lat: number, lng: number): { x: number; y: number } {
  const gx = ((clamp(lng, LNG_MIN, LNG_MAX) - LNG_MIN) / (LNG_MAX - LNG_MIN)) * COLS;
  const gy = ((M_TOP - merc(clamp(lat, LAT_MIN, LAT_MAX))) / (M_TOP - M_BOTTOM)) * ROWS;
  return { x: ((gx + 1) / VB_W) * 100, y: ((gy + 1) / VB_H) * 100 };
}

/** Kebalikan project(): posisi persen → lat/lng. */
export function unproject(x: number, y: number): { lat: number; lng: number } {
  const gx = (x / 100) * VB_W - 1;
  const gy = (y / 100) * VB_H - 1;
  const lng = LNG_MIN + (gx / COLS) * (LNG_MAX - LNG_MIN);
  const m = M_TOP - (gy / ROWS) * (M_TOP - M_BOTTOM);
  const lat = (Math.atan(Math.exp(m)) * 360) / Math.PI - 90;
  return { lat: clamp(lat, -90, 90), lng: clamp(lng, -180, 180) };
}

export const isValidCoord = (lat: unknown, lng: unknown): lat is number =>
  typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) &&
  Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
