// Independent per-restaurant hero video storage in IndexedDB + Cloudflare R2 upload
import { uploadMediaToR2 } from './r2Media';

const DB_NAME = 'menu_maker_hero_videos_v1';
const STORE_NAME = 'hero_videos';

export const DEFAULT_HERO_FOOD_IMAGE =
  '/src/assets/images/menuhub_hero_dining_1796323799742.jpg';

function openHeroVideoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function resolveRestaurantVideoKey(menu: {
  id?: string;
  shortCode?: string;
}): string {
  return (menu.id || menu.shortCode || 'default-menu').trim();
}

export async function saveHeroVideoBlob(
  restaurantKey: string,
  blob: Blob
): Promise<string> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const db = await openHeroVideoDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(blob, restaurantKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback to in-memory object URL if IndexedDB is restricted
  }
  return objectUrl;
}

export async function loadHeroVideoUrl(
  restaurantKey: string
): Promise<string | null> {
  if (!restaurantKey) return null;
  try {
    const db = await openHeroVideoDb();
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(restaurantKey);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
    if (!blob) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export async function deleteHeroVideoBlob(
  restaurantKey: string
): Promise<void> {
  if (!restaurantKey) return;
  try {
    const db = await openHeroVideoDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(restaurantKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export async function uploadHeroVideoToR2(
  file: Blob,
  filename = `hero-video-${Date.now()}.mp4`
): Promise<{ secure_url: string; public_id: string } | null> {
  try {
    const uploaded = await uploadMediaToR2(file, 'uploads', filename);
    return {
      secure_url: uploaded.secure_url,
      public_id: uploaded.public_id,
    };
  } catch {
    return null;
  }
}

export async function processHeroVideoFile(
  file: File,
  onProgress?: (pct: number) => void
): Promise<{ blob: Blob; durationSec: number; sizeMb: number }> {
  onProgress?.(15);
  const sizeMb = Number((file.size / (1024 * 1024)).toFixed(2));

  const durationSec = await new Promise<number>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.playsInline = true;
    v.onloadedmetadata = () => {
      const dur = Number.isFinite(v.duration) ? Math.round(v.duration) : 8;
      URL.revokeObjectURL(url);
      resolve(dur);
    };
    v.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('تعذر قراءة ملف الفيديو، يرجى اختيار MP4 أو MOV صالح'));
    };
    v.src = url;
  });

  onProgress?.(55);

  // Compress in-browser if > 6MB and browser supports captureStream + MediaRecorder
  if (
    file.size > 6 * 1024 * 1024 &&
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  ) {
    try {
      const mimeType =
        MediaRecorder.isTypeSupported('video/mp4')
          ? 'video/mp4'
          : MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
          ? 'video/webm;codecs=vp9'
          : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';

      if (mimeType) {
        const tempUrl = URL.createObjectURL(file);
        const compressedBlob = await new Promise<Blob>((resolve, reject) => {
          const video = document.createElement('video');
          video.src = tempUrl;
          video.muted = true;
          video.playsInline = true;

          const canvas = document.createElement('canvas');
          canvas.width = 1280;
          canvas.height = 720;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas unavailable'));
            return;
          }

          const stream = canvas.captureStream(24);
          const recorder = new MediaRecorder(stream, {
            mimeType,
            videoBitsPerSecond: 2_000_000,
          });
          const chunks: BlobPart[] = [];
          recorder.ondataavailable = (ev) => {
            if (ev.data.size > 0) chunks.push(ev.data);
          };
          recorder.onstop = () => {
            resolve(new Blob(chunks, { type: mimeType }));
          };
          recorder.onerror = () => reject(new Error('Compression failed'));

          const maxMs = Math.min(durationSec * 1000, 12000);
          let rafId = 0;
          const startedAt = performance.now();

          const step = () => {
            const elapsed = performance.now() - startedAt;
            onProgress?.(Math.min(92, 55 + Math.round((elapsed / maxMs) * 37)));
            ctx.drawImage(video, 0, 0, 1280, 720);
            if (!video.paused && !video.ended && elapsed < maxMs) {
              rafId = requestAnimationFrame(step);
            } else {
              cancelAnimationFrame(rafId);
              video.pause();
              if (recorder.state !== 'inactive') recorder.stop();
            }
          };

          video.onplay = () => {
            recorder.start(250);
            rafId = requestAnimationFrame(step);
          };
          video.play().catch(reject);
        });
        URL.revokeObjectURL(tempUrl);
        if (compressedBlob.size > 0 && compressedBlob.size < file.size) {
          onProgress?.(100);
          return {
            blob: compressedBlob,
            durationSec: Math.min(12, Math.max(3, durationSec)),
            sizeMb: Number((compressedBlob.size / (1024 * 1024)).toFixed(2)),
          };
        }
      }
    } catch {
      // Safe fallback to original file
    }
  }

  onProgress?.(100);
  return { blob: file, durationSec, sizeMb };
}
