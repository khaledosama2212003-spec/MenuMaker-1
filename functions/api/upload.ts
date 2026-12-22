import {
  setCloudflareEnv,
  setD1Database,
  type CloudflareEnv as ServerCloudflareEnv,
  type D1Database as ServerD1Database,
} from '../../server/d1';
import {
  getR2Bucket,
  setR2Bucket,
  type R2Bucket as ServerR2Bucket,
} from '../../server/r2';

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface R2HTTPMetadata {
  contentType?: string;
  cacheControl?: string;
}

interface R2Bucket {
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | Uint8Array | string | ReadableStream | Blob | null,
    options?: { httpMetadata?: R2HTTPMetadata; customMetadata?: Record<string, string> }
  ): Promise<unknown>;
}

interface CloudflareEnv {
  DB?: D1Database;
  BUCKET?: R2Bucket;
  SESSION_SECRET?: string;
}

interface PagesEventContext {
  request: Request;
  env: CloudflareEnv;
}

const SESSION_COOKIE_NAME = 'mm_admin_session';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_EXT_MIME = new Map<string, string>([
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
]);

const ALLOWED_MIME_EXT = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
]);

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Uint8Array {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function hmacSha256Base64Url(secret: string, data: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return base64UrlEncode(new Uint8Array(sig));
}

function getCookieValue(request: Request, name: string): string {
  const header = request.headers.get('Cookie') || '';
  if (!header) return '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return '';
}

function verifyMutationOrigin(request: Request): boolean {
  if (request.headers.get('X-Requested-With')) return true;
  const origin = request.headers.get('Origin') || '';
  if (!origin) return true;
  try {
    return new URL(origin).host.toLowerCase() === new URL(request.url).host.toLowerCase();
  } catch {
    return false;
  }
}

async function verifyAdminToken(
  token: string,
  env: CloudflareEnv
): Promise<boolean> {
  if (!token || !token.includes('.')) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  try {
    let secret = String(env.SESSION_SECRET || '').trim();
    if (!secret && env.DB) {
      const secretRow = await env.DB
        .prepare(`SELECT value FROM admin_credentials WHERE key = 'session_signing_secret' LIMIT 1`)
        .first<{ value?: string | null }>();
      secret = secretRow?.value ? String(secretRow.value) : '';
    }
    if (!secret) return false;

    const expectedSig = await hmacSha256Base64Url(secret, payload);
    const enc = new TextEncoder();
    if (!timingSafeEqualBytes(enc.encode(sig), enc.encode(expectedSig))) {
      return false;
    }

    const decoded = JSON.parse(new TextDecoder().decode(base64UrlDecode(payload))) as {
      role?: string;
      exp?: number;
      email?: string;
      sv?: number;
    };

    if (decoded.role !== 'owner' && decoded.role !== 'admin') return false;
    if (!decoded.exp || decoded.exp < Date.now()) return false;

    if (env.DB) {
      const svRow = await env.DB
        .prepare(`SELECT value FROM admin_credentials WHERE key = 'session_version' LIMIT 1`)
        .first<{ value?: string | null }>();
      const currentVersion = Number(svRow?.value || '1');
      if (Number.isFinite(currentVersion) && Number(decoded.sv || 1) !== Math.floor(currentVersion)) {
        return false;
      }

      const ownerRow =
        (await env.DB
          .prepare(`SELECT email FROM users WHERE role = 'owner' LIMIT 1`)
          .first<{ email?: string | null }>()
          .catch(() => null)) ||
        (await env.DB
          .prepare(`SELECT email FROM admins WHERE role = 'owner' LIMIT 1`)
          .first<{ email?: string | null }>()
          .catch(() => null));
      const ownerEmail = ownerRow?.email ? String(ownerRow.email).trim().toLowerCase() : '';
      if (ownerEmail && decoded.email && ownerEmail !== decoded.email.toLowerCase()) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

async function requireAdminAuth(
  request: Request,
  env: CloudflareEnv
): Promise<Response | null> {
  const authHeader = request.headers.get('Authorization') || '';
  const m = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearer = m?.[1]?.trim() || '';

  if (bearer && (await verifyAdminToken(bearer, env))) {
    return null;
  }

  const cookieToken = getCookieValue(request, SESSION_COOKIE_NAME);
  if (cookieToken) {
    if (!verifyMutationOrigin(request)) {
      return Response.json({ error: 'Cross-site request rejected' }, { status: 403 });
    }
    if (await verifyAdminToken(cookieToken, env)) {
      return null;
    }
  }

  return Response.json({ error: 'Unauthorized: owner access required' }, { status: 401 });
}

export const onRequestPost = async (
  context: PagesEventContext
): Promise<Response> => {
  const { request } = context;
  const env: CloudflareEnv = context.env || {};
  setCloudflareEnv(env as unknown as ServerCloudflareEnv);
  setD1Database((env.DB as unknown as ServerD1Database) ?? null);
  setR2Bucket((env.BUCKET as unknown as ServerR2Bucket) ?? null);

  const denied = await requireAdminAuth(request, env);
  if (denied) return denied;

  const bucket =
    env.BUCKET ||
    (getR2Bucket(env as unknown as { BUCKET?: ServerR2Bucket }) as unknown as R2Bucket | null);
  if (!bucket) {
    return Response.json(
      { error: 'Cloudflare R2 binding (BUCKET) is not configured' },
      { status: 503 }
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: 'Invalid multipart form data' }, { status: 400 });
  }

  const rawFile = form.get('file');
  if (!rawFile || typeof rawFile !== 'object' || !('arrayBuffer' in rawFile)) {
    return Response.json({ error: 'No file' }, { status: 400 });
  }

  const file = rawFile as File;
  const rawExt = file.name.split('.').pop()?.toLowerCase() || '';
  const rawMime = (file.type || '').trim().toLowerCase();

  const extFromMime = rawMime ? ALLOWED_MIME_EXT.get(rawMime) : undefined;
  const extFromName = ALLOWED_EXT_MIME.has(rawExt)
    ? rawExt === 'jpeg'
      ? 'jpg'
      : rawExt
    : undefined;

  // Reject any disallowed MIME type (e.g., svg, pdf, html, video) or disallowed extension
  if ((rawMime && !extFromMime) || (!extFromMime && !extFromName)) {
    return Response.json(
      { error: 'Only jpg, png, webp, and gif images are allowed' },
      { status: 400 }
    );
  }

  const ext = extFromMime || extFromName!;
  const contentType = ALLOWED_EXT_MIME.get(ext) || 'image/jpeg';

  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
    return Response.json(
      { error: 'Image size must not exceed 5MB' },
      { status: 400 }
    );
  }

  const bytes = await file.arrayBuffer();
  if (bytes.byteLength <= 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
    return Response.json(
      { error: 'Image size must not exceed 5MB' },
      { status: 400 }
    );
  }

  const key = `${Date.now()}-${crypto.randomUUID()}.${ext}`;

  await bucket.put(key, bytes, {
    httpMetadata: {
      contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    },
  });

  return Response.json({ url: `/api/files/${key}`, key });
};
