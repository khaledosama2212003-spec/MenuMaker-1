import { Language } from '../types/menu';
export {
  buildEgyptWhatsAppUrlFromMobile,
  buildOrderWhatsAppMessage,
  computeDiscountCodeStatus,
  computeOrderTotals,
  evaluateDiscountCode,
  extractCoordsFromGoogleMapsUrl,
  formatOrderAmount,
  generateRandomDiscountCode,
  normalizeDiscountCode,
  roundOrderAmount,
  sanitizeEgyptianLandlineInput,
  sanitizeEgyptianMobileInput,
  toEnglishDigits,
  validateDiscountCodePayload,
  validateEgyptCustomerCoordinates,
  validateEgyptianLandline,
  validateEgyptianMobile,
  validateGoogleMapsUrl,
} from '../../server/validation';

export function normalizeEgyptianDigits(phone: string): string {
  return phone.replace(/[^\d+]/g, '');
}

export function buildTelHref(phone: string): string {
  const cleaned = normalizeEgyptianDigits(phone);
  if (!cleaned) return '#';
  return `tel:${cleaned}`;
}

/**
 * Formats Egyptian phone numbers for WhatsApp:
 * - Removes spaces, +, dashes, parentheses
 * - If starts with 01xxxxxxxxx (11 digits), converts to 201xxxxxxxxx
 */
export function formatWhatsAppNumber(rawPhone: string): string {
  let digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('01') && digits.length === 11) {
    digits = `20${digits.slice(1)}`;
  } else if (digits.startsWith('0') && digits.length >= 10 && !digits.startsWith('20')) {
    digits = `20${digits.slice(1)}`;
  }
  return digits;
}

export function buildWhatsAppHref(
  whatsappPhone: string,
  restaurantName: string,
  lang: Language
): string {
  const waNumber = formatWhatsAppNumber(whatsappPhone);
  if (!waNumber) return '#';

  const safeName = restaurantName.trim() || (lang === 'ar' ? 'المطعم' : 'Restaurant');
  const message =
    lang === 'ar'
      ? `السلام عليكم، عايز أطلب من منيو مطعم ${safeName}`
      : `Hello, I want to order from ${safeName} menu.`;

  return `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`;
}

export function buildGoogleMapsHref(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    address.trim()
  )}`;
}

export function buildGoogleMapsDirectionsHref(
  mapsUrl?: string,
  address?: string
): string {
  const raw = (mapsUrl || '').trim();
  if (raw && /^https?:\/\//i.test(raw)) {
    return raw;
  }
  const addr = (address || '').trim();
  if (!addr) return 'https://www.google.com/maps';
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    addr
  )}`;
}

/**
 * Safely extracts an embeddable Google Maps iframe URL from:
 * - full `<iframe src="..."></iframe>` HTML snippet
 * - a direct Google Maps embed URL (`google.com/maps/embed...`)
 * - or converts a normal Google Maps URL / address into a standard `?q=...&output=embed` URL
 */
export function extractGoogleMapsEmbedSrc(
  embedInput?: string,
  mapsUrl?: string,
  fallbackAddress?: string
): string {
  const rawEmbed = (embedInput || '').trim();
  if (rawEmbed) {
    const srcMatch = rawEmbed.match(/src=["']([^"']+)["']/i);
    const candidate = srcMatch ? srcMatch[1] : rawEmbed;
    if (/^https?:\/\//i.test(candidate)) {
      if (candidate.includes('/maps/embed') || candidate.includes('output=embed')) {
        return candidate;
      }
      return `https://maps.google.com/maps?q=${encodeURIComponent(
        fallbackAddress?.trim() || candidate
      )}&output=embed`;
    }
  }

  const rawUrl = (mapsUrl || '').trim();
  if (rawUrl && /^https?:\/\//i.test(rawUrl)) {
    const atCoords = rawUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (atCoords) {
      return `https://maps.google.com/maps?q=${atCoords[1]},${atCoords[2]}&output=embed`;
    }
    if (fallbackAddress?.trim()) {
      return `https://maps.google.com/maps?q=${encodeURIComponent(
        fallbackAddress.trim()
      )}&output=embed`;
    }
  }

  if (fallbackAddress?.trim()) {
    return `https://maps.google.com/maps?q=${encodeURIComponent(
      fallbackAddress.trim()
    )}&output=embed`;
  }

  return '';
}

export function buildSocialWhatsAppUrl(
  whatsappNumber?: string,
  whatsappLink?: string
): string {
  const link = (whatsappLink || '').trim();
  if (link) {
    return /^https?:\/\//i.test(link) ? link : `https://${link}`;
  }
  const num = formatWhatsAppNumber(whatsappNumber || '');
  if (!num) return '';
  return `https://wa.me/${num}`;
}

export function normalizeExternalUrl(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (/^https?:\/\//i.test(val)) return val;
  return `https://${val}`;
}

export function isRestaurantOpenNow(openTime?: string, closeTime?: string): boolean | null {
  if (!openTime || !closeTime) return null;
  const [oh, om] = openTime.split(':').map(Number);
  const [ch, cm] = closeTime.split(':').map(Number);
  if (Number.isNaN(oh) || Number.isNaN(om) || Number.isNaN(ch) || Number.isNaN(cm)) {
    return null;
  }

  const now = new Date();
  const currentMins = now.getHours() * 60 + now.getMinutes();
  const openMins = oh * 60 + om;
  const closeMins = ch * 60 + cm;

  if (openMins === closeMins) return true; // 24 hours
  if (closeMins > openMins) {
    return currentMins >= openMins && currentMins <= closeMins;
  }
  // Overnight schedule e.g. 12:00 to 02:00
  return currentMins >= openMins || currentMins <= closeMins;
}
