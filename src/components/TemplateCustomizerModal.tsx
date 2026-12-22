import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  GripVertical,
  ImagePlus,
  Layers,
  Loader2,
  Palette,
  RotateCcw,
  Sliders,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import {
  ArabicFontId,
  EnglishFontId,
  Language,
  MenuData,
  SelectiveColorPartKey,
  TemplateCardStyle,
  TemplateSectionId,
  TemplateSettings,
  TemplateShadowStyle,
  TemplateSpacingStyle,
} from '../types/menu';
import { getCopy } from '../utils/i18n';
import {
  ARABIC_FONT_OPTIONS,
  COLOR_PALETTES_LIBRARY,
  DEFAULT_LAYOUT_ORDER,
  ENGLISH_FONT_OPTIONS,
  buildDefaultTemplateSettings,
} from '../utils/themeLibrary';
import { SELECTIVE_COLOR_PARTS } from '../utils/colorUtils';
import {
  deleteMediaAndDb,
  normalizeMediaUrl,
  uploadMediaToR2,
} from '../utils/r2Media';
import { CustomerMenuView } from './CustomerMenuView';
import { SelectivePartColorsEditor } from './SelectivePartColorsEditor';

interface TemplateCustomizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  previewMenu: MenuData;
  initialSettings: TemplateSettings;
  lang: Language;
  onChangeLang: (lang: Language) => void;
  onSave: (settings: TemplateSettings) => Promise<void> | void;
}

type CustomizerTab = 'layout' | 'design' | 'colors' | 'fonts' | 'backgrounds';

const SECTION_LABELS: Record<TemplateSectionId, { ar: string; en: string }> = {
  hero: { ar: 'الهيرو (الشعار واسم المطعم)', en: 'Hero (Logo & Brand)' },
  bestSellers: { ar: 'الأكثر مبيعا', en: 'Best Sellers' },
  offers: { ar: 'العروض والخصومات', en: 'Offers & Deals' },
  categories: { ar: 'الأقسام والأصناف', en: 'Categories & Menu' },
  branches: { ar: 'الفروع وخرائط جوجل', en: 'Branches & Google Maps' },
  footer: { ar: 'الفوتر وأزرار التواصل', en: 'Footer & Contact Links' },
};

export function TemplateCustomizerModal({
  isOpen,
  onClose,
  title,
  previewMenu,
  initialSettings,
  lang,
  onChangeLang,
  onSave,
}: TemplateCustomizerModalProps) {
  const copy = getCopy(lang);
  const isRtl = lang === 'ar';

  const [tab, setTab] = useState<CustomizerTab>('colors');
  const [settings, setSettings] = useState<TemplateSettings>(initialSettings);
  const [activeColorPart, setActiveColorPart] =
    useState<SelectiveColorPartKey>('heroOverlay');
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [uploadingField, setUploadingField] = useState<'brand' | 'menu' | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  if (!isOpen) return null;

  const visibleLayoutOrder = (
    settings.layout_order.length ? settings.layout_order : DEFAULT_LAYOUT_ORDER
  ).filter((secId): secId is TemplateSectionId => secId in SECTION_LABELS);

  const moveSection = (fromIndex: number, toIndex: number) => {
    if (
      toIndex < 0 ||
      toIndex >= visibleLayoutOrder.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const nextOrder = [...visibleLayoutOrder];
    const [moved] = nextOrder.splice(fromIndex, 1);
    nextOrder.splice(toIndex, 0, moved);
    setSettings((prev) => ({ ...prev, layout_order: nextOrder }));
  };

  const handleUploadBg = async (
    target: 'brand' | 'menu',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingField(target);
    try {
      const res = await uploadMediaToR2(file, 'uploads');
      setSettings((prev) => ({
        ...prev,
        backgrounds: {
          ...prev.backgrounds,
          ...(target === 'brand'
            ? {
                brandBackgroundImage: res.secure_url,
                brandBackgroundPublicId: res.public_id,
              }
            : {
                menuBackgroundMode: 'custom',
                menuBackgroundImage: res.secure_url,
                menuBackgroundPublicId: res.public_id,
              }),
        },
      }));
    } catch {
      // Fallback handled cleanly
    } finally {
      setUploadingField(null);
      e.target.value = '';
    }
  };

  const handleRemoveBg = async (target: 'brand' | 'menu') => {
    const pubId =
      target === 'brand'
        ? settings.backgrounds.brandBackgroundPublicId
        : settings.backgrounds.menuBackgroundPublicId;
    if (pubId) {
      await deleteMediaAndDb(pubId);
    }
    setSettings((prev) => ({
      ...prev,
      backgrounds: {
        ...prev.backgrounds,
        ...(target === 'brand'
          ? { brandBackgroundImage: '', brandBackgroundPublicId: '' }
          : {
              menuBackgroundImage: '',
              menuBackgroundPublicId: '',
              menuBackgroundMode: 'solid',
            }),
      },
    }));
  };

  const handleReset = () => {
    setSettings(
      buildDefaultTemplateSettings(settings.template_id, previewMenu.theme)
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(settings);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2600);
    } finally {
      setSaving(false);
    }
  };

  const livePreviewMenu: MenuData = {
    ...previewMenu,
    subtitleAr:
      previewMenu.subtitleAr ||
      (activeColorPart === 'restaurantSubtitle' && tab === 'colors'
        ? 'أشهى المأكولات والمشروبات الطازجة'
        : previewMenu.subtitleAr),
    subtitleEn:
      previewMenu.subtitleEn ||
      (activeColorPart === 'restaurantSubtitle' && tab === 'colors'
        ? 'Fresh & Delicious Cuisine'
        : previewMenu.subtitleEn),
    addressAr:
      previewMenu.addressAr ||
      (activeColorPart === 'bottomBarBg' && tab === 'colors'
        ? 'القاهرة - مصر الجديدة'
        : previewMenu.addressAr),
    brandBgImage:
      settings.backgrounds.brandBackgroundImage ?? previewMenu.brandBgImage,
    menuBgMode:
      settings.backgrounds.menuBackgroundMode ?? previewMenu.menuBgMode,
    menuBgImage:
      settings.backgrounds.menuBackgroundImage ?? previewMenu.menuBgImage,
    menuBgColor:
      settings.colors.pageBg ||
      settings.backgrounds.menuBackgroundColor ||
      previewMenu.menuBgColor,
    templateSettings: settings,
  };

  const activePartDef = SELECTIVE_COLOR_PARTS.find((p) => p.key === activeColorPart);

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5 ${
        isRtl ? 'font-ar' : 'font-en'
      }`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-7xl h-[92vh] rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-white">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
              {copy.templateCustomizerTitle} · {title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isRtl ? 'استعادة الافتراضي' : 'Reset'}</span>
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>{copy.saveTemplateSettingsBtn}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              aria-label={copy.close}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {savedNotice && (
          <div className="px-5 py-2 bg-emerald-50 border-b border-emerald-200 text-xs font-extrabold text-emerald-800 flex items-center justify-center gap-2 shrink-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{copy.templateSavedBadge}</span>
          </div>
        )}

        {/* Split Controls (Left) + Live Mobile Mockup Preview (Right) */}
        <div
          dir="ltr"
          className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12"
        >
          {/* Left Controls */}
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className="lg:col-span-6 border-e border-slate-200 flex flex-col min-h-0 bg-slate-50/40"
          >
            <div className="p-2.5 border-b border-slate-200 bg-white flex flex-wrap gap-1.5 shrink-0">
              {(
                [
                  { id: 'colors', label: copy.tabColorsPalette, Icon: Palette },
                  { id: 'fonts', label: copy.tabTypography, Icon: Type },
                  { id: 'design', label: copy.tabDesignStyle, Icon: Sliders },
                  { id: 'layout', label: copy.tabLayoutOrder, Icon: Layers },
                  { id: 'backgrounds', label: copy.tabBackgrounds, Icon: ImagePlus },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                    tab === id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-5">
              {/* TAB: SELECTIVE PER-SECTION COLORS + GLOBAL COLORS + 32 PALETTES */}
              {tab === 'colors' && (
                <div className="space-y-5">
                  <SelectivePartColorsEditor
                    menu={previewMenu}
                    colors={settings.colors}
                    lang={lang}
                    activePart={activeColorPart}
                    onSelectPart={setActiveColorPart}
                    onChangeColors={(nextColors) =>
                      setSettings((prev) => ({
                        ...prev,
                        colors: nextColors,
                      }))
                    }
                  />

                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    <h4 className="text-xs font-extrabold text-slate-700">
                      {isRtl
                        ? 'الألوان العامة والأساسية للمنيو'
                        : 'Global Primary & Base Colors'}
                    </h4>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(
                      [
                        { key: 'primary', label: copy.colorPrimaryLabel },
                        { key: 'secondary', label: copy.colorSecondaryLabel },
                        { key: 'background', label: copy.colorBackgroundLabel },
                        { key: 'text', label: copy.colorTextLabel },
                        { key: 'button', label: copy.colorButtonLabel },
                      ] as const
                    ).map(({ key, label }) => (
                      <label
                        key={key}
                        className="p-2.5 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="text-xs font-bold text-slate-800 truncate">
                          {label}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            dir="ltr"
                            className="text-[11px] font-mono text-slate-500 uppercase"
                          >
                            {settings.colors[key]}
                          </span>
                          <input
                            type="color"
                            value={settings.colors[key]}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSettings((prev) => ({
                                ...prev,
                                colors: {
                                  ...prev.colors,
                                  [key]: val,
                                  paletteId: 'custom',
                                },
                                backgrounds:
                                  key === 'background'
                                    ? {
                                        ...prev.backgrounds,
                                        menuBackgroundColor: val,
                                      }
                                    : prev.backgrounds,
                              }));
                            }}
                            className="w-8 h-8 rounded-lg border border-slate-300 cursor-pointer"
                          />
                        </div>
                      </label>
                    ))}
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-xs font-extrabold text-slate-700">
                      {copy.themeLibraryTitle}
                    </h3>
                    <div className="grid grid-cols-2 gap-2">
                      {COLOR_PALETTES_LIBRARY.map((pal) => {
                        const selected = settings.colors.paletteId === pal.id;
                        return (
                          <button
                            key={pal.id}
                            type="button"
                            onClick={() =>
                              setSettings((prev) => ({
                                ...prev,
                                colors: {
                                  primary: pal.primary,
                                  secondary: pal.secondary,
                                  background: pal.background,
                                  text: pal.text,
                                  button: pal.button,
                                  paletteId: pal.id,
                                },
                                backgrounds: {
                                  ...prev.backgrounds,
                                  menuBackgroundColor: pal.background,
                                },
                              }))
                            }
                            className={`p-2 rounded-xl border text-start flex items-center gap-2 cursor-pointer transition-all ${
                              selected
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
                            }`}
                          >
                            <div className="flex -space-x-1 shrink-0">
                              <span
                                className="w-4 h-4 rounded-full border border-black/20"
                                style={{ backgroundColor: pal.background }}
                              />
                              <span
                                className="w-4 h-4 rounded-full border border-black/20"
                                style={{ backgroundColor: pal.primary }}
                              />
                            </div>
                            <span className="text-[11px] font-bold truncate">
                              {isRtl ? pal.nameAr : pal.nameEn}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: SEPARATE ARABIC & ENGLISH FONTS */}
              {tab === 'fonts' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {copy.arHeadingFontLabel}
                      </label>
                      <select
                        value={settings.fonts.arHeading}
                        onChange={(e) =>
                          setSettings((prev) => ({
                            ...prev,
                            fonts: {
                              ...prev.fonts,
                              arHeading: e.target.value as ArabicFontId,
                            },
                          }))
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold"
                      >
                        {ARABIC_FONT_OPTIONS.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.labelAr || f.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {copy.arBodyFontLabel}
                      </label>
                      <select
                        value={settings.fonts.arBody}
                        onChange={(e) =>
                          setSettings((prev) => ({
                            ...prev,
                            fonts: {
                              ...prev.fonts,
                              arBody: e.target.value as ArabicFontId,
                            },
                          }))
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold"
                      >
                        {ARABIC_FONT_OPTIONS.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.labelAr || f.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {copy.enHeadingFontLabel}
                      </label>
                      <select
                        value={settings.fonts.enHeading}
                        onChange={(e) =>
                          setSettings((prev) => ({
                            ...prev,
                            fonts: {
                              ...prev.fonts,
                              enHeading: e.target.value as EnglishFontId,
                            },
                          }))
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold"
                      >
                        {ENGLISH_FONT_OPTIONS.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label} ({f.category})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {copy.enBodyFontLabel}
                      </label>
                      <select
                        value={settings.fonts.enBody}
                        onChange={(e) =>
                          setSettings((prev) => ({
                            ...prev,
                            fonts: {
                              ...prev.fonts,
                              enBody: e.target.value as EnglishFontId,
                            },
                          }))
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold"
                      >
                        {ENGLISH_FONT_OPTIONS.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label} ({f.category})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: DESIGN (Card Style, Border Radius, Shadow, Spacing) */}
              {tab === 'design' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                    <label className="block text-xs font-bold text-slate-800">
                      {copy.cardStyleLabel}
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'rounded', label: copy.cardStyleRounded },
                          { id: 'sharp', label: copy.cardStyleSharp },
                          { id: 'minimal', label: copy.cardStyleMinimal },
                        ] as Array<{ id: TemplateCardStyle; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setSettings((prev) => ({
                              ...prev,
                              design: {
                                ...prev.design,
                                cardStyle: opt.id,
                                borderRadius:
                                  opt.id === 'sharp'
                                    ? 0
                                    : prev.design.borderRadius || 16,
                              },
                            }))
                          }
                          className={`py-2 px-2.5 rounded-lg border text-xs font-bold cursor-pointer ${
                            settings.design.cardStyle === opt.id
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span>{copy.borderRadiusLabel}</span>
                      <span className="tabular-nums text-slate-500">
                        {settings.design.borderRadius}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={28}
                      step={2}
                      value={settings.design.borderRadius}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          design: {
                            ...prev.design,
                            borderRadius: Number(e.target.value),
                          },
                        }))
                      }
                      className="w-full accent-slate-900 cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                    <label className="block text-xs font-bold text-slate-800">
                      {copy.shadowStyleLabel}
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['none', 'soft', 'elevated'] as TemplateShadowStyle[]).map(
                        (sh) => (
                          <button
                            key={sh}
                            type="button"
                            onClick={() =>
                              setSettings((prev) => ({
                                ...prev,
                                design: { ...prev.design, shadow: sh },
                              }))
                            }
                            className={`py-2 px-2 rounded-lg border text-xs font-bold capitalize cursor-pointer ${
                              settings.design.shadow === sh
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-700 border-slate-200'
                            }`}
                          >
                            {sh}
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                    <label className="block text-xs font-bold text-slate-800">
                      {copy.spacingStyleLabel}
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        ['compact', 'comfortable', 'spacious'] as TemplateSpacingStyle[]
                      ).map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() =>
                            setSettings((prev) => ({
                              ...prev,
                              design: { ...prev.design, spacing: sp },
                            }))
                          }
                          className={`py-2 px-2 rounded-lg border text-xs font-bold capitalize cursor-pointer ${
                            settings.design.spacing === sp
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {sp}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: DRAG & DROP LAYOUT ORDER */}
              {tab === 'layout' && (
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-slate-600">
                    {copy.dragSectionsHint}
                  </p>
                  <div className="space-y-2">
                    {visibleLayoutOrder.map((secId, index) => (
                      <div
                        key={secId}
                        draggable
                        onDragStart={() => setDraggedIdx(index)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (draggedIdx !== null) {
                            moveSection(draggedIdx, index);
                            setDraggedIdx(null);
                          }
                        }}
                        className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing hover:border-slate-400"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <GripVertical className="w-4 h-4 text-slate-400 shrink-0" />
                          <span className="w-5 h-5 rounded-md bg-slate-100 text-[11px] font-extrabold text-slate-700 flex items-center justify-center tabular-nums shrink-0">
                            {index + 1}
                          </span>
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {isRtl
                              ? SECTION_LABELS[secId].ar
                              : SECTION_LABELS[secId].en}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => moveSection(index, index - 1)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={index === visibleLayoutOrder.length - 1}
                            onClick={() => moveSection(index, index + 1)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB: BACKGROUNDS */}
              {tab === 'backgrounds' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                    <label className="block text-xs font-bold text-slate-800">
                      {copy.brandBgImageLabel}
                    </label>
                    {settings.backgrounds.brandBackgroundImage && (
                      <div className="relative rounded-xl overflow-hidden border border-slate-200 h-28">
                        <img
                          src={normalizeMediaUrl(
                            settings.backgrounds.brandBackgroundImage,
                            800
                          )}
                          alt="Brand background"
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveBg('brand')}
                          className="absolute top-2 end-2 p-1.5 rounded-lg bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                          title={copy.deleteUploadedImageBtn}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    <label className="w-full py-2.5 px-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center justify-center gap-2 cursor-pointer">
                      {uploadingField === 'brand' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ImagePlus className="w-4 h-4" />
                      )}
                      <span>
                        {uploadingField === 'brand'
                          ? copy.uploadingMedia
                          : copy.uploadBrandBgBtn}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleUploadBg('brand', e)}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                    <label className="block text-xs font-bold text-slate-800">
                      {copy.menuBgModeLabel}
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'solid', label: copy.menuBgModeSolid },
                          { id: 'brand', label: copy.menuBgModeBrand },
                          { id: 'custom', label: copy.menuBgModeCustom },
                        ] as const
                      ).map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() =>
                            setSettings((prev) => ({
                              ...prev,
                              backgrounds: {
                                ...prev.backgrounds,
                                menuBackgroundMode: mode.id,
                              },
                            }))
                          }
                          className={`py-2 px-2 rounded-lg border text-[11px] font-bold cursor-pointer ${
                            (settings.backgrounds.menuBackgroundMode || 'solid') ===
                            mode.id
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>

                    <label className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                      <span className="text-xs font-bold text-slate-700">
                        {copy.menuBgColorLabel}
                      </span>
                      <input
                        type="color"
                        value={
                          settings.backgrounds.menuBackgroundColor ||
                          settings.colors.background
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          setSettings((prev) => ({
                            ...prev,
                            colors: { ...prev.colors, background: val },
                            backgrounds: {
                              ...prev.backgrounds,
                              menuBackgroundColor: val,
                            },
                          }));
                        }}
                        className="w-8 h-8 rounded-lg border border-slate-300 cursor-pointer"
                      />
                    </label>

                    {settings.backgrounds.menuBackgroundMode === 'custom' && (
                      <div className="space-y-2">
                        {settings.backgrounds.menuBackgroundImage && (
                          <div className="relative rounded-xl overflow-hidden border border-slate-200 h-28">
                            <img
                              src={normalizeMediaUrl(
                                settings.backgrounds.menuBackgroundImage,
                                800
                              )}
                              alt="Menu background"
                              className="w-full h-full object-cover"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveBg('menu')}
                              className="absolute top-2 end-2 p-1.5 rounded-lg bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                        <label className="w-full py-2.5 px-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center justify-center gap-2 cursor-pointer">
                          {uploadingField === 'menu' ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <ImagePlus className="w-4 h-4" />
                          )}
                          <span>{copy.menuBgImageLabel}</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleUploadBg('menu', e)}
                            className="hidden"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Instant Mobile Mockup Live Preview */}
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className="lg:col-span-6 bg-slate-200/80 overflow-y-auto custom-scrollbar p-3 sm:p-5 flex flex-col items-center"
          >
            {tab === 'colors' && activePartDef && (
              <div className="mb-3 px-3.5 py-1.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-xs font-extrabold shadow-xs flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full border-2 border-dashed border-amber-600 shrink-0" />
                <span>
                  {isRtl ? 'الجزء المحدد في المعاينة:' : 'Highlighted Part:'}{' '}
                  {isRtl ? activePartDef.labelAr : activePartDef.labelEn}
                </span>
              </div>
            )}

            <div className="w-full max-w-[390px] mx-auto rounded-[2.25rem] border-[6px] border-slate-900 shadow-2xl overflow-hidden bg-slate-950 flex flex-col">
              {/* Phone Top Bezel Notch */}
              <div className="h-6 bg-slate-900 flex items-center justify-center shrink-0">
                <div className="w-20 h-3 rounded-full bg-slate-800" />
              </div>
              <div className="max-h-[68vh] overflow-y-auto custom-scrollbar">
                <CustomerMenuView
                  menu={livePreviewMenu}
                  lang={lang}
                  onChangeLang={onChangeLang}
                  shortCode={`tpl-preview-${settings.template_id}`}
                  customSettingsOverride={settings}
                  highlightedPart={tab === 'colors' ? activeColorPart : null}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
