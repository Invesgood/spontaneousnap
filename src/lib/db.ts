import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from 'astro:env/server';

export interface Photo {
  id: string;
  /** File asli persis seperti diupload. Kalau ada data lokasi, disimpan di folder private/. */
  original_key: string;
  /** Versi file asli untuk tombol "Original" di website (tanpa data lokasi). Null = tidak ditampilkan. */
  public_original_key: string | null;
  grid_key: string;
  full_key: string;
  original_name: string;
  mime: string;
  size_bytes: number;
  width: number;
  height: number;
  color: string;
  caption: string;
  taken_at: string | null;
  camera: string | null;
  lens: string | null;
  settings: string | null;
  location: string | null;
  /** Tanggal pemotretan yang diisi manual (YYYY-MM-DD). Hanya untuk foto tanpa tanggal EXIF. */
  manual_taken_at: string | null;
  /** Koordinat tempat foto diambil: dari GPS EXIF atau dipilih di peta admin. */
  lat: number | null;
  lng: number | null;
  created_at: string;
}

/** Kolom yang boleh diedit dari admin. */
export type EditableField = 'caption' | 'camera' | 'location' | 'manual_taken_at';
export const EDITABLE_FIELDS: EditableField[] = ['caption', 'camera', 'location', 'manual_taken_at'];

/**
 * Tanggal yang ditampilkan: dari EXIF kalau ada, kalau tidak dari isian manual.
 * Foto tanpa keduanya tidak menampilkan tanggal (null).
 */
export function photoDate(p: Pick<Photo, 'taken_at' | 'manual_taken_at'>, locale = 'en-GB'): string | null {
  const opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' };
  if (p.taken_at) return new Date(p.taken_at).toLocaleDateString(locale, opts);
  if (p.manual_taken_at) return new Date(`${p.manual_taken_at}T00:00:00Z`).toLocaleDateString(locale, { ...opts, timeZone: 'UTC' });
  return null;
}

const g = globalThis as unknown as { __snapsDb?: DatabaseSync };

function open(): DatabaseSync {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(path.join(DATA_DIR, 'snaps.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS photos (
      id            TEXT PRIMARY KEY,
      original_key  TEXT NOT NULL,
      grid_key      TEXT NOT NULL,
      full_key      TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime          TEXT NOT NULL,
      size_bytes    INTEGER NOT NULL,
      width         INTEGER NOT NULL,
      height        INTEGER NOT NULL,
      color         TEXT NOT NULL,
      caption       TEXT NOT NULL DEFAULT '',
      taken_at      TEXT,
      camera        TEXT,
      lens          TEXT,
      settings      TEXT,
      created_at    TEXT NOT NULL
    );
  `);
  return db;
}

/** Migrasi ringan: tambahkan kolom baru ke database lama. Aman dijalankan berulang. */
function migrate(db: DatabaseSync): void {
  const cols = (db.prepare('PRAGMA table_info(photos)').all() as unknown as { name: string }[]).map((c) => c.name);
  if (!cols.includes('location')) db.exec('ALTER TABLE photos ADD COLUMN location TEXT');
  if (!cols.includes('manual_taken_at')) db.exec('ALTER TABLE photos ADD COLUMN manual_taken_at TEXT');
  if (!cols.includes('lat')) db.exec('ALTER TABLE photos ADD COLUMN lat REAL');
  if (!cols.includes('lng')) db.exec('ALTER TABLE photos ADD COLUMN lng REAL');
  if (!cols.includes('public_original_key')) {
    db.exec('ALTER TABLE photos ADD COLUMN public_original_key TEXT');
    // Foto lama: sudah dicek (13 Des 2026) tidak ada yang membawa GPS, jadi file aslinya aman ditampilkan
    db.exec('UPDATE photos SET public_original_key = original_key');
  }

  // Daftar device yang diisi sendiri dari admin
  db.exec(`
    CREATE TABLE IF NOT EXISTS devices (
      name       TEXT PRIMARY KEY COLLATE NOCASE,
      created_at TEXT NOT NULL
    );
  `);
}

export const db = (g.__snapsDb ??= open());
migrate(db);

export function listPhotos(): Photo[] {
  return db.prepare('SELECT * FROM photos ORDER BY created_at DESC').all() as unknown as Photo[];
}

export function getPhoto(id: string): Photo | undefined {
  return db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as unknown as Photo | undefined;
}

export function insertPhoto(p: Photo): void {
  db.prepare(
    `INSERT INTO photos (id, original_key, public_original_key, grid_key, full_key, original_name, mime, size_bytes,
       width, height, color, caption, taken_at, camera, lens, settings, location, manual_taken_at, lat, lng, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    p.id, p.original_key, p.public_original_key, p.grid_key, p.full_key, p.original_name, p.mime, p.size_bytes,
    p.width, p.height, p.color, p.caption, p.taken_at, p.camera, p.lens, p.settings, p.location, p.manual_taken_at, p.lat, p.lng, p.created_at,
  );
}

export function updatePhoto(id: string, fields: Partial<Record<EditableField, string | null>>): void {
  const entries = Object.entries(fields).filter(([k]) => EDITABLE_FIELDS.includes(k as EditableField));
  if (!entries.length) return;
  const sets = entries.map(([k]) => `${k} = ?`).join(', ');
  db.prepare(`UPDATE photos SET ${sets} WHERE id = ?`).run(...entries.map(([, v]) => v), id);
}

/** Simpan titik peta foto; null menghapusnya. */
export function setPhotoCoords(id: string, coords: { lat: number; lng: number } | null): void {
  db.prepare('UPDATE photos SET lat = ?, lng = ? WHERE id = ?').run(coords?.lat ?? null, coords?.lng ?? null, id);
}

/** Nilai unik yang pernah dipakai, untuk saran isian di admin. */
export function distinctValues(field: 'camera' | 'location'): string[] {
  return (
    db
      .prepare(`SELECT ${field} AS v, COUNT(*) AS n FROM photos WHERE ${field} IS NOT NULL AND ${field} != '' GROUP BY ${field} ORDER BY n DESC, v`)
      .all() as unknown as { v: string }[]
  ).map((r) => r.v);
}

export function listDevices(): string[] {
  return (db.prepare('SELECT name FROM devices ORDER BY name COLLATE NOCASE').all() as unknown as { name: string }[]).map(
    (r) => r.name,
  );
}

/** Mengembalikan false kalau device dengan nama itu sudah ada. */
export function addDevice(name: string): boolean {
  const res = db.prepare('INSERT OR IGNORE INTO devices (name, created_at) VALUES (?, ?)').run(name, new Date().toISOString());
  return res.changes > 0;
}

export function removeDevice(name: string): void {
  db.prepare('DELETE FROM devices WHERE name = ?').run(name);
}

export function deletePhotoRow(id: string): void {
  db.prepare('DELETE FROM photos WHERE id = ?').run(id);
}
