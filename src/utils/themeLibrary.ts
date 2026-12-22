import {
  ArabicFontId,
  EnglishFontId,
  MenuData,
  MenuTemplate,
  SelectiveColorPartKey,
  TemplateSectionId,
  TemplateSettings,
  ThemeId,
} from '../types/menu';
import { MENU_THEMES } from './themes';

const TEMPLATE_SETTINGS_STORAGE_KEY = 'menu_maker_template_settings_v1';

export interface FontOption<T extends string> {
  id: T;
  label: string;
  labelAr?: string;
  category: string;
  cssFamily: string;
}

export const ARABIC_FONT_OPTIONS: FontOption<ArabicFontId>[] = [
  { id: 'Cairo', label: 'Cairo', labelAr: 'القاهرة (Cairo)', category: 'Modern', cssFamily: "'Cairo', system-ui, sans-serif" },
  { id: 'Tajawal', label: 'Tajawal', labelAr: 'تجوّل (Tajawal)', category: 'Clean', cssFamily: "'Tajawal', system-ui, sans-serif" },
  { id: 'Almarai', label: 'Almarai', labelAr: 'المراعي (Almarai)', category: 'Geometric', cssFamily: "'Almarai', system-ui, sans-serif" },
  { id: 'IBM Plex Sans Arabic', label: 'IBM Plex Sans Arabic', labelAr: 'آي بي إم بلكس (IBM Plex)', category: 'Corporate', cssFamily: "'IBM Plex Sans Arabic', system-ui, sans-serif" },
  { id: 'Rubik', label: 'Rubik', labelAr: 'روبيك (Rubik)', category: 'Friendly', cssFamily: "'Rubik', system-ui, sans-serif" },
  { id: 'Noto Kufi Arabic', label: 'Noto Kufi Arabic', labelAr: 'كوفي حديث (Noto Kufi)', category: 'Kufi Display', cssFamily: "'Noto Kufi Arabic', system-ui, sans-serif" },
  { id: 'Amiri', label: 'Amiri', labelAr: 'أميري كلاسيك (Amiri)', category: 'Classic Serif', cssFamily: "'Amiri', Georgia, serif" },
];

export const ENGLISH_FONT_OPTIONS: FontOption<EnglishFontId>[] = [
  { id: 'Poppins', label: 'Poppins', category: 'Geometric', cssFamily: "'Poppins', system-ui, sans-serif" },
  { id: 'Inter', label: 'Inter', category: 'Clean Sans', cssFamily: "'Inter', system-ui, sans-serif" },
  { id: 'Montserrat', label: 'Montserrat', category: 'Bold Display', cssFamily: "'Montserrat', system-ui, sans-serif" },
  { id: 'Playfair Display', label: 'Playfair Display', category: 'Luxury Serif', cssFamily: "'Playfair Display', Georgia, serif" },
  { id: 'Roboto', label: 'Roboto', category: 'Neutral', cssFamily: "'Roboto', system-ui, sans-serif" },
  { id: 'Outfit', label: 'Outfit', category: 'Modern Display', cssFamily: "'Outfit', system-ui, sans-serif" },
  { id: 'DM Sans', label: 'DM Sans', category: 'Editorial Sans', cssFamily: "'DM Sans', system-ui, sans-serif" },
];

export const DEFAULT_LAYOUT_ORDER: TemplateSectionId[] = [
  'hero',
  'bestSellers',
  'offers',
  'categories',
  'branches',
  'footer',
];

export interface ColorPalettePreset {
  id: string;
  nameAr: string;
  nameEn: string;
  category: 'luxury' | 'grill' | 'cafe' | 'fresh' | 'vibrant' | 'minimal';
  isDark: boolean;
  primary: string;
  secondary: string;
  background: string;
  text: string;
  button: string;
}

// 32 Curated Color Palettes (Original 6 + 26 New Palettes)
export const COLOR_PALETTES_LIBRARY: ColorPalettePreset[] = [
  { id: 'black-gold', nameAr: 'أسود وذهبي ملكي', nameEn: 'Royal Black & Gold', category: 'luxury', isDark: true, primary: '#D4AF37', secondary: '#1C1C22', background: '#0B0B0D', text: '#F7F4EC', button: '#D4AF37' },
  { id: 'red-black', nameAr: 'أحمر وأسود ناري', nameEn: 'Fire Red & Black', category: 'grill', isDark: true, primary: '#DC2626', secondary: '#1A1A20', background: '#0E0E11', text: '#FAFAFA', button: '#DC2626' },
  { id: 'green-white', nameAr: 'أخضر طازج وأبيض', nameEn: 'Fresh Green & White', category: 'fresh', isDark: false, primary: '#15803D', secondary: '#FFFFFF', background: '#F5F9F6', text: '#0F2418', button: '#15803D' },
  { id: 'blue-white', nameAr: 'أزرق بحري وأبيض', nameEn: 'Coastal Blue & White', category: 'fresh', isDark: false, primary: '#1D4ED8', secondary: '#FFFFFF', background: '#F4F7FC', text: '#0F172A', button: '#1D4ED8' },
  { id: 'brown-beige', nameAr: 'إسبريسو وبيج دافئ', nameEn: 'Espresso Brown & Beige', category: 'cafe', isDark: false, primary: '#6B4226', secondary: '#FFFDF9', background: '#F7F1E8', text: '#2D1B0E', button: '#6B4226' },
  { id: 'pink-white', nameAr: 'وردي حلوى وأبيض', nameEn: 'Berry Pink & White', category: 'vibrant', isDark: false, primary: '#DB2777', secondary: '#FFFFFF', background: '#FDF6F9', text: '#2D1020', button: '#DB2777' },

  // 26 Brand-New Curated Palettes
  { id: 'obsidian-amber', nameAr: 'سبج وعنبر دافئ', nameEn: 'Obsidian Amber', category: 'luxury', isDark: true, primary: '#F59E0B', secondary: '#18181B', background: '#09090B', text: '#F4F4F5', button: '#F59E0B' },
  { id: 'charcoal-copper', nameAr: 'فحمي ونحاسي', nameEn: 'Charcoal & Copper', category: 'grill', isDark: true, primary: '#C26D45', secondary: '#1F1B18', background: '#12100E', text: '#F5EFEA', button: '#C26D45' },
  { id: 'emerald-noir', nameAr: 'زمردي داكن', nameEn: 'Emerald Noir', category: 'luxury', isDark: true, primary: '#10B981', secondary: '#11221B', background: '#07130E', text: '#ECFDF5', button: '#059669' },
  { id: 'midnight-cyan', nameAr: 'ليلي وأزرق سماوي', nameEn: 'Midnight Cyan', category: 'fresh', isDark: true, primary: '#06B6D4', secondary: '#10202E', background: '#08121B', text: '#ECFEFF', button: '#0891B2' },
  { id: 'burgundy-cream', nameAr: 'عنابي وكريمي', nameEn: 'Burgundy & Cream', category: 'luxury', isDark: false, primary: '#7F1D1D', secondary: '#FFFBF7', background: '#F9F3EC', text: '#2C0E0E', button: '#7F1D1D' },
  { id: 'saffron-spice', nameAr: 'زعفران وتوابل', nameEn: 'Saffron Spice', category: 'grill', isDark: false, primary: '#D97706', secondary: '#FFFFFF', background: '#FEF9EE', text: '#3B2305', button: '#D97706' },
  { id: 'matcha-oat', nameAr: 'ماتشا وشوفان', nameEn: 'Matcha & Oat', category: 'cafe', isDark: false, primary: '#4D7C0F', secondary: '#FFFFFF', background: '#F6F8F0', text: '#1F2D0B', button: '#4D7C0F' },
  { id: 'terracotta-clay', nameAr: 'تيراكوتا وطمي', nameEn: 'Terracotta Clay', category: 'grill', isDark: false, primary: '#C2410C', secondary: '#FFFDFB', background: '#FBF3EC', text: '#2D1508', button: '#C2410C' },
  { id: 'royal-plum', nameAr: 'برقوقي ملكي', nameEn: 'Royal Plum', category: 'luxury', isDark: true, primary: '#C084FC', secondary: '#1E142B', background: '#120B1B', text: '#FAF5FF', button: '#9333EA' },
  { id: 'latte-caramel', nameAr: 'لاتيه وكراميل', nameEn: 'Latte Caramel', category: 'cafe', isDark: false, primary: '#92400E', secondary: '#FFFFFF', background: '#FAF4EE', text: '#29160A', button: '#B45309' },
  { id: 'olive-linen', nameAr: 'زيتوني وكتان', nameEn: 'Olive & Linen', category: 'cafe', isDark: false, primary: '#3F6212', secondary: '#FFFFFF', background: '#F7F7F0', text: '#1A240B', button: '#3F6212' },
  { id: 'aegean-navy', nameAr: 'أزرق بحر إيجة', nameEn: 'Aegean Navy', category: 'fresh', isDark: false, primary: '#0F4C81', secondary: '#FFFFFF', background: '#F0F6FA', text: '#0A2540', button: '#0F4C81' },
  { id: 'coral-sunset', nameAr: 'مرجاني غروب', nameEn: 'Coral Sunset', category: 'vibrant', isDark: false, primary: '#E11D48', secondary: '#FFFFFF', background: '#FFF5F7', text: '#350B16', button: '#E11D48' },
  { id: 'mango-zest', nameAr: 'مانجو منعش', nameEn: 'Mango Zest', category: 'vibrant', isDark: false, primary: '#EA580C', secondary: '#FFFFFF', background: '#FFF8F1', text: '#351704', button: '#EA580C' },
  { id: 'pistachio-cream', nameAr: 'فستق وقشطة', nameEn: 'Pistachio Cream', category: 'cafe', isDark: false, primary: '#16A34A', secondary: '#FFFFFF', background: '#F2FAF4', text: '#0B2B17', button: '#16A34A' },
  { id: 'slate-minimal', nameAr: 'رمادي صخري هادئ', nameEn: 'Slate Minimal', category: 'minimal', isDark: false, primary: '#0F172A', secondary: '#FFFFFF', background: '#F8FAFC', text: '#0F172A', button: '#0F172A' },
  { id: 'mono-noir', nameAr: 'أحادي أسود وأبيض', nameEn: 'Monochrome Noir', category: 'minimal', isDark: true, primary: '#FFFFFF', secondary: '#171717', background: '#0A0A0A', text: '#FAFAFA', button: '#FFFFFF' },
  { id: 'indigo-luxe', nameAr: 'نيلي فاخر', nameEn: 'Indigo Luxe', category: 'luxury', isDark: true, primary: '#818CF8', secondary: '#171832', background: '#0D0E21', text: '#EEF2FF', button: '#6366F1' },
  { id: 'cocoa-gold', nameAr: 'كاكاو وذهب', nameEn: 'Cocoa & Gold', category: 'cafe', isDark: true, primary: '#EAB308', secondary: '#261A14', background: '#170F0B', text: '#FAF3ED', button: '#CA8A04' },
  { id: 'rosewood-silk', nameAr: 'خشب الورد', nameEn: 'Rosewood Silk', category: 'luxury', isDark: false, primary: '#9F1239', secondary: '#FFFDFD', background: '#FDF2F4', text: '#3B0715', button: '#9F1239' },
  { id: 'turquoise-reef', nameAr: 'تركواز المرجان', nameEn: 'Turquoise Reef', category: 'fresh', isDark: false, primary: '#0D9488', secondary: '#FFFFFF', background: '#F0FDFA', text: '#0D332E', button: '#0D9488' },
  { id: 'mustard-bistro', nameAr: 'خردلي بيسترو', nameEn: 'Mustard Bistro', category: 'vibrant', isDark: false, primary: '#CA8A04', secondary: '#FFFFFF', background: '#FEFCE8', text: '#2B2103', button: '#A16207' },
  { id: 'smoked-paprika', nameAr: 'بابريكا مدخنة', nameEn: 'Smoked Paprika', category: 'grill', isDark: true, primary: '#F97316', secondary: '#211512', background: '#140C0A', text: '#FFF7ED', button: '#EA580C' },
  { id: 'lavender-patisserie', nameAr: 'لافندر مخبوزات', nameEn: 'Lavender Patisserie', category: 'vibrant', isDark: false, primary: '#7C3AED', secondary: '#FFFFFF', background: '#F8F5FF', text: '#241145', button: '#7C3AED' },
  { id: 'cobalt-street', nameAr: 'كوبالت ستريت', nameEn: 'Cobalt Street', category: 'vibrant', isDark: false, primary: '#2563EB', secondary: '#FFFFFF', background: '#EFF6FF', text: '#0F224D', button: '#2563EB' },
  { id: 'warm-sand-oasis', nameAr: 'رمال الواحة', nameEn: 'Warm Sand Oasis', category: 'minimal', isDark: false, primary: '#854D0E', secondary: '#FFFDF8', background: '#F8F4EA', text: '#2B1D0B', button: '#854D0E' },
  { id: 'crimson-steakhouse', nameAr: 'قرمزي ستيك هاوس', nameEn: 'Crimson Steakhouse', category: 'grill', isDark: true, primary: '#EF4444', secondary: '#1F1114', background: '#11080A', text: '#FEF2F2', button: '#DC2626' },
  { id: 'sage-bakery', nameAr: 'مريمية ومخبوزات', nameEn: 'Sage Bakery', category: 'cafe', isDark: false, primary: '#4D7C5B', secondary: '#FFFFFF', background: '#F3F7F4', text: '#16291C', button: '#4D7C5B' },
  { id: 'copper-night', nameAr: 'نحاسي ليلي', nameEn: 'Copper Night', category: 'luxury', isDark: true, primary: '#FB923C', secondary: '#1D1815', background: '#100D0B', text: '#FFF8F3', button: '#EA580C' },
  { id: 'cherry-soda', nameAr: 'تشيري صودا', nameEn: 'Cherry Soda', category: 'vibrant', isDark: false, primary: '#BE123C', secondary: '#FFFFFF', background: '#FFF1F2', text: '#380917', button: '#BE123C' },
  { id: 'sandstone-minimal', nameAr: 'حجر رملي مودرن', nameEn: 'Sandstone Modern', category: 'minimal', isDark: false, primary: '#57534E', secondary: '#FFFFFF', background: '#F5F5F4', text: '#1C1917', button: '#292524' },
  { id: 'azure-sky-grill', nameAr: 'سماوي مشرق', nameEn: 'Azure Sky', category: 'fresh', isDark: false, primary: '#0284C7', secondary: '#FFFFFF', background: '#F0F9FF', text: '#0C2B40', button: '#0284C7' },
];

export function isHexDark(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  return luma < 128;
}

export function getContrastTextColor(bgHex: string): string {
  return isHexDark(bgHex) ? '#FFFFFF' : '#0F172A';
}

export function buildDefaultTemplateSettings(
  templateId: string,
  baseTheme: ThemeId = 'black-gold'
): TemplateSettings {
  const preset =
    COLOR_PALETTES_LIBRARY.find((p) => p.id === baseTheme) ||
    COLOR_PALETTES_LIBRARY[0];

  return {
    template_id: templateId,
    colors: {
      primary: preset.primary,
      secondary: preset.secondary,
      background: preset.background,
      text: preset.text,
      button: preset.button,
      paletteId: preset.id,
    },
    fonts: {
      arHeading: 'Cairo',
      arBody: 'Cairo',
      enHeading: 'Outfit',
      enBody: 'Plus Jakarta Sans' as EnglishFontId,
    },
    design: {
      cardStyle: 'rounded',
      borderRadius: 16,
      shadow: 'soft',
      spacing: 'comfortable',
    },
    layout_order: [...DEFAULT_LAYOUT_ORDER],
    backgrounds: {
      menuBackgroundMode: 'solid',
      menuBackgroundColor: preset.background,
    },
  };
}

export function loadAllTemplateSettingsFromStorage(): Record<string, TemplateSettings> {
  try {
    const raw = localStorage.getItem(TEMPLATE_SETTINGS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, TemplateSettings>;
  } catch {
    return {};
  }
}

export function saveTemplateSettingsToStorage(
  templateId: string,
  settings: TemplateSettings
): void {
  try {
    const all = loadAllTemplateSettingsFromStorage();
    all[templateId] = settings;
    localStorage.setItem(TEMPLATE_SETTINGS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore quota issues
  }
}

export function resolveTemplateSettingsForTemplate(
  template: MenuTemplate,
  savedMap: Record<string, TemplateSettings>
): TemplateSettings {
  const defaults = buildDefaultTemplateSettings(template.id, template.theme);
  const saved = savedMap[template.id];
  if (!saved) return defaults;
  return {
    template_id: template.id,
    colors: { ...defaults.colors, ...(saved.colors || {}) },
    fonts: { ...defaults.fonts, ...(saved.fonts || {}) },
    design: { ...defaults.design, ...(saved.design || {}) },
    layout_order:
      Array.isArray(saved.layout_order) && saved.layout_order.length > 0
        ? saved.layout_order
        : defaults.layout_order,
    backgrounds: { ...defaults.backgrounds, ...(saved.backgrounds || {}) },
    updated_at: saved.updated_at,
  };
}

export interface ResolvedMenuAppearance {
  canvasBg: string;
  surfaceBg: string;
  surfaceElevated: string;
  borderColor: string;
  textPrimary: string;
  textSecondary: string;
  accentBg: string;
  accentText: string;
  buttonBg: string;
  buttonText: string;
  tabActiveBg: string;
  tabActiveText: string;
  tabInactiveBg: string;
  tabInactiveText: string;
  badgeGoldBg: string;
  badgeGoldText: string;
  isDark: boolean;
  cardRadiusPx: number;
  cardStyle: 'rounded' | 'sharp' | 'minimal';
  shadowCss: string;
  sectionPaddingClass: string;
  arHeadingFont: string;
  arBodyFont: string;
  enHeadingFont: string;
  enBodyFont: string;
  layoutOrder: TemplateSectionId[];
  heroBackgroundImage: string;
  menuBackgroundImage: string;
  menuBackgroundMode: 'solid' | 'brand' | 'custom';
  partColors: Partial<Record<SelectiveColorPartKey, string>>;
}

export function resolveMenuAppearance(
  menu: MenuData,
  selectedThemeId: ThemeId,
  customSettingsOverride?: TemplateSettings,
  forceUseSelectedTheme = false
): ResolvedMenuAppearance {
  const baseTheme = MENU_THEMES[selectedThemeId] || MENU_THEMES['black-gold'];
  const ts = customSettingsOverride || menu.templateSettings;

  // If customer explicitly picked one of the 4 customer themes, honor that palette
  const colors = !forceUseSelectedTheme && ts?.colors ? ts.colors : null;
  const partColors: Partial<Record<SelectiveColorPartKey, string>> = colors
    ? {
        ...(colors.heroOverlay ? { heroOverlay: colors.heroOverlay } : {}),
        ...(colors.restaurantName ? { restaurantName: colors.restaurantName } : {}),
        ...(colors.restaurantSubtitle
          ? { restaurantSubtitle: colors.restaurantSubtitle }
          : {}),
        ...(colors.installBtnBg ? { installBtnBg: colors.installBtnBg } : {}),
        ...(colors.installBtnText ? { installBtnText: colors.installBtnText } : {}),
        ...(colors.categoryTitle ? { categoryTitle: colors.categoryTitle } : {}),
        ...(colors.itemCardBg ? { itemCardBg: colors.itemCardBg } : {}),
        ...(colors.itemName ? { itemName: colors.itemName } : {}),
        ...(colors.priceColor ? { priceColor: colors.priceColor } : {}),
        ...(colors.bottomBarBg ? { bottomBarBg: colors.bottomBarBg } : {}),
        ...(colors.pageBg ? { pageBg: colors.pageBg } : {}),
      }
    : {};

  const bgHex =
    partColors.pageBg ||
    (!forceUseSelectedTheme && menu.menuBgColor?.trim()) ||
    colors?.background ||
    baseTheme.canvasBg;
  const isDark = partColors.pageBg || colors ? isHexDark(bgHex) : baseTheme.isDark;

  const surfaceBg = colors
    ? colors.secondary || (isDark ? '#16161B' : '#FFFFFF')
    : baseTheme.surfaceBg;
  const surfaceElevated = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.04)';
  const primary = colors ? colors.primary : baseTheme.accentBg;
  const buttonBg = colors ? colors.button || colors.primary : baseTheme.accentBg;
  const textPrimary = colors ? colors.text : baseTheme.textPrimary;
  const textSecondary = isDark
    ? 'rgba(255,255,255,0.72)'
    : 'rgba(15,23,42,0.68)';
  const borderColor = isDark
    ? 'rgba(255,255,255,0.14)'
    : 'rgba(15,23,42,0.12)';

  const cardStyle = ts?.design?.cardStyle || 'rounded';
  const rawRadius = ts?.design?.borderRadius ?? 16;
  const cardRadiusPx = cardStyle === 'sharp' ? 0 : rawRadius;

  const shadowMode = ts?.design?.shadow || 'soft';
  const shadowCss =
    shadowMode === 'none' || cardStyle === 'minimal'
      ? 'none'
      : shadowMode === 'elevated'
      ? '0 14px 30px -10px rgba(0,0,0,0.22)'
      : '0 4px 14px -4px rgba(0,0,0,0.08)';

  const spacingMode = ts?.design?.spacing || 'comfortable';
  const sectionPaddingClass =
    spacingMode === 'compact'
      ? 'py-4 space-y-5'
      : spacingMode === 'spacious'
      ? 'py-9 space-y-12'
      : 'py-6 sm:py-8 space-y-8';

  const fonts = ts?.fonts;
  const arHeadingOpt = ARABIC_FONT_OPTIONS.find((f) => f.id === fonts?.arHeading);
  const arBodyOpt = ARABIC_FONT_OPTIONS.find((f) => f.id === fonts?.arBody);
  const enHeadingOpt = ENGLISH_FONT_OPTIONS.find((f) => f.id === fonts?.enHeading);
  const enBodyOpt = ENGLISH_FONT_OPTIONS.find((f) => f.id === fonts?.enBody);

  const layoutOrder =
    Array.isArray(ts?.layout_order) && ts.layout_order.length > 0
      ? ts.layout_order
      : DEFAULT_LAYOUT_ORDER;

  const heroBackgroundImage =
    menu.brandBgImage || ts?.backgrounds?.brandBackgroundImage || '';
  const menuBackgroundMode =
    menu.menuBgMode || ts?.backgrounds?.menuBackgroundMode || 'solid';
  const menuBackgroundImage =
    menuBackgroundMode === 'brand'
      ? heroBackgroundImage
      : menuBackgroundMode === 'custom'
      ? menu.menuBgImage || ts?.backgrounds?.menuBackgroundImage || ''
      : '';

  return {
    canvasBg: bgHex,
    surfaceBg,
    surfaceElevated,
    borderColor,
    textPrimary,
    textSecondary,
    accentBg: primary,
    accentText: getContrastTextColor(primary),
    buttonBg,
    buttonText: getContrastTextColor(buttonBg),
    tabActiveBg: primary,
    tabActiveText: getContrastTextColor(primary),
    tabInactiveBg: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)',
    tabInactiveText: textSecondary,
    badgeGoldBg: baseTheme.badgeGoldBg,
    badgeGoldText: baseTheme.badgeGoldText,
    isDark,
    cardRadiusPx,
    cardStyle,
    shadowCss,
    sectionPaddingClass,
    arHeadingFont: arHeadingOpt?.cssFamily || "'Cairo', system-ui, sans-serif",
    arBodyFont: arBodyOpt?.cssFamily || "'Cairo', system-ui, sans-serif",
    enHeadingFont:
      enHeadingOpt?.cssFamily || "'Plus Jakarta Sans', system-ui, sans-serif",
    enBodyFont:
      enBodyOpt?.cssFamily || "'Plus Jakarta Sans', system-ui, sans-serif",
    layoutOrder,
    heroBackgroundImage,
    menuBackgroundImage,
    menuBackgroundMode,
    partColors,
  };
}
