import { Language, MenuData, ThemeId } from '../types/menu';
import { MENU_THEMES } from './themes';
import { getCopy } from './i18n';
import { normalizeMediaUrl } from './r2Media';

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
  h: number
) {
  const scale = Math.min(w / img.width, h / img.height);
  const dw = Math.round(img.width * scale);
  const dh = Math.round(img.height * scale);
  const dx = x + Math.round((w - dw) / 2);
  const dy = y + Math.round((h - dh) / 2);
  ctx.drawImage(img, dx, dy, dw, dh);
}

function wrapTextLines(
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
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        let clipped = rest;
        while (ctx.measureText(clipped + '…').width > maxWidth && clipped.length > 4) {
          clipped = clipped.slice(0, -1);
        }
        lines.push(clipped === rest ? rest : `${clipped}…`);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function triggerDownload(dataUrl: string, filename: string) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function downloadMenuAsImage(menu: MenuData, lang: Language): Promise<void> {
  await document.fonts.ready;
  const effectiveLang: Language =
    menu.menuLanguageMode === 'ar'
      ? 'ar'
      : menu.menuLanguageMode === 'en'
      ? 'en'
      : lang;

  const theme = MENU_THEMES[menu.theme];
  const copy = getCopy(effectiveLang);
  const isRtl = effectiveLang === 'ar';
  const fontFamily = isRtl ? '"Cairo", sans-serif' : '"Plus Jakarta Sans", sans-serif';

  const logoImg = await loadImage(menu.logo);
  const itemImages = new Map<string, HTMLImageElement | null>();
  await Promise.all(
    menu.categories.flatMap((cat) =>
      cat.items.map(async (item) => {
        itemImages.set(item.id, await loadImage(item.image));
      })
    )
  );

  const width = 1200;
  const padX = 64;
  const contentW = width - padX * 2;
  const headerH = 280;
  const catHeaderH = 68;
  const itemCardH = 188;
  const itemGap = 20;
  const catGap = 36;
  const footerH = 140;

  let totalHeight = headerH + 32;
  for (const cat of menu.categories) {
    totalHeight += catHeaderH;
    if (cat.items.length === 0) {
      totalHeight += 60;
    } else {
      totalHeight += cat.items.length * itemCardH + (cat.items.length - 1) * itemGap;
    }
    totalHeight += catGap;
  }
  totalHeight += footerH;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.direction = isRtl ? 'rtl' : 'ltr';

  ctx.fillStyle = theme.canvasBg;
  ctx.fillRect(0, 0, width, totalHeight);

  ctx.fillStyle = theme.surfaceBg;
  ctx.fillRect(0, 0, width, headerH);
  ctx.fillStyle = theme.accentBg;
  ctx.fillRect(0, headerH - 4, width, 4);

  let cursorY = 42;
  if (logoImg) {
    const logoSize = 112;
    const lx = (width - logoSize) / 2;
    ctx.save();
    drawRoundedRect(ctx, lx, cursorY, logoSize, logoSize, 24);
    ctx.clip();
    drawContainImage(ctx, logoImg, lx, cursorY, logoSize, logoSize);
    ctx.restore();
    ctx.strokeStyle = theme.accentBorder;
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, lx, cursorY, logoSize, logoSize, 24);
    ctx.stroke();
    cursorY += logoSize + 24;
  } else {
    cursorY += 48;
  }

  const restName = isRtl ? menu.restaurantNameAr : menu.restaurantNameEn;
  ctx.fillStyle = theme.textPrimary;
  ctx.font = `800 46px ${fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(restName || 'Menu Maker', width / 2, cursorY + 22);

  cursorY = headerH + 36;

  for (const cat of menu.categories) {
    const catTitle = isRtl ? cat.nameAr : cat.nameEn;

    ctx.fillStyle = theme.accentBg;
    ctx.font = `800 30px ${fontFamily}`;
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.textBaseline = 'middle';
    const titleX = isRtl ? width - padX : padX;
    ctx.fillText(catTitle, titleX, cursorY + 26);

    ctx.fillStyle = theme.borderColor;
    ctx.fillRect(padX, cursorY + 52, contentW, 1.5);
    cursorY += catHeaderH;

    if (cat.items.length === 0) {
      ctx.fillStyle = theme.textSecondary;
      ctx.font = `400 20px ${fontFamily}`;
      ctx.fillText(copy.emptyCategory, titleX, cursorY + 24);
      cursorY += 60 + catGap;
      continue;
    }

    for (const item of cat.items) {
      ctx.fillStyle = theme.surfaceBg;
      drawRoundedRect(ctx, padX, cursorY, contentW, itemCardH, 20);
      ctx.fill();
      ctx.strokeStyle = theme.borderColor;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const imgW = 208;
      const imgH = 156;
      const imgPad = 16;
      const imgX = isRtl ? width - padX - imgPad - imgW : padX + imgPad;
      const imgY = cursorY + imgPad;

      const foodImg = itemImages.get(item.id);
      ctx.save();
      drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 14);
      ctx.clip();
      if (foodImg) {
        const srcRatio = foodImg.width / foodImg.height;
        const dstRatio = imgW / imgH;
        let sx = 0;
        let sy = 0;
        let sw = foodImg.width;
        let sh = foodImg.height;
        if (srcRatio > dstRatio) {
          sw = foodImg.height * dstRatio;
          sx = (foodImg.width - sw) / 2;
        } else {
          sh = foodImg.width / dstRatio;
          sy = (foodImg.height - sh) / 2;
        }
        ctx.drawImage(foodImg, sx, sy, sw, sh, imgX, imgY, imgW, imgH);
      } else {
        ctx.fillStyle = theme.surfaceElevated;
        ctx.fillRect(imgX, imgY, imgW, imgH);
      }
      ctx.restore();

      const textStartX = isRtl ? imgX - 24 : imgX + imgW + 24;
      const priceColW = 190;
      const textMaxW = contentW - imgW - imgPad * 2 - 24 - priceColW;

      let textY = cursorY + 34;
      if (item.isBestSeller) {
        const badgeLabel = `★ ${copy.bestSeller}`;
        ctx.font = `700 15px ${fontFamily}`;
        const badgeW = ctx.measureText(badgeLabel).width + 24;
        const badgeX = isRtl ? textStartX - badgeW : textStartX;
        ctx.fillStyle = theme.badgeGoldBg;
        drawRoundedRect(ctx, badgeX, cursorY + 18, badgeW, 28, 8);
        ctx.fill();
        ctx.fillStyle = theme.badgeGoldText;
        ctx.textAlign = 'center';
        ctx.fillText(badgeLabel, badgeX + badgeW / 2, cursorY + 32);
        textY = cursorY + 68;
      }

      const itemName = isRtl ? item.nameAr : item.nameEn;
      ctx.fillStyle = theme.textPrimary;
      ctx.font = `700 26px ${fontFamily}`;
      ctx.textAlign = isRtl ? 'right' : 'left';
      ctx.fillText(itemName, textStartX, textY, textMaxW);

      const itemDesc = (isRtl ? item.descAr : item.descEn) || '';
      if (itemDesc) {
        ctx.fillStyle = theme.textSecondary;
        ctx.font = `400 18px ${fontFamily}`;
        const lines = wrapTextLines(ctx, itemDesc, textMaxW, 2);
        lines.forEach((line, idx) => {
          ctx.fillText(line, textStartX, textY + 34 + idx * 26);
        });
      }

      const priceText = `${item.price} ${copy.currency}`;
      ctx.fillStyle = theme.accentBg;
      ctx.font = `800 30px ${fontFamily}`;
      ctx.textAlign = isRtl ? 'left' : 'right';
      const priceX = isRtl ? padX + 28 : width - padX - 28;
      ctx.fillText(priceText, priceX, cursorY + itemCardH / 2);

      cursorY += itemCardH + itemGap;
    }

    cursorY += catGap - itemGap;
  }

  ctx.fillStyle = theme.surfaceBg;
  ctx.fillRect(0, totalHeight - footerH, width, footerH);
  ctx.fillStyle = theme.borderColor;
  ctx.fillRect(0, totalHeight - footerH, width, 1.5);

  ctx.textAlign = 'center';
  ctx.fillStyle = theme.textPrimary;
  ctx.font = `700 26px ${fontFamily}`;
  const footerLine = menu.phone
    ? `${copy.callNow} / WhatsApp: ${menu.phone}`
    : restName;
  ctx.fillText(footerLine, width / 2, totalHeight - footerH / 2);

  const safeSlug = (menu.restaurantNameEn || 'menu')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  triggerDownload(
    canvas.toDataURL('image/png'),
    `${safeSlug || 'restaurant'}-menu-${effectiveLang}.png`
  );
}

export async function renderQrPosterDataUrl(
  qrDataUrl: string,
  restaurantName: string,
  logoUrl: string,
  lang: Language,
  themeId: ThemeId
): Promise<string> {
  await document.fonts.ready;
  const theme = MENU_THEMES[themeId];
  const isRtl = lang === 'ar';
  const fontFamily = isRtl ? '"Cairo", sans-serif' : '"Plus Jakarta Sans", sans-serif';

  const qrImg = await loadImage(qrDataUrl);
  const logoImg = await loadImage(logoUrl);

  const w = 1000;
  const h = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.fillStyle = theme.canvasBg;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = theme.accentBg;
  ctx.lineWidth = 10;
  drawRoundedRect(ctx, 36, 36, w - 72, h - 72, 36);
  ctx.stroke();

  let y = 96;
  if (logoImg) {
    const logoSize = 128;
    const lx = (w - logoSize) / 2;
    ctx.save();
    drawRoundedRect(ctx, lx, y, logoSize, logoSize, 24);
    ctx.clip();
    drawContainImage(ctx, logoImg, lx, y, logoSize, logoSize);
    ctx.restore();
    y += logoSize + 36;
  } else {
    y += 40;
  }

  // White QR container for high-contrast scanning
  const qrBoxSize = 600;
  const qrBoxX = (w - qrBoxSize) / 2;
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, qrBoxX, y, qrBoxSize, qrBoxSize, 32);
  ctx.fill();

  if (qrImg) {
    const pad = 32;
    ctx.drawImage(qrImg, qrBoxX + pad, y + pad, qrBoxSize - pad * 2, qrBoxSize - pad * 2);
  }
  y += qrBoxSize + 68;

  // Restaurant Name UNDER the QR Code
  ctx.fillStyle = theme.textPrimary;
  ctx.font = `800 54px ${fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(restaurantName || 'Menu Maker', w / 2, y, w - 160);

  y += 68;
  ctx.fillStyle = theme.accentBg;
  ctx.font = `700 30px ${fontFamily}`;
  ctx.fillText(
    isRtl ? 'امسح عشان تشارك المنيو' : 'Scan to share menu',
    w / 2,
    y
  );

  return canvas.toDataURL('image/png');
}

export async function downloadQrForPrinting(
  qrDataUrl: string,
  restaurantName: string,
  logoUrl: string,
  lang: Language,
  themeId: ThemeId
): Promise<void> {
  const dataUrl = await renderQrPosterDataUrl(
    qrDataUrl,
    restaurantName,
    logoUrl,
    lang,
    themeId
  );
  if (dataUrl) {
    triggerDownload(dataUrl, `menu-qr-${lang}.png`);
  }
}

export async function printQrPoster(
  qrDataUrl: string,
  restaurantName: string,
  logoUrl: string,
  lang: Language,
  themeId: ThemeId
): Promise<void> {
  const dataUrl = await renderQrPosterDataUrl(
    qrDataUrl,
    restaurantName,
    logoUrl,
    lang,
    themeId
  );
  if (!dataUrl) return;

  // Clean print via hidden iframe (avoids window.open popup blocks)
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(`<!doctype html><html><head><title>${restaurantName}</title>
    <style>
      body{margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#fff;}
      img{max-width:90mm;max-height:125mm;object-fit:contain;}
      @page{margin:10mm;}
    </style>
  </head><body><img src="${dataUrl}" /></body></html>`);
  doc.close();

  const img = doc.querySelector('img');
  const trigger = () => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => {
      if (iframe.parentNode) document.body.removeChild(iframe);
    }, 1000);
  };
  if (img) {
    img.onload = trigger;
  } else {
    trigger();
  }
}
