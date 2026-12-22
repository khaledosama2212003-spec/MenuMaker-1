import crypto from 'crypto';
import fs from 'fs';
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

let activeR2Bucket: R2Bucket | null = null;

function getGlobalR2Bucket(): R2Bucket | null {
  const g = globalThis as unknown as {
    __CF_ENV__?: { IMAGES?: R2Bucket };
    env?: { IMAGES?: R2Bucket };
    IMAGES?: R2Bucket;
  };
  if (g.__CF_ENV__?.IMAGES) return g.__CF_ENV__.IMAGES;
  if (g.env?.IMAGES) return g.env.IMAGES;
  if (g.IMAGES) return g.IMAGES;
  return null;
}

export function setR2Bucket(bucket: R2Bucket | null): void {
  activeR2Bucket = bucket;
}

export function getR2Bucket(env?: { IMAGES?: R2Bucket }): R2Bucket | null {
  if (env?.IMAGES) return env.IMAGES;
  if (activeR2Bucket) return activeR2Bucket;
  return getGlobalR2Bucket();
}

export function isR2Configured(env?: { IMAGES?: R2Bucket }): boolean {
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

function getLocalMediaRoot(): string {
  const preferTmp = process.env.VERCEL === '1' || process.env.VERCEL === 'true';
  const root = preferTmp
    ? '/tmp/r2_media'
    : path.resolve(process.cwd(), '.data', 'r2_media');
  if (!fs.existsSync(root)) {
    fs.mkdirSync(root, { recursive: true });
  }
  return path.resolve(root);
}

function resolveLocalMediaFile(folder: MediaFolder, filename: string): string | null {
  const root = getLocalMediaRoot();
  const folderDir = path.resolve(root, folder);
  const filePath = path.resolve(folderDir, filename);
  if (!filePath.startsWith(root + path.sep)) return null;
  return filePath;
}

export async function putMediaObject(
  key: string,
  bytes: Uint8Array,
  contentType: string
): Promise<{ storage: 'r2' | 'local'; key: string }> {
  const parsed = parseMediaKey(key);
  if (!parsed) {
    throw new Error('Invalid media key');
  }
  const normalizedKey = `${parsed.folder}/${parsed.filename}`;
  const bucket = getR2Bucket();
  if (bucket) {
    await bucket.put(normalizedKey, bytes, {
      httpMetadata: {
        contentType,
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });
    return { storage: 'r2', key: normalizedKey };
  }

  // Local preview fallback ONLY when Cloudflare R2 (env.IMAGES) is not bound
  const filePath = resolveLocalMediaFile(parsed.folder, parsed.filename);
  if (!filePath) throw new Error('Invalid local media path');
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(bytes));
  return { storage: 'local', key: normalizedKey };
}

export async function getMediaObject(
  folderRaw: string,
  filenameRaw: string
): Promise<{ bytes: Buffer; contentType: string } | null> {
  if (!isValidMediaFolder(folderRaw)) return null;
  const filename = sanitizeMediaFilename(filenameRaw);
  if (!filename) return null;
  const key = `${folderRaw}/${filename}`;
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const fallbackMime = EXTENSION_TO_MIME.get(ext) || 'application/octet-stream';

  const bucket = getR2Bucket();
  if (bucket) {
    const obj = await bucket.get(key);
    if (!obj) return null;
    const arrBuf = await obj.arrayBuffer();
    return {
      bytes: Buffer.from(arrBuf),
      contentType: obj.httpMetadata?.contentType || fallbackMime,
    };
  }

  const filePath = resolveLocalMediaFile(folderRaw, filename);
  if (!filePath || !fs.existsSync(filePath)) return null;
  return {
    bytes: fs.readFileSync(filePath),
    contentType: fallbackMime,
  };
}

export async function deleteMediaObject(key: string): Promise<boolean> {
  const parsed = parseMediaKey(key);
  if (!parsed) return false;
  const normalizedKey = `${parsed.folder}/${parsed.filename}`;
  const bucket = getR2Bucket();
  if (bucket) {
    await bucket.delete(normalizedKey);
    return true;
  }

  const filePath = resolveLocalMediaFile(parsed.folder, parsed.filename);
  if (filePath && fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
    return true;
  }
  return false;
}
