import type { SupermarketProduct } from '../types/product';

export function normalizeDigits(input: string): string {
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  return input
    .replace(/[۰-۹]/g, (d) => String(persian.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(arabic.indexOf(d)));
}

export function normalizePersianText(input: string): string {
  return normalizeDigits(input)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c+/g, '‌')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseNumber(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.round(raw));
  }
  if (typeof raw !== 'string') return 0;
  const cleaned = normalizeDigits(raw).replace(/[,،\s]/g, '');
  const match = cleaned.match(/\d+/);
  return match ? Number(match[0]) : 0;
}

export function formatToman(amount: number): string {
  return new Intl.NumberFormat('fa-IR').format(Math.max(0, Math.round(amount)));
}

export function generateSku(prefix = 'SM', index = 1): string {
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${String(index).padStart(3, '0')}-${rand}`;
}

function escapeCsvCell(value: string | number | undefined): string {
  const str = value === undefined || value === null ? '' : String(value);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates an official WooCommerce Product CSV Importer compatible CSV string
 * prefixed with UTF-8 BOM (\uFEFF) so Persian text renders cleanly in Excel & WordPress.
 */
export function buildWooCommerceCsv(products: SupermarketProduct[]): string {
  const headers = [
    'Type',
    'SKU',
    'Name',
    'Published',
    'Is featured?',
    'Visibility in catalog',
    'Short description',
    'Description',
    'In stock?',
    'Stock',
    'Sale price',
    'Regular price',
    'Categories',
    'Images',
    'Attribute 1 name',
    'Attribute 1 value(s)',
    'Attribute 1 visible',
    'Attribute 1 global',
    'Attribute 2 name',
    'Attribute 2 value(s)',
    'Attribute 2 visible',
    'Attribute 2 global',
    'Meta: _barcode',
  ];

  const rows = products.map((p) => {
    const validSale =
      typeof p.salePrice === 'number' && p.salePrice > 0 && p.salePrice < p.regularPrice
        ? p.salePrice
        : '';
    const isPublished = p.published === false ? 0 : 1;

    return [
      'simple',
      p.sku,
      p.name,
      isPublished,
      0,
      'visible',
      p.shortDescription,
      p.description || p.shortDescription,
      1,
      '',
      validSale,
      p.regularPrice,
      p.category,
      p.imageUrl,
      p.brand ? 'برند' : '',
      p.brand || '',
      p.brand ? 1 : '',
      p.brand ? 1 : '',
      p.weightOrVolume ? 'وزن / حجم' : '',
      p.weightOrVolume || '',
      p.weightOrVolume ? 1 : '',
      p.weightOrVolume ? 1 : '',
      p.barcode,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function downloadWooCommerceCsv(products: SupermarketProduct[], filename = 'woocommerce-supermarket-products.csv'): void {
  const csvContent = buildWooCommerceCsv(products);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
