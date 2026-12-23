import type { SupermarketProduct } from '../types/product';
import { SUPERMARKET_CATEGORIES } from '../data/starterCatalog';

export interface CategoryGraphicTheme {
  key: string;
  mediaSlug: string;
  filename: string;
  label: string;
  /** Path to crisp generated studio department hero asset */
  assetPath?: string;
  /** High-contrast vector fallback for rare departments without product photos */
  vectorStyle?: 'breakfast' | 'nuts' | 'spices' | 'tobacco' | 'household';
}

export interface OkalaCategoryTreeParent {
  id: number;
  name: string;
  imageUrl?: string;
  children?: Array<{
    id: number;
    name: string;
    fullPath: string;
    imageUrl?: string;
  }>;
}

export type CategoryImageSourceKind = 'custom' | 'product' | 'studio' | 'vector';

export interface CategoryVisualPlanItem {
  /** Full taxonomy path (e.g. "تنقلات" or "تنقلات > کیک و کلوچه") */
  fullPath: string;
  /** Leaf taxonomy name in WooCommerce */
  name: string;
  /** Parent taxonomy name when this is a child category */
  parentName: string;
  isParent: boolean;
  /** Number of products assigned to this node (direct for leaves, aggregate for parents) */
  productCount: number;
  /** Deterministic ASCII slug used for WP Media matching & ZIP filenames */
  mediaSlug: string;
  filename: string;
  sourceKind: CategoryImageSourceKind;
  /** Primary display URL or data URI */
  previewUrl: string;
  /** Public HTTPS URL or app asset URL for direct WooCommerce remote fetch */
  remoteSyncUrl: string;
  /** Candidate high-res product photos from this category so user can cycle visuals */
  candidateProductImages: string[];
  selectedCandidateIdx: number;
  /** Fallback studio department theme */
  studioTheme: CategoryGraphicTheme;
}

export const CATEGORY_GRAPHIC_THEMES: Record<string, CategoryGraphicTheme> = {
  dairy: {
    key: 'dairy',
    mediaSlug: 'woo-cat-dairy',
    filename: 'woo-cat-dairy.jpg',
    label: 'لبنیات',
    assetPath: '/src/assets/images/cat_dairy_graphic_1797431892016.jpg',
  },
  beverages: {
    key: 'beverages',
    mediaSlug: 'woo-cat-beverages',
    filename: 'woo-cat-beverages.jpg',
    label: 'نوشیدنی‌ها',
    assetPath: '/src/assets/images/cat_beverages_graphic_1797431894833.jpg',
  },
  groceries: {
    key: 'groceries',
    mediaSlug: 'woo-cat-groceries',
    filename: 'woo-cat-groceries.jpg',
    label: 'خواربار و کالاهای اساسی',
    assetPath: '/src/assets/images/cat_groceries_graphic_1797431893012.jpg',
  },
  snacks: {
    key: 'snacks',
    mediaSlug: 'woo-cat-snacks',
    filename: 'woo-cat-snacks.jpg',
    label: 'تنقلات و بیسکویت',
    assetPath: '/src/assets/images/cat_snacks_graphic_1797431894413.jpg',
  },
  proteins: {
    key: 'proteins',
    mediaSlug: 'woo-cat-proteins',
    filename: 'woo-cat-proteins.jpg',
    label: 'محصولات پروتئینی',
    assetPath: '/src/assets/images/cat_proteins_graphic_1797431894166.jpg',
  },
  cleaning: {
    key: 'cleaning',
    mediaSlug: 'woo-cat-cleaning',
    filename: 'woo-cat-cleaning.jpg',
    label: 'نظافت و شوینده',
    assetPath: '/src/assets/images/cat_cleaning_graphic_1797431896501.jpg',
  },
  fruits_veg: {
    key: 'fruits_veg',
    mediaSlug: 'woo-cat-fruits-veg',
    filename: 'woo-cat-fruits-veg.jpg',
    label: 'میوه و سبزیجات',
    assetPath: '/src/assets/images/cat_studio_fruits_veg_1797453581293.jpg',
  },
  bakery: {
    key: 'bakery',
    mediaSlug: 'woo-cat-bakery',
    filename: 'woo-cat-bakery.jpg',
    label: 'نان و شیرینی تازه',
    assetPath: '/src/assets/images/cat_studio_bakery_bread_1797453580992.jpg',
  },
  canned_spices: {
    key: 'canned_spices',
    mediaSlug: 'woo-cat-canned-spices',
    filename: 'woo-cat-canned-spices.jpg',
    label: 'کنسرو، چاشنی و ادویه',
    assetPath: '/src/assets/images/cat_studio_canned_spices_1797453580393.jpg',
  },
  cosmetics: {
    key: 'cosmetics',
    mediaSlug: 'woo-cat-cosmetics',
    filename: 'woo-cat-cosmetics.jpg',
    label: 'آرایشی و مراقبت شخصی',
    assetPath: '/src/assets/images/cat_studio_cosmetics_care_1797453579330.jpg',
  },
  baby: {
    key: 'baby',
    mediaSlug: 'woo-cat-baby',
    filename: 'woo-cat-baby.jpg',
    label: 'مادر و کودک',
    assetPath: '/src/assets/images/cat_studio_baby_care_1797453580648.jpg',
  },
  pet_household: {
    key: 'pet_household',
    mediaSlug: 'woo-cat-pet-household',
    filename: 'woo-cat-pet-household.jpg',
    label: 'حیوانات خانگی و ملزومات خانه',
    assetPath: '/src/assets/images/cat_studio_pet_household_1797453580841.jpg',
  },
  breakfast: {
    key: 'breakfast',
    mediaSlug: 'woo-cat-breakfast',
    filename: 'woo-cat-breakfast.png',
    label: 'صبحانه (عسل و مربا)',
    vectorStyle: 'breakfast',
  },
  nuts: {
    key: 'nuts',
    mediaSlug: 'woo-cat-nuts',
    filename: 'woo-cat-nuts.png',
    label: 'آجیل و خشکبار',
    vectorStyle: 'nuts',
  },
  spices: {
    key: 'spices',
    mediaSlug: 'woo-cat-spices',
    filename: 'woo-cat-spices.png',
    label: 'ادویه و چاشنی',
    vectorStyle: 'spices',
  },
  tobacco: {
    key: 'tobacco',
    mediaSlug: 'woo-cat-tobacco',
    filename: 'woo-cat-tobacco.png',
    label: 'دخانیات',
    vectorStyle: 'tobacco',
  },
  household: {
    key: 'household',
    mediaSlug: 'woo-cat-household',
    filename: 'woo-cat-household.png',
    label: 'لوازم مصرفی و خانگی',
    vectorStyle: 'household',
  },
};

export function normalizeFaKey(text: string): string {
  return text
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stableCategorySlug(fullPath: string): string {
  const norm = normalizeFaKey(fullPath).toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < norm.length; i++) {
    hash ^= norm.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const code = (hash >>> 0).toString(36).padStart(7, '0');
  return `woo-cat-${code}`;
}

export function upgradeHighResProductUrl(url: string, targetSize = 128): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  // Resize Okala CDN images directly to lightweight target dimensions (default 128x128 for mobile & desktop thumbnails)
  if (trimmed.includes('asset.okala.com/unsigned/rs:')) {
    return trimmed.replace(/\/size:\d+:\d+\//i, `/size:${targetSize}:${targetSize}/`);
  }
  return trimmed;
}

export function resolveGraphicThemeForCategory(categoryName: string): CategoryGraphicTheme {
  const norm = normalizeFaKey(categoryName);

  if (norm.includes('میوه') || norm.includes('سبزی') || norm.includes('صیفی')) {
    return CATEGORY_GRAPHIC_THEMES.fruits_veg;
  }
  if (norm.includes('نان') || norm.includes('سنگک') || norm.includes('بربری') || norm.includes('باگت')) {
    return CATEGORY_GRAPHIC_THEMES.bakery;
  }
  if (norm.includes('مادر') || norm.includes('کودک') || norm.includes('نوزاد') || norm.includes('پوشک')) {
    return CATEGORY_GRAPHIC_THEMES.baby;
  }
  if (norm.includes('آرایش') || norm.includes('زیبایی') || norm.includes('شامپو') || norm.includes('پوست') || norm.includes('مو') || norm.includes('بانوان') || norm.includes('عطر')) {
    return CATEGORY_GRAPHIC_THEMES.cosmetics;
  }
  if (norm.includes('کنسرو') || norm.includes('تن ماهی') || norm.includes('غذای آماده')) {
    return CATEGORY_GRAPHIC_THEMES.canned_spices;
  }
  if (norm.includes('ادویه') || norm.includes('چاشنی') || norm.includes('سس') || norm.includes('زعفران')) {
    return CATEGORY_GRAPHIC_THEMES.spices;
  }
  if (norm.includes('لبنیات') || norm.includes('شیر') || norm.includes('پنیر') || norm.includes('ماست') || norm.includes('کره') || norm.includes('دوغ')) {
    return CATEGORY_GRAPHIC_THEMES.dairy;
  }
  if (norm.includes('نوشیدنی') || norm.includes('آبمیوه') || norm.includes('نوشابه') || norm.includes('چای') || norm.includes('قهوه') || norm.includes('دمنوش') || norm.includes('آب معدنی')) {
    return CATEGORY_GRAPHIC_THEMES.beverages;
  }
  if (norm.includes('آجیل') || norm.includes('خشکبار') || norm.includes('پسته') || norm.includes('خرما') || norm.includes('شیرینی')) {
    return CATEGORY_GRAPHIC_THEMES.nuts;
  }
  if (norm.includes('صبحانه') || norm.includes('عسل') || norm.includes('مربا') || norm.includes('غلات صبحانه')) {
    return CATEGORY_GRAPHIC_THEMES.breakfast;
  }
  if (norm.includes('تنقلات') || norm.includes('بیسکویت') || norm.includes('شکلات') || norm.includes('چیپس') || norm.includes('کیک') || norm.includes('پفک')) {
    return CATEGORY_GRAPHIC_THEMES.snacks;
  }
  if (norm.includes('پروتئین') || norm.includes('مرغ') || norm.includes('تخم') || norm.includes('سوسیس') || norm.includes('گوشت') || norm.includes('ماهی')) {
    return CATEGORY_GRAPHIC_THEMES.proteins;
  }
  if (norm.includes('شوینده') || norm.includes('نظافت') || norm.includes('دستمال') || norm.includes('بهداشت')) {
    return CATEGORY_GRAPHIC_THEMES.cleaning;
  }
  if (norm.includes('حیوانات') || norm.includes('سگ') || norm.includes('گربه')) {
    return CATEGORY_GRAPHIC_THEMES.pet_household;
  }
  if (norm.includes('دخانیات') || norm.includes('سیگار') || norm.includes('تنباکو')) {
    return CATEGORY_GRAPHIC_THEMES.tobacco;
  }
  if (norm.includes('لوازم') || norm.includes('مصرفی') || norm.includes('خانگی') || norm.includes('خانه') || norm.includes('یکبار مصرف')) {
    return CATEGORY_GRAPHIC_THEMES.household;
  }
  return CATEGORY_GRAPHIC_THEMES.groceries;
}

/**
 * Build a non-repeating, crystal-clear visual assignment plan for EVERY active parent and child category.
 * Subcategories get unique, deduplicated product images sized to targetSize (default 128x128);
 * Parent departments get crisp regenerated studio hero graphics.
 */
export function buildCategoryVisualPlan(
  products: SupermarketProduct[],
  okalaTree: OkalaCategoryTreeParent[],
  options: {
    customUrls: Record<string, string>;
    candidateChoices: Record<string, number>;
    forceStudioMode?: Record<string, boolean>;
    targetSize?: number;
  }
): CategoryVisualPlanItem[] {
  const { customUrls, candidateChoices, forceStudioMode = {}, targetSize = 128 } = options;

  const directCandidates = new Map<string, string[]>();
  const parentCandidates = new Map<string, string[]>();
  const directCounts = new Map<string, number>();
  const parentCounts = new Map<string, number>();
  const allFullPaths = new Set<string>(SUPERMARKET_CATEGORIES);
  const parentsSet = new Set<string>();

  for (const cat of SUPERMARKET_CATEGORIES) {
    const segs = cat.split('>').map((s) => normalizeFaKey(s)).filter(Boolean);
    if (segs[0]) parentsSet.add(segs[0]);
  }

  for (const p of products) {
    const rawCat = normalizeFaKey(p.category || '');
    if (!rawCat) continue;
    allFullPaths.add(rawCat);
    const segs = rawCat.split('>').map((s) => s.trim()).filter(Boolean);
    const parent = segs[0];
    if (parent) {
      parentsSet.add(parent);
      parentCounts.set(parent, (parentCounts.get(parent) || 0) + 1);
    }
    directCounts.set(rawCat, (directCounts.get(rawCat) || 0) + 1);

    const img = upgradeHighResProductUrl(p.imageUrl || '', targetSize);
    if (img && /^https?:\/\//i.test(img) && !/\/category\//i.test(img)) {
      const list = directCandidates.get(rawCat) || [];
      if (!list.includes(img)) list.push(img);
      directCandidates.set(rawCat, list);

      if (parent) {
        const pList = parentCandidates.get(parent) || [];
        if (!pList.includes(img)) pList.push(img);
        parentCandidates.set(parent, pList);
      }
    }
  }

  const okalaImageByPath = new Map<string, string>();
  for (const parent of okalaTree) {
    const pName = normalizeFaKey(parent.name);
    if (pName && parent.imageUrl) {
      okalaImageByPath.set(pName, upgradeHighResProductUrl(parent.imageUrl, targetSize));
    }
    for (const ch of parent.children || []) {
      const full = normalizeFaKey(ch.fullPath);
      if (full && ch.imageUrl) {
        okalaImageByPath.set(full, upgradeHighResProductUrl(ch.imageUrl, targetSize));
      }
    }
  }

  interface RawNode {
    fullPath: string;
    name: string;
    parentName: string;
    isParent: boolean;
    productCount: number;
  }

  const nodeMap = new Map<string, RawNode>();

  for (const parent of parentsSet) {
    nodeMap.set(parent, {
      fullPath: parent,
      name: parent,
      parentName: '',
      isParent: true,
      productCount: parentCounts.get(parent) || 0,
    });
  }

  for (const fullPath of allFullPaths) {
    const segs = fullPath.split('>').map((s) => s.trim()).filter(Boolean);
    if (segs.length <= 1) {
      const pName = segs[0] || fullPath;
      if (!nodeMap.has(pName)) {
        nodeMap.set(pName, {
          fullPath: pName,
          name: pName,
          parentName: '',
          isParent: true,
          productCount: parentCounts.get(pName) || directCounts.get(fullPath) || 0,
        });
      }
      continue;
    }

    const parentName = segs[0];
    const leafName = segs.slice(1).join(' > ');
    const normFull = `${parentName} > ${leafName}`;
    nodeMap.set(normFull, {
      fullPath: normFull,
      name: leafName,
      parentName,
      isParent: false,
      productCount: directCounts.get(fullPath) || 0,
    });
  }

  const sortedNodes = Array.from(nodeMap.values()).sort((a, b) => {
    if (a.isParent !== b.isParent) return a.isParent ? -1 : 1;
    return b.productCount - a.productCount || a.fullPath.localeCompare(b.fullPath, 'fa');
  });

  const usedRemoteUrls = new Set<string>();
  const usedStudioKeys = new Set<string>();

  return sortedNodes.map((node) => {
    const studioTheme = resolveGraphicThemeForCategory(node.fullPath);
    const baseCandidates = node.isParent
      ? parentCandidates.get(node.name) || []
      : directCandidates.get(node.fullPath) || [];

    const okalaCatImg = okalaImageByPath.get(node.fullPath);
    const allCandidates = okalaCatImg && !baseCandidates.includes(okalaCatImg)
      ? [...baseCandidates, okalaCatImg]
      : [...baseCandidates];

    const mediaSlug = node.isParent && !usedStudioKeys.has(studioTheme.key)
      ? studioTheme.mediaSlug
      : stableCategorySlug(node.fullPath);
    const filename = `${mediaSlug}.jpg`;

    const customUrl = (customUrls[node.fullPath] || '').trim();
    if (customUrl) {
      return {
        ...node,
        mediaSlug,
        filename,
        sourceKind: 'custom' as const,
        previewUrl: customUrl,
        remoteSyncUrl: customUrl,
        candidateProductImages: allCandidates,
        selectedCandidateIdx: 0,
        studioTheme,
      };
    }

    const preferStudio = Boolean(forceStudioMode[node.fullPath]) || (node.isParent && Boolean(studioTheme.assetPath) && !usedStudioKeys.has(studioTheme.key));

    if (!preferStudio && allCandidates.length > 0) {
      let chosenIdx = candidateChoices[node.fullPath];
      if (typeof chosenIdx !== 'number' || chosenIdx < 0 || chosenIdx >= allCandidates.length) {
        const freshIdx = allCandidates.findIndex((url) => !usedRemoteUrls.has(url));
        chosenIdx = freshIdx >= 0 ? freshIdx : 0;
      }
      const chosenUrl = allCandidates[chosenIdx];
      usedRemoteUrls.add(chosenUrl);

      return {
        ...node,
        mediaSlug,
        filename,
        sourceKind: 'product' as const,
        previewUrl: chosenUrl,
        remoteSyncUrl: chosenUrl,
        candidateProductImages: allCandidates,
        selectedCandidateIdx: chosenIdx,
        studioTheme,
      };
    }

    if (studioTheme.assetPath) {
      usedStudioKeys.add(studioTheme.key);
      return {
        ...node,
        mediaSlug,
        filename,
        sourceKind: 'studio' as const,
        previewUrl: studioTheme.assetPath,
        remoteSyncUrl: typeof window !== 'undefined' ? `${window.location.origin}${studioTheme.assetPath}` : studioTheme.assetPath,
        candidateProductImages: allCandidates,
        selectedCandidateIdx: 0,
        studioTheme,
      };
    }

    usedStudioKeys.add(studioTheme.key);
    return {
      ...node,
      mediaSlug,
      filename,
      sourceKind: 'vector' as const,
      previewUrl: '',
      remoteSyncUrl: okalaCatImg || '',
      candidateProductImages: allCandidates,
      selectedCandidateIdx: 0,
      studioTheme,
    };
  });
}

/**
 * Render a crisp, ultra-lightweight 128x128 (or targetSize) JPEG (~3-6 KB) on a uniform #F2F5F8 studio backdrop.
 */
export async function renderStudioCompositedPngBytes(
  imageUrl: string,
  targetSize = 128,
  isFullBleedStudio = false
): Promise<Uint8Array> {
  if (typeof document === 'undefined') {
    throw new Error('Canvas unavailable outside browser');
  }

  const size = Math.max(64, Math.min(512, Math.round(targetSize)));
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const loadViaImg = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Image load error'));
      img.src = src;
    });

  const isLocalOrData =
    imageUrl.startsWith('data:') ||
    imageUrl.startsWith('/') ||
    imageUrl.startsWith(window.location.origin);
  const fetchSrc = isLocalOrData
    ? imageUrl
    : `/api/image-proxy?url=${encodeURIComponent(imageUrl)}`;

  const img = await loadViaImg(fetchSrc);

  // Uniform #F2F5F8 studio radial backdrop
  const bg = ctx.createRadialGradient(size * 0.5, size * 0.42, size * 0.06, size * 0.5, size * 0.5, size * 0.72);
  bg.addColorStop(0, '#FAFBFC');
  bg.addColorStop(1, '#E8EDF3');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  if (isFullBleedStudio) {
    // Full-bleed studio covers resize cleanly edge-to-edge
    ctx.drawImage(img, 0, 0, size, size);
  } else {
    // Soft floor contact shadow
    ctx.save();
    const shadow = ctx.createRadialGradient(size * 0.5, size * 0.85, size * 0.03, size * 0.5, size * 0.85, size * 0.28);
    shadow.addColorStop(0, 'rgba(15, 23, 42, 0.14)');
    shadow.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.ellipse(size * 0.5, size * 0.85, size * 0.28, size * 0.045, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const maxBox = size * 0.82;
    const ratio = Math.min(maxBox / (img.naturalWidth || size), maxBox / (img.naturalHeight || size));
    const drawW = (img.naturalWidth || size) * ratio;
    const drawH = (img.naturalHeight || size) * ratio;
    const dx = (size - drawW) / 2;
    const dy = (size - drawH) / 2 - size * 0.015;

    ctx.save();
    const isJpg = /\.jpe?g(\?|$)/i.test(imageUrl) || imageUrl.includes('/product/');
    if (isJpg) {
      ctx.globalCompositeOperation = 'multiply';
    }
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode JPEG'))),
      'image/jpeg',
      0.85
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Render cohesive lightweight 128x128 (or targetSize) studio graphic JPEG on #F2F5F8 backdrop.
 */
export function renderStudioVectorDataUrl(
  style: 'breakfast' | 'nuts' | 'spices' | 'tobacco' | 'household',
  targetSize = 128
): string {
  if (typeof document === 'undefined') return '';
  const size = Math.max(64, Math.min(512, Math.round(targetSize)));
  const k = size / 600;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const bg = ctx.createRadialGradient(size * 0.5, size * 0.42, 30 * k, size * 0.5, size * 0.5, size * 0.72);
  bg.addColorStop(0, '#FAFBFC');
  bg.addColorStop(1, '#E8EDF3');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.scale(k, k);

  const shadow = ctx.createRadialGradient(300, 456, 8, 300, 456, 175);
  shadow.addColorStop(0, 'rgba(15, 23, 42, 0.16)');
  shadow.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.ellipse(300, 456, 175, 28, 0, 0, Math.PI * 2);
  ctx.fill();

  const roundRect = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.closePath();
  };

  if (style === 'breakfast') {
    const jamGrad = ctx.createLinearGradient(150, 230, 280, 440);
    jamGrad.addColorStop(0, '#E11D48');
    jamGrad.addColorStop(1, '#9F1239');
    ctx.fillStyle = jamGrad;
    roundRect(150, 245, 130, 175, 24);
    ctx.fill();
    ctx.fillStyle = '#E2E8F0';
    roundRect(164, 222, 102, 24, 8);
    ctx.fill();

    const honeyGrad = ctx.createLinearGradient(305, 200, 450, 440);
    honeyGrad.addColorStop(0, '#FBBF24');
    honeyGrad.addColorStop(1, '#D97706');
    ctx.fillStyle = honeyGrad;
    roundRect(305, 220, 145, 200, 28);
    ctx.fill();
    ctx.fillStyle = '#B47B44';
    roundRect(320, 192, 115, 30, 10);
    ctx.fill();
  } else if (style === 'nuts') {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(300, 310, 140, 0, Math.PI);
    ctx.closePath();
    ctx.fill();

    const nutColors = ['#A3E635', '#D97706', '#92400E', '#BEF264', '#B45309'];
    const positions = [
      [230, 295], [275, 275], [325, 280], [368, 298],
      [255, 305], [302, 298], [348, 308], [290, 260],
    ];
    positions.forEach(([nx, ny], i) => {
      ctx.fillStyle = nutColors[i % nutColors.length];
      ctx.beginPath();
      ctx.ellipse(nx, ny, 24, 16, (i * 0.4) % Math.PI, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (style === 'spices') {
    const jars = [
      { x: 145, h: 170, c1: '#EF4444', c2: '#991B1B' },
      { x: 255, h: 205, c1: '#F59E0B', c2: '#B45309' },
      { x: 365, h: 170, c1: '#10B981', c2: '#065F46' },
    ];
    jars.forEach((j) => {
      const grad = ctx.createLinearGradient(j.x, 420 - j.h, j.x + 90, 420);
      grad.addColorStop(0, j.c1);
      grad.addColorStop(1, j.c2);
      ctx.fillStyle = grad;
      roundRect(j.x, 420 - j.h, 90, j.h, 20);
      ctx.fill();
      ctx.fillStyle = '#CBD5E1';
      roundRect(j.x + 12, 398 - j.h, 66, 24, 8);
      ctx.fill();
    });
  } else if (style === 'tobacco') {
    const packGrad = ctx.createLinearGradient(185, 165, 335, 435);
    packGrad.addColorStop(0, '#334155');
    packGrad.addColorStop(1, '#1E293B');
    ctx.fillStyle = packGrad;
    roundRect(190, 175, 145, 255, 20);
    ctx.fill();
    ctx.fillStyle = '#CBD5E1';
    roundRect(190, 230, 145, 14, 0);
    ctx.fill();

    const lighterGrad = ctx.createLinearGradient(360, 250, 430, 430);
    lighterGrad.addColorStop(0, '#E2E8F0');
    lighterGrad.addColorStop(1, '#94A3B8');
    ctx.fillStyle = lighterGrad;
    roundRect(356, 260, 68, 170, 16);
    ctx.fill();
    ctx.fillStyle = '#475569';
    roundRect(360, 236, 60, 26, 6);
    ctx.fill();
  } else {
    const boxGrad = ctx.createLinearGradient(155, 205, 295, 420);
    boxGrad.addColorStop(0, '#FFFFFF');
    boxGrad.addColorStop(1, '#DCE4EE');
    ctx.fillStyle = boxGrad;
    roundRect(158, 212, 138, 210, 22);
    ctx.fill();
    ctx.fillStyle = '#0F766E';
    roundRect(182, 252, 90, 26, 8);
    ctx.fill();

    const drawBattery = (x: number, accent: string) => {
      ctx.fillStyle = '#1E293B';
      roundRect(x, 268, 46, 155, 10);
      ctx.fill();
      ctx.fillStyle = accent;
      roundRect(x, 268, 46, 48, 10);
      ctx.fill();
      ctx.fillStyle = '#CBD5E1';
      roundRect(x + 13, 256, 20, 13, 4);
      ctx.fill();
    };
    drawBattery(320, '#10B981');
    drawBattery(378, '#059669');
  }

  ctx.restore();
  return canvas.toDataURL('image/jpeg', 0.85);
}

export async function fetchAssetBytes(urlOrDataUrl: string): Promise<Uint8Array> {
  const res = await fetch(urlOrDataUrl);
  if (!res.ok) throw new Error('خطا در دریافت فایل تصویر');
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}
