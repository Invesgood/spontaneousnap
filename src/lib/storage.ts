import fs from 'node:fs/promises';
import path from 'node:path';
import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import {
  DATA_DIR,
  R2_ACCOUNT_ID,
  R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY,
  R2_BUCKET,
  R2_PUBLIC_URL,
} from 'astro:env/server';

export interface PutOptions {
  contentType: string;
  /** Nama file saat diunduh (untuk file asli). */
  downloadName?: string;
}

export interface Storage {
  kind: 'r2' | 'local';
  put(key: string, body: Buffer, opts: PutOptions): Promise<void>;
  remove(key: string): Promise<void>;
  /** Baca file langsung dari penyimpanan (untuk file privat). Null kalau tidak ada. */
  get(key: string): Promise<{ body: ReadableStream; size?: number } | null>;
  url(key: string): string;
}

const IMMUTABLE = 'public, max-age=31536000, immutable';

/** Awalan kunci untuk file yang tidak boleh diakses publik (file asli yang membawa data lokasi). */
export const PRIVATE_PREFIX = 'private/';

export const MEDIA_DIR = path.resolve(DATA_DIR, 'media');

function createR2(): Storage {
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID!, secretAccessKey: R2_SECRET_ACCESS_KEY! },
  });
  const base = R2_PUBLIC_URL!.replace(/\/+$/, '');
  return {
    kind: 'r2',
    async put(key, body, { contentType, downloadName }) {
      await client.send(
        new PutObjectCommand({
          Bucket: R2_BUCKET,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: IMMUTABLE,
          ContentDisposition: downloadName
            ? `inline; filename*=UTF-8''${encodeURIComponent(downloadName)}`
            : undefined,
        }),
      );
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }));
    },
    async get(key) {
      try {
        const res = await client.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: key }));
        if (!res.Body) return null;
        return { body: res.Body.transformToWebStream(), size: res.ContentLength };
      } catch {
        return null;
      }
    },
    url: (key) => `${base}/${key}`,
  };
}

function createLocal(): Storage {
  return {
    kind: 'local',
    async put(key, body) {
      const file = path.join(MEDIA_DIR, key);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, body);
    },
    async remove(key) {
      await fs.rm(path.join(MEDIA_DIR, key), { force: true });
    },
    async get(key) {
      const file = path.resolve(MEDIA_DIR, key);
      if (!file.startsWith(MEDIA_DIR + path.sep)) return null;
      try {
        const stat = await fs.stat(file);
        if (!stat.isFile()) return null;
        return { body: Readable.toWeb(createReadStream(file)) as ReadableStream, size: stat.size };
      } catch {
        return null;
      }
    },
    url: (key) => `/media/${key}`,
  };
}

const useR2 = Boolean(R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET && R2_PUBLIC_URL);

export const storage: Storage = useR2 ? createR2() : createLocal();
