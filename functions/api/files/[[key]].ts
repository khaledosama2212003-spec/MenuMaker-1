import {
  getR2Bucket,
  setR2Bucket,
  type R2Bucket as ServerR2Bucket,
} from '../../../server/r2';

interface R2HTTPMetadata {
  contentType?: string;
  cacheControl?: string;
}

interface R2ObjectBody {
  body: ReadableStream<Uint8Array> | null;
  httpMetadata?: R2HTTPMetadata;
}

interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
}

interface CloudflareEnv {
  BUCKET?: R2Bucket;
}

interface PagesEventContext {
  env: CloudflareEnv;
  params: { key?: string | string[] };
}

const EXT_TO_MIME = new Map<string, string>([
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
]);

export const onRequestGet = async (
  context: PagesEventContext
): Promise<Response> => {
  const { params } = context;
  const env: CloudflareEnv = context.env || {};
  setR2Bucket((env.BUCKET as unknown as ServerR2Bucket) ?? null);

  const bucket =
    env.BUCKET ||
    (getR2Bucket(env as unknown as { BUCKET?: ServerR2Bucket }) as unknown as R2Bucket | null);
  if (!bucket) {
    return Response.json(
      { error: 'Cloudflare R2 binding (BUCKET) is not configured' },
      { status: 503 }
    );
  }

  const parts = Array.isArray(params.key)
    ? params.key
    : params.key
    ? [params.key]
    : [];

  if (
    parts.length === 0 ||
    parts.some((p) => !p || p === '.' || p === '..' || p.includes('\\') || /[\x00-\x1f]/.test(p))
  ) {
    return new Response('Invalid file key', { status: 400 });
  }

  const key = parts.join('/');
  const object = await bucket.get(key);
  if (!object || !object.body) {
    return new Response('Not found', { status: 404 });
  }

  const ext = key.split('.').pop()?.toLowerCase() || '';
  const contentType =
    object.httpMetadata?.contentType ||
    EXT_TO_MIME.get(ext) ||
    'application/octet-stream';

  return new Response(object.body, {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};
