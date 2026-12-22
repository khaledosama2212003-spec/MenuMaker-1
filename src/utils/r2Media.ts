import { getAdminAuthHeaders } from './apiClient';

export type MediaFolder = 'uploads' | 'avatars' | 'products';

export interface MediaUploadResult {
  secure_url: string;
  optimized_url: string;
  public_id: string;
  folder: MediaFolder;
  bytes?: number;
  contentType?: string;
}

/**
 * Pass-through URL helper for Cloudflare R2 media URLs and existing external image URLs.
 */
export function normalizeMediaUrl(
  url: string | undefined | null,
  _width?: number
): string {
  return (url || '').trim();
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read media file'));
    reader.readAsDataURL(blob);
  });
}

export async function uploadMediaToR2(
  fileOrDataUrl: Blob | File | string,
  folder: MediaFolder = 'uploads',
  filenameHint?: string
): Promise<MediaUploadResult> {
  const dataUrl =
    typeof fileOrDataUrl === 'string'
      ? fileOrDataUrl
      : await blobToDataUrl(fileOrDataUrl);

  const fileName =
    filenameHint ||
    (fileOrDataUrl instanceof File ? fileOrDataUrl.name : 'media');

  const contentType =
    typeof fileOrDataUrl === 'string'
      ? undefined
      : fileOrDataUrl.type || undefined;

  const res = await fetch('/api/media/upload', {
    method: 'POST',
    credentials: 'include',
    headers: getAdminAuthHeaders({
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    }),
    body: JSON.stringify({
      dataUrl,
      folder,
      filename: fileName,
      contentType,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<MediaUploadResult> & {
    ok?: boolean;
    error?: string;
  };
  if (!res.ok || !data.secure_url || !data.public_id) {
    throw new Error(data.error || 'فشل رفع الملف على Cloudflare R2');
  }

  return {
    secure_url: data.secure_url,
    optimized_url: data.optimized_url || data.secure_url,
    public_id: data.public_id,
    folder: (data.folder as MediaFolder) || folder,
    bytes: data.bytes,
    contentType: data.contentType,
  };
}

export async function deleteMediaAndDb(publicId: string | undefined): Promise<void> {
  if (!publicId) return;
  try {
    await fetch('/api/images/delete', {
      method: 'POST',
      credentials: 'include',
      headers: getAdminAuthHeaders({
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      }),
      body: JSON.stringify({ public_id: publicId }),
    });
  } catch {
    // Non-blocking cleanup
  }
}
