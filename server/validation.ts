// Shared deterministic validation & normalization helpers
// Zero Node/DOM globals — safe on Cloudflare Workers, Node/Express, and Vite Browser bundles.

export function toEnglishDigits(input: string): string {
  return String(input || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeEgyptianMobileDigits(raw: string): string {
  let digits = toEnglishDigits(raw).replace(/\D/g, '');
  if (!digits) return '';

  // Handle pasted international prefixes (+20 / 0020 / 201...)
  if (digits.startsWith('0020')) {
    const rest = digits.slice(4);
    digits = rest.startsWith('0') ? rest : `0${rest}`;
  } else if (digits.startsWith('20') && digits.length >= 12) {
    const rest = digits.slice(2);
    digits = rest.startsWith('0') ? rest : `0${rest}`;
  }

  return digits;
}

function normalizeEgyptianLandlineDigits(raw: string): string {
  let digits = toEnglishDigits(raw).replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith('0020')) {
    const rest = digits.slice(4);
    digits = rest.startsWith('0') ? rest : `0${rest}`;
  } else if (digits.startsWith('20') && digits.length >= 11) {
    const rest = digits.slice(2);
    digits = rest.startsWith('0') ? rest : `0${rest}`;
  }

  return digits;
}

export function sanitizeEgyptianMobileInput(raw: string): string {
  return normalizeEgyptianMobileDigits(raw).slice(0, 11);
}

export function sanitizeEgyptianLandlineInput(raw: string): string {
  return normalizeEgyptianLandlineDigits(raw).slice(0, 11);
}

const EGYPTIAN_MOBILE_REGEX = /^01[0125]\d{8}$/;
const EGYPTIAN_LANDLINE_REGEX = /^0[1-9]\d{7,9}$/;

export function validateEgyptianMobile(
  raw: string,
  options: { required: boolean; labelAr?: string; labelEn?: string }
): { ok: true; value: string } | { ok: false; error: string } {
  const normalized = normalizeEgyptianMobileDigits(raw);
  if (!normalized) {
    if (options.required) {
      return {
        ok: false,
        error: `${options.labelAr || 'رقم الموبايل'} مطلوب (11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015)`,
      };
    }
    return { ok: true, value: '' };
  }

  if (!EGYPTIAN_MOBILE_REGEX.test(normalized)) {
    return {
      ok: false,
      error: `${options.labelAr || 'رقم الموبايل'} غير صحيح — يجب أن يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015`,
    };
  }

  return { ok: true, value: normalized };
}

export function validateEgyptianLandline(
  raw: string
): { ok: true; value: string } | { ok: false; error: string } {
  const normalized = normalizeEgyptianLandlineDigits(raw);
  if (!normalized) {
    return { ok: true, value: '' };
  }

  if (!EGYPTIAN_LANDLINE_REGEX.test(normalized)) {
    return {
      ok: false,
      error: 'رقم التليفون الأرضي غير صحيح — يجب أن يكون من 9 إلى 11 رقم ويبدأ بكود المحافظة (مثل 02 أو 040)',
    };
  }

  return { ok: true, value: normalized };
}

export function buildEgyptWhatsAppUrlFromMobile(mobile: string): string {
  const normalized = normalizeEgyptianMobileDigits(mobile);
  if (!EGYPTIAN_MOBILE_REGEX.test(normalized)) return '';
  return `https://wa.me/20${normalized.slice(1)}`;
}

// Strict Google Maps URL validator:
// - Empty string is allowed (optional)
// - Must start with https://
// - Host/path must match recognized Google Maps domains:
//   google.com/maps, www.google.com/maps, google.<tld>/maps,
//   maps.google.com, maps.google.<tld>, maps.app.goo.gl, goo.gl/maps
const GOOGLE_DOMAIN_REGEX = /^(?:www\.)?google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/i;
const MAPS_SUBDOMAIN_REGEX = /^maps\.google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/i;

export function validateGoogleMapsUrl(
  raw: unknown
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) {
    return { ok: true, url: '' };
  }

  if (!trimmed.toLowerCase().startsWith('https://')) {
    return {
      ok: false,
      error: 'لينك جوجل مابس يجب أن يبدأ بـ https:// ويكون من دومينات خرائط جوجل المعروفة',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'صيغة لينك جوجل مابس غير صالحة',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: 'لينك جوجل مابس يجب أن يبدأ بـ https://',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();

  const isMapsAppShort = host === 'maps.app.goo.gl' && path.length > 1;
  const isGooGlMaps = host === 'goo.gl' && (path === '/maps' || path.startsWith('/maps/'));
  const isMapsSubdomain = MAPS_SUBDOMAIN_REGEX.test(host);
  const isGoogleMapsPath =
    GOOGLE_DOMAIN_REGEX.test(host) && (path === '/maps' || path.startsWith('/maps/'));

  if (!isMapsAppShort && !isGooGlMaps && !isMapsSubdomain && !isGoogleMapsPath) {
    return {
      ok: false,
      error:
        'الرابط غير مدعوم — يرجى إدخال رابط خرائط جوجل يبدأ بـ https:// (مثل google.com/maps أو maps.google.com أو maps.app.goo.gl)',
    };
  }

  return { ok: true, url: trimmed };
}

export function extractCoordsFromGoogleMapsUrl(
  rawUrl: string
): { latitude: number; longitude: number } | null {
  const url = String(rawUrl || '').trim();
  if (!url) return null;

  const isValidCoordPair = (lat: number, lng: number) =>
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180;

  // 1. Format: @lat,lng
  const atMatch = url.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (isValidCoordPair(lat, lng)) {
      return {
        latitude: Math.round(lat * 1_000_000) / 1_000_000,
        longitude: Math.round(lng * 1_000_000) / 1_000_000,
      };
    }
  }

  // 2. Format: q=lat,lng or q=loc:lat,lng or ll=lat,lng
  const decoded = (() => {
    try {
      return decodeURIComponent(url);
    } catch {
      return url;
    }
  })();

  const paramMatch = decoded.match(
    /[?&](?:q|ll)=(?:loc:)?(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/i
  );
  if (paramMatch) {
    const lat = Number(paramMatch[1]);
    const lng = Number(paramMatch[2]);
    if (isValidCoordPair(lat, lng)) {
      return {
        latitude: Math.round(lat * 1_000_000) / 1_000_000,
        longitude: Math.round(lng * 1_000_000) / 1_000_000,
      };
    }
  }

  return null;
}

export function validateEgyptCustomerCoordinates(
  rawLat: unknown,
  rawLng: unknown
):
  | { ok: true; latitude: number | null; longitude: number | null; mapsUrl: string }
  | { ok: false; error: string } {
  const latEmpty = rawLat === null || rawLat === undefined || String(rawLat).trim() === '';
  const lngEmpty = rawLng === null || rawLng === undefined || String(rawLng).trim() === '';

  if (latEmpty && lngEmpty) {
    return { ok: true, latitude: null, longitude: null, mapsUrl: '' };
  }
  if (latEmpty !== lngEmpty) {
    return {
      ok: false,
      error: 'إحداثيات الموقع الجغرافي غير مكتملة',
    };
  }

  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      ok: false,
      error: 'إحداثيات الموقع الجغرافي غير صالحة',
    };
  }

  // Egypt bounding box check (approx 21.5..32.0 N, 24.5..37.5 E)
  if (lat < 21.5 || lat > 32.0 || lng < 24.5 || lng > 37.5) {
    return {
      ok: false,
      error: 'إحداثيات الموقع خارج النطاق الجغرافي المتاح (مصر)',
    };
  }

  const cleanLat = Math.round(lat * 1_000_000) / 1_000_000;
  const cleanLng = Math.round(lng * 1_000_000) / 1_000_000;
  return {
    ok: true,
    latitude: cleanLat,
    longitude: cleanLng,
    mapsUrl: `https://www.google.com/maps?q=${cleanLat},${cleanLng}`,
  };
}
