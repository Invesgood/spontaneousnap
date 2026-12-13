import fs from 'node:fs/promises';
import path from 'node:path';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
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
  url(key: string): string;
}

const IMMUTABLE = 'public, max-age=31536000, immutable';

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
    url: (key) => `/media/${key}`,
  };
}

const useR2 = Boolean(R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET && R2_PUBLIC_URL);

export const storage: Storage = useR2 ? createR2() : createLocal();
