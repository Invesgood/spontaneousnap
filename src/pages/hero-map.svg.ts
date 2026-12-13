import type { APIRoute } from 'astro';
import { parseRegionKey, regionSvg } from '../lib/heromap';

/** Peta titik untuk hero. Wilayahnya ada di query (?r=x0,x1,y0,y1&n=baris), jadi hasilnya bisa di-cache selamanya. */
export const GET: APIRoute = ({ url }) => {
  const region = parseRegionKey(url.searchParams.get('r'));
  if (!region) return new Response('Wilayah tidak valid', { status: 400 });
  const rows = Number(url.searchParams.get('n') ?? 84);
  if (!Number.isInteger(rows) || rows < 30 || rows > 120) return new Response('Jumlah baris tidak valid', { status: 400 });
  return new Response(regionSvg(region, rows), {
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
};
