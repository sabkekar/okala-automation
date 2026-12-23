import express from 'express';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as cheerio from 'cheerio';
import dotenv from 'dotenv';

const execFileAsync = promisify(execFile);

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Normalize Persian and Arabic-Indic digits to ASCII digits
function normalizeDigits(input: string): string {
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  return input
    .replace(/[۰-۹]/g, (d) => String(persian.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(arabic.indexOf(d)));
}

function parseNumericPrice(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.round(raw));
  }
  if (typeof raw !== 'string') return 0;
  const normalized = normalizeDigits(raw).replace(/[,،\s]/g, '');
  const match = normalized.match(/\d+/);
  if (!match) return 0;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIPv4(mapped)) return isPrivateOrBlockedIp(mapped);
    }
    return false;
  }

  return true;
}

async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('آدرس اینترنتی وارد شده معتبر نیست.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('فقط پروتکل‌های http و https پشتیبانی می‌شوند.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('آدرس نباید شامل نام کاربری یا رمز عبور باشد.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('دسترسی به آدرس‌های داخلی یا لوکال مجاز نیست.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('دسترسی به آی‌پی‌های خصوصی یا لوکال مجاز نیست.');
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records.length) {
    throw new Error('دامنه مورد نظر یافت نشد.');
  }
  for (const record of records) {
    if (isPrivateOrBlockedIp(record.address)) {
      throw new Error('دامنه به یک آی‌پی داخلی اشاره می‌کند و مسدود شد.');
    }
  }

  return parsed;
}

async function safeFetchWithRedirects(
  rawUrl: string,
  options?: RequestInit & { timeoutMs?: number },
  maxRedirects = 3
): Promise<{ response: Response; finalUrl: string }> {
  const { timeoutMs = 15000, ...fetchOptions } = options || {};
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validUrl = await validatePublicHttpUrl(currentUrl);
    const response = await fetch(validUrl.toString(), {
      ...fetchOptions,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) return { response, finalUrl: validUrl.toString() };
      currentUrl = new URL(location, validUrl).toString();
      continue;
    }

    return { response, finalUrl: validUrl.toString() };
  }
  throw new Error('تعداد ریدایرکت‌های آدرس بیش از حد مجاز است.');
}

interface ExtractedItem {
  name: string;
  regularPrice: number;
  salePrice?: number;
  currency: 'IRT' | 'IRR';
  sku: string;
  barcode: string;
  category: string;
  brand: string;
  imageUrl: string;
  shortDescription: string;
  sourceUrl: string;
  inStock: boolean;
}

function collectProductsFromJsonObject(obj: unknown, sourceUrl: string, results: ExtractedItem[], depth = 0): void {
  if (!obj || typeof obj !== 'object' || depth > 7 || results.length >= 60) return;

  if (Array.isArray(obj)) {
    for (const item of obj) {
      collectProductsFromJsonObject(item, sourceUrl, results, depth + 1);
    }
    return;
  }

  const rec = obj as Record<string, unknown>;
  const typeVal = rec['@type'];
  const isSchemaProduct =
    typeVal === 'Product' ||
    (Array.isArray(typeVal) && typeVal.includes('Product'));

  const titleCandidate =
    (typeof rec.name === 'string' && rec.name) ||
    (typeof rec.title === 'string' && rec.title) ||
    (typeof rec.title_fa === 'string' && rec.title_fa) ||
    (typeof rec.product_name === 'string' && rec.product_name) ||
    '';

  const hasPriceLike =
    rec.offers !== undefined ||
    rec.price !== undefined ||
    rec.prices !== undefined ||
    rec.selling_price !== undefined ||
    rec.final_price !== undefined ||
    rec.default_variant !== undefined;

  if ((isSchemaProduct || (titleCandidate.length >= 3 && hasPriceLike)) && !rec['@graph']) {
    let regularPrice = 0;
    let salePrice: number | undefined;
    let currency: 'IRT' | 'IRR' = 'IRT';
    let inStock = true;

    const offers = Array.isArray(rec.offers) ? rec.offers[0] : rec.offers;
    if (offers && typeof offers === 'object') {
      const o = offers as Record<string, unknown>;
      const rawP = o.price ?? o.highPrice ?? o.lowPrice;
      regularPrice = parseNumericPrice(rawP);
      if (o.lowPrice && o.highPrice) {
        const low = parseNumericPrice(o.lowPrice);
        const high = parseNumericPrice(o.highPrice);
        if (high > low && low > 0) {
          regularPrice = high;
          salePrice = low;
        }
      }
      if (String(o.priceCurrency || '').toUpperCase() === 'IRR') {
        currency = 'IRR';
      }
      if (typeof o.availability === 'string' && o.availability.toLowerCase().includes('outofstock')) {
        inStock = false;
      }
    } else if (rec.prices && typeof rec.prices === 'object') {
      // WooCommerce Store API format
      const p = rec.prices as Record<string, unknown>;
      const minorUnit = typeof p.currency_minor_unit === 'number' ? p.currency_minor_unit : 0;
      const divisor = Math.pow(10, minorUnit);
      const reg = parseNumericPrice(p.regular_price ?? p.price) / divisor;
      const sale = parseNumericPrice(p.sale_price) / divisor;
      regularPrice = Math.round(reg);
      if (sale > 0 && sale < regularPrice) {
        salePrice = Math.round(sale);
      }
      if (String(p.currency_code || '').toUpperCase() === 'IRR') {
        currency = 'IRR';
      }
    } else {
      const p1 = parseNumericPrice(rec.price ?? rec.regular_price ?? rec.rrp_price ?? rec.selling_price);
      const p2 = parseNumericPrice(rec.final_price ?? rec.sale_price ?? rec.selling_price);
      regularPrice = Math.max(p1, p2);
      if (p2 > 0 && p1 > p2) {
        salePrice = p2;
      }
      if (rec.currency === 'IRR' || rec.price_currency === 'IRR') {
        currency = 'IRR';
      }
    }

    let imageUrl = '';
    if (typeof rec.image === 'string') {
      imageUrl = rec.image;
    } else if (Array.isArray(rec.image) && typeof rec.image[0] === 'string') {
      imageUrl = rec.image[0];
    } else if (rec.image && typeof rec.image === 'object' && typeof (rec.image as Record<string, unknown>).url === 'string') {
      imageUrl = (rec.image as Record<string, unknown>).url as string;
    } else if (Array.isArray(rec.images) && rec.images[0] && typeof rec.images[0] === 'object') {
      const firstImg = rec.images[0] as Record<string, unknown>;
      if (typeof firstImg.src === 'string') imageUrl = firstImg.src;
      else if (typeof firstImg.url === 'string') imageUrl = firstImg.url;
    } else if (typeof rec.image_url === 'string') {
      imageUrl = rec.image_url;
    }

    let brand = '';
    if (typeof rec.brand === 'string') brand = rec.brand;
    else if (rec.brand && typeof rec.brand === 'object' && typeof (rec.brand as Record<string, unknown>).name === 'string') {
      brand = (rec.brand as Record<string, unknown>).name as string;
    } else if (typeof rec.brand_name === 'string') {
      brand = rec.brand_name;
    }

    let category = '';
    if (typeof rec.category === 'string') category = rec.category;
    else if (Array.isArray(rec.categories) && rec.categories[0]) {
      const firstCat = rec.categories[0];
      category = typeof firstCat === 'string'
        ? firstCat
        : typeof (firstCat as Record<string, unknown>).name === 'string'
          ? ((firstCat as Record<string, unknown>).name as string)
          : '';
    }

    const sku = String(rec.sku ?? rec.id ?? rec.code ?? '').trim();
    const barcode = String(rec.gtin13 ?? rec.gtin ?? rec.barcode ?? rec.ean ?? '').trim();
    const shortDescription = String(rec.description ?? rec.short_description ?? '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 260);

    if (titleCandidate.trim()) {
      results.push({
        name: titleCandidate.trim(),
        regularPrice,
        salePrice,
        currency,
        sku,
        barcode,
        category: category || 'عمومی',
        brand,
        imageUrl,
        shortDescription,
        sourceUrl,
        inStock: typeof rec.is_in_stock === 'boolean' ? rec.is_in_stock : inStock,
      });
      return;
    }
  }

  for (const val of Object.values(rec)) {
    if (val && typeof val === 'object') {
      collectProductsFromJsonObject(val, sourceUrl, results, depth + 1);
    }
  }
}

function extractProductsFromHtml(html: string, sourceUrl: string): ExtractedItem[] {
  const $ = cheerio.load(html);
  const results: ExtractedItem[] = [];

  // 1. Parse JSON-LD scripts
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      collectProductsFromJsonObject(parsed, sourceUrl, results);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  // 2. Parse Next.js __NEXT_DATA__ if present
  const nextDataRaw = $('#__NEXT_DATA__').html();
  if (nextDataRaw && results.length === 0) {
    try {
      const parsed = JSON.parse(nextDataRaw);
      collectProductsFromJsonObject(parsed, sourceUrl, results);
    } catch {
      // Ignore invalid JSON
    }
  }

  // 3. Fallback to OpenGraph + WooCommerce / Semantic DOM tags
  if (results.length === 0) {
    const ogTitle =
      $('meta[property="og:title"]').attr('content') ||
      $('h1').first().text() ||
      $('title').text() ||
      '';
    const ogImage =
      $('meta[property="og:image"]').attr('content') ||
      $('img.wp-post-image').first().attr('src') ||
      '';
    const ogDesc =
      $('meta[property="og:description"]').attr('content') ||
      $('meta[name="description"]').attr('content') ||
      '';
    const metaPrice =
      $('meta[property="product:price:amount"]').attr('content') ||
      $('[itemprop="price"]').attr('content') ||
      $('.woocommerce-Price-amount').first().text() ||
      '';
    const metaCurrency =
      $('meta[property="product:price:currency"]').attr('content') || '';
    const brand =
      $('meta[property="product:brand"]').attr('content') ||
      $('[itemprop="brand"]').text().trim() ||
      '';
    const breadcrumbCat =
      $('.woocommerce-breadcrumb a').eq(1).text().trim() ||
      $('nav[aria-label*="breadcrumb"] a').last().text().trim() ||
      'عمومی';

    const cleanedTitle = ogTitle.replace(/\s+/g, ' ').trim();
    if (cleanedTitle) {
      results.push({
        name: cleanedTitle,
        regularPrice: parseNumericPrice(metaPrice),
        currency: metaCurrency.toUpperCase() === 'IRR' || metaPrice.includes('ریال') ? 'IRR' : 'IRT',
        sku: $('[itemprop="sku"]').text().trim() || $('.sku').first().text().trim() || '',
        barcode: '',
        category: breadcrumbCat || 'عمومی',
        brand,
        imageUrl: ogImage,
        shortDescription: ogDesc.replace(/\s+/g, ' ').trim().slice(0, 260),
        sourceUrl,
        inStock: true,
      });
    }
  }

  return results;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Extract product metadata from a public URL
  app.post('/api/extract-url', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'لطفاً یک لینک معتبر وارد کنید.' });
      return;
    }

    try {
      const { response, finalUrl } = await safeFetchWithRedirects(rawUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/json,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      });

      if (response.status === 403 || response.status === 429 || response.status === 503) {
        res.status(422).json({
          blocked: true,
          statusCode: response.status,
          error:
            'این سایت دارای سپر امنیتی ضد ربات (مانند کلودفلر) است و درخواست مستقیم سرور را مسدود کرد. از تب «ورود JSON / سورس صفحه» استفاده کنید تا بدون محدودیت استخراج شود.',
        });
        return;
      }

      if (!response.ok) {
        res.status(422).json({
          error: `سایت مقصد کد خطای ${response.status} برگرداند.`,
        });
        return;
      }

      const contentType = response.headers.get('content-type') || '';
      const text = (await response.text()).slice(0, 3_000_000);

      let products: ExtractedItem[] = [];
      if (contentType.includes('application/json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
        try {
          const parsed = JSON.parse(text);
          collectProductsFromJsonObject(parsed, finalUrl, products);
        } catch {
          products = extractProductsFromHtml(text, finalUrl);
        }
      } else {
        products = extractProductsFromHtml(text, finalUrl);
      }

      if (products.length === 0) {
        res.status(422).json({
          error:
            'ساختار محصول در این صفحه شناسایی نشد. اگر صفحه با جاوااسکریپت لود می‌شود، خروجی JSON تب Network یا سورس صفحه را در بخش «ورود JSON / HTML» جای‌گذاری کنید.',
        });
        return;
      }

      res.json({ products, finalUrl });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'خطا در دریافت اطلاعات از لینک';
      res.status(400).json({ error: message });
    }
  });

  // Parse pasted HTML or JSON safely on the server
  app.post('/api/parse-raw', (req, res) => {
    const rawContent = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!rawContent || rawContent.length > 3_500_000) {
      res.status(400).json({ error: 'محتوای ورودی خالی است یا حجم آن بیش از حد مجاز است.' });
      return;
    }

    let products: ExtractedItem[] = [];
    if (rawContent.startsWith('{') || rawContent.startsWith('[')) {
      try {
        const parsed = JSON.parse(rawContent);
        collectProductsFromJsonObject(parsed, '', products);
      } catch {
        res.status(400).json({ error: 'ساختار JSON معتبر نیست.' });
        return;
      }
    } else {
      products = extractProductsFromHtml(rawContent, '');
    }

    if (products.length === 0) {
      res.status(422).json({
        error: 'هیچ محصولی در متن HTML یا JSON یافت نشد.',
      });
      return;
    }

    res.json({ products });
  });

  const categoryCache = new Map<
    string,
    {
      fetchedAt: number;
      byParentAndName: Map<string, number>;
      byNormName: Map<string, Array<{ id: number; parent: number }>>;
    }
  >();

  function normalizeCatName(name: string): string {
    return name
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[\u200c\u200b\u00a0]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  async function resolveWooCategoryMap(
    siteUrl: string,
    authHeader: string,
    categoryStrings: string[]
  ): Promise<Map<string, Array<{ id: number }>>> {
    const result = new Map<string, Array<{ id: number }>>();
    const uniqueRaw = Array.from(
      new Set(categoryStrings.map((c) => c.trim()).filter(Boolean))
    );
    if (uniqueRaw.length === 0) return result;

    const now = Date.now();
    let cacheEntry = categoryCache.get(siteUrl);

    if (!cacheEntry || now - cacheEntry.fetchedAt > 60_000) {
      const byParentAndName = new Map<string, number>();
      const byNormName = new Map<string, Array<{ id: number; parent: number }>>();

      for (let page = 1; page <= 10; page++) {
        const listUrl = `${siteUrl}/wp-json/wc/v3/products/categories?per_page=100&page=${page}&_fields=id,name,parent`;
        await validatePublicHttpUrl(listUrl);
        const { response } = await safeFetchWithRedirects(listUrl, {
          method: 'GET',
          timeoutMs: 30000,
          headers: {
            Authorization: `Basic ${authHeader}`,
            Accept: 'application/json',
          },
        });

        if (!response.ok) {
          throw new Error(`خطا در دریافت لیست دسته‌بندی‌های وردپرس (${response.status}).`);
        }

        const list = (await response.json().catch(() => [])) as Array<{
          id: number;
          name?: string;
          parent?: number;
        }>;
        if (!Array.isArray(list) || list.length === 0) break;

        for (const cat of list) {
          if (typeof cat?.id !== 'number' || typeof cat?.name !== 'string') continue;
          const norm = normalizeCatName(cat.name);
          if (!norm) continue;
          const parentId = typeof cat.parent === 'number' ? cat.parent : 0;
          byParentAndName.set(`${parentId}::${norm}`, cat.id);
          const arr = byNormName.get(norm) || [];
          arr.push({ id: cat.id, parent: parentId });
          byNormName.set(norm, arr);
        }

        if (list.length < 100) break;
      }

      cacheEntry = { fetchedAt: now, byParentAndName, byNormName };
      categoryCache.set(siteUrl, cacheEntry);
    }

    const { byParentAndName, byNormName } = cacheEntry;

    const ensureCategory = async (segmentName: string, parentId: number): Promise<number | null> => {
      const cleanName = segmentName.trim();
      const norm = normalizeCatName(cleanName);
      if (!norm) return null;

      const exactKey = `${parentId}::${norm}`;
      const exactId = byParentAndName.get(exactKey);
      if (exactId) return exactId;

      // Reuse an existing WordPress category with matching normalized name if present
      const existingMatches = byNormName.get(norm);
      if (existingMatches && existingMatches.length > 0) {
        const preferred =
          existingMatches.find((m) => m.parent === parentId) ||
          (parentId === 0 ? existingMatches.find((m) => m.parent === 0) : undefined) ||
          existingMatches[0];
        if (preferred) return preferred.id;
      }

      // Create category in WooCommerce
      const createUrl = `${siteUrl}/wp-json/wc/v3/products/categories`;
      await validatePublicHttpUrl(createUrl);
      const { response } = await safeFetchWithRedirects(createUrl, {
        method: 'POST',
        timeoutMs: 25000,
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: cleanName,
          parent: parentId,
        }),
      });

      const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      let createdId: number | null = null;

      if (response.ok && body && typeof body.id === 'number') {
        createdId = body.id;
      } else if (
        body &&
        body.code === 'term_exists' &&
        body.data &&
        typeof (body.data as Record<string, unknown>).resource_id === 'number'
      ) {
        createdId = (body.data as Record<string, unknown>).resource_id as number;
      }

      if (createdId) {
        byParentAndName.set(exactKey, createdId);
        const arr = byNormName.get(norm) || [];
        arr.push({ id: createdId, parent: parentId });
        byNormName.set(norm, arr);
      }

      return createdId;
    };

    for (const rawCat of uniqueRaw) {
      const segments = rawCat
        .split('>')
        .map((s) => s.trim())
        .filter(Boolean);
      let parentId = 0;
      const pathIds: Array<{ id: number }> = [];

      for (const seg of segments) {
        const catId = await ensureCategory(seg, parentId);
        if (catId) {
          if (!pathIds.some((p) => p.id === catId)) {
            pathIds.push({ id: catId });
          }
          parentId = catId;
        }
      }

      if (pathIds.length > 0) {
        result.set(rawCat, pathIds);
      }
    }

    return result;
  }

  // Rewrite Okala imgproxy URLs to real optimized WebP (`Content-Type: image/webp`, `filename="*.webp"`)
  function optimizeOkalaImageToWebpUrl(rawUrl: string, maxDim = 600, quality = 75): string {
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    const m = trimmed.match(/^(https:\/\/asset\.okala\.com\/unsigned\/).*?(\/plain\/s3:\/\/.+)$/i);
    if (!m) return trimmed;
    const clampedDim = Math.min(Math.max(200, Math.round(maxDim)), 1200);
    const clampedQ = Math.min(Math.max(50, Math.round(quality)), 95);
    return `${m[1]}rs:fit/size:${clampedDim}:${clampedDim}/q:${clampedQ}/format:webp${m[2]}`;
  }

  // Download any remote image and convert it locally to compact WebP bytes via ffmpeg libwebp
  async function convertRemoteImageToWebpBuffer(
    rawUrl: string,
    maxDim = 600,
    quality = 75
  ): Promise<{ buffer: Buffer; originalBytes: number; webpBytes: number }> {
    await validatePublicHttpUrl(rawUrl);
    const { response } = await safeFetchWithRedirects(rawUrl, {
      method: 'GET',
      timeoutMs: 18000,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'image/webp,image/jpeg,image/png,image/*,*/*;q=0.8',
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      throw new Error('Non-image content type');
    }
    const inputBuf = Buffer.from(await response.arrayBuffer());
    if (inputBuf.byteLength === 0 || inputBuf.byteLength > 8 * 1024 * 1024) {
      throw new Error('Image size out of range');
    }

    const clampedDim = Math.min(Math.max(200, Math.round(maxDim)), 1200);
    const clampedQ = Math.min(Math.max(50, Math.round(quality)), 95);

    const tmpDir = os.tmpdir();
    const token = crypto.randomBytes(8).toString('hex');
    const inExt = contentType.includes('png')
      ? '.png'
      : contentType.includes('webp')
        ? '.webp'
        : '.jpg';
    const inPath = path.join(tmpDir, `wm-in-${token}${inExt}`);
    const outPath = path.join(tmpDir, `wm-out-${token}.webp`);

    try {
      await fs.writeFile(inPath, inputBuf);
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-loglevel',
          'error',
          '-i',
          inPath,
          '-vf',
          `scale='min(${clampedDim},iw)':'min(${clampedDim},ih)':force_original_aspect_ratio=decrease`,
          '-c:v',
          'libwebp',
          '-lossless',
          '0',
          '-compression_level',
          '4',
          '-q:v',
          String(clampedQ),
          '-preset',
          'photo',
          outPath,
        ],
        { timeout: 15000 }
      );
      const outBuf = await fs.readFile(outPath);
      if (outBuf.byteLength > 0) {
        return {
          buffer: outBuf,
          originalBytes: inputBuf.byteLength,
          webpBytes: outBuf.byteLength,
        };
      }
      throw new Error('Empty WebP output');
    } finally {
      await Promise.all([
        fs.unlink(inPath).catch(() => undefined),
        fs.unlink(outPath).catch(() => undefined),
      ]);
    }
  }

  // Upload a real .webp buffer directly to WordPress Media Library using WP Application Password
  async function uploadWebpToWordPressMedia(
    siteUrl: string,
    wpAuthHeader: string,
    slugBase: string,
    webpBuffer: Buffer,
    altText: string
  ): Promise<number> {
    const safeName = slugBase.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 60) || 'product';
    const filename = `${safeName.toLowerCase()}.webp`;
    const endpoint = `${siteUrl}/wp-json/wp/v2/media`;
    await validatePublicHttpUrl(endpoint);

    const { response } = await safeFetchWithRedirects(endpoint, {
      method: 'POST',
      timeoutMs: 30000,
      headers: {
        Authorization: `Basic ${wpAuthHeader}`,
        'Content-Type': 'image/webp',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
      body: new Uint8Array(webpBuffer),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`WP Media ${response.status}: ${errText.slice(0, 140)}`);
    }

    const media = (await response.json().catch(() => null)) as { id?: number } | null;
    if (!media || typeof media.id !== 'number') {
      throw new Error('Invalid WP media response');
    }

    // Best-effort alt text update (non-blocking)
    if (altText.trim()) {
      safeFetchWithRedirects(`${endpoint}/${media.id}`, {
        method: 'POST',
        timeoutMs: 8000,
        headers: {
          Authorization: `Basic ${wpAuthHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ alt_text: altText.trim().slice(0, 180) }),
      }).catch(() => undefined);
    }

    return media.id;
  }

  // Push a batch of products directly to a user's WooCommerce REST API v3
  app.post('/api/woocommerce/push', async (req, res) => {
    const siteUrl = typeof req.body?.siteUrl === 'string' ? req.body.siteUrl.trim().replace(/\/+$/, '') : '';
    const consumerKey = typeof req.body?.consumerKey === 'string' ? req.body.consumerKey.trim() : '';
    const consumerSecret = typeof req.body?.consumerSecret === 'string' ? req.body.consumerSecret.trim() : '';
    const wpUsername = typeof req.body?.wpUsername === 'string' ? req.body.wpUsername.trim() : '';
    const wpAppPassword = typeof req.body?.wpAppPassword === 'string' ? req.body.wpAppPassword.trim() : '';
    const convertImagesToWebp = req.body?.convertImagesToWebp !== false;
    const webpMaxSize = Number.isFinite(Number(req.body?.webpMaxSize))
      ? Math.min(Math.max(300, Math.round(Number(req.body.webpMaxSize))), 1200)
      : 600;
    const webpQuality = Number.isFinite(Number(req.body?.webpQuality))
      ? Math.min(Math.max(50, Math.round(Number(req.body.webpQuality))), 95)
      : 75;
    const products = Array.isArray(req.body?.products) ? req.body.products : [];

    if (!siteUrl || !consumerKey || !consumerSecret) {
      res.status(400).json({ error: 'آدرس سایت، Consumer Key و Consumer Secret الزامی هستند.' });
      return;
    }

    if (products.length === 0 || products.length > 50) {
      res.status(400).json({ error: 'تعداد محصولات در هر ارسال باید بین ۱ تا ۵۰ عدد باشد.' });
      return;
    }

    try {
      const endpoint = `${siteUrl}/wp-json/wc/v3/products/batch`;
      await validatePublicHttpUrl(endpoint);

      const authHeader = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
      const useDirectWpWebpUpload =
        convertImagesToWebp && wpUsername.length > 0 && wpAppPassword.length > 0;
      const wpAuthHeader = useDirectWpWebpUpload
        ? Buffer.from(`${wpUsername}:${wpAppPassword.replace(/\s+/g, '')}`).toString('base64')
        : '';

      const categoryStrings = products
        .map((p: Record<string, unknown>) => (typeof p?.category === 'string' ? p.category.trim() : ''))
        .filter(Boolean);
      const resolvedCategories = await resolveWooCategoryMap(siteUrl, authHeader, categoryStrings);

      let webpUploadedCount = 0;
      let webpOptimizedUrlCount = 0;
      let bytesSaved = 0;
      const mediaWarnings: string[] = [];

      // Prepare product payloads (converting & uploading WebP media in parallel when WP credentials provided)
      const createPayload: Array<Record<string, unknown>> = new Array(products.length);
      let cursor = 0;
      const mediaConcurrency = useDirectWpWebpUpload ? 3 : 10;

      const buildWorker = async () => {
        while (cursor < products.length) {
          const idx = cursor++;
          const p = (products[idx] || {}) as Record<string, unknown>;
          const regPrice = String(Math.max(0, Number(p.regularPrice) || 0));
          const salePrice = Number(p.salePrice) > 0 && Number(p.salePrice) < Number(p.regularPrice)
            ? String(Math.round(Number(p.salePrice)))
            : undefined;

          const payload: Record<string, unknown> = {
            name: String(p.name || '').slice(0, 200),
            type: 'simple',
            status: p.published === false ? 'draft' : 'publish',
            regular_price: regPrice,
            description: String(p.description || ''),
            short_description: String(p.shortDescription || ''),
            sku: String(p.sku || '').slice(0, 80) || undefined,
            manage_stock: false,
            stock_status: 'instock',
          };

          const rawCategory = typeof p.category === 'string' ? p.category.trim() : '';
          const catIds = rawCategory ? resolvedCategories.get(rawCategory) : undefined;
          if (catIds && catIds.length > 0) {
            payload.categories = catIds;
          }

          if (salePrice) payload.sale_price = salePrice;
          if (typeof p.barcode === 'string' && p.barcode.trim()) {
            payload.meta_data = [{ key: '_barcode', value: p.barcode.trim() }];
          }

          const rawImg = typeof p.imageUrl === 'string' ? p.imageUrl.trim() : '';
          if (/^https?:\/\//i.test(rawImg)) {
            if (useDirectWpWebpUpload) {
              try {
                const { buffer, originalBytes, webpBytes } = await convertRemoteImageToWebpBuffer(
                  rawImg,
                  webpMaxSize,
                  webpQuality
                );
                const slugBase = String(p.sku || `product-${idx + 1}`);
                const mediaId = await uploadWebpToWordPressMedia(
                  siteUrl,
                  wpAuthHeader,
                  slugBase,
                  buffer,
                  String(p.name || '')
                );
                payload.images = [{ id: mediaId }];
                webpUploadedCount++;
                bytesSaved += Math.max(0, originalBytes - webpBytes);
              } catch (mediaErr) {
                const msg = mediaErr instanceof Error ? mediaErr.message : 'WebP upload error';
                if (mediaWarnings.length < 3) mediaWarnings.push(msg);
                // Fallback to optimized Okala WebP CDN URL so product still gets an image
                const fallbackUrl = optimizeOkalaImageToWebpUrl(rawImg, webpMaxSize, webpQuality);
                payload.images = [{ src: fallbackUrl }];
                if (fallbackUrl !== rawImg) webpOptimizedUrlCount++;
              }
            } else if (convertImagesToWebp) {
              const webpUrl = optimizeOkalaImageToWebpUrl(rawImg, webpMaxSize, webpQuality);
              payload.images = [{ src: webpUrl }];
              if (webpUrl !== rawImg) webpOptimizedUrlCount++;
            } else {
              payload.images = [{ src: rawImg }];
            }
          }

          createPayload[idx] = payload;
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(mediaConcurrency, products.length) }, () => buildWorker())
      );

      const { response } = await safeFetchWithRedirects(endpoint, {
        method: 'POST',
        timeoutMs: 90000,
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ create: createPayload }),
      });

      const responseText = await response.text();
      if (!response.ok) {
        const isTimeout = response.status === 504 || response.status === 524;
        res.status(response.status).json({
          error: isTimeout
            ? `سرور وردپرس در پاسخ‌گویی به این بسته زمان تمام کرد (کد ${response.status}). تعداد کالا در هر بسته را کمتر کنید (مثلاً ۵ کالا).`
            : `خطای ووکامرس (${response.status}): دسترسی کلید API یا آدرس سایت را بررسی کنید.`,
          details: responseText.slice(0, 400),
        });
        return;
      }

      let data: Record<string, unknown>;
      try {
        data = JSON.parse(responseText) as Record<string, unknown>;
      } catch {
        res.status(502).json({
          error: 'پاسخ دریافتی از وردپرس فرمت معتبر JSON نداشت (احتمالاً فایروال یا تایم‌اوت سرور میزبان). تعداد بسته را کاهش دهید.',
        });
        return;
      }

      const createdArr = Array.isArray(data.create) ? (data.create as Array<Record<string, unknown>>) : [];
      const createdCount = createdArr.filter((item) => !item.error).length;
      const failedItems = createdArr.filter((item) => Boolean(item.error));

      let duplicateSkuCount = 0;
      let otherErrorCount = 0;
      const errorDetails: Array<{ sku: string; name: string; code: string; message: string }> = [];

      createdArr.forEach((item, idx) => {
        if (!item?.error) return;
        const errObj = item.error as Record<string, unknown>;
        const code = String(errObj.code || '');
        const rawMsg = String(errObj.message || '');
        const cleanMsg = rawMsg.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const srcItem = products[idx] as Record<string, unknown> | undefined;

        const isDuplicateSku =
          code === 'product_invalid_sku' ||
          /sku|شناسه\s*محصول|تکراری|already\s*exists|unique/i.test(cleanMsg);

        if (isDuplicateSku) duplicateSkuCount++;
        else otherErrorCount++;

        if (errorDetails.length < 5) {
          errorDetails.push({
            sku: String(srcItem?.sku || ''),
            name: String(srcItem?.name || '').slice(0, 60),
            code,
            message: cleanMsg,
          });
        }
      });

      res.json({
        createdCount,
        failedCount: failedItems.length,
        duplicateSkuCount,
        otherErrorCount,
        webpUploadedCount,
        webpOptimizedUrlCount,
        bytesSaved,
        mediaWarnings,
        errorDetails,
        failedSample: failedItems.slice(0, 3),
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError' || err.message.toLowerCase().includes('timeout'));
      if (isTimeout) {
        res.status(504).json({
          error: 'زمان انتظار پاسخ از سرور وردپرس به پایان رسید (Timeout). سرور وردپرس هنگام دانلود تصاویر کند عمل کرد؛ اندازه هر بسته را روی ۵ محصول بگذارید یا تیک ارسال بدون تصویر را بزنید.',
        });
        return;
      }
      const message = err instanceof Error ? err.message : 'خطا در اتصال به ووکامرس';
      res.status(400).json({ error: message });
    }
  });

  // Delete a batch of existing products permanently from WordPress/WooCommerce (active + drafts + trash)
  app.post('/api/woocommerce/delete-all-products', async (req, res) => {
    const siteUrl = typeof req.body?.siteUrl === 'string' ? req.body.siteUrl.trim().replace(/\/+$/, '') : '';
    const consumerKey = typeof req.body?.consumerKey === 'string' ? req.body.consumerKey.trim() : '';
    const consumerSecret = typeof req.body?.consumerSecret === 'string' ? req.body.consumerSecret.trim() : '';
    const batchSizeRaw = Number(req.body?.batchSize);
    const batchSize = Number.isFinite(batchSizeRaw) ? Math.min(Math.max(10, Math.round(batchSizeRaw)), 50) : 30;
    const status = req.body?.status === 'trash' ? 'trash' : 'any';

    if (!siteUrl || !consumerKey || !consumerSecret) {
      res.status(400).json({ error: 'آدرس سایت، Consumer Key و Consumer Secret الزامی هستند.' });
      return;
    }

    try {
      const listEndpoint = `${siteUrl}/wp-json/wc/v3/products?per_page=${batchSize}&status=${status}&_fields=id`;
      await validatePublicHttpUrl(listEndpoint);
      const authHeader = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');

      const { response: listRes } = await safeFetchWithRedirects(listEndpoint, {
        method: 'GET',
        timeoutMs: 30000,
        headers: {
          Authorization: `Basic ${authHeader}`,
          Accept: 'application/json',
        },
      });

      if (!listRes.ok) {
        const errText = await listRes.text().catch(() => '');
        res.status(listRes.status).json({
          error: `خطای ووکامرس هنگام دریافت لیست محصولات (${listRes.status}). دسترسی خواندن/نوشتن کلید API را بررسی کنید.`,
          details: errText.slice(0, 300),
        });
        return;
      }

      const listData = (await listRes.json().catch(() => [])) as Array<{ id?: number }>;
      const ids = Array.isArray(listData)
        ? listData.map((item) => Number(item?.id)).filter((id) => Number.isFinite(id) && id > 0)
        : [];
      const totalHeader = Number(listRes.headers.get('x-wp-total') || 0);

      if (ids.length === 0) {
        res.json({ deletedCount: 0, remainingEstimate: 0, done: true, status });
        return;
      }

      // Permanently delete via WooCommerce batch delete with force=true so SKUs are immediately freed
      const batchEndpoint = `${siteUrl}/wp-json/wc/v3/products/batch?force=true`;
      await validatePublicHttpUrl(batchEndpoint);
      const { response: batchRes } = await safeFetchWithRedirects(batchEndpoint, {
        method: 'POST',
        timeoutMs: 60000,
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ delete: ids }),
      });

      let deletedCount = 0;
      let needsIndividualFallback = !batchRes.ok;

      if (batchRes.ok) {
        const batchJson = (await batchRes.json().catch(() => null)) as {
          delete?: Array<Record<string, unknown>>;
        } | null;
        const deletedArr = Array.isArray(batchJson?.delete) ? batchJson.delete : [];
        deletedCount = deletedArr.filter((d) => d && !d.error).length;
        // If batch moved items to trash without forcing removal on older WC, verify & fallback
        if (deletedCount === 0 && ids.length > 0) {
          needsIndividualFallback = true;
        }
      }

      if (needsIndividualFallback) {
        deletedCount = 0;
        let idx = 0;
        const delWorker = async () => {
          while (idx < ids.length) {
            const id = ids[idx++];
            try {
              const delUrl = `${siteUrl}/wp-json/wc/v3/products/${id}?force=true`;
              const { response: delRes } = await safeFetchWithRedirects(delUrl, {
                method: 'DELETE',
                timeoutMs: 25000,
                headers: {
                  Authorization: `Basic ${authHeader}`,
                  Accept: 'application/json',
                },
              });
              if (delRes.ok) deletedCount++;
            } catch {
              // Continue deleting remaining products
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(5, ids.length) }, () => delWorker()));
      }

      const remainingEstimate = totalHeader > 0 ? Math.max(0, totalHeader - deletedCount) : ids.length === batchSize ? batchSize : 0;
      res.json({
        deletedCount,
        remainingEstimate,
        done: remainingEstimate === 0 && ids.length < batchSize,
        status,
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError' || err.message.toLowerCase().includes('timeout'));
      if (isTimeout) {
        res.status(504).json({ error: 'زمان انتظار پاسخ هنگام حذف محصولات تمام شد. دوباره امتحان کنید تا ادامه حذف انجام شود.' });
        return;
      }
      const message = err instanceof Error ? err.message : 'خطا در حذف محصولات ووکامرس';
      res.status(400).json({ error: message });
    }
  });

  // Bulk update existing WooCommerce products: disable Stock management and set stock_status to 'instock'
  app.post('/api/woocommerce/set-all-instock', async (req, res) => {
    const siteUrl = typeof req.body?.siteUrl === 'string' ? req.body.siteUrl.trim().replace(/\/+$/, '') : '';
    const consumerKey = typeof req.body?.consumerKey === 'string' ? req.body.consumerKey.trim() : '';
    const consumerSecret = typeof req.body?.consumerSecret === 'string' ? req.body.consumerSecret.trim() : '';
    const pageRaw = Number(req.body?.page);
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.round(pageRaw) : 1;
    const batchSizeRaw = Number(req.body?.batchSize);
    const batchSize = Number.isFinite(batchSizeRaw) ? Math.min(Math.max(10, Math.round(batchSizeRaw)), 50) : 40;

    if (!siteUrl || !consumerKey || !consumerSecret) {
      res.status(400).json({ error: 'آدرس سایت، Consumer Key و Consumer Secret الزامی هستند.' });
      return;
    }

    try {
      const listEndpoint = `${siteUrl}/wp-json/wc/v3/products?per_page=${batchSize}&page=${page}&status=any&_fields=id`;
      await validatePublicHttpUrl(listEndpoint);
      const authHeader = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');

      const { response: listRes } = await safeFetchWithRedirects(listEndpoint, {
        method: 'GET',
        timeoutMs: 30000,
        headers: {
          Authorization: `Basic ${authHeader}`,
          Accept: 'application/json',
        },
      });

      if (!listRes.ok) {
        const errText = await listRes.text().catch(() => '');
        res.status(listRes.status).json({
          error: `خطای ووکامرس هنگام دریافت لیست محصولات (${listRes.status}). دسترسی خواندن/نوشتن کلید API را بررسی کنید.`,
          details: errText.slice(0, 300),
        });
        return;
      }

      const listData = (await listRes.json().catch(() => [])) as Array<{ id?: number }>;
      const ids = Array.isArray(listData)
        ? listData.map((item) => Number(item?.id)).filter((id) => Number.isFinite(id) && id > 0)
        : [];
      const totalProducts = Number(listRes.headers.get('x-wp-total') || 0);
      const totalPages = Number(listRes.headers.get('x-wp-totalpages') || 0);

      if (ids.length === 0) {
        res.json({
          updatedCount: 0,
          failedCount: 0,
          page,
          totalPages: totalPages || page,
          totalProducts,
          done: true,
        });
        return;
      }

      const batchEndpoint = `${siteUrl}/wp-json/wc/v3/products/batch`;
      await validatePublicHttpUrl(batchEndpoint);
      const { response: batchRes } = await safeFetchWithRedirects(batchEndpoint, {
        method: 'POST',
        timeoutMs: 60000,
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          update: ids.map((id) => ({
            id,
            manage_stock: false,
            stock_quantity: null,
            stock_status: 'instock',
          })),
        }),
      });

      if (!batchRes.ok) {
        const errText = await batchRes.text().catch(() => '');
        res.status(batchRes.status).json({
          error: `خطای ووکامرس هنگام بروزرسانی موجودی (${batchRes.status}).`,
          details: errText.slice(0, 300),
        });
        return;
      }

      const batchJson = (await batchRes.json().catch(() => null)) as {
        update?: Array<Record<string, unknown>>;
      } | null;
      const updateArr = Array.isArray(batchJson?.update) ? batchJson.update : [];
      const updatedCount = updateArr.filter((u) => u && !u.error).length;
      const failedCount = Math.max(0, ids.length - updatedCount);
      const done = totalPages > 0 ? page >= totalPages : ids.length < batchSize;

      res.json({
        updatedCount,
        failedCount,
        page,
        totalPages: totalPages > 0 ? totalPages : page,
        totalProducts,
        done,
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError' || err.message.toLowerCase().includes('timeout'));
      if (isTimeout) {
        res.status(504).json({ error: 'زمان انتظار پاسخ هنگام بروزرسانی موجودی تمام شد. دوباره امتحان کنید.' });
        return;
      }
      const message = err instanceof Error ? err.message : 'خطا در بروزرسانی موجودی محصولات ووکامرس';
      res.status(400).json({ error: message });
    }
  });

  // Fetch live daily regular price from Okala public catalog API (returns Rial price)
  const priceSyncStoreCache = new Map<string, { expiresAt: number; storeIds: number[] }>();

  app.post('/api/okala/fetch-prices', async (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const lat = Number.isFinite(Number(req.body?.lat)) ? Number(req.body.lat) : 35.6892;
    const lon = Number.isFinite(Number(req.body?.lon)) ? Number(req.body.lon) : 51.389;
    const requestedStoreIds: number[] = Array.isArray(req.body?.storeIds)
      ? Array.from(
          new Set(
            req.body.storeIds
              .map((id: unknown) => Number(id))
              .filter((n: number) => Number.isFinite(n) && n > 0)
          )
        ).slice(0, 5) as number[]
      : [];

    if (items.length === 0 || items.length > 40) {
      res.status(400).json({ error: 'تعداد کالاها در هر درخواست دریافت قیمت باید بین ۱ تا ۴۰ مورد باشد.' });
      return;
    }

    const okalaHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'application/json',
      source: 'okala',
      'ui-version': '2.0',
      Origin: 'https://www.okala.com',
      Referer: 'https://www.okala.com/',
    };

    // Resolve live active store IDs (never rely on pdp-nearby, which pins dead store 55155)
    let candidateStoreIds: number[] = requestedStoreIds;
    if (candidateStoreIds.length === 0) {
      const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)}`;
      const cached = priceSyncStoreCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now() && cached.storeIds.length > 0) {
        candidateStoreIds = cached.storeIds;
      } else {
        const discovered: number[] = [];
        // Always check the user's primary active branch 2389 first so catalog items match in 1 call
        discovered.push(2389);
        try {
          const nearbyRes = await fetch(
            `https://apigateway.okala.com/api/unicorn/v2/products/nearby?slug=groceries&lat=${lat}&lon=${lon}`,
            { headers: okalaHeaders, signal: AbortSignal.timeout(7000) }
          );
          if (nearbyRes.ok) {
            const nearbyJson = (await nearbyRes.json().catch(() => null)) as {
              data?: Array<{ store?: { storeId?: number; id?: number } }>;
            } | null;
            const entries = Array.isArray(nearbyJson?.data) ? nearbyJson.data : [];
            for (const entry of entries) {
              const sId = Number(entry?.store?.storeId ?? entry?.store?.id);
              if (Number.isFinite(sId) && sId > 0 && !discovered.includes(sId)) {
                discovered.push(sId);
              }
              if (discovered.length >= 4) break;
            }
          }
        } catch {
          // Keep default store 2389
        }
        candidateStoreIds = discovered;
        priceSyncStoreCache.set(cacheKey, {
          expiresAt: Date.now() + 5 * 60 * 1000,
          storeIds: candidateStoreIds,
        });
      }
    }

    const extractProductId = (item: Record<string, unknown>): string | null => {
      if (typeof item.sourceUrl === 'string') {
        const m = item.sourceUrl.match(/\/product\/(\d+)/i);
        if (m) return m[1];
      }
      if (typeof item.sku === 'string') {
        const m = item.sku.match(/^(?:ZBL|OKL)-(\d+)$/i);
        if (m) return m[1];
      }
      if (typeof item.productId === 'string' && /^\d+$/.test(item.productId.trim())) {
        return item.productId.trim();
      }
      return null;
    };

    interface PriceResult {
      id: string;
      sku: string;
      okalaId: string | null;
      regularPriceRial: number;
      inStock: boolean;
      quantity: number;
      found: boolean;
      statusFound?: boolean;
      storeId?: number;
    }

    const results: PriceResult[] = new Array(items.length);
    let cursor = 0;
    const concurrency = 6;

    const worker = async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        const raw = (items[idx] || {}) as Record<string, unknown>;
        const id = String(raw.id || '');
        const sku = String(raw.sku || '');
        const okalaId = extractProductId(raw);

        if (!okalaId) {
          results[idx] = { id, sku, okalaId: null, regularPriceRial: 0, inStock: false, quantity: 0, found: false, statusFound: false };
          continue;
        }

        let bestOutOfStock: { price: number; storeId: number } | null = null;
        let matchedInStock: PriceResult | null = null;

        for (const sId of candidateStoreIds) {
          try {
            const apiUrl = `https://apigateway.okala.com/api/Unicorn/v1/catalog/pdp?pId=${okalaId}&sId=${sId}`;
            const r = await fetch(apiUrl, {
              headers: okalaHeaders,
              signal: AbortSignal.timeout(7000),
            });
            if (!r.ok) continue;

            const data = (await r.json().catch(() => null)) as Record<string, unknown> | null;
            if (!data) continue;

            // Use ONLY regular price (`price`), ignoring discounted `okPrice`
            const rawRegular = typeof data.price === 'number' ? Math.round(data.price) : 0;
            const rawQty = typeof data.quantity === 'number' ? Math.max(0, Math.round(data.quantity)) : 0;
            const isAvailable =
              Boolean(data.hasQuantity) || rawQty > 0 || Number(data.supplyStatus) === 1;

            if (rawRegular > 0 && isAvailable) {
              matchedInStock = {
                id,
                sku,
                okalaId,
                regularPriceRial: rawRegular,
                inStock: true,
                quantity: rawQty > 0 ? rawQty : 10,
                found: true,
                statusFound: true,
                storeId: sId,
              };
              break;
            }

            if (rawRegular > 0 && !bestOutOfStock) {
              bestOutOfStock = { price: rawRegular, storeId: sId };
            }
          } catch {
            // Try next active store
          }
        }

        if (matchedInStock) {
          results[idx] = matchedInStock;
        } else if (bestOutOfStock) {
          results[idx] = {
            id,
            sku,
            okalaId,
            regularPriceRial: bestOutOfStock.price,
            inStock: false,
            quantity: 0,
            found: true,
            statusFound: true,
            storeId: bestOutOfStock.storeId,
          };
        } else {
          results[idx] = {
            id,
            sku,
            okalaId,
            regularPriceRial: 0,
            inStock: false,
            quantity: 0,
            found: false,
            statusFound: false,
          };
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
    res.json({ results, checkedStoreIds: candidateStoreIds });
  });

  // Update ONLY regular_price on existing WooCommerce products matched by SKU
  app.post('/api/woocommerce/update-prices', async (req, res) => {
    const siteUrl = typeof req.body?.siteUrl === 'string' ? req.body.siteUrl.trim().replace(/\/+$/, '') : '';
    const consumerKey = typeof req.body?.consumerKey === 'string' ? req.body.consumerKey.trim() : '';
    const consumerSecret = typeof req.body?.consumerSecret === 'string' ? req.body.consumerSecret.trim() : '';
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const updateStock = Boolean(req.body?.updateStock);

    if (!siteUrl || !consumerKey || !consumerSecret) {
      res.status(400).json({ error: 'آدرس سایت، Consumer Key و Consumer Secret الزامی هستند.' });
      return;
    }

    if (rawItems.length === 0 || rawItems.length > 50) {
      res.status(400).json({ error: 'تعداد کالا در هر بسته بروزرسانی باید بین ۱ تا ۵۰ عدد باشد.' });
      return;
    }

    const validItems = rawItems
      .map((item: Record<string, unknown>) => ({
        sku: String(item?.sku || '').trim(),
        regularPrice: Math.round(Number(item?.regularPrice) || 0),
        inStock: typeof item?.inStock === 'boolean' ? item.inStock : undefined,
      }))
      .filter(
        (item: { sku: string; regularPrice: number; inStock?: boolean }) =>
          item.sku.length > 0 &&
          (item.regularPrice > 0 || (updateStock && typeof item.inStock === 'boolean'))
      );

    const skippedZeroCount = rawItems.length - validItems.length;
    if (validItems.length === 0) {
      res.json({ updatedCount: 0, notFoundCount: 0, failedCount: 0, skippedZeroCount });
      return;
    }

    try {
      const skusParam = encodeURIComponent(validItems.map((i: { sku: string }) => i.sku).join(','));
      const lookupEndpoint = `${siteUrl}/wp-json/wc/v3/products?sku=${skusParam}&per_page=100&_fields=id,sku`;
      await validatePublicHttpUrl(lookupEndpoint);

      const authHeader = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');

      const { response: lookupRes } = await safeFetchWithRedirects(lookupEndpoint, {
        method: 'GET',
        timeoutMs: 30000,
        headers: {
          Authorization: `Basic ${authHeader}`,
          Accept: 'application/json',
        },
      });

      const lookupText = await lookupRes.text();
      if (!lookupRes.ok) {
        res.status(lookupRes.status).json({
          error: `خطای ووکامرس هنگام جستجوی SKU (${lookupRes.status}): دسترسی کلید API را بررسی کنید.`,
          details: lookupText.slice(0, 300),
        });
        return;
      }

      let foundProducts: Array<{ id: number; sku?: string }> = [];
      try {
        const parsed = JSON.parse(lookupText);
        if (Array.isArray(parsed)) foundProducts = parsed;
      } catch {
        res.status(502).json({ error: 'پاسخ دریافتی از وردپرس فرمت JSON معتبر نداشت.' });
        return;
      }

      const skuToWcId = new Map<string, number>();
      for (const wp of foundProducts) {
        if (wp && typeof wp.id === 'number' && typeof wp.sku === 'string' && wp.sku.trim()) {
          skuToWcId.set(wp.sku.trim().toLowerCase(), wp.id);
        }
      }

      const updatePayload: Array<Record<string, unknown>> = [];
      let notFoundCount = 0;
      for (const item of validItems) {
        const wcId = skuToWcId.get(item.sku.toLowerCase());
        if (!wcId) {
          notFoundCount++;
          continue;
        }
        const entry: Record<string, unknown> = { id: wcId };
        if (item.regularPrice > 0) {
          entry.regular_price = String(item.regularPrice);
        }
        if (updateStock && typeof item.inStock === 'boolean') {
          entry.manage_stock = false;
          entry.stock_quantity = null;
          entry.stock_status = item.inStock ? 'instock' : 'outofstock';
        }
        updatePayload.push(entry);
      }

      if (updatePayload.length === 0) {
        res.json({ updatedCount: 0, notFoundCount, failedCount: 0, skippedZeroCount });
        return;
      }

      const batchEndpoint = `${siteUrl}/wp-json/wc/v3/products/batch`;
      await validatePublicHttpUrl(batchEndpoint);

      const { response: batchRes } = await safeFetchWithRedirects(batchEndpoint, {
        method: 'POST',
        timeoutMs: 45000,
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ update: updatePayload }),
      });

      const batchText = await batchRes.text();
      if (!batchRes.ok) {
        res.status(batchRes.status).json({
          error: `خطای ووکامرس در بروزرسانی قیمت (${batchRes.status}).`,
          details: batchText.slice(0, 300),
        });
        return;
      }

      let batchData: Record<string, unknown>;
      try {
        batchData = JSON.parse(batchText) as Record<string, unknown>;
      } catch {
        res.status(502).json({ error: 'پاسخ وردپرس پس از بروزرسانی قیمت معتبر نبود.' });
        return;
      }

      const updatedArr = Array.isArray(batchData.update) ? (batchData.update as Array<Record<string, unknown>>) : [];
      const updatedCount = updatedArr.filter((item) => !item.error).length;
      const failedCount = updatedArr.filter((item) => Boolean(item.error)).length;

      res.json({ updatedCount, notFoundCount, failedCount, skippedZeroCount });
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError' || err.message.toLowerCase().includes('timeout'));
      if (isTimeout) {
        res.status(504).json({
          error: 'زمان انتظار پاسخ از سرور وردپرس به پایان رسید. لطفاً دوباره امتحان کنید.',
        });
        return;
      }
      const message = err instanceof Error ? err.message : 'خطا در بروزرسانی قیمت ووکامرس';
      res.status(400).json({ error: message });
    }
  });

  // Sync/fix ONLY categories on existing WooCommerce products matched by SKU
  app.post('/api/woocommerce/sync-categories', async (req, res) => {
    const siteUrl = typeof req.body?.siteUrl === 'string' ? req.body.siteUrl.trim().replace(/\/+$/, '') : '';
    const consumerKey = typeof req.body?.consumerKey === 'string' ? req.body.consumerKey.trim() : '';
    const consumerSecret = typeof req.body?.consumerSecret === 'string' ? req.body.consumerSecret.trim() : '';
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!siteUrl || !consumerKey || !consumerSecret) {
      res.status(400).json({ error: 'آدرس سایت، Consumer Key و Consumer Secret الزامی هستند.' });
      return;
    }

    if (rawItems.length === 0 || rawItems.length > 50) {
      res.status(400).json({ error: 'تعداد کالا در هر بسته اصلاح دسته‌بندی باید بین ۱ تا ۵۰ عدد باشد.' });
      return;
    }

    const validItems = rawItems
      .map((item: Record<string, unknown>) => ({
        sku: String(item?.sku || '').trim(),
        category: String(item?.category || '').trim(),
      }))
      .filter((item: { sku: string; category: string }) => item.sku.length > 0 && item.category.length > 0);

    if (validItems.length === 0) {
      res.json({ updatedCount: 0, notFoundCount: 0, failedCount: 0 });
      return;
    }

    try {
      const authHeader = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');

      const resolvedCategories = await resolveWooCategoryMap(
        siteUrl,
        authHeader,
        validItems.map((i: { category: string }) => i.category)
      );

      const skusParam = encodeURIComponent(validItems.map((i: { sku: string }) => i.sku).join(','));
      const lookupEndpoint = `${siteUrl}/wp-json/wc/v3/products?sku=${skusParam}&per_page=100&_fields=id,sku`;
      await validatePublicHttpUrl(lookupEndpoint);

      const { response: lookupRes } = await safeFetchWithRedirects(lookupEndpoint, {
        method: 'GET',
        timeoutMs: 30000,
        headers: {
          Authorization: `Basic ${authHeader}`,
          Accept: 'application/json',
        },
      });

      const lookupText = await lookupRes.text();
      if (!lookupRes.ok) {
        res.status(lookupRes.status).json({
          error: `خطای ووکامرس هنگام جستجوی SKU (${lookupRes.status}): دسترسی کلید API را بررسی کنید.`,
          details: lookupText.slice(0, 300),
        });
        return;
      }

      let foundProducts: Array<{ id: number; sku?: string }> = [];
      try {
        const parsed = JSON.parse(lookupText);
        if (Array.isArray(parsed)) foundProducts = parsed;
      } catch {
        res.status(502).json({ error: 'پاسخ دریافتی از وردپرس فرمت JSON معتبر نداشت.' });
        return;
      }

      const skuToWcId = new Map<string, number>();
      for (const wp of foundProducts) {
        if (wp && typeof wp.id === 'number' && typeof wp.sku === 'string' && wp.sku.trim()) {
          skuToWcId.set(wp.sku.trim().toLowerCase(), wp.id);
        }
      }

      const updatePayload: Array<{ id: number; categories: Array<{ id: number }> }> = [];
      let notFoundCount = 0;
      for (const item of validItems) {
        const wcId = skuToWcId.get(item.sku.toLowerCase());
        if (!wcId) {
          notFoundCount++;
          continue;
        }
        const catIds = resolvedCategories.get(item.category);
        if (!catIds || catIds.length === 0) continue;
        updatePayload.push({
          id: wcId,
          categories: catIds,
        });
      }

      if (updatePayload.length === 0) {
        res.json({ updatedCount: 0, notFoundCount, failedCount: 0 });
        return;
      }

      const batchEndpoint = `${siteUrl}/wp-json/wc/v3/products/batch`;
      await validatePublicHttpUrl(batchEndpoint);

      const { response: batchRes } = await safeFetchWithRedirects(batchEndpoint, {
        method: 'POST',
        timeoutMs: 45000,
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ update: updatePayload }),
      });

      const batchText = await batchRes.text();
      if (!batchRes.ok) {
        const isTimeout = batchRes.status === 504 || batchRes.status === 524;
        res.status(batchRes.status).json({
          error: isTimeout
            ? `سرور وردپرس در اصلاح دسته‌بندی زمان تمام کرد (کد ${batchRes.status}). تعداد بسته را کمتر کنید.`
            : `خطای ووکامرس در اصلاح دسته‌بندی (${batchRes.status}).`,
          details: batchText.slice(0, 300),
        });
        return;
      }

      let batchData: Record<string, unknown>;
      try {
        batchData = JSON.parse(batchText) as Record<string, unknown>;
      } catch {
        res.status(502).json({ error: 'پاسخ وردپرس پس از اصلاح دسته‌بندی معتبر نبود.' });
        return;
      }

      const updatedArr = Array.isArray(batchData.update) ? (batchData.update as Array<Record<string, unknown>>) : [];
      const updatedCount = updatedArr.filter((item) => !item.error).length;
      const failedCount = updatedArr.filter((item) => Boolean(item.error)).length;

      res.json({ updatedCount, notFoundCount, failedCount });
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError' || err.message.toLowerCase().includes('timeout'));
      if (isTimeout) {
        res.status(504).json({
          error: 'زمان انتظار پاسخ از سرور وردپرس به پایان رسید. تعداد بسته را کاهش دهید و دوباره امتحان کنید.',
        });
        return;
      }
      const message = err instanceof Error ? err.message : 'خطا در اصلاح دسته‌بندی ووکامرس';
      res.status(400).json({ error: message });
    }
  });

  // Assign uniform graphic images to WooCommerce product categories (reusing uploaded WP media by slug or fetching remote URL)
  app.post('/api/woocommerce/sync-category-images', async (req, res) => {
    const siteUrl = typeof req.body?.siteUrl === 'string' ? req.body.siteUrl.trim().replace(/\/+$/, '') : '';
    const consumerKey = typeof req.body?.consumerKey === 'string' ? req.body.consumerKey.trim() : '';
    const consumerSecret = typeof req.body?.consumerSecret === 'string' ? req.body.consumerSecret.trim() : '';
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!siteUrl || !consumerKey || !consumerSecret) {
      res.status(400).json({ error: 'آدرس سایت، Consumer Key و Consumer Secret الزامی هستند.' });
      return;
    }

    if (rawItems.length === 0 || rawItems.length > 300) {
      res.status(400).json({ error: 'تعداد دسته‌بندی‌ها باید بین ۱ تا ۳۰۰ مورد باشد.' });
      return;
    }

    const validItems = rawItems
      .map((item: Record<string, unknown>) => ({
        category: String(item?.category || '').trim(),
        parentCategory: String(item?.parentCategory || '').trim(),
        mediaSlug: String(item?.mediaSlug || '').trim().toLowerCase(),
        imageUrl: String(item?.imageUrl || '').trim(),
      }))
      .filter((item: { category: string; parentCategory: string; mediaSlug: string; imageUrl: string }) => item.category.length > 0);

    if (validItems.length === 0) {
      res.json({ updatedCount: 0, notFoundCount: 0, failedCount: 0, needsMediaUpload: false });
      return;
    }

    try {
      const authHeader = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');

      // 1. Fetch existing WooCommerce categories
      const wpCategories: Array<{ id: number; name: string; parent: number }> = [];
      for (let page = 1; page <= 10; page++) {
        const listUrl = `${siteUrl}/wp-json/wc/v3/products/categories?per_page=100&page=${page}&_fields=id,name,parent`;
        await validatePublicHttpUrl(listUrl);
        const { response } = await safeFetchWithRedirects(listUrl, {
          method: 'GET',
          timeoutMs: 30000,
          headers: {
            Authorization: `Basic ${authHeader}`,
            Accept: 'application/json',
          },
        });
        if (!response.ok) {
          res.status(response.status).json({
            error: `خطا در دریافت دسته‌بندی‌های وردپرس (${response.status}): دسترسی کلید API را بررسی کنید.`,
          });
          return;
        }
        const pageList = (await response.json().catch(() => [])) as Array<{
          id: number;
          name?: string;
          parent?: number;
        }>;
        if (!Array.isArray(pageList) || pageList.length === 0) break;
        for (const c of pageList) {
          if (typeof c?.id === 'number' && typeof c?.name === 'string') {
            wpCategories.push({
              id: c.id,
              name: c.name,
              parent: typeof c.parent === 'number' ? c.parent : 0,
            });
          }
        }
        if (pageList.length < 100) break;
      }

      const byId = new Map<number, { id: number; name: string; parent: number; normName: string }>();
      const byNormName = new Map<string, Array<{ id: number; parent: number }>>();
      for (const c of wpCategories) {
        const norm = normalizeCatName(c.name);
        if (!norm) continue;
        byId.set(c.id, { ...c, normName: norm });
        const arr = byNormName.get(norm) || [];
        arr.push({ id: c.id, parent: c.parent });
        byNormName.set(norm, arr);
      }

      // 2. Check WordPress Media Library for already-uploaded `woo-cat-*` assets (up to 500 items)
      const mediaSlugToId = new Map<string, number>();
      try {
        for (let page = 1; page <= 5; page++) {
          const mediaUrl = `${siteUrl}/wp-json/wp/v2/media?search=woo-cat-&per_page=100&page=${page}&_fields=id,slug,source_url`;
          const { response: mediaRes } = await safeFetchWithRedirects(mediaUrl, {
            method: 'GET',
            timeoutMs: 12000,
            headers: { Accept: 'application/json' },
          });
          if (!mediaRes.ok) break;
          const mediaList = (await mediaRes.json().catch(() => [])) as Array<{
            id?: number;
            slug?: string;
            source_url?: string;
          }>;
          if (!Array.isArray(mediaList) || mediaList.length === 0) break;
          for (const m of mediaList) {
            if (typeof m?.id !== 'number') continue;
            const slugLower = String(m.slug || '').toLowerCase();
            const urlLower = String(m.source_url || '').toLowerCase();
            for (const item of validItems) {
              if (!item.mediaSlug) continue;
              if (slugLower.startsWith(item.mediaSlug) || urlLower.includes(item.mediaSlug)) {
                if (!mediaSlugToId.has(item.mediaSlug)) {
                  mediaSlugToId.set(item.mediaSlug, m.id);
                }
              }
            }
          }
          if (mediaList.length < 100) break;
        }
      } catch {
        // Optional media discovery; continue with remote URL fallback
      }

      // Normalize relative/localhost image URLs using public APP_URL if configured
      const configuredAppUrl =
        process.env.APP_URL && /^https?:\/\//i.test(process.env.APP_URL) && !process.env.APP_URL.includes('MY_APP_URL')
          ? process.env.APP_URL.trim().replace(/\/+$/, '')
          : '';

      const resolveImagePayload = (item: { mediaSlug: string; imageUrl: string }): Record<string, unknown> | null => {
        const mediaId = item.mediaSlug ? mediaSlugToId.get(item.mediaSlug) : undefined;
        if (mediaId) {
          return { id: mediaId };
        }
        let candidate = item.imageUrl;
        if (candidate.startsWith('/') && configuredAppUrl) {
          candidate = `${configuredAppUrl}${candidate}`;
        } else if (
          /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(candidate) &&
          configuredAppUrl
        ) {
          candidate = candidate.replace(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/i, configuredAppUrl);
        }
        if (/^https?:\/\//i.test(candidate) && !/^https?:\/\/(?:localhost|127\.0\.0\.1)/i.test(candidate)) {
          return { src: candidate };
        }
        return null;
      };

      // 3. Build batch updates matching exact leaf/parent hierarchy
      const updatesByCatId = new Map<number, Record<string, unknown>>();
      let notFoundCount = 0;
      let missingSourceCount = 0;

      for (const item of validItems) {
        const imgObj = resolveImagePayload(item);
        const segments = item.category
          .split('>')
          .map((s: string) => s.trim())
          .filter(Boolean);
        const targetLeafName = segments[segments.length - 1] || item.category;
        const targetParentName =
          item.parentCategory || (segments.length > 1 ? segments[segments.length - 2] : '');

        const normLeaf = normalizeCatName(targetLeafName);
        const normParent = targetParentName ? normalizeCatName(targetParentName) : '';
        const candidates = byNormName.get(normLeaf) || [];

        let matchedIds: number[] = [];
        if (candidates.length > 0) {
          if (normParent) {
            const exactHierarchyMatches = candidates.filter((c) => {
              const parentObj = c.parent ? byId.get(c.parent) : undefined;
              return parentObj?.normName === normParent;
            });
            matchedIds =
              exactHierarchyMatches.length > 0
                ? exactHierarchyMatches.map((m) => m.id)
                : candidates.filter((c) => c.parent !== 0).map((m) => m.id);
            if (matchedIds.length === 0) {
              matchedIds = candidates.map((m) => m.id);
            }
          } else {
            const rootMatches = candidates.filter((c) => c.parent === 0);
            matchedIds = (rootMatches.length > 0 ? rootMatches : candidates).map((m) => m.id);
          }
        }

        if (matchedIds.length === 0) {
          notFoundCount++;
          continue;
        }
        if (!imgObj) {
          missingSourceCount++;
          continue;
        }
        for (const id of matchedIds) {
          updatesByCatId.set(id, imgObj);
        }
      }

      const updateEntries = Array.from(updatesByCatId.entries()).map(([id, image]) => ({
        id,
        image,
      }));

      if (updateEntries.length === 0) {
        res.json({
          updatedCount: 0,
          notFoundCount,
          failedCount: missingSourceCount,
          needsMediaUpload: missingSourceCount > 0,
          matchedFromMediaCount: mediaSlugToId.size,
        });
        return;
      }

      // 4. Send WooCommerce categories batch updates in chunks of 8
      const batchEndpoint = `${siteUrl}/wp-json/wc/v3/products/categories/batch`;
      await validatePublicHttpUrl(batchEndpoint);

      let updatedCount = 0;
      let failedCount = 0;
      let needsMediaUpload = false;
      let lastErrorMessage = '';

      for (let i = 0; i < updateEntries.length; i += 8) {
        const chunk = updateEntries.slice(i, i + 8);
        const { response: batchRes } = await safeFetchWithRedirects(batchEndpoint, {
          method: 'POST',
          timeoutMs: 60000,
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ update: chunk }),
        });

        const batchText = await batchRes.text();
        if (!batchRes.ok) {
          res.status(batchRes.status).json({
            error: `خطای ووکامرس هنگام ثبت تصویر دسته‌بندی (${batchRes.status}).`,
            details: batchText.slice(0, 300),
          });
          return;
        }

        const batchData = JSON.parse(batchText) as Record<string, unknown>;
        const updatedArr = Array.isArray(batchData.update)
          ? (batchData.update as Array<Record<string, unknown>>)
          : [];

        for (const row of updatedArr) {
          if (row && !row.error) {
            updatedCount++;
          } else {
            failedCount++;
            const errObj = row?.error as Record<string, unknown> | undefined;
            const errMsg = String(errObj?.message || '');
            const errCode = String(errObj?.code || '');
            if (errMsg) lastErrorMessage = errMsg;
            if (
              errCode.includes('image') ||
              /remote image|401|403|forbidden|upload/i.test(errMsg)
            ) {
              needsMediaUpload = true;
            }
          }
        }
      }

      res.json({
        updatedCount,
        notFoundCount,
        failedCount,
        needsMediaUpload,
        matchedFromMediaCount: mediaSlugToId.size,
        lastErrorMessage,
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError' || err.message.toLowerCase().includes('timeout'));
      if (isTimeout) {
        res.status(504).json({
          error: 'زمان انتظار پاسخ از سرور وردپرس به پایان رسید. از روش دانلود پکیج ZIP و آپلود در رسانه وردپرس استفاده کنید.',
          needsMediaUpload: true,
        });
        return;
      }
      const message = err instanceof Error ? err.message : 'خطا در تنظیم تصویر دسته‌بندی‌های ووکامرس';
      res.status(400).json({ error: message });
    }
  });

  const OKALA_API_HEADERS = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Accept: 'application/json',
    source: 'okala',
    'ui-version': '2.0',
    Origin: 'https://www.okala.com',
    Referer: 'https://www.okala.com/',
  };

  // List live Okala supermarket category tree directly without XML
  app.get('/api/okala/categories', async (req, res) => {
    const lat = Number.isFinite(Number(req.query?.lat)) ? Number(req.query.lat) : 35.6892;
    const lon = Number.isFinite(Number(req.query?.lon)) ? Number(req.query.lon) : 51.389;

    try {
      const catUrl = `https://apigateway.okala.com/api/unicorn/v3/categories/nearby?lat=${lat}&lon=${lon}`;
      const r = await fetch(catUrl, {
        headers: OKALA_API_HEADERS,
        signal: AbortSignal.timeout(12000),
      });

      if (!r.ok) {
        res.status(502).json({ error: `خطا در دریافت دسته‌بندی‌های اکالا (${r.status}).` });
        return;
      }

      const json = (await r.json().catch(() => null)) as {
        data?: { categories?: Array<Record<string, unknown>> };
      } | null;

      const rawCats = Array.isArray(json?.data?.categories) ? json.data.categories : [];
      const categories = rawCats
        .filter((c) => {
          const latin = String(c.latinName || '').toLowerCase();
          return latin !== 'kalabarg' && latin !== 'multiples';
        })
        .map((c) => {
          const parentName = String(c.name || '').trim();
          const rawChildren = Array.isArray(c.children) ? (c.children as Array<Record<string, unknown>>) : [];
          const children = rawChildren
            .map((ch) => {
              const childName = String(ch.name || '').trim();
              const childId = Number(ch.id);
              const rawImg = typeof ch.imageUrl === 'string' ? ch.imageUrl.trim() : '';
              return {
                id: childId,
                name: childName,
                fullPath: parentName && childName ? `${parentName} > ${childName}` : childName,
                imageUrl: /^https?:\/\//i.test(rawImg) && !/\/category\/?$/i.test(rawImg) ? rawImg : '',
              };
            })
            .filter((ch) => Number.isFinite(ch.id) && ch.name.length > 0);

          return {
            id: Number(c.id),
            name: parentName,
            latinName: String(c.latinName || '').trim(),
            imageUrl: typeof c.imageUrl === 'string' ? c.imageUrl : '',
            childCount: children.length,
            children,
          };
        })
        .filter((c) => Number.isFinite(c.id) && c.name.length > 0);

      res.json({ categories });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'خطا در اتصال مستقیم به سرور اکالا';
      res.status(502).json({ error: message });
    }
  });

  // Safe SSRF-validated image proxy so browser Canvas can composite high-res studio category thumbnails cleanly
  app.get('/api/image-proxy', async (req, res) => {
    const rawUrl = typeof req.query?.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing url parameter' });
      return;
    }

    try {
      await validatePublicHttpUrl(rawUrl);
      const { response } = await safeFetchWithRedirects(rawUrl, {
        method: 'GET',
        timeoutMs: 12000,
        headers: {
          'User-Agent': OKALA_API_HEADERS['User-Agent'],
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8',
        },
      });

      if (!response.ok) {
        res.status(response.status).end();
        return;
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.toLowerCase().startsWith('image/')) {
        res.status(415).json({ error: 'URL does not return an image' });
        return;
      }

      const contentLength = Number(response.headers.get('content-length') || 0);
      if (contentLength > 6 * 1024 * 1024) {
        res.status(413).json({ error: 'Image too large' });
        return;
      }

      const arrayBuf = await response.arrayBuffer();
      if (arrayBuf.byteLength > 6 * 1024 * 1024) {
        res.status(413).json({ error: 'Image exceeds 6MB limit' });
        return;
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(Buffer.from(arrayBuf));
    } catch {
      res.status(400).end();
    }
  });

  interface OkalaStoreInfo {
    storeId: number;
    name: string;
    partnerName: string;
    address: string;
    logoUrl: string;
    isOpen: boolean;
  }

  const normalizeOkalaStore = (raw: Record<string, unknown> | undefined | null): OkalaStoreInfo | null => {
    if (!raw || typeof raw !== 'object') return null;
    const storeId = Number(raw.storeId ?? raw.id);
    if (!Number.isFinite(storeId) || storeId <= 0) return null;

    const partnerName = String(
      raw.partnerName ??
        raw.chainName ??
        raw.brandName ??
        (raw.chain && typeof raw.chain === 'object' ? (raw.chain as Record<string, unknown>).name : '') ??
        ''
    ).trim();

    const rawName = String(raw.storeName ?? raw.name ?? raw.title ?? raw.fullName ?? '').trim();
    const displayName = rawName || partnerName || `فروشگاه اکالا #${storeId}`;
    const address = String(raw.address ?? raw.storeAddress ?? raw.cityName ?? '').trim();
    const rawLogo = String(raw.logoUrl ?? raw.imageUrl ?? raw.storeLogo ?? raw.logo ?? '').trim();
    const logoUrl = /^https?:\/\//i.test(rawLogo) ? rawLogo : '';
    const isOpen = typeof raw.isOpen === 'boolean' ? raw.isOpen : typeof raw.isClosed === 'boolean' ? !raw.isClosed : true;

    return {
      storeId,
      name: displayName,
      partnerName,
      address,
      logoUrl,
      isOpen,
    };
  };

  const fetchNearbyOkalaStores = async (lat: number, lon: number): Promise<OkalaStoreInfo[]> => {
    const storeMap = new Map<number, OkalaStoreInfo>();

    const addFromList = (list: unknown[]) => {
      for (const entry of list) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        const storeObj = obj.store && typeof obj.store === 'object' ? (obj.store as Record<string, unknown>) : obj;
        const normalized = normalizeOkalaStore(storeObj);
        if (normalized && !storeMap.has(normalized.storeId)) {
          storeMap.set(normalized.storeId, normalized);
        }
      }
    };

    const fetchPrimary = async (): Promise<unknown[]> => {
      try {
        const r = await fetch(
          `https://apigateway.okala.com/api/opex/v4/stores/nearby?latitude=${lat}&longitude=${lon}`,
          {
            headers: OKALA_API_HEADERS,
            signal: AbortSignal.timeout(7000),
          }
        );
        if (!r.ok) return [];
        const json = (await r.json().catch(() => null)) as Record<string, unknown> | null;
        const dataObj = json?.data && typeof json.data === 'object' ? (json.data as Record<string, unknown>) : null;
        return Array.isArray(dataObj?.stores)
          ? dataObj.stores
          : Array.isArray(json?.stores)
          ? json.stores
          : Array.isArray(json?.data)
          ? json.data
          : [];
      } catch {
        return [];
      }
    };

    const fetchFallback = async (): Promise<unknown[]> => {
      try {
        const r = await fetch(
          `https://apigateway.okala.com/api/unicorn/v2/products/nearby?slug=groceries&lat=${lat}&lon=${lon}`,
          {
            headers: OKALA_API_HEADERS,
            signal: AbortSignal.timeout(7000),
          }
        );
        if (!r.ok) return [];
        const json = (await r.json().catch(() => null)) as { data?: unknown[] } | null;
        return Array.isArray(json?.data) ? json.data : [];
      } catch {
        return [];
      }
    };

    const [primaryList, fallbackList] = await Promise.all([fetchPrimary(), fetchFallback()]);
    addFromList(primaryList);
    addFromList(fallbackList);

    return Array.from(storeMap.values());
  };

  // List live nearby Okala stores with real names & IDs so users can pick specific branches
  app.get('/api/okala/stores', async (req, res) => {
    const lat = Number.isFinite(Number(req.query?.lat)) ? Number(req.query.lat) : 35.6892;
    const lon = Number.isFinite(Number(req.query?.lon)) ? Number(req.query.lon) : 51.389;

    try {
      const stores = await fetchNearbyOkalaStores(lat, lon);
      if (stores.length === 0) {
        res.status(502).json({
          error: 'در این لحظه لیست فروشگاه‌های اکالا در دسترس نیست. می‌توانید شناسه فروشگاه را دستی وارد کنید یا حالت خودکار را بزنید.',
          stores: [],
        });
        return;
      }
      res.json({ stores });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'خطا در دریافت لیست فروشگاه‌های اکالا';
      res.status(502).json({ error: message, stores: [] });
    }
  });

  // Fetch live products directly from Okala catalog API without any XML file
  app.post('/api/okala/fetch-catalog', async (req, res) => {
    const lat = Number.isFinite(Number(req.body?.lat)) ? Number(req.body.lat) : 35.6892;
    const lon = Number.isFinite(Number(req.body?.lon)) ? Number(req.body.lon) : 51.389;
    const storeLimitRaw = Number(req.body?.storeLimit);
    const storeLimit = Number.isFinite(storeLimitRaw) ? Math.min(Math.max(1, Math.round(storeLimitRaw)), 4) : 2;
    const requestedStoreIds = Array.isArray(req.body?.selectedStoreIds)
      ? Array.from(
          new Set(
            req.body.selectedStoreIds
              .map((id: unknown) => Number(id))
              .filter((n: number) => Number.isFinite(n) && n > 0)
          )
        ).slice(0, 6) as number[]
      : [];
    const requestedCatIds = Array.isArray(req.body?.categoryIds)
      ? new Set(req.body.categoryIds.map((id: unknown) => Number(id)).filter((n: number) => Number.isFinite(n)))
      : null;

    try {
      // 1. Fetch live category hierarchy + nearby stores (for names or auto selection) in parallel
      const [catRes, nearbyStores] = await Promise.all([
        fetch(`https://apigateway.okala.com/api/unicorn/v3/categories/nearby?lat=${lat}&lon=${lon}`, {
          headers: OKALA_API_HEADERS,
          signal: AbortSignal.timeout(12000),
        }),
        fetchNearbyOkalaStores(lat, lon),
      ]);

      if (!catRes.ok) {
        res.status(502).json({ error: `دریافت درخت دسته‌بندی اکالا ناموفق بود (${catRes.status}).` });
        return;
      }

      const catJson = (await catRes.json().catch(() => null)) as {
        data?: { categories?: Array<Record<string, unknown>> };
      } | null;
      const rawTopCats = Array.isArray(catJson?.data?.categories) ? catJson.data.categories : [];

      const selectedTopCats = rawTopCats.filter((c) => {
        const latin = String(c.latinName || '').toLowerCase();
        if (latin === 'kalabarg' || latin === 'multiples') return false;
        if (requestedCatIds && requestedCatIds.size > 0) {
          return requestedCatIds.has(Number(c.id));
        }
        return true;
      });

      if (selectedTopCats.length === 0) {
        res.status(400).json({ error: 'حداقل یک دسته‌بندی معتبر برای دریافت انتخاب کنید.' });
        return;
      }

      // Resolve store IDs: exact user-picked stores first, otherwise top nearby stores up to storeLimit
      const nearbyNameMap = new Map<number, string>();
      for (const s of nearbyStores) {
        nearbyNameMap.set(s.storeId, s.name);
      }

      const storeIds: number[] =
        requestedStoreIds.length > 0
          ? requestedStoreIds
          : nearbyStores.slice(0, storeLimit).map((s) => s.storeId);

      if (storeIds.length === 0) {
        storeIds.push(...[2389, 6965, 2392, 6778].slice(0, storeLimit));
      }

      const resolvedStores = storeIds.map((id) => ({
        storeId: id,
        name: nearbyNameMap.get(id) || `فروشگاه اکالا #${id}`,
      }));

      // Build Level-2 subcategory tasks for exact Parent > Child classification
      const catTasks: Array<{ cId: number; categoryPath: string }> = [];
      for (const topCat of selectedTopCats) {
        const parentName = String(topCat.name || '').trim();
        const children = Array.isArray(topCat.children) ? (topCat.children as Array<Record<string, unknown>>) : [];
        if (children.length > 0) {
          for (const ch of children) {
            const childId = Number(ch.id);
            const childName = String(ch.name || '').trim();
            if (Number.isFinite(childId) && childName) {
              catTasks.push({ cId: childId, categoryPath: `${parentName} > ${childName}` });
            }
          }
        } else {
          const parentId = Number(topCat.id);
          if (Number.isFinite(parentId) && parentName) {
            catTasks.push({ cId: parentId, categoryPath: parentName });
          }
        }
      }

      const workQueue: Array<{ storeId: number; cId: number; categoryPath: string }> = [];
      for (const storeId of storeIds) {
        for (const task of catTasks) {
          workQueue.push({ storeId, ...task });
        }
      }

      interface LiveOkalaProduct {
        okalaId: number;
        sku: string;
        name: string;
        category: string;
        regularPrice: number;
        stock: number;
        inStock: boolean;
        imageUrl: string;
        sourceUrl: string;
      }

      const productMap = new Map<number, LiveOkalaProduct>();
      let cursor = 0;
      const concurrency = 12;

      const worker = async () => {
        while (cursor < workQueue.length) {
          const job = workQueue[cursor++];
          try {
            const url = `https://apigateway.okala.com/api/unicorn/v2/products/store/${job.storeId}?cId=${job.cId}`;
            const r = await fetch(url, {
              headers: OKALA_API_HEADERS,
              signal: AbortSignal.timeout(8000),
            });
            if (!r.ok) continue;
            const json = (await r.json().catch(() => null)) as { data?: Array<Record<string, unknown>> } | null;
            const list = Array.isArray(json?.data) ? json.data : [];

            for (const p of list) {
              const pId = Number(p?.id);
              const name = String(p?.name || '').replace(/\s+/g, ' ').trim();
              if (!Number.isFinite(pId) || pId <= 0 || !name) continue;

              // Regular price only (`price`), ignoring discounted `okPrice`; convert Rial -> Toman
              const rawPrice = Number(p.price);
              const regularPrice = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice / 10) : 0;

              // Real availability from Okala store shelf (`hasQuantity`, `quantity`, `supplyStatus`)
              const rawQty = Number(p.quantity);
              const isAvailable =
                Boolean(p.hasQuantity) ||
                (Number.isFinite(rawQty) && rawQty > 0) ||
                Number(p.supplyStatus) === 1;
              const stock =
                Number.isFinite(rawQty) && rawQty > 0
                  ? Math.round(rawQty)
                  : isAvailable
                    ? 10
                    : 0;

              const rawImg = typeof p.imageUrl === 'string' ? p.imageUrl.trim() : '';
              const validRawImg =
                /^https?:\/\//i.test(rawImg) &&
                !/\/product\/?$/i.test(rawImg) &&
                !/\/category\/?$/i.test(rawImg)
                  ? rawImg
                  : '';
              const validImg = validRawImg
                ? optimizeOkalaImageToWebpUrl(validRawImg, 600, 75)
                : '';

              const existing = productMap.get(pId);
              if (!existing) {
                productMap.set(pId, {
                  okalaId: pId,
                  sku: `ZBL-${pId}`,
                  name,
                  category: job.categoryPath,
                  regularPrice,
                  stock,
                  inStock: isAvailable,
                  imageUrl: validImg,
                  sourceUrl: `https://www.okala.com/product/${pId}`,
                });
              } else {
                // Keep richer price, availability & image if found in a secondary store
                if (isAvailable && !existing.inStock) {
                  existing.inStock = true;
                  if (regularPrice > 0) existing.regularPrice = regularPrice;
                }
                if (stock > existing.stock) {
                  existing.stock = stock;
                }
                if (existing.regularPrice === 0 && regularPrice > 0) {
                  existing.regularPrice = regularPrice;
                }
                if (!existing.imageUrl && validImg) {
                  existing.imageUrl = validImg;
                }
              }
            }
          } catch {
            // Skip transient timeout on single subcat request
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(concurrency, Math.max(1, workQueue.length)) }, () => worker())
      );

      const products = Array.from(productMap.values());
      if (products.length === 0) {
        res.status(502).json({
          error: 'در این لحظه محصولی از سرور اکالا دریافت نشد. لطفاً دوباره امتحان کنید.',
        });
        return;
      }

      res.json({
        products,
        storeCount: storeIds.length,
        stores: resolvedStores,
        categoryCount: selectedTopCats.length,
        subCategoryCount: catTasks.length,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'خطا در دریافت مستقیم محصولات از اکالا';
      res.status(502).json({ error: message });
    }
  });

  if (isProduction) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
