import crypto from 'crypto';
import path from 'path';

// Minimal Cloudflare R2 runtime interfaces (zero external dependencies)
export interface R2HTTPMetadata {
  contentType?: string;
  cacheControl?: string;
}

export interface R2PutOptions {
  httpMetadata?: R2HTTPMetadata;
  customMetadata?: Record<string, string>;
}

export interface R2ObjectBody {
  key: string;
  size: number;
  httpMetadata?: R2HTTPMetadata;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2Bucket {
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | Uint8Array | string | ReadableStream | Blob | null,
    options?: R2PutOptions
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
  delete(keys: string | string[]): Promise<void>;
}

export const ALLOWED_MEDIA_FOLDERS = ['uploads', 'avatars', 'products'] as const;
export type MediaFolder = (typeof ALLOWED_MEDIA_FOLDERS)[number];

const ALLOWED_MIME_EXTENSIONS = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['image/avif', 'avif'],
  ['video/mp4', 'mp4'],
  ['video/webm', 'webm'],
  ['video/quicktime', 'mov'],
]);

const EXTENSION_TO_MIME = new Map<string, string>([
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
  ['avif', 'image/avif'],
  ['mp4', 'video/mp4'],
  ['webm', 'video/webm'],
  ['mov', 'video/quicktime'],
]);

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB

import { getCloudflareEnv } from './d1.js';

const R2_NOT_CONFIGURED_ERROR =
  'Cloudflare R2 binding (BUCKET) is not configured. Bind your R2 bucket as BUCKET in Cloudflare Pages/Workers settings.';

let activeR2Bucket: R2Bucket | null = null;

function getGlobalR2Bucket(): R2Bucket | null {
  const g = globalThis as unknown as {
    __CF_ENV__?: { BUCKET?: R2Bucket };
    env?: { BUCKET?: R2Bucket };
    BUCKET?: R2Bucket;
  };
  if (g.__CF_ENV__?.BUCKET) return g.__CF_ENV__.BUCKET;
  if (g.env?.BUCKET) return g.env.BUCKET;
  if (g.BUCKET) return g.BUCKET;
  return null;
}

export function setR2Bucket(bucket: R2Bucket | null): void {
  activeR2Bucket = bucket;
}

export function getR2Bucket(env?: { BUCKET?: R2Bucket }): R2Bucket | null {
  if (env?.BUCKET) return env.BUCKET;
  if (activeR2Bucket) return activeR2Bucket;
  const cfEnv = getCloudflareEnv();
  if (cfEnv?.BUCKET) return cfEnv.BUCKET as R2Bucket;
  return getGlobalR2Bucket();
}

export function isR2Configured(env?: { BUCKET?: R2Bucket }): boolean {
  return Boolean(getR2Bucket(env));
}

export function isValidMediaFolder(folder: string): folder is MediaFolder {
  return (ALLOWED_MEDIA_FOLDERS as readonly string[]).includes(folder);
}

export function sanitizeMediaFilename(filename: string): string | null {
  const base = path.basename(String(filename || '').trim());
  if (!base || base.length > 160 || base.includes('..')) return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(base)) return null;
  const ext = base.split('.').pop()?.toLowerCase() || '';
  if (!EXTENSION_TO_MIME.has(ext)) return null;
  return base;
}

export function validateAndBuildMediaKey(params: {
  folder: string;
  mimeType: string;
  filenameHint?: string;
  byteLength: number;
}): { ok: true; key: string; folder: MediaFolder; filename: string; contentType: string } | { ok: false; error: string } {
  const folder = String(params.folder || 'uploads').trim().toLowerCase();
  if (!isValidMediaFolder(folder)) {
    return { ok: false, error: 'Invalid media folder' };
  }
  const normalizedMime = String(params.mimeType || '').trim().toLowerCase();
  const ext = ALLOWED_MIME_EXTENSIONS.get(normalizedMime);
  if (!ext) {
    return { ok: false, error: `Unsupported file type: ${normalizedMime || 'unknown'}` };
  }
  const isVideo = normalizedMime.startsWith('video/');
  const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (params.byteLength <= 0 || params.byteLength > maxBytes) {
    return {
      ok: false,
      error: isVideo
        ? 'Video exceeds maximum allowed size (25MB)'
        : 'Image exceeds maximum allowed size (10MB)',
    };
  }

  const rawHint = path
    .basename(String(params.filenameHint || 'media').trim())
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  const safeStem = rawHint || 'media';
  const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const filename = `${safeStem}-${unique}.${ext}`;
  const key = `${folder}/${filename}`;
  return {
    ok: true,
    key,
    folder,
    filename,
    contentType: normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime,
  };
}

export function parseMediaKey(key: string): { folder: MediaFolder; filename: string } | null {
  const clean = String(key || '').trim().replace(/^\/+/, '');
  const parts = clean.split('/');
  if (parts.length !== 2) return null;
  const [folder, rawFile] = parts;
  if (!isValidMediaFolder(folder)) return null;
  const filename = sanitizeMediaFilename(rawFile);
  if (!filename) return null;
  return { folder, filename };
}

export async function putMediaObject(
  key: string,
  bytes: Uint8Array,
  contentType: string,
  env?: { BUCKET?: R2Bucket }
): Promise<{ storage: 'r2'; key: string }> {
  const parsed = parseMediaKey(key);
  if (!parsed) {
    throw new Error('Invalid media key');
  }
  const normalizedKey = `${parsed.folder}/${parsed.filename}`;
  const bucket = getR2Bucket(env);
  if (!bucket) {
    throw new Error(R2_NOT_CONFIGURED_ERROR);
  }
  await bucket.put(normalizedKey, bytes, {
    httpMetadata: {
      contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    },
  });
  return { storage: 'r2', key: normalizedKey };
}

export async function getMediaObject(
  folderRaw: string,
  filenameRaw: string,
  env?: { BUCKET?: R2Bucket }
): Promise<{ bytes: Buffer; contentType: string } | null> {
  if (!isValidMediaFolder(folderRaw)) return null;
  const filename = sanitizeMediaFilename(filenameRaw);
  if (!filename) return null;
  const key = `${folderRaw}/${filename}`;
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const fallbackMime = EXTENSION_TO_MIME.get(ext) || 'application/octet-stream';

  const bucket = getR2Bucket(env);
  if (!bucket) {
    throw new Error(R2_NOT_CONFIGURED_ERROR);
  }
  const obj = await bucket.get(key);
  if (!obj) return null;
  const arrBuf = await obj.arrayBuffer();
  return {
    bytes: Buffer.from(arrBuf),
    contentType: obj.httpMetadata?.contentType || fallbackMime,
  };
}

export async function deleteMediaObject(
  key: string,
  env?: { BUCKET?: R2Bucket }
): Promise<boolean> {
  const parsed = parseMediaKey(key);
  if (!parsed) return false;
  const normalizedKey = `${parsed.folder}/${parsed.filename}`;
  const bucket = getR2Bucket(env);
  if (!bucket) {
    throw new Error(R2_NOT_CONFIGURED_ERROR);
  }
  await bucket.delete(normalizedKey);
  return true;
}
