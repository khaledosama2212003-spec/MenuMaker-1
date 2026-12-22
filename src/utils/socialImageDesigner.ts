import JSZip from 'jszip';
import { Language, MenuCategory, MenuData } from '../types/menu';
import { MENU_THEMES } from './themes';
import { getCopy } from './i18n';
import { resolveWelcomePhrase } from './shortLink';
import { normalizeMediaUrl } from './r2Media';

export type SocialImageFormat = 'story' | 'post';

export interface GeneratedCategoryPoster {
  categoryId: string;
  categoryName: string;
  format: SocialImageFormat;
  width: number;
  height: number;
  dataUrl: string;
  filename: string;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = normalizeMediaUrl(src);
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawContainImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();
  const scale = Math.min(w / img.width, h / img.height);
  const dw = Math.round(img.width * scale);
  const dh = Math.round(img.height * scale);
  const dx = x + Math.round((w - dw) / 2);
  const dy = y + Math.round((h - dh) / 2);
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();

  const srcRatio = img.width / img.height;
  const dstRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (srcRatio > dstRatio) {
    sw = img.height * dstRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / dstRatio;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const words = text.trim().split(/\s+/);
  if (!words.length || !words[0]) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        let rest = [current, ...words.slice(i + 1)].join(' ');
        while (ctx.measureText(`${rest}…`).width > maxWidth && rest.length > 4) {
          rest = rest.slice(0, -1);
        }
        lines.push(rest === [current, ...words.slice(i + 1)].join(' ') ? rest : `${rest}…`);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function sanitizeFilenameSlug(text: string, fallback: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/gi, '-')
    .replace(/^-+|-+$/g, '');
  return slug || fallback;
}

/**
 * FIX 3 & Welcome Phrase Feature:
 * - Default clean mode (includeContact = false): ONLY Logo, Welcome Phrase (if set), Restaurant Name, Category, Items, Prices.
 *   NO phone number, NO WhatsApp shape, NO Call button, NO message box, NO QR code!
 * - Optional contact mode (includeContact = true): cleanly adds phone number text in footer.
 */
export async function renderCategoryPoster(
  menu: MenuData,
  category: MenuCategory,
  lang: Language,
  format: SocialImageFormat,
  includeContact = false
): Promise<GeneratedCategoryPoster> {
  await document.fonts.ready;

  const effectiveLang: Language =
    menu.menuLanguageMode === 'ar'
      ? 'ar'
      : menu.menuLanguageMode === 'en'
      ? 'en'
      : lang;

  const isStory = format === 'story';
  const width = 1080;
  const height = isStory ? 1920 : 1080;
  const theme = MENU_THEMES[menu.theme];
  const copy = getCopy(effectiveLang);
  const isRtl = effectiveLang === 'ar';
  const fontFamily = isRtl ? '"Cairo", sans-serif' : '"Plus Jakarta Sans", sans-serif';

  const logoImg = await loadImage(menu.logo);
  const itemImgs = new Map<string, HTMLImageElement | null>();
  await Promise.all(
    category.items.map(async (item) => {
      itemImgs.set(item.id, await loadImage(item.image));
    })
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      categoryId: category.id,
      categoryName: isRtl ? category.nameAr : category.nameEn,
      format,
      width,
      height,
      dataUrl: '',
      filename: `${category.id}.png`,
    };
  }

  ctx.direction = isRtl ? 'rtl' : 'ltr';

  // Canvas Background
  ctx.fillStyle = theme.canvasBg;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width / 2, 160, 40, width / 2, 160, 620);
  glow.addColorStop(0, theme.heroPatternColor);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, 600);

  // Top & Bottom Accent Bars
  ctx.fillStyle = theme.accentBg;
  ctx.fillRect(0, 0, width, 12);
  ctx.fillRect(0, height - 10, width, 10);

  const padX = isStory ? 64 : 52;
  const contentW = width - padX * 2;
  const restName = (isRtl ? menu.restaurantNameAr : menu.restaurantNameEn) || 'Menu Maker';
  const catName = (isRtl ? category.nameAr : category.nameEn) || copy.categoriesHeading;
  const welcomePhrase = resolveWelcomePhrase(menu, effectiveLang);

  // HEADER SECTION
  const headerH = isStory ? (welcomePhrase ? 430 : 385) : welcomePhrase ? 250 : 215;
  ctx.fillStyle = theme.surfaceBg;
  ctx.fillRect(0, 12, width, headerH - 12);
  ctx.fillStyle = theme.borderColor;
  ctx.fillRect(0, headerH, width, 2);

  if (isStory) {
    let y = 52;
    if (logoImg) {
      const logoSize = 124;
      const lx = (width - logoSize) / 2;
      drawContainImage(ctx, logoImg, lx, y, logoSize, logoSize, 26);
      ctx.strokeStyle = theme.accentBorder;
      ctx.lineWidth = 3;
      drawRoundedRect(ctx, lx, y, logoSize, logoSize, 26);
      ctx.stroke();
      y += logoSize + 24;
    } else {
      y += 32;
    }

    // Welcome Phrase directly under Logo in gold italic with stars
    if (welcomePhrase) {
      ctx.fillStyle = '#D4AF37';
      ctx.font = `italic 600 24px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`⭐ ${welcomePhrase} ⭐`, width / 2, y + 12, contentW);
      y += 46;
    }

    ctx.fillStyle = theme.textPrimary;
    ctx.font = `800 50px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(restName, width / 2, y + 24, contentW);

    ctx.fillStyle = theme.accentBg;
    ctx.font = `800 38px ${fontFamily}`;
    ctx.fillText(catName, width / 2, y + 92, contentW);
  } else {
    const logoSize = 112;
    const logoX = isRtl ? width - padX - logoSize : padX;
    const logoY = welcomePhrase ? 48 : 52;
    if (logoImg) {
      drawContainImage(ctx, logoImg, logoX, logoY, logoSize, logoSize, 24);
      ctx.strokeStyle = theme.accentBorder;
      ctx.lineWidth = 3;
      drawRoundedRect(ctx, logoX, logoY, logoSize, logoSize, 24);
      ctx.stroke();
    }

    const titleX = logoImg
      ? isRtl
        ? logoX - 28
        : logoX + logoSize + 28
      : isRtl
      ? width - padX
      : padX;
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.textBaseline = 'middle';

    let ty = welcomePhrase ? 66 : 86;
    if (welcomePhrase) {
      ctx.fillStyle = '#D4AF37';
      ctx.font = `italic 600 20px ${fontFamily}`;
      ctx.fillText(`⭐ ${welcomePhrase} ⭐`, titleX, ty, contentW - logoSize - 40);
      ty += 42;
    }

    ctx.fillStyle = theme.textPrimary;
    ctx.font = `800 44px ${fontFamily}`;
    ctx.fillText(restName, titleX, ty, contentW - logoSize - 40);

    ctx.fillStyle = theme.accentBg;
    ctx.font = `800 33px ${fontFamily}`;
    ctx.fillText(catName, titleX, ty + 54, contentW - logoSize - 40);
  }

  // OPTIONAL CONTACT FOOTER (ONLY when includeContact === true; NEVER WhatsApp icons/Call buttons!)
  const footerH = includeContact && menu.phone ? (isStory ? 110 : 88) : 34;
  const footerY = height - footerH;

  if (includeContact && menu.phone) {
    ctx.fillStyle = theme.surfaceBg;
    ctx.fillRect(0, footerY, width, footerH - 10);
    ctx.fillStyle = theme.borderColor;
    ctx.fillRect(0, footerY, width, 2);
    ctx.fillStyle = theme.textPrimary;
    ctx.font = `700 ${isStory ? 32 : 26}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(menu.phone, width / 2, footerY + (footerH - 10) / 2);
  }

  // ITEMS BODY AREA
  const bodyTop = headerH + (isStory ? 36 : 24);
  const bodyBottom = footerY - (isStory ? 30 : 20);
  const availH = bodyBottom - bodyTop;
  const items = category.items;

  if (items.length === 0) {
    ctx.fillStyle = theme.textSecondary;
    ctx.font = `600 32px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.fillText(copy.emptyCategory, width / 2, bodyTop + availH / 2);
  } else {
    const maxDisplay = isStory ? 8 : 5;
    const displayItems = items.slice(0, maxDisplay);
    const count = displayItems.length;
    const itemGap = isStory ? (count <= 4 ? 26 : 16) : count <= 3 ? 20 : 12;
    const rawCardH = (availH - itemGap * (count - 1)) / count;
    const maxCardH = isStory ? 280 : 210;
    const cardH = Math.min(maxCardH, rawCardH);

    const totalUsedH = count * cardH + (count - 1) * itemGap;
    let cursorY = bodyTop + Math.max(0, (availH - totalUsedH) / 2);

    for (const item of displayItems) {
      ctx.fillStyle = theme.surfaceBg;
      drawRoundedRect(ctx, padX, cursorY, contentW, cardH, 24);
      ctx.fill();
      ctx.strokeStyle = theme.borderColor;
      ctx.lineWidth = 2;
      ctx.stroke();

      const imgPad = Math.max(12, Math.round(cardH * 0.09));
      const imgH = cardH - imgPad * 2;
      const imgW = imgH; // crisp square 1:1 matching 1080x1080 product fix
      const imgX = isRtl ? width - padX - imgPad - imgW : padX + imgPad;
      const imgY = cursorY + imgPad;

      const foodImg = itemImgs.get(item.id);
      if (foodImg) {
        drawCoverImage(ctx, foodImg, imgX, imgY, imgW, imgH, 16);
      } else {
        ctx.fillStyle = theme.surfaceElevated;
        drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 16);
        ctx.fill();
      }

      const textX = isRtl ? imgX - 24 : imgX + imgW + 24;
      const priceColW = 195;
      const textMaxW = contentW - imgW - imgPad * 2 - 24 - priceColW;

      const nameSize = cardH >= 190 ? 31 : cardH >= 145 ? 26 : 22;
      const descSize = cardH >= 190 ? 20 : cardH >= 145 ? 17 : 15;
      const priceSize = cardH >= 190 ? 34 : 28;

      let nameY = cursorY + cardH * 0.34;
      if (item.isBestSeller && cardH >= 140) {
        const badgeLabel = `★ ${copy.bestSeller}`;
        ctx.font = `800 16px ${fontFamily}`;
        const badgeW = ctx.measureText(badgeLabel).width + 24;
        const badgeX = isRtl ? textX - badgeW : textX;
        const badgeY = cursorY + Math.max(14, cardH * 0.1);
        ctx.fillStyle = theme.badgeGoldBg;
        drawRoundedRect(ctx, badgeX, badgeY, badgeW, 30, 8);
        ctx.fill();
        ctx.fillStyle = theme.badgeGoldText;
        ctx.textAlign = 'center';
        ctx.fillText(badgeLabel, badgeX + badgeW / 2, badgeY + 15);
        nameY = badgeY + 54;
      }

      const itemName = isRtl ? item.nameAr : item.nameEn;
      ctx.fillStyle = theme.textPrimary;
      ctx.font = `800 ${nameSize}px ${fontFamily}`;
      ctx.textAlign = isRtl ? 'right' : 'left';
      ctx.fillText(itemName, textX, nameY, textMaxW);

      const itemDesc = isRtl ? item.descAr : item.descEn;
      if (itemDesc && cardH >= 135) {
        ctx.fillStyle = theme.textSecondary;
        ctx.font = `400 ${descSize}px ${fontFamily}`;
        const lines = wrapLines(ctx, itemDesc, textMaxW, cardH >= 180 ? 2 : 1);
        lines.forEach((line, idx) => {
          ctx.fillText(line, textX, nameY + nameSize + 10 + idx * (descSize + 8));
        });
      }

      // Price
      const priceStr = `${item.price} ${copy.currency}`;
      ctx.fillStyle = theme.accentBg;
      ctx.font = `800 ${priceSize}px ${fontFamily}`;
      ctx.textAlign = isRtl ? 'left' : 'right';
      const priceX = isRtl ? padX + 26 : width - padX - 26;
      ctx.fillText(priceStr, priceX, cursorY + cardH / 2);

      cursorY += cardH + itemGap;
    }
  }

  const slug = sanitizeFilenameSlug(catName, category.id);
  const sizeTag = isStory ? '1080x1920-story' : '1080x1080-post';
  const suffix = includeContact ? 'contact' : 'clean';

  return {
    categoryId: category.id,
    categoryName: catName,
    format,
    width,
    height,
    dataUrl: canvas.toDataURL('image/png'),
    filename: `${slug}-${sizeTag}-${suffix}-${lang}.png`,
  };
}

export async function generateAllCategoryPosters(
  menu: MenuData,
  lang: Language,
  includeContact = false
): Promise<GeneratedCategoryPoster[]> {
  const results: GeneratedCategoryPoster[] = [];
  for (const category of menu.categories) {
    results.push(
      await renderCategoryPoster(menu, category, lang, 'story', includeContact)
    );
    results.push(
      await renderCategoryPoster(menu, category, lang, 'post', includeContact)
    );
  }
  return results;
}

export function triggerDataUrlDownload(dataUrl: string, filename: string) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function downloadPostersAsZip(
  posters: GeneratedCategoryPoster[],
  menu: MenuData,
  lang: Language
): Promise<void> {
  const zip = new JSZip();
  const storyFolder = zip.folder('whatsapp-status-1080x1920');
  const postFolder = zip.folder('facebook-post-1080x1080');

  for (const poster of posters) {
    const base64 = poster.dataUrl.split(',')[1];
    if (!base64) continue;
    if (poster.format === 'story') {
      storyFolder?.file(poster.filename, base64, { base64: true });
    } else {
      postFolder?.file(poster.filename, base64, { base64: true });
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const restSlug = sanitizeFilenameSlug(
    menu.restaurantNameEn || menu.restaurantNameAr,
    'restaurant'
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = `${restSlug}-menu-images-${lang}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
