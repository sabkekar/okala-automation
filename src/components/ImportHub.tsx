import { useEffect, useMemo, useState } from 'react';
import Papa from 'papaparse';
import {
  Globe,
  FileSpreadsheet,
  Loader2,
  Plus,
  AlertCircle,
  CheckCircle2,
  Upload,
  Download,
  Search,
  Image as ImageIcon,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Store,
  RefreshCw,
} from 'lucide-react';
import type { SupermarketProduct } from '../types/product';
import {
  downloadWooCommerceCsv,
  formatToman,
  generateSku,
  normalizePersianText,
  parseNumber,
} from '../utils/woocommerceCsv';
import {
  FALLBACK_BRANDS,
  detectBrand,
  extractWeightOrVolume,
} from '../utils/sitemapParser';

export interface CsvPriceUpdateRow {
  sku: string;
  name: string;
  regularPrice: number;
  salePrice?: number;
  barcode?: string;
  stock?: number;
}

interface ImportHubProps {
  existingProductCount: number;
  onImportProducts: (items: SupermarketProduct[]) => void;
  onReplaceProducts: (items: SupermarketProduct[]) => void;
  onApplyCsvPriceMatch: (rows: CsvPriceUpdateRow[]) => number;
  onGoToCatalog: () => void;
}

type ImportMode = 'okala-live' | 'csv';

interface OkalaLiveCategory {
  id: number;
  name: string;
  latinName: string;
  imageUrl: string;
  childCount: number;
}

interface OkalaLiveStore {
  storeId: number;
  name: string;
  partnerName: string;
  address: string;
  logoUrl: string;
  isOpen: boolean;
}

const OKALA_CITY_PRESETS = [
  { key: 'tehran', label: 'تهران', lat: 35.6892, lon: 51.389 },
  { key: 'mashhad', label: 'مشهد', lat: 36.2605, lon: 59.6168 },
  { key: 'isfahan', label: 'اصفهان', lat: 32.6546, lon: 51.668 },
  { key: 'karaj', label: 'کرج', lat: 35.84, lon: 50.9391 },
  { key: 'shiraz', label: 'شیراز', lat: 29.5918, lon: 52.5837 },
  { key: 'tabriz', label: 'تبریز', lat: 38.08, lon: 46.2919 },
  { key: 'qom', label: 'قم', lat: 34.6401, lon: 50.8764 },
  { key: 'ahvaz', label: 'اهواز', lat: 31.3183, lon: 48.6706 },
] as const;

const PAGE_SIZE = 50;

export function ImportHub({
  existingProductCount,
  onImportProducts,
  onReplaceProducts,
  onApplyCsvPriceMatch,
  onGoToCatalog,
}: ImportHubProps) {
  const [mode, setMode] = useState<ImportMode>('okala-live');

  // Direct Live Okala state
  const [showStoreSettings, setShowStoreSettings] = useState(false);
  const [liveCategories, setLiveCategories] = useState<OkalaLiveCategory[]>([]);
  const [liveCatsLoading, setLiveCatsLoading] = useState(false);
  const [selectedLiveCatIds, setSelectedLiveCatIds] = useState<Set<number>>(new Set());
  const [liveStoreLimit, setLiveStoreLimit] = useState<1 | 2 | 3>(2);
  const [liveStoreMode, setLiveStoreMode] = useState<'auto' | 'custom'>('custom');
  const [liveCityKey, setLiveCityKey] = useState<string>('tehran');
  const [liveStores, setLiveStores] = useState<OkalaLiveStore[]>([]);
  const [liveStoresLoading, setLiveStoresLoading] = useState(false);
  const [liveStoresError, setLiveStoresError] = useState<string | null>(null);
  const [selectedLiveStoreIds, setSelectedLiveStoreIds] = useState<number[]>([2389]);
  const [liveStoreSearch, setLiveStoreSearch] = useState('');
  const [manualStoreIdInput, setManualStoreIdInput] = useState('');
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveProducts, setLiveProducts] = useState<SupermarketProduct[]>([]);
  const [liveMeta, setLiveMeta] = useState<{
    storeCount: number;
    categoryCount: number;
    stores?: Array<{ storeId: number; name: string }>;
  } | null>(null);
  const [liveSearch, setLiveSearch] = useState('');
  const [liveCatFilter, setLiveCatFilter] = useState('همه');
  const [livePage, setLivePage] = useState(1);

  // CSV / Excel mapper state
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<Record<string, string>[]>([]);
  const [csvPasteText, setCsvPasteText] = useState('');
  const [csvError, setCsvError] = useState<string | null>(null);
  const [csvModeAction, setCsvModeAction] = useState<'import' | 'match_prices'>('import');
  const [colMap, setColMap] = useState({
    name: '',
    regularPrice: '',
    salePrice: '',
    sku: '',
    barcode: '',
    category: '',
    brand: '',
    stock: '',
    imageUrl: '',
  });
  const [csvRialToToman, setCsvRialToToman] = useState(false);
  const [importedBanner, setImportedBanner] = useState<string | null>(null);

  // Load live Okala categories once
  useEffect(() => {
    if (mode !== 'okala-live' || liveCategories.length > 0 || liveCatsLoading) return;
    let cancelled = false;
    setLiveCatsLoading(true);
    fetch('/api/okala/categories')
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (cancelled) return;
        if (ok && Array.isArray(d.categories)) {
          setLiveCategories(d.categories);
          setSelectedLiveCatIds(new Set(d.categories.map((c: OkalaLiveCategory) => c.id)));
        }
      })
      .catch(() => {
        // Fallback silently; user can still trigger fetch-catalog directly
      })
      .finally(() => {
        if (!cancelled) setLiveCatsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, liveCategories.length, liveCatsLoading]);

  const sortedBrandsForLive = useMemo(
    () =>
      [...FALLBACK_BRANDS]
        .map(normalizePersianText)
        .filter((b) => b.length >= 2)
        .sort((a, b) => b.length - a.length),
    []
  );

  const activeCity = useMemo(
    () => OKALA_CITY_PRESETS.find((c) => c.key === liveCityKey) || OKALA_CITY_PRESETS[0],
    [liveCityKey]
  );

  const loadOkalaStores = async (cityKey = liveCityKey) => {
    const city = OKALA_CITY_PRESETS.find((c) => c.key === cityKey) || OKALA_CITY_PRESETS[0];
    setLiveStoresLoading(true);
    setLiveStoresError(null);
    try {
      const res = await fetch(`/api/okala/stores?lat=${city.lat}&lon=${city.lon}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data.stores) || data.stores.length === 0) {
        setLiveStores([]);
        setLiveStoresError(
          data.error || 'فهرست فروشگاه‌های این شهر فعلاً در دسترس نیست. می‌توانید شناسه فروشگاه را دستی وارد کنید.'
        );
        return;
      }
      setLiveStores(data.stores);
    } catch {
      setLiveStores([]);
      setLiveStoresError('خطا در دریافت نام فروشگاه‌های اکالا. لطفاً دوباره امتحان کنید.');
    } finally {
      setLiveStoresLoading(false);
    }
  };

  useEffect(() => {
    if (!showStoreSettings || mode !== 'okala-live' || liveStoreMode !== 'custom') return;
    if (liveStores.length === 0 && !liveStoresLoading) {
      loadOkalaStores(liveCityKey);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showStoreSettings, mode, liveStoreMode, liveCityKey]);

  const filteredLiveStores = useMemo(() => {
    const q = normalizePersianText(liveStoreSearch).toLowerCase();
    if (!q) return liveStores;
    return liveStores.filter(
      (s) =>
        normalizePersianText(s.name).toLowerCase().includes(q) ||
        normalizePersianText(s.partnerName).toLowerCase().includes(q) ||
        normalizePersianText(s.address).toLowerCase().includes(q) ||
        String(s.storeId).includes(q)
    );
  }, [liveStores, liveStoreSearch]);

  const activeBranchSummary = useMemo(() => {
    if (liveStoreMode === 'auto') {
      return `انتخاب خودکار · ${new Intl.NumberFormat('fa-IR').format(liveStoreLimit)} شعبه در ${activeCity.label}`;
    }
    if (selectedLiveStoreIds.length === 0) return 'شعبه‌ای انتخاب نشده';
    const faIds = selectedLiveStoreIds.map((id) => new Intl.NumberFormat('fa-IR', { useGrouping: false }).format(id));
    return faIds.length === 1 ? `شعبه ${faIds[0]}` : `${new Intl.NumberFormat('fa-IR').format(faIds.length)} شعبه (${faIds.join('، ')})`;
  }, [liveStoreMode, liveStoreLimit, activeCity.label, selectedLiveStoreIds]);

  const handleToggleStoreId = (storeId: number) => {
    setSelectedLiveStoreIds((prev) =>
      prev.includes(storeId) ? prev.filter((id) => id !== storeId) : [...prev, storeId].slice(0, 6)
    );
  };

  const handleAddManualStoreId = () => {
    const trimmed = manualStoreIdInput.trim();
    const match = trimmed.match(/(\d{2,10})/);
    const parsedId = match ? Number(match[1]) : NaN;
    if (!Number.isFinite(parsedId) || parsedId <= 0) return;
    setSelectedLiveStoreIds((prev) => (prev.includes(parsedId) ? prev : [...prev, parsedId].slice(0, 6)));
    setManualStoreIdInput('');
  };

  const handleFetchOkalaDirect = async () => {
    if (liveStoreMode === 'custom' && selectedLiveStoreIds.length === 0) {
      setLiveError('حداقل یک شعبه اکالا انتخاب کنید یا روی حالت انتخاب خودکار بگذارید.');
      setShowStoreSettings(true);
      return;
    }

    setLiveError(null);
    setLiveLoading(true);
    try {
      const catIds =
        liveCategories.length > 0 && selectedLiveCatIds.size > 0
          ? Array.from(selectedLiveCatIds)
          : undefined;

      const res = await fetch('/api/okala/fetch-catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: activeCity.lat,
          lon: activeCity.lon,
          categoryIds: catIds,
          storeLimit: liveStoreLimit,
          selectedStoreIds: liveStoreMode === 'custom' ? selectedLiveStoreIds : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'خطا در دریافت محصولات از سایت اکالا');
      }

      const rawList = Array.isArray(data.products) ? data.products : [];
      const mapped: SupermarketProduct[] = rawList.map(
        (
          item: {
            okalaId: number;
            sku: string;
            name: string;
            category: string;
            regularPrice: number;
            stock?: number;
            inStock?: boolean;
            imageUrl: string;
            sourceUrl: string;
          },
          idx: number
        ) => {
          const cleanName = normalizePersianText(item.name);
          const brand = detectBrand(cleanName, sortedBrandsForLive);
          const weightOrVolume = extractWeightOrVolume(cleanName);
          const shortParts = [cleanName];
          if (brand) shortParts.push(`برند ${brand}`);
          if (weightOrVolume) shortParts.push(`مقدار ${weightOrVolume}`);
          const resolvedStock =
            typeof item.stock === 'number' && Number.isFinite(item.stock) && item.stock >= 0
              ? Math.round(item.stock)
              : 0;

          return {
            id: `okl-live-${item.okalaId}-${idx}`,
            sku: item.sku || `ZBL-${item.okalaId}`,
            barcode: '',
            name: cleanName,
            brand,
            weightOrVolume,
            category: item.category || 'عمومی',
            regularPrice: Math.max(0, Math.round(Number(item.regularPrice) || 0)),
            stock: resolvedStock,
            inStock: true,
            published: true,
            shortDescription: shortParts.join(' · '),
            description: `${cleanName}${brand ? ` — تولید برند ${brand}` : ''}${weightOrVolume ? ` (${weightOrVolume})` : ''}`,
            imageUrl: item.imageUrl || '',
            source: 'okala-live',
            sourceUrl: item.sourceUrl,
          };
        }
      );

      setLiveProducts(mapped);
      setLiveMeta({
        storeCount: Number(data.storeCount || liveStoreLimit),
        categoryCount: Number(data.categoryCount || 0),
        stores: Array.isArray(data.stores) ? data.stores : undefined,
      });
      setLiveSearch('');
      setLiveCatFilter('همه');
      setLivePage(1);
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'خطا در ارتباط با اکالا');
    } finally {
      setLiveLoading(false);
    }
  };

  const liveCategoriesAvailable = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of liveProducts) {
      counts.set(p.category, (counts.get(p.category) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);
  }, [liveProducts]);

  const filteredLiveProducts = useMemo(() => {
    const q = normalizePersianText(liveSearch).toLowerCase();
    return liveProducts.filter((p) => {
      if (liveCatFilter !== 'همه' && p.category !== liveCatFilter) return false;
      if (q) {
        const match =
          normalizePersianText(p.name).toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          normalizePersianText(p.brand).toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [liveProducts, liveSearch, liveCatFilter]);

  const liveTotalPages = Math.max(1, Math.ceil(filteredLiveProducts.length / PAGE_SIZE));
  const paginatedLiveProducts = useMemo(() => {
    const start = (livePage - 1) * PAGE_SIZE;
    return filteredLiveProducts.slice(start, start + PAGE_SIZE);
  }, [filteredLiveProducts, livePage]);

  // CSV handlers
  const detectColumn = (headers: string[], keywords: string[]): string => {
    return (
      headers.find((h) => {
        const lower = h.toLowerCase();
        return keywords.some((kw) => lower.includes(kw));
      }) || ''
    );
  };

  const handleParsedCsv = (text: string) => {
    setCsvError(null);
    const parsed = Papa.parse<Record<string, string>>(text.trim(), {
      header: true,
      skipEmptyLines: true,
    });

    if (parsed.errors.length > 0 && parsed.data.length === 0) {
      setCsvError('فایل یا متن وارد شده فرمت جدول معتبر ندارد.');
      return;
    }

    const headers = parsed.meta.fields || [];
    if (headers.length === 0 || parsed.data.length === 0) {
      setCsvError('هیچ ستون یا ردیف داده‌ای پیدا نشد.');
      return;
    }

    setCsvHeaders(headers);
    setCsvRows(parsed.data);
    setColMap({
      name: detectColumn(headers, ['نام', 'عنوان', 'کالا', 'name', 'title', 'product']),
      regularPrice: detectColumn(headers, ['قیمت اصلی', 'قیمت مصرف', 'قیمت', 'price', 'regular']),
      salePrice: detectColumn(headers, ['فروش ویژه', 'تخفیف', 'sale']),
      sku: detectColumn(headers, ['sku', 'کد کالا', 'کد']),
      barcode: detectColumn(headers, ['بارکد', 'barcode', 'gtin', 'ean']),
      category: detectColumn(headers, ['دسته', 'گروه', 'category']),
      brand: detectColumn(headers, ['برند', 'تولیدکننده', 'brand']),
      stock: detectColumn(headers, ['موجودی', 'تعداد', 'stock', 'qty']),
      imageUrl: detectColumn(headers, ['تصویر', 'عکس', 'لینک', 'image', 'img']),
    });
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleParsedCsv(reader.result);
      }
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleImportCsvRows = () => {
    if (csvModeAction === 'match_prices') {
      if (!colMap.regularPrice || (!colMap.name && !colMap.sku)) {
        setCsvError('برای تطبیق قیمت روی کالاهای میز کار، ستون «قیمت عادی» و حداقل یکی از ستون‌های «نام کالا» یا «SKU» را مشخص کنید.');
        return;
      }

      const updates: CsvPriceUpdateRow[] = csvRows
        .map((row) => {
          let reg = parseNumber(row[colMap.regularPrice]);
          let sale = colMap.salePrice ? parseNumber(row[colMap.salePrice]) : 0;
          if (csvRialToToman) {
            reg = Math.round(reg / 10);
            sale = Math.round(sale / 10);
          }
          return {
            sku: (colMap.sku ? row[colMap.sku] : '')?.trim() || '',
            name: (colMap.name ? row[colMap.name] : '')?.trim() || '',
            regularPrice: reg,
            salePrice: sale > 0 && sale < reg ? sale : undefined,
            barcode: (colMap.barcode ? row[colMap.barcode] : '')?.trim() || undefined,
            stock: colMap.stock ? parseNumber(row[colMap.stock]) : undefined,
          };
        })
        .filter((r) => (r.sku || r.name) && r.regularPrice > 0);

      if (updates.length === 0) {
        setCsvError('ردیف معتبری با قیمت بیشتر از صفر یافت نشد.');
        return;
      }

      const matched = onApplyCsvPriceMatch(updates);
      setCsvRows([]);
      setCsvHeaders([]);
      setCsvPasteText('');
      setImportedBanner(
        matched > 0
          ? `قیمت ${new Intl.NumberFormat('fa-IR').format(matched)} محصول موجود در میز کار به‌روزرسانی شد.`
          : 'هیچ کالایی با نام یا کد SKU مشابه در میز کار پیدا نشد.'
      );
      return;
    }

    if (!colMap.name) {
      setCsvError('حداقل باید ستون «نام کالا» را مشخص کنید.');
      return;
    }

    const ready: SupermarketProduct[] = csvRows
      .map((row, idx) => {
        const name = (row[colMap.name] || '').trim();
        if (!name) return null;

        let regularPrice = colMap.regularPrice ? parseNumber(row[colMap.regularPrice]) : 0;
        let salePrice = colMap.salePrice ? parseNumber(row[colMap.salePrice]) : 0;

        if (csvRialToToman) {
          regularPrice = Math.round(regularPrice / 10);
          salePrice = Math.round(salePrice / 10);
        }

        const stockVal = colMap.stock ? parseNumber(row[colMap.stock]) : 0;

        const product: SupermarketProduct = {
          id: `csv-${Date.now()}-${idx}`,
          sku: (colMap.sku ? row[colMap.sku] : '')?.trim() || generateSku('EXL', idx + 1),
          barcode: (colMap.barcode ? row[colMap.barcode] : '')?.trim() || '',
          name,
          brand: (colMap.brand ? row[colMap.brand] : '')?.trim() || '',
          weightOrVolume: '',
          category: (colMap.category ? row[colMap.category] : '')?.trim() || 'عمومی',
          regularPrice,
          salePrice: salePrice > 0 && salePrice < regularPrice ? salePrice : undefined,
          stock: stockVal,
          inStock: true,
          published: regularPrice > 0,
          shortDescription: name,
          description: name,
          imageUrl: (colMap.imageUrl ? row[colMap.imageUrl] : '')?.trim() || '',
          source: 'csv',
        };
        return product;
      })
      .filter((item): item is SupermarketProduct => item !== null);

    if (ready.length === 0) {
      setCsvError('هیچ ردیف معتبری برای ورود یافت نشد.');
      return;
    }

    onImportProducts(ready);
    setCsvRows([]);
    setCsvHeaders([]);
    setCsvPasteText('');
    setImportedBanner(`${new Intl.NumberFormat('fa-IR').format(ready.length)} محصول از فایل اکسل به میز کار اضافه شد.`);
  };

  return (
    <div className="space-y-6">
      {/* Compact Header & 2-Mode Switch */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">دریافت محصولات</h1>
          <p className="mt-1 text-sm text-slate-500">
            شعبه فعال: {activeBranchSummary} · قیمت عادی روز · موجودی واقعی · تصاویر WebP
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setMode('okala-live')}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'okala-live'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Globe className="h-4 w-4" />
            <span>اتصال مستقیم اکالا</span>
          </button>

          <button
            type="button"
            onClick={() => setMode('csv')}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'csv'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>فایل اکسل / CSV</span>
          </button>
        </div>
      </div>

      {importedBanner && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
            <span>{importedBanner}</span>
          </div>
          <button
            type="button"
            onClick={onGoToCatalog}
            className="font-semibold text-emerald-800 underline underline-offset-4 hover:text-emerald-950 cursor-pointer"
          >
            مشاهده در میز کار
          </button>
        </div>
      )}

      {/* Mode 1: Direct Live Okala Importer */}
      {mode === 'okala-live' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            {/* Primary Action Row */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowStoreSettings((open) => !open)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  <Store className="h-4 w-4 text-slate-500" />
                  <span>تغییر شعبه یا شهر ({activeBranchSummary})</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                      showStoreSettings ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                <span className="text-xs text-slate-500 tabular-nums">
                  {liveCatsLoading
                    ? 'در حال دریافت دسته‌بندی‌ها...'
                    : liveCategories.length > 0
                      ? `${new Intl.NumberFormat('fa-IR').format(selectedLiveCatIds.size)} از ${new Intl.NumberFormat('fa-IR').format(liveCategories.length)} دسته انتخاب شده`
                      : ''}
                </span>
              </div>

              <button
                type="button"
                onClick={handleFetchOkalaDirect}
                disabled={liveLoading}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap cursor-pointer"
              >
                {liveLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Globe className="h-4 w-4" />
                )}
                <span>{liveLoading ? 'در حال دریافت از اکالا...' : 'دریافت محصولات از اکالا'}</span>
              </button>
            </div>

            {/* Collapsible Branch / City Settings (hidden by default for clean UX) */}
            {showStoreSettings && (
              <div className="space-y-4 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      disabled={liveLoading}
                      onClick={() => setLiveStoreMode('custom')}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        liveStoreMode === 'custom'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      شعبه مشخص (پیش‌فرض ۲۳۸۹)
                    </button>
                    <button
                      type="button"
                      disabled={liveLoading}
                      onClick={() => setLiveStoreMode('auto')}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        liveStoreMode === 'auto'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      انتخاب خودکار نزدیک‌ترین شعب
                    </button>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <label htmlFor="okala-city-select" className="text-slate-600 whitespace-nowrap">
                      شهر:
                    </label>
                    <select
                      id="okala-city-select"
                      value={liveCityKey}
                      disabled={liveLoading}
                      onChange={(e) => {
                        const nextKey = e.target.value;
                        setLiveCityKey(nextKey);
                        loadOkalaStores(nextKey);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-emerald-600 focus:outline-none"
                    >
                      {OKALA_CITY_PRESETS.map((city) => (
                        <option key={city.key} value={city.key}>
                          {city.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {liveStoreMode === 'auto' ? (
                  <div className="max-w-md space-y-1.5">
                    <label htmlFor="okala-store-depth" className="block text-xs font-medium text-slate-700">
                      تعداد شعب برای ترکیب محصولات
                    </label>
                    <select
                      id="okala-store-depth"
                      value={liveStoreLimit}
                      disabled={liveLoading}
                      onChange={(e) => setLiveStoreLimit(Number(e.target.value) as 1 | 2 | 3)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-emerald-600 focus:outline-none"
                    >
                      <option value={1}>۱ شعبه منتخب (سریع)</option>
                      <option value={2}>۲ شعبه بزرگ (پیشنهادی)</option>
                      <option value={3}>۳ شعبه جامع (کامل‌ترین)</option>
                    </select>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Manual ID input */}
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        dir="ltr"
                        value={manualStoreIdInput}
                        onChange={(e) => setManualStoreIdInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddManualStoreId();
                          }
                        }}
                        placeholder="شناسه یا لینک شعبه (مثلاً 2389)"
                        className="flex-1 min-w-[200px] max-w-sm rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono text-slate-900 placeholder:font-sans placeholder:text-right focus:border-emerald-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleAddManualStoreId}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>افزودن شعبه</span>
                      </button>

                      {selectedLiveStoreIds.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 mr-2 text-xs">
                          {selectedLiveStoreIds.map((id) => {
                            const found = liveStores.find((s) => s.storeId === id);
                            return (
                              <button
                                key={id}
                                type="button"
                                onClick={() => handleToggleStoreId(id)}
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                              >
                                <span>{found ? found.name : `شعبه ${id}`}</span>
                                <span aria-hidden="true">×</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Searchable Store List */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="relative flex-1 min-w-[200px] max-w-xs">
                        <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={liveStoreSearch}
                          onChange={(e) => setLiveStoreSearch(e.target.value)}
                          placeholder="جستجو در نام فروشگاه‌های اکالا..."
                          className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-3 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => loadOkalaStores(liveCityKey)}
                        disabled={liveStoresLoading}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${liveStoresLoading ? 'animate-spin' : ''}`} />
                        <span>بروزرسانی لیست شعب</span>
                      </button>
                    </div>

                    {liveStoresLoading ? (
                      <div className="flex items-center gap-2 py-3 text-xs text-slate-500">
                        <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                        <span>در حال دریافت فروشگاه‌های {activeCity.label}...</span>
                      </div>
                    ) : liveStoresError ? (
                      <div className="flex items-center gap-2 text-xs text-amber-800 py-1">
                        <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                        <span>{liveStoresError}</span>
                      </div>
                    ) : liveStores.length > 0 ? (
                      <div className="grid max-h-48 grid-cols-1 gap-2 overflow-y-auto pt-1 sm:grid-cols-2 lg:grid-cols-3">
                        {filteredLiveStores.map((store) => {
                          const checked = selectedLiveStoreIds.includes(store.storeId);
                          return (
                            <label
                              key={store.storeId}
                              className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs cursor-pointer transition-colors ${
                                checked
                                  ? 'border-emerald-400 bg-emerald-50/70 text-slate-900'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={liveLoading || (!checked && selectedLiveStoreIds.length >= 6)}
                                onChange={() => handleToggleStoreId(store.storeId)}
                                className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="font-medium text-slate-900 truncate">{store.name}</div>
                                <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                                  {store.partnerName || `کد ${store.storeId}`}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                        {filteredLiveStores.length === 0 && (
                          <div className="col-span-full py-3 text-center text-xs text-slate-500">
                            فروشگاهی با این نام پیدا نشد.
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            )}

            {/* Category Selection Grid */}
            {liveCategories.length > 0 && (
              <div className="border-t border-slate-100 pt-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">دسته‌بندی‌های قابل دریافت</span>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSelectedLiveCatIds(new Set(liveCategories.map((c) => c.id)))}
                      className="text-emerald-700 hover:text-emerald-900 font-medium cursor-pointer"
                    >
                      انتخاب همه
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => setSelectedLiveCatIds(new Set())}
                      className="text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      پاک کردن
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                  {liveCategories.map((cat) => {
                    const checked = selectedLiveCatIds.has(cat.id);
                    return (
                      <label
                        key={cat.id}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'border-emerald-300 bg-emerald-50/70 text-slate-900 font-medium'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={liveLoading}
                          onChange={() => {
                            setSelectedLiveCatIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(cat.id)) next.delete(cat.id);
                              else next.add(cat.id);
                              return next;
                            });
                          }}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 shrink-0"
                        />
                        <span className="truncate">{cat.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {liveError && (
              <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                <span>{liveError}</span>
              </div>
            )}
          </div>

          {/* Fetched Preview */}
          {liveProducts.length > 0 && (
            <>
              <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-y-0 sm:divide-x sm:divide-x-reverse">
                <div className="p-4">
                  <div className="text-xs font-medium text-slate-500">کالاهای دریافت‌شده</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {new Intl.NumberFormat('fa-IR').format(liveProducts.length)}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs font-medium text-slate-500">کالاهای قیمت‌دار</div>
                  <div className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
                    {new Intl.NumberFormat('fa-IR').format(
                      liveProducts.filter((p) => p.regularPrice > 0).length
                    )}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs font-medium text-slate-500">دسته‌بندی‌ها</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {new Intl.NumberFormat('fa-IR').format(liveCategoriesAvailable.length)}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs font-medium text-slate-500">دارای تصویر WebP</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {new Intl.NumberFormat('fa-IR').format(
                      liveProducts.filter((p) => Boolean(p.imageUrl)).length
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
                    <div className="relative flex-1 min-w-[190px] max-w-xs">
                      <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={liveSearch}
                        onChange={(e) => {
                          setLiveSearch(e.target.value);
                          setLivePage(1);
                        }}
                        placeholder="جستجو در کالاهای دریافتی..."
                        className="w-full rounded-lg border border-slate-300 py-2 pr-9 pl-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                      />
                    </div>

                    <select
                      value={liveCatFilter}
                      onChange={(e) => {
                        setLiveCatFilter(e.target.value);
                        setLivePage(1);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 max-w-xs"
                    >
                      <option value="همه">همه دسته‌ها ({liveProducts.length})</option>
                      {liveCategoriesAvailable.map((c) => (
                        <option key={c.category} value={c.category}>
                          {c.category} ({c.count})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (filteredLiveProducts.length === 0) return;
                        downloadWooCommerceCsv(filteredLiveProducts, 'zbl-okala-live-woocommerce.csv');
                        setImportedBanner(
                          `فایل CSV ووکامرس برای ${new Intl.NumberFormat('fa-IR').format(filteredLiveProducts.length)} کالا دانلود شد.`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>دانلود CSV</span>
                    </button>

                    {existingProductCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (filteredLiveProducts.length === 0) return;
                          onReplaceProducts(filteredLiveProducts);
                          setImportedBanner(
                            `میز کار جایگزین شد با ${new Intl.NumberFormat('fa-IR').format(filteredLiveProducts.length)} محصول تازه از اکالا.`
                          );
                        }}
                        className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 whitespace-nowrap cursor-pointer"
                      >
                        جایگزینی میز کار ({new Intl.NumberFormat('fa-IR').format(filteredLiveProducts.length)})
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (filteredLiveProducts.length === 0) return;
                        onImportProducts(filteredLiveProducts);
                        setImportedBanner(
                          `${new Intl.NumberFormat('fa-IR').format(filteredLiveProducts.length)} محصول بررسی و موارد جدید به میز کار اضافه شدند.`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>افزودن به میز کار ({new Intl.NumberFormat('fa-IR').format(filteredLiveProducts.length)})</span>
                    </button>
                  </div>
                </div>

                {liveMeta?.stores && liveMeta.stores.length > 0 && (
                  <div className="text-xs text-slate-500">
                    منبع: {liveMeta.stores.map((s) => s.name).join(' · ')} · مدیریت موجودی غیرفعال · وضعیت موجود در انبار
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-right text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                        <th className="w-14 px-3 py-2.5 text-center">تصویر</th>
                        <th className="px-3 py-2.5">عنوان محصول</th>
                        <th className="px-3 py-2.5">دسته‌بندی</th>
                        <th className="w-32 px-3 py-2.5">SKU</th>
                        <th className="w-32 px-3 py-2.5 text-left">قیمت عادی (تومان)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedLiveProducts.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2 text-center">
                            <div className="mx-auto flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-slate-400">
                              {item.imageUrl ? (
                                <img
                                  src={item.imageUrl}
                                  alt={item.name}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <ImageIcon className="h-4 w-4" />
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-900">
                            <div>{item.name}</div>
                            {(item.brand || item.weightOrVolume) && (
                              <div className="mt-0.5 text-xs font-normal text-slate-500">
                                {[item.brand && `برند ${item.brand}`, item.weightOrVolume].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-xs text-slate-600">{item.category}</td>
                          <td className="px-3 py-2 font-mono text-xs text-slate-500" dir="ltr">
                            {item.sku}
                          </td>
                          <td className="px-3 py-2 text-left font-mono text-xs font-medium text-slate-900 tabular-nums" dir="ltr">
                            {item.regularPrice > 0 ? formatToman(item.regularPrice) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {filteredLiveProducts.length > PAGE_SIZE && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
                    <span className="tabular-nums">
                      صفحه {new Intl.NumberFormat('fa-IR').format(livePage)} از{' '}
                      {new Intl.NumberFormat('fa-IR').format(liveTotalPages)}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={livePage <= 1}
                        onClick={() => setLivePage((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                        <span>قبلی</span>
                      </button>
                      <button
                        type="button"
                        disabled={livePage >= liveTotalPages}
                        onClick={() => setLivePage((p) => Math.min(liveTotalPages, p + 1))}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                      >
                        <span>بعدی</span>
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Mode 2: CSV / Excel Mapper & Price Matcher */}
      {mode === 'csv' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                ورود از فایل اکسل / CSV
              </h2>
              <p className="text-xs text-slate-500">
                فایل خروجی نرم‌افزار حسابداری یا لیست قیمت شرکت پخش را برای افزودن یا تطبیق قیمت بارگذاری کنید.
              </p>
            </div>

            {existingProductCount > 0 && (
              <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setCsvModeAction('import')}
                  className={`rounded-md px-3 py-1.5 font-medium cursor-pointer ${
                    csvModeAction === 'import'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  افزودن کالاهای جدید
                </button>
                <button
                  type="button"
                  onClick={() => setCsvModeAction('match_prices')}
                  className={`rounded-md px-3 py-1.5 font-medium cursor-pointer ${
                    csvModeAction === 'match_prices'
                      ? 'bg-white text-emerald-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  تطبیق قیمت با میز کار
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center hover:border-emerald-500 hover:bg-emerald-50/40 transition-colors">
              <Upload className="h-6 w-6 text-slate-500 mb-2" />
              <span className="text-sm font-medium text-slate-800">آپلود فایل CSV</span>
              <span className="text-xs text-slate-500 mt-1">پشتیبانی کامل از حروف فارسی (.csv یا .txt)</span>
              <input
                type="file"
                accept=".csv,.txt"
                onChange={handleCsvFileUpload}
                className="hidden"
              />
            </label>

            <div className="space-y-2">
              <textarea
                rows={4}
                value={csvPasteText}
                onChange={(e) => setCsvPasteText(e.target.value)}
                placeholder={'یا از اکسل کپی و اینجا پیست کنید:\nنام کالا\tقیمت\tدسته‌بندی\nشیر کم‌چرب کاله\t44000\tلبنیات > شیر و ماست'}
                className="w-full rounded-lg border border-slate-300 bg-slate-50/50 p-3 text-xs font-mono text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => handleParsedCsv(csvPasteText)}
                  disabled={!csvPasteText.trim()}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  خواندن جدول
                </button>
              </div>
            </div>
          </div>

          {csvError && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
              <span>{csvError}</span>
            </div>
          )}

          {csvHeaders.length > 0 && (
            <div className="border-t border-slate-200 pt-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <h3 className="text-base font-semibold text-slate-900">
                  تطبیق ستون‌ها ({new Intl.NumberFormat('fa-IR').format(csvRows.length)} ردیف)
                </h3>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={csvRialToToman}
                    onChange={(e) => setCsvRialToToman(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>قیمت‌ها به ریال است (تبدیل به تومان ÷ ۱۰)</span>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {[
                  { key: 'name', label: 'نام کالا (الزامی)' },
                  { key: 'regularPrice', label: 'قیمت عادی' },
                  { key: 'salePrice', label: 'فروش ویژه' },
                  { key: 'category', label: 'دسته‌بندی' },
                  { key: 'barcode', label: 'بارکد' },
                  { key: 'sku', label: 'کد محصول (SKU)' },
                  { key: 'brand', label: 'برند' },
                  { key: 'stock', label: 'موجودی' },
                  { key: 'imageUrl', label: 'لینک تصویر' },
                ].map((field) => (
                  <div key={field.key}>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {field.label}
                    </label>
                    <select
                      value={colMap[field.key as keyof typeof colMap]}
                      onChange={(e) =>
                        setColMap((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                    >
                      <option value="">— انتخاب نشده —</option>
                      {csvHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleImportCsvRows}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>
                    {csvModeAction === 'match_prices'
                      ? 'اعمال قیمت‌ها روی میز کار'
                      : `افزودن ${new Intl.NumberFormat('fa-IR').format(csvRows.length)} کالا`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
