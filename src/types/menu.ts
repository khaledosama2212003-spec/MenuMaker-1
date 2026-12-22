export type Language = 'ar' | 'en';

export type MenuLanguageMode = 'ar' | 'en' | 'both';

export type CustomerThemeId =
  | 'black-gold'
  | 'red-black'
  | 'green-white'
  | 'blue-white';

export type ThemeId = CustomerThemeId | 'brown-beige' | 'pink-white';

export type RestaurantTypeId =
  | 'restaurant'
  | 'cafe'
  | 'fast-food'
  | 'grill'
  | 'seafood'
  | 'pizza'
  | 'burger'
  | 'shawarma'
  | 'foul-taameya'
  | 'sweets'
  | 'juice'
  | 'bakery';

export type ArabicFontId =
  | 'Cairo'
  | 'Tajawal'
  | 'Almarai'
  | 'IBM Plex Sans Arabic'
  | 'Rubik'
  | 'Noto Kufi Arabic'
  | 'Amiri';

export type EnglishFontId =
  | 'Poppins'
  | 'Inter'
  | 'Montserrat'
  | 'Playfair Display'
  | 'Roboto'
  | 'Outfit'
  | 'DM Sans';

export type TemplateSectionId =
  | 'hero'
  | 'categories'
  | 'bestSellers'
  | 'offers'
  | 'branches'
  | 'footer';

export type TemplateCardStyle = 'rounded' | 'sharp' | 'minimal';
export type TemplateShadowStyle = 'none' | 'soft' | 'elevated';
export type TemplateSpacingStyle = 'compact' | 'comfortable' | 'spacious';

export type SelectiveColorPartKey =
  | 'heroOverlay'
  | 'restaurantName'
  | 'restaurantSubtitle'
  | 'installBtnBg'
  | 'installBtnText'
  | 'categoryTitle'
  | 'itemCardBg'
  | 'itemName'
  | 'priceColor'
  | 'bottomBarBg'
  | 'pageBg';

export interface PartColorMeta {
  base: string;
  shade: number;
}

export interface TemplateColors {
  primary: string;
  secondary: string;
  background: string;
  text: string;
  button: string;
  paletteId?: string;
  heroOverlay?: string;
  restaurantName?: string;
  restaurantSubtitle?: string;
  installBtnBg?: string;
  installBtnText?: string;
  categoryTitle?: string;
  itemCardBg?: string;
  itemName?: string;
  priceColor?: string;
  bottomBarBg?: string;
  pageBg?: string;
  partMeta?: Partial<Record<SelectiveColorPartKey, PartColorMeta>>;
}

export interface TemplateFonts {
  arHeading: ArabicFontId;
  arBody: ArabicFontId;
  enHeading: EnglishFontId;
  enBody: EnglishFontId;
}

export interface TemplateDesign {
  cardStyle: TemplateCardStyle;
  borderRadius: number; // px: e.g. 0, 8, 16, 24
  shadow: TemplateShadowStyle;
  spacing: TemplateSpacingStyle;
}

export interface TemplateBackgrounds {
  brandBackgroundImage?: string;
  brandBackgroundPublicId?: string;
  menuBackgroundMode?: 'solid' | 'brand' | 'custom';
  menuBackgroundImage?: string;
  menuBackgroundPublicId?: string;
  menuBackgroundColor?: string;
}

export interface TemplateSettings {
  template_id: string;
  colors: TemplateColors;
  fonts: TemplateFonts;
  design: TemplateDesign;
  layout_order: TemplateSectionId[];
  backgrounds: TemplateBackgrounds;
  updated_at?: string;
}

export interface SocialLinksConfig {
  phone?: string;
  showPhone?: boolean;
  whatsappNumber?: string;
  whatsappLink?: string;
  showWhatsapp?: boolean;
  instagramLink?: string;
  showInstagram?: boolean;
  tiktokLink?: string;
  showTiktok?: boolean;
  facebookLink?: string;
  showFacebook?: boolean;
}

export interface GalleryPhoto {
  slot: number; // 1 to 60
  image: string;
  publicId?: string;
  caption: string;
  sizeKb?: number;
}

export interface MenuBranch {
  id: string;
  nameAr: string;
  nameEn: string;
  addressAr: string;
  addressEn: string;
  phone?: string;
  whatsapp?: string;
  workingHours?: string;
  googleMapsUrl?: string;
  googleMapsEmbedUrl?: string;
  googleReviewsUrl?: string;
}

export interface ProductSize {
  id: string;
  name: string;
  price: number;
  isActive?: boolean;
  isDefault?: boolean;
  sortOrder?: number;
}

export interface MenuItem {
  id: string;
  nameAr: string;
  nameEn: string;
  descAr: string;
  descEn: string;
  price: number;
  oldPrice?: number;
  image: string;
  imagePublicId?: string;
  originalImage?: string;
  imageSizeKb?: number;
  isBestSeller: boolean;
  isOffer?: boolean;
  isAvailable?: boolean;
  isEnhanced?: boolean;
  hasSizes?: boolean;
  sizes?: ProductSize[];
}

export interface MenuCategory {
  id: string;
  nameAr: string;
  nameEn: string;
  items: MenuItem[];
}

export interface MenuItemAnalyticsStat {
  itemId: string;
  nameAr: string;
  nameEn: string;
  clicks: number;
}

export interface MenuAnalyticsSummary {
  menuKey: string;
  totalViews: number;
  totalItemClicks: number;
  itemClicks: Record<string, MenuItemAnalyticsStat>;
  dailyViews: Record<string, number>;
  updatedAt?: string;
}

export type OrderStatus =
  | 'new'
  | 'confirmed'
  | 'preparing'
  | 'delivered'
  | 'cancelled';

export type OrderType = 'delivery' | 'pickup';

export type OrderPaymentMethod = 'cash' | 'vodafone_cash' | 'instapay';

export interface OrderItemRecord {
  itemId: string;
  sizeId?: string;
  sizeName?: string;
  nameAr: string;
  nameEn: string;
  quantity: number;
  unitPrice: number;
  notes?: string;
  lineTotal: number;
}

export interface BranchRecord {
  id: string;
  name: string;
  address: string;
  phone: string;
  googleMapsUrl?: string;
  latitude: number | null;
  longitude: number | null;
  isActive: boolean;
  sortOrder: number;
  zonesCount?: number;
  ordersCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface DeliveryZoneRecord {
  id: string;
  branchId: string;
  name: string;
  deliveryFee: number;
  estimatedMinutes: number;
  isActive: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export type DiscountType = 'percent' | 'fixed';

export type DiscountCodeStatus =
  | 'active'
  | 'inactive'
  | 'expired'
  | 'exhausted'
  | 'scheduled';

export interface DiscountCodeRecord {
  id: string;
  code: string;
  discountType: DiscountType;
  discountValue: number;
  minOrderAmount: number | null;
  maxDiscountAmount: number | null;
  usageLimit: number | null;
  usedCount: number;
  startsAt: string | null;
  expiresAt: string | null;
  branchId: string | null;
  isActive: boolean;
  status?: DiscountCodeStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface AppliedDiscountInfo {
  id: string;
  code: string;
  discountType: DiscountType;
  discountValue: number;
  minOrderAmount: number | null;
  maxDiscountAmount: number | null;
  branchId: string | null;
  discountAmount: number;
}

export interface MenuOrder {
  id: string;
  orderNumber: string;
  menuId: string;
  shortCode: string;
  restaurantName: string;
  branchId?: string;
  branchName?: string;
  deliveryZoneId?: string;
  deliveryZoneName?: string;
  discountCodeId?: string;
  discountCode?: string;
  discountAmount?: number;
  customerName: string;
  customerPhone: string;
  secondaryPhone?: string;
  whatsappNumber?: string;
  landline?: string;
  customerAddress: string;
  customerLatitude?: number | null;
  customerLongitude?: number | null;
  customerMapsUrl?: string;
  orderType: OrderType;
  paymentMethod: OrderPaymentMethod;
  notes: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  status: OrderStatus;
  items: OrderItemRecord[];
  whatsappUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface OwnerAdminProfile {
  name: string;
  email: string;
  role: 'owner' | 'admin';
}

export interface MenuData {
  id?: string;
  shortCode?: string;
  customDomain?: string;
  restaurantType?: RestaurantTypeId;
  restaurantNameAr: string;
  restaurantNameEn: string;

  // Menu Language Mode (Admin Controlled: 'ar' | 'en' | 'both')
  menuLanguageMode?: MenuLanguageMode;

  // 5 Phone Number Fields
  phone: string; // 1. Main Phone Number (Required - Call Now)
  whatsappPhone?: string; // 2. WhatsApp Number (Required - Order on WhatsApp)
  phone2?: string; // 3. Second Phone (Optional)
  phone3?: string; // 4. Third Phone (Optional)
  phone4?: string; // 5. Fourth Phone (Optional)

  // Social & Contact Links
  socialLinks?: SocialLinksConfig;

  // Address Fields
  addressAr?: string;
  addressEn?: string;

  // Up to 20 Branches (All Optional)
  branches?: MenuBranch[];

  // Welcome Phrase under Logo
  welcomeAr?: string;
  welcomeEn?: string;
  showWelcomePhrase?: boolean;

  // Working hours & service modes & fees
  openTime?: string; // HH:mm
  closeTime?: string; // HH:mm
  hasDelivery?: boolean;
  hasTakeaway?: boolean;
  hasDineIn?: boolean;
  minOrder?: number;
  deliveryFee?: number;

  // 60 Optional Restaurant Gallery Photos
  galleryPhotos?: GalleryPhoto[];

  // Logo & Logo Preservation Toggle (Default ON: keeps original background/colors/shape)
  logo: string;
  logoPublicId?: string;
  originalLogo?: string;
  keepOriginalLogo?: boolean;

  // Restaurant Subtitle (shown under Restaurant Name in Hero)
  subtitleAr?: string;
  subtitleEn?: string;

  // Brand & Menu Backgrounds (Cloudflare R2 folder: 'uploads')
  heroBgType?: 'image' | 'video';
  brandBgImage?: string;
  brandBgImagePublicId?: string;
  heroVideoUrl?: string;
  heroVideoPublicId?: string;
  heroVideoCoverImage?: string;
  heroVideoCoverPublicId?: string;
  heroVideoAutoPlayMuted?: boolean;
  heroVideoLoop?: boolean;
  heroVideoUseCover?: boolean;
  menuBgMode?: 'solid' | 'brand' | 'custom';
  menuBgImage?: string;
  menuBgImagePublicId?: string;
  menuBgColor?: string;

  // Colors & Per-Template Customization
  theme: ThemeId;
  templateId?: string;
  templateSettings?: TemplateSettings;
  allowCustomerColorChoice?: boolean;

  // Optional QR Code Toggle (Default OFF)
  showQrCode?: boolean;

  categories: MenuCategory[];
  createdAt?: string;
  isActive?: boolean;
  menuStatus?: MenuStatus;
}

export type MenuStatus = 'active' | 'paused' | 'closed';

export function resolveMenuStatus(
  menu: Pick<MenuData, 'menuStatus' | 'isActive'> | null | undefined
): MenuStatus {
  if (
    menu?.menuStatus === 'active' ||
    menu?.menuStatus === 'paused' ||
    menu?.menuStatus === 'closed'
  ) {
    return menu.menuStatus;
  }
  return menu?.isActive === false ? 'closed' : 'active';
}

export interface TrashedMenuItem {
  menu: MenuData;
  deletedAt: number; // Unix timestamp ms (auto-purged after 7 days)
}

export interface MenuTemplate {
  id: string;
  group: 'restaurants' | 'cafes' | 'fast-food' | 'sweets';
  nameAr: string;
  nameEn: string;
  subtitleAr: string;
  subtitleEn: string;
  restaurantType: RestaurantTypeId;
  theme: ThemeId;
  categories: MenuCategory[];
}
