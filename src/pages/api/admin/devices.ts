import type { APIRoute } from 'astro';
import { addDevice, listDevices, removeDevice } from '../../../lib/db';

const readName = async (request: Request) => {
  const body = (await request.json().catch(() => ({}))) as { name?: unknown };
  return String(body.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
};

export const GET: APIRoute = () => Response.json({ devices: listDevices() });

export const POST: APIRoute = async ({ request }) => {
  const name = await readName(request);
  if (!name) return Response.json({ error: 'Nama device kosong' }, { status: 400 });
  if (!addDevice(name)) return Response.json({ error: 'Device sudah ada di daftar' }, { status: 409 });
  return Response.json({ ok: true, name, devices: listDevices() }, { status: 201 });
};

export const DELETE: APIRoute = async ({ request }) => {
  const name = await readName(request);
  if (!name) return Response.json({ error: 'Nama device kosong' }, { status: 400 });
  removeDevice(name);
  return Response.json({ ok: true, devices: listDevices() });
};
