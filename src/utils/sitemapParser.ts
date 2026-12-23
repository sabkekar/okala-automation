import type { SupermarketProduct } from '../types/product';
import { normalizePersianText } from './woocommerceCsv';

export interface SitemapCategoryInfo {
  slug: string;
  label: string;
  url: string;
  imageUrl: string;
}

export interface SitemapParseResult {
  totalUrls: number;
  products: SupermarketProduct[];
  brands: string[];
  categoriesInSitemap: SitemapCategoryInfo[];
  validImageCount: number;
  brokenImageCount: number;
  detectedCategoryBreakdown: Array<{ category: string; count: number }>;
}

export const FALLBACK_BRANDS = [
  'کاله',
  'میهن',
  'رامک',
  'پگاه',
  'دامداران',
  'روزانه',
  'صباح',
  'مطهر',
  'گلستان',
  'چای احمد',
  'دوغزال',
  'سحرخیز',
  'طبیعت',
  'محسن',
  'مژده',
  'مانا',
  'تک ماکارون',
  'زر ماکارون',
  'اویلا',
  'بهار',
  'لادن',
  'فامیلا',
  'غزال',
  'مهرام',
  'دلپذیر',
  'بیژن',
  'تبرک',
  'یک و یک',
  'چین چین',
  'عقاب',
  'کیمبال',
  'شیلتون',
  'مکنزی',
  'تحفه',
  'پیک',
  'هاتی کارا',
  'گلها',
  'سبزان',
  'ناصر',
  'پرسیل',
  'پریل',
  'اکتیو',
  'تاژ',
  'سافتلن',
  'دامستوس',
  'دورتو',
  'گلریز',
  'پاپیا',
  'تنو',
  'فول تایم',
  'لوسین',
  'یاکند',
  'بادوک',
  'فیروز',
  'شون',
  'سی گل',
  'مای',
  'هیدرودرم',
  'داو',
  'نیوآ',
  'سن ایچ',
  'سان استار',
  'عالیس',
  'کوکاکولا',
  'پپسی',
  'هی دی',
  'ایستک',
  'افس',
  'لئونارد',
  'آکوافینا',
  'کیوب لند',
  'مزمز',
  'چی توز',
  'مینو',
  'فرمند',
  'شیرین عسل',
  'نظری',
  'نادی',
  'فرخنده',
  'آیدین',
  'شیبا',
  'بنیس',
  'مرداس',
  'خانه سبز',
  'الگادو',
  'نستله',
  'نوتلا',
  'کیکس مکس',
  'ب.آ',
  'استونیش',
  'آلیما',
  'اتک',
  'کاریز',
];

const ORDERED_CATEGORY_RULES: Array<{ category: string; patterns: RegExp[] }> = [
  {
    category: 'دخانیات',
    patterns: [/سیگار\s|تنباکو\s|توتون\s|فیلتر\s*سیگار|کاغذ\s*سیگار/],
  },
  {
    category: 'شوینده و بهداشتی > بهداشت فردی',
    patterns: [
      /شامپو|نرم\s*کننده\s*مو|ماسک\s*مو|اسپری\s*(?:نرم\s*کننده|مو|بدن|ضد\s*تعریق)/,
      /صابون|مایع\s*دستشویی|ژل\s*شستشو|فوم\s*شستشو|شستشو\s*بدن|شستشوی\s*صورت|مایع\s*ضدعفونی\s*کننده/,
      /خمیر\s*دندان|مسواک|نخ\s*دندان|دهانشویه|دهان\s*شویه/,
      /مام\s|رول\s*ضد\s*تعریق|دئودورانت|بادی\s*اسپلش|ادکلن|پرفیوم|عطر\s/,
      /کرم\s*(?:دست|صورت|مرطوب|ضد\s*آفتاب|پوست|پا|ترک|ویتامین|شب|روز|نرم\s*کننده)/,
      /لوسیون|وازلین|روغن\s*(?:بدن|بچه|ماساژ|مو)|پودر\s*بچه|چسب\s*زخم/,
      /دستمال\s*(?:مرطوب|پاک\s*کننده|آرایش|بهداشتی)|پد\s*(?:آرایش|بهداشتی|روزانه)|نوار\s*بهداشتی|تامپون/,
      /پوشک|گوش\s*پاک\s*کن|ژیلت|تیغ\s*(?:اصلاح|صورت)|خودتراش|خمیر\s*اصلاح|فوم\s*اصلاح|افترشیو/,
      /روکش\s*(?:یکبار\s*مصرف\s*)?توالت|پودر\s*موبر|کرم\s*موبر|ضد\s*عفونی\s*کننده\s*دست|الکل\s*طبی/,
    ],
  },
  {
    category: 'شوینده و بهداشتی > نظافت خانه',
    patterns: [
      /پودر\s*(?:ماشین|لباسشویی|لباس|دستی|صابون)|قرص\s*(?:ماشین\s*ظرفشویی|لباسشویی)/,
      /مایع\s*(?:لباس\s*شویی|لباسشویی|ظرف\s*شویی|ظرفشویی|سفید\s*کننده|شیشه\s*شوی|شیشه\s*پاک|لکه\s*بر|جرم\s*گیر)/,
      /نرم\s*کننده\s*(?:حوله|لباس)|سفید\s*کننده|وایتکس|جرم\s*گیر|چربی\s*زدا|لکه\s*بر|رسوب\s*زدا|لوله\s*باز\s*کن/,
      /شیشه\s*پاک\s*کن|پاک\s*کننده|تمیز\s*کننده|کف\s*تمیز\s*کننده|اسپری\s*(?:چند\s*منظوره|لکه|اتو|مبل|ضدچروک|سوسک|حشره)/,
      /خوشبو\s*کننده|اسپری\s*هوا|بوگیر|قرص\s*بوگیر|حشره\s*کش|سوسک\s*کش|تارومار/,
      /دستمال\s*(?:کاغذی|توالت|حوله|سفره|آشپزخانه|اقتصادی|جعبه|رولی|دلسی|میکرو\s*فایبر|سوپر\s*میکروفایبر)/,
      /کیسه\s*(?:فریزر|زباله|خریدار)|زباله\s*(?:ضخیم|صنعتی|لوله|بند)|سفره\s*(?:\d|یکبار|طرح)|فویل\s*آلومینیوم|سلفون|کاغذ\s*روغنی/,
      /اسکاچ|اسکاج|سیم\s*ظرف|اسفنج|دستکش\s*(?:ظرف|کار|یکبار|لاتکس|بزرگ|ساق)|تی\s*نظافت|جارو|کبریت|شمع\s|واکس\s|پرزگیر/,
      /(?:لیوان|بشقاب|کاسه|ظرف|قاشق|چنگال|نی|دیس)\s*(?:یکبار\s*مصرف|میوه\s*خوری|غذاخوری|چهارگوش)/,
    ],
  },
  {
    category: 'لوازم مصرفی و خانگی',
    patterns: [/باتری\s|چسب\s*(?:دوقلو|قطره|نواری|برق|رازی)|خودکار\s|مداد\s|پاک\s*کن\s/],
  },
  {
    category: 'پروتئینی > مرغ، تخم‌مرغ و سوسیس',
    patterns: [
      /تن\s*ماهی|کنسرو\s*(?:ماهی|تن|میگو)|فیله\s*(?:ماهی|مرغ)|ماهی\s*(?:قزل|سالمون|تیلاپیا|شیر|جنوب|منجمد)/,
      /سوسیس|کالباس|ژامبون|کوکتل|هات\s*داگ|بلغاری|کراکف|بیکن|پپرونی/,
      /همبرگر|برگر|ناگت|شنیسل|فلافل|کباب\s*لقمه|کوبیده|جوجه\s*کباب|استیک|بیفتک|کتلت|کوکو\s*سیب|سمبوسه|ساندویچ|پیتزا\s*(?:آماده|منجمد|رویال|مخصوص|پپرونی|سبزیجات)/,
      /تخم\s*مرغ|سینه\s*مرغ|ران\s*مرغ|بال\s*مرغ|کتف\s*مرغ|گوشت\s*(?:گوساله|گوسفند|چرخ|خورشتی|منجمد|قرمز)|میگو|سیب\s*زمینی\s*(?:خلال|نیمه\s*آماده|منجمد|سرخ\s*کرده\s*منجمد)|پیاز\s*حلقه\s*ای\s*منجمد|سبزیجات\s*منجمد|نخود\s*فرنگی\s*منجمد|ذرت\s*منجمد|بلال\s*شیرین|دانه\s*انار\s*منجمد/,
    ],
  },
  {
    category: 'نوشیدنی > چای و قهوه',
    patterns: [
      /چای\s|چای$|دمنوش|قهوه|نسکافه|کاپوچینو|اسپرسو|کافی\s*میکس|بلک\s*کافی|هات\s*چاکلت|وایت\s*چاکلت|چاکلت\s*داغ|چای\s*سبز|چای\s*ترش|ماسالا/,
    ],
  },
  {
    category: 'نوشیدنی > آبمیوه و نوشابه',
    patterns: [
      /نوشابه|ماءالشعیر|ماالشعیر|آبمیوه|نکتار|اسموتی|آب\s*(?:آشامیدنی|معدنی|طعم\s*دار|گازدار|پرتقال|سیب|انار|آلبالو|انگور|انبه|آناناس|هلو|زرشک|توت|زردآلو)/,
      /نوشیدنی|شربت\s|سیروپ|تخم\s*شربتی|خاکشیر|چهار\s*تخم|انرژی\s*زا|هایپ|مانستر|ردبول|موهیتو|لیموناد|ایستک|عرق\s/,
    ],
  },
  {
    category: 'تنقلات > بیسکویت و شکلات',
    patterns: [
      /بیسکویت|بیسکوییت|کراکر|ویفر|کیک\s|کیک$|کلوچه|مافین|کاپ\s*کیک|دونات|رولت|براونی|تارت|پای\s*(?:سیب|شکلات)/,
      /شکلات(?!\s*صبحانه)|تابلت\s*\d|ترافل|آبنبات|پاستیل|آدامس|تافی|دراژه|اسمارتیز|مارشمالو|پشمک|سوهان|گز\s|باقلوا|قطاب|نقل\s|بستنی|پودر\s*ژله|ژله\s|دسر\s|تیرامیسو|ترامیسو|پودینگ|شانسی/,
      /پروتئین\s*بار|نات\s*بار|انرژی\s*بار|سریال\s*بار|غلات\s*(?:صبحانه|حجیم)|کورن\s*فلکس|گرانولا|موسلی/,
    ],
  },
  {
    category: 'تنقلات > چیپس و آجیل',
    patterns: [
      /چیپس|پفک|اسنک|کرانچی|پاپ\s*کورن|ذرت\s*(?:بو\s*داده|نیمه\s*آماده|مکزیکی)|چوب\s*شور|چوب\s*شو|پریتزل|پارتی\s*باکس|گندمک|برنجک|کرمچوب/,
      /آجیل|تخمه|پسته|بادام(?!\s*(?:زمینی.*کره))|فندق(?!\s*(?:صبحانه))|گردو|بادام\s*هندی|بادام\s*زمینی|مغز\s*(?:پسته|بادام|تخمه|گردو|فندق)|توت\s*خشک|انجیر\s*خشک|برگه\s*زرد\s*آلو|برگه\s*(?:زردآلو|هلو)|مویز|لواشک|آلوچه|ترشک|قره\s*قروت|پوره\s*(?:سیب|میوه)/,
    ],
  },
  {
    category: 'صبحانه > عسل و مربا',
    patterns: [
      /مربا|عسل|حلوا\s*(?:شکری|ارده|عقاب)|ارده|کرم\s*کنجد|کره\s*بادام\s*زمینی|شکلات\s*صبحانه|کرم\s*(?:کاکائو|فندق)|نوتلا|شیره\s*(?:انگور|خرما|توت|انجیر)|صبحانه/,
    ],
  },
  {
    category: 'لبنیات > پنیر و کره',
    patterns: [
      /پنیر|کره\s*(?:\d|حیوانی|پاستوریزه|گیاهی|صبحانه|پگاه|کاله|میهن|رامک|لبنی|شکلی)|خامه|مارگارین|سرشیر/,
    ],
  },
  {
    category: 'لبنیات > شیر و ماست',
    patterns: [
      /(?:^|\s)شیر(?:\s|$|-)|شیر\s*(?:پاستوریزه|استریل|فرادما|پرچرب|کم\s*چرب|نیم\s*چرب|کاکائو|موز|توت|نارگیل|بادام|سویا)|شیرکاکائو|ماست|دوغ|کشک|کفیر/,
    ],
  },
  {
    category: 'خواربار > روغن و رب',
    patterns: [
      /روغن\s|رب\s/,
      /سس\s|مایونز|کچاپ|خردل|سرکه|آبلیمو|آب\s*لیمو|آبغوره|آب\s*غوره|آبنارنج|گلاب\s/,
      /ادویه|چاشنی|فلفل\s*(?:سیاه|قرمز|پاپریکا)|زردچوبه|زنجبیل|دارچین|زیره|آویشن|سماق|هل\s|زعفران|پودر\s*(?:سیر|پیاز|سوخاری|تخم|گوشت|کاری|دارچین|زنجبیل|هل|بشامل|کنتاکی)|عصاره\s*(?:مرغ|گوشت)|نمک\s/,
      /ترشی|خیارشور|خیار\s*شور|زیتون|شور\s*(?:مخلوط|لیته|کلم)|کلم\s*شور|سیر\s*ترشی/,
    ],
  },
  {
    category: 'خواربار > برنج و حبوبات',
    patterns: [
      /برنج|ماکارونی|پاستا|لازانیا|اسپاگتی|رشته\s*(?:آشی|پلویی|فرنگی|سوپ)|نودل|ورمیشل/,
      /عدس|لوبیا|نخود|لپه|ماش|بلغور|جو\s*(?:پرک|پوست)|گندم\s*(?:پوست|بلغور)|جوانه\s*گندم|سویا\s*(?:درشت|ریز|خوراکی)|آرد\s|نشاسته|کنجد|پودر\s*(?:کیک|پنکیک|خمیر|شیرین\s*کننده)|بیکینگ\s*پودر|خمیر\s*مایه|وانیل|شکر\s|قند\s|نبات\s/,
      /کنسرو\s|کمپوت|خوراک\s|خورشت\s|آش\s*آماده|سوپ\s*آماده|حلیم|سبزی\s|شوید\s*خشک|نعناع\s*خشک|جعفری\s*خشک|ترخون|مرزه|پیازچه|پیاز\s*داغ|زرشک|کشمش|خرما|نان\s*(?:سنتی|خشک|تست|سنگک|لواش|باگت|همبرگر|پیتا|سوخاری|تورتیلا)|خمیر\s*(?:پیتزا|یوفکا|هزارلا)/,
    ],
  },
];

export function extractWeightOrVolume(title: string): string {
  const normalized = normalizePersianText(title);
  const regex =
    /(\d+(?:[./]\d+)?\s*(?:کیلوگرم|کیلوگرمی|کیلو|گرم|گرمی|مثقال|لیتر|لیتری|میلی\s*لیتر|میلی\s*لیتری|میل|سی\s*سی|عددی|عدد|برگی|برگ|رول|لایه))/i;
  const match = normalized.match(regex);
  if (!match) return '';
  return match[1].replace(/ی$/, '').trim();
}

export function classifySupermarketCategory(title: string): string {
  const normalized = normalizePersianText(title).toLowerCase();
  for (const rule of ORDERED_CATEGORY_RULES) {
    for (const pattern of rule.patterns) {
      if (pattern.test(normalized)) {
        return rule.category;
      }
    }
  }
  return 'سایر کالاهای سوپرمارکتی';
}

export function detectBrand(title: string, knownBrands: string[]): string {
  const normalizedTitle = normalizePersianText(title);
  // Sort longest first to avoid matching short prefixes incorrectly
  for (const brand of knownBrands) {
    if (!brand || brand.length < 2) continue;
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?:^|\\s|[-_])${escaped}(?:$|\\s|[-_])`);
    if (regex.test(normalizedTitle)) {
      return brand;
    }
  }
  return '';
}

function isValidProductImageUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  // Okala sitemap occasionally has broken trailing ".../s3://cdn/product/" with no file
  if (/\/product\/?$/i.test(trimmed) || /\/category\/?$/i.test(trimmed)) return false;
  return true;
}

function slugToTitle(url: string): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1] || '';
    return decodeURIComponent(last).replace(/[-_]+/g, ' ').trim();
  } catch {
    return '';
  }
}

function getDirectOrFirstText(parent: Element, tagNames: string[]): string {
  for (const tag of tagNames) {
    const el = parent.getElementsByTagName(tag)[0];
    if (el && el.textContent) {
      return el.textContent.trim();
    }
  }
  return '';
}

export function parseSitemapXml(xmlText: string): SitemapParseResult {
  const trimmed = xmlText.trim();
  if (!trimmed) {
    throw new Error('محتوای فایل XML خالی است.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(trimmed, 'text/xml');
  const parserError = doc.getElementsByTagName('parsererror')[0];
  if (parserError) {
    throw new Error('ساختار فایل XML معتبر نیست. مطمئن شوید فایل نقشه سایت (Sitemap) استاندارد است.');
  }

  const urlNodes = Array.from(doc.getElementsByTagName('url'));
  if (urlNodes.length === 0) {
    throw new Error('هیچ تگ <url> در این فایل XML یافت نشد.');
  }

  const brandSet = new Set<string>(FALLBACK_BRANDS.map(normalizePersianText));
  const categoriesInSitemap: SitemapCategoryInfo[] = [];

  interface RawProductCandidate {
    loc: string;
    title: string;
    imageUrl: string;
    sku: string;
  }

  const rawCandidates: RawProductCandidate[] = [];
  let validImageCount = 0;
  let brokenImageCount = 0;

  // First pass: collect brands, categories, and product candidates
  for (const node of urlNodes) {
    // Get <loc> that is a direct child of <url> (not nested inside <image>)
    let pageLoc = '';
    for (const child of Array.from(node.children)) {
      if (child.localName === 'loc' && child.textContent) {
        pageLoc = child.textContent.trim();
        break;
      }
    }
    if (!pageLoc) continue;

    // Look for <image> or <image:image>
    let imgLoc = '';
    let imgTitle = '';
    for (const child of Array.from(node.children)) {
      if (child.localName === 'image') {
        imgLoc = getDirectOrFirstText(child, ['loc', 'image:loc']);
        imgTitle = getDirectOrFirstText(child, ['title', 'image:title']);
        break;
      }
    }

    if (pageLoc.includes('/brands/')) {
      const cleanBrand = normalizePersianText(imgTitle || slugToTitle(pageLoc));
      if (cleanBrand) brandSet.add(cleanBrand);
      continue;
    }

    if (pageLoc.includes('/category/') || pageLoc.includes('/browse/')) {
      const cleanCat = normalizePersianText(imgTitle || slugToTitle(pageLoc));
      const segments = pageLoc.split('/').filter(Boolean);
      categoriesInSitemap.push({
        slug: segments[segments.length - 1] || '',
        label: cleanCat,
        url: pageLoc,
        imageUrl: isValidProductImageUrl(imgLoc) ? imgLoc : '',
      });
      continue;
    }

    // Product detection: /product/ or any non-homepage URL that looks like a product entry
    const isProductUrl = pageLoc.includes('/product/');
    const isGenericDeepProduct =
      !pageLoc.includes('/category/') &&
      !pageLoc.includes('/browse/') &&
      !pageLoc.includes('/brands/') &&
      Boolean(imgTitle || imgLoc) &&
      !/^https?:\/\/[^/]+\/?$/i.test(pageLoc);

    if (isProductUrl || isGenericDeepProduct) {
      const rawTitle = imgTitle || slugToTitle(pageLoc);
      const cleanName = normalizePersianText(rawTitle);
      if (!cleanName) continue;

      const idMatch = pageLoc.match(/\/product\/(\d+)/i);
      const sku = idMatch
        ? `ZBL-${idMatch[1]}`
        : `ZBL-${String(rawCandidates.length + 1).padStart(4, '0')}`;

      const hasValidImg = isValidProductImageUrl(imgLoc);
      if (hasValidImg) validImageCount++;
      else brokenImageCount++;

      rawCandidates.push({
        loc: pageLoc,
        title: cleanName,
        imageUrl: hasValidImg ? imgLoc.trim() : '',
        sku,
      });
    }
  }

  if (rawCandidates.length === 0) {
    throw new Error('هیچ لینک محصولی در این نقشه سایت پیدا نشد.');
  }

  // Sort brands longest-first for accurate detection
  const sortedBrands = Array.from(brandSet)
    .filter((b) => b.length >= 2)
    .sort((a, b) => b.length - a.length);

  const catCounts = new Map<string, number>();

  const products: SupermarketProduct[] = rawCandidates.map((cand, idx) => {
    const brand = detectBrand(cand.title, sortedBrands);
    const weightOrVolume = extractWeightOrVolume(cand.title);
    const category = classifySupermarketCategory(cand.title);

    catCounts.set(category, (catCounts.get(category) || 0) + 1);

    const shortDescParts = [cand.title];
    if (brand) shortDescParts.push(`برند ${brand}`);
    if (weightOrVolume) shortDescParts.push(`مقدار ${weightOrVolume}`);

    return {
      id: `smap-${cand.sku}-${idx}`,
      sku: cand.sku,
      barcode: '',
      name: cand.title,
      brand,
      weightOrVolume,
      category,
      regularPrice: 0,
      stock: 0,
      inStock: false,
      published: true,
      shortDescription: shortDescParts.join(' · '),
      description: `${cand.title}${brand ? ` — تولید برند ${brand}` : ''}${weightOrVolume ? ` (${weightOrVolume})` : ''}`,
      imageUrl: cand.imageUrl,
      source: 'sitemap',
      sourceUrl: cand.loc,
    };
  });

  const detectedCategoryBreakdown = Array.from(catCounts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);

  return {
    totalUrls: urlNodes.length,
    products,
    brands: sortedBrands,
    categoriesInSitemap,
    validImageCount,
    brokenImageCount,
    detectedCategoryBreakdown,
  };
}
