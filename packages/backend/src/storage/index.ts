import { DeleteObjectCommand, DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { LIMITS } from '@promisegraph/shared';
import { config } from '../config';
import { badRequest } from '../lib/errors';
import { newId } from '../lib/ids';

export interface PresignedUpload {
  uploadUrl: string;
  s3Key: string;
  headers: Record<string, string>;
  expiresInSeconds: number;
}

/** Uploaded source documents. Keys are always namespaced by user: uploads/<userId>/<id>/<file>. */
export interface ObjectStorage {
  readonly kind: 's3' | 'local-disk';
  presignUpload(userId: string, fileName: string, contentType: string): Promise<PresignedUpload>;
  readText(userId: string, key: string): Promise<string>;
  readBytes(userId: string, key: string): Promise<Uint8Array>;
  deleteObject(userId: string, key: string): Promise<void>;
  deleteUserUploads(userId: string): Promise<void>;
}

export function assertOwnedKey(userId: string, key: string) {
  if (!key.startsWith(`uploads/${userId}/`) || key.includes('..')) {
    throw badRequest('Invalid upload key');
  }
}

function safeFileName(name: string): string {
  return name.replace(/[^\w.\-]+/g, '_').slice(-120) || 'document.txt';
}

class S3Storage implements ObjectStorage {
  readonly kind = 's3' as const;
  private readonly s3 = new S3Client({ region: config.region });
  constructor(private readonly bucket: string) {}

  async presignUpload(userId: string, fileName: string, contentType: string) {
    const key = `uploads/${userId}/${newId()}/${safeFileName(fileName)}`;
    const cmd = new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType });
    const uploadUrl = await getSignedUrl(this.s3, cmd, { expiresIn: 300 });
    return { uploadUrl, s3Key: key, headers: { 'Content-Type': contentType }, expiresInSeconds: 300 };
  }

  async readText(userId: string, key: string) {
    assertOwnedKey(userId, key);
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if ((r.ContentLength ?? 0) > LIMITS.maxUploadBytes) throw badRequest('Uploaded file is too large');
    return (await r.Body?.transformToString('utf-8')) ?? '';
  }

  async readBytes(userId: string, key: string) {
    assertOwnedKey(userId, key);
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if ((r.ContentLength ?? 0) > LIMITS.maxImageUploadBytes) throw badRequest('Uploaded image is too large');
    const bytes = await r.Body?.transformToByteArray();
    if (!bytes) throw badRequest('Uploaded file is empty');
    return bytes;
  }

  async deleteObject(userId: string, key: string) {
    assertOwnedKey(userId, key);
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async deleteUserUploads(userId: string) {
    let ContinuationToken: string | undefined;
    do {
      const list = await this.s3.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: `uploads/${userId}/`, ContinuationToken }),
      );
      const objects = (list.Contents ?? []).map((o) => o.Key).filter((k): k is string => Boolean(k));
      if (objects.length) {
        await this.s3.send(
          new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: objects.map((Key) => ({ Key })) } }),
        );
      }
      ContinuationToken = list.NextContinuationToken;
    } while (ContinuationToken);
  }
}

/** Local-development stand-in for S3: files under <dataDir>/uploads, uploaded via PUT to the local server. */
export class LocalDiskStorage implements ObjectStorage {
  readonly kind = 'local-disk' as const;
  private readonly root: string;
  constructor(dataDir: string) {
    this.root = resolve(dataDir);
  }

  pathFor(key: string): string {
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root + sep)) throw badRequest('Invalid upload key');
    return p;
  }

  async presignUpload(userId: string, fileName: string, contentType: string) {
    const key = `uploads/${userId}/${newId()}/${safeFileName(fileName)}`;
    return {
      uploadUrl: `${config.publicBaseUrl}/local-uploads/${encodeURIComponent(key)}`,
      s3Key: key,
      headers: { 'Content-Type': contentType },
      expiresInSeconds: 300,
    };
  }

  writeUpload(key: string, body: Buffer) {
    if (body.length > LIMITS.maxUploadBytes) throw badRequest('Uploaded file is too large');
    const p = this.pathFor(key);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, body);
  }

  async readText(userId: string, key: string) {
    assertOwnedKey(userId, key);
    const p = this.pathFor(key);
    if (!existsSync(p)) throw badRequest('Uploaded document not found');
    return readFileSync(p, 'utf8');
  }

  async readBytes(userId: string, key: string) {
    assertOwnedKey(userId, key);
    const p = this.pathFor(key);
    if (!existsSync(p)) throw badRequest('Uploaded file not found');
    return new Uint8Array(readFileSync(p));
  }

  async deleteObject(userId: string, key: string) {
    assertOwnedKey(userId, key);
    rmSync(this.pathFor(key), { force: true });
  }

  async deleteUserUploads(userId: string) {
    const dir = resolve(this.root, 'uploads', userId);
    if (!dir.startsWith(this.root + sep)) throw badRequest('Invalid upload path');
    rmSync(dir, { recursive: true, force: true });
  }
}

let instance: ObjectStorage | null = null;
export function getStorage(): ObjectStorage {
  if (!instance) {
    if (config.fileStorage === 's3') {
      if (!config.uploadBucket) throw new Error('UPLOAD_BUCKET is required when FILE_STORAGE=s3');
      instance = new S3Storage(config.uploadBucket);
    } else {
      instance = new LocalDiskStorage(config.localDataDir);
    }
  }
  return instance;
}
