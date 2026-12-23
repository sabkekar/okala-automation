import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, X, AlertCircle, CheckCircle2, StopCircle, Send, Zap } from 'lucide-react';
import type { SupermarketProduct, WooConnectionConfig } from '../types/product';

interface PriceSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: SupermarketProduct[];
  config: WooConnectionConfig;
  onConfigChange: (next: WooConnectionConfig) => void;
  onApplyRegularPrices: (
    updates: Array<{ id: string; regularPrice: number; stock?: number; inStock?: boolean }>
  ) => void;
}

interface SyncItemPayload {
  sku: string;
  regularPrice: number;
  inStock?: boolean;
}

export function PriceSyncModal({
  isOpen,
  onClose,
  products,
  config,
  onConfigChange,
  onApplyRegularPrices,
}: PriceSyncModalProps) {
  const [convertRialToToman, setConvertRialToToman] = useState(true);
  const [profitPercent, setProfitPercent] = useState('0');
  const [roundToThousand, setRoundToThousand] = useState(false);
  const [syncStock, setSyncStock] = useState(true);
  const [selectedStoreId, setSelectedStoreId] = useState<string>('2389');
  const [availableStores, setAvailableStores] = useState<Array<{ storeId: number; name: string }>>([]);

  useEffect(() => {
    if (!isOpen || availableStores.length > 0) return;
    let active = true;
    fetch('/api/okala/stores?lat=35.6892&lon=51.3890')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.stores)) return;
        const list = data.stores
          .filter((s: { storeId?: number; name?: string }) => Number(s?.storeId) > 0 && s?.name)
          .slice(0, 20)
          .map((s: { storeId: number; name: string }) => ({ storeId: Number(s.storeId), name: String(s.name) }));
        setAvailableStores(list);
      })
      .catch(() => {
        // Auto fallback handles store resolution
      });
    return () => {
      active = false;
    };
  }, [isOpen, availableStores.length]);

  const [isFetchingPrices, setIsFetchingPrices] = useState(false);
  const [fetchProgress, setFetchProgress] = useState({
    done: 0,
    total: 0,
    updated: 0,
    missing: 0,
    inStockCount: 0,
    outOfStockCount: 0,
  });
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fetchDone, setFetchDone] = useState(false);

  const [isPushingWoo, setIsPushingWoo] = useState(false);
  const [wooProgress, setWooProgress] = useState({ done: 0, total: 0, updated: 0, notFound: 0, failed: 0 });
  const [wooError, setWooError] = useState<string | null>(null);
  const [wooDone, setWooDone] = useState(false);

  const cancelRef = useRef(false);

  const queryableProducts = useMemo(() => {
    return products.filter(
      (p) => /\/product\/\d+/i.test(p.sourceUrl || '') || /^(?:ZBL|OKL)-\d+$/i.test(p.sku.trim())
    );
  }, [products]);

  const syncableProducts = useMemo(() => {
    return products.filter(
      (p) => p.sku.trim().length > 0 && (p.regularPrice > 0 || syncStock)
    );
  }, [products, syncStock]);

  if (!isOpen) return null;

  const isBusy = isFetchingPrices || isPushingWoo;

  const fetchAllDailyPrices = async (): Promise<SyncItemPayload[]> => {
    cancelRef.current = false;
    setIsFetchingPrices(true);
    setFetchError(null);
    setFetchDone(false);

    const chunkSize = 25;
    let totalUpdated = 0;
    let totalMissing = 0;
    let totalInStock = 0;
    let totalOutOfStock = 0;
    const pct = Number(profitPercent) || 0;
    const factor = 1 + pct / 100;

    const latestBySku = new Map<string, SyncItemPayload>();
    for (const p of products) {
      const sku = p.sku.trim();
      if (!sku) continue;
      if (p.regularPrice > 0 || syncStock) {
        latestBySku.set(sku, {
          sku,
          regularPrice: p.regularPrice > 0 ? p.regularPrice : 0,
          inStock: syncStock ? Boolean(p.inStock) : undefined,
        });
      }
    }

    setFetchProgress({
      done: 0,
      total: queryableProducts.length,
      updated: 0,
      missing: 0,
      inStockCount: 0,
      outOfStockCount: 0,
    });

    try {
      for (let i = 0; i < queryableProducts.length; i += chunkSize) {
        if (cancelRef.current) {
          setFetchError('دریافت قیمت و موجودی روز متوقف شد. موارد دریافت‌شده تا این لحظه ذخیره شدند.');
          setIsFetchingPrices(false);
          return [];
        }

        const chunk = queryableProducts.slice(i, i + chunkSize);
        const parsedStoreId = Number(selectedStoreId);
        const res = await fetch('/api/okala/fetch-prices', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            storeIds: Number.isFinite(parsedStoreId) && parsedStoreId > 0 ? [parsedStoreId] : undefined,
            items: chunk.map((p) => ({
              id: p.id,
              sku: p.sku,
              sourceUrl: p.sourceUrl || '',
            })),
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'خطا در دریافت قیمت و موجودی روز');
        }

        const results = Array.isArray(data.results) ? data.results : [];
        const batchUpdates: Array<{
          id: string;
          regularPrice: number;
          stock?: number;
          inStock?: boolean;
        }> = [];

        for (const r of results) {
          if (!r) {
            totalMissing++;
            continue;
          }

          const hasPrice = r.found && Number(r.regularPriceRial) > 0;
          const hasStatus = Boolean(r.statusFound || r.found) && typeof r.inStock === 'boolean';

          let finalPrice = 0;
          if (hasPrice) {
            finalPrice = convertRialToToman
              ? Math.round(Number(r.regularPriceRial) / 10)
              : Number(r.regularPriceRial);
            if (pct !== 0) {
              finalPrice = Math.max(0, Math.round(finalPrice * factor));
            }
            if (roundToThousand) {
              finalPrice = Math.round(finalPrice / 1000) * 1000;
            }
          }

          const nextInStock = syncStock && hasStatus ? Boolean(r.inStock) : undefined;
          const nextStock =
            syncStock && hasStatus && typeof r.quantity === 'number' && Number.isFinite(r.quantity)
              ? Math.max(0, Math.round(r.quantity))
              : undefined;

          if (syncStock && hasStatus) {
            if (nextInStock) totalInStock++;
            else totalOutOfStock++;
          }

          if (finalPrice > 0 || (syncStock && nextInStock !== undefined)) {
            batchUpdates.push({
              id: String(r.id),
              regularPrice: finalPrice,
              stock: nextStock,
              inStock: nextInStock,
            });
            if (typeof r.sku === 'string' && r.sku.trim()) {
              const skuKey = r.sku.trim();
              const prev = latestBySku.get(skuKey);
              latestBySku.set(skuKey, {
                sku: skuKey,
                regularPrice: finalPrice > 0 ? finalPrice : prev?.regularPrice || 0,
                inStock: syncStock ? nextInStock ?? prev?.inStock : undefined,
              });
            }
            if (finalPrice > 0) totalUpdated++;
            else if (!syncStock) totalMissing++;
          } else {
            totalMissing++;
          }
        }

        if (batchUpdates.length > 0) {
          onApplyRegularPrices(batchUpdates);
        }

        setFetchProgress({
          done: Math.min(i + chunk.length, queryableProducts.length),
          total: queryableProducts.length,
          updated: totalUpdated,
          missing: totalMissing,
          inStockCount: totalInStock,
          outOfStockCount: totalOutOfStock,
        });
      }

      setFetchDone(true);
      return Array.from(latestBySku.values());
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'خطا در دریافت قیمت و موجودی روز');
      return [];
    } finally {
      setIsFetchingPrices(false);
    }
  };

  const pushRegularPricesToWoo = async (itemsToUpdate: SyncItemPayload[]) => {
    setWooError(null);
    setWooDone(false);

    const cleanUrl = config.siteUrl.trim().replace(/\/+$/, '');
    const ck = config.consumerKey.trim();
    const cs = config.consumerSecret.trim();

    if (!cleanUrl || !ck || !cs) {
      setWooError('برای بروزرسانی در سایت، آدرس وردپرس، Consumer Key و Consumer Secret را وارد کنید.');
      return;
    }

    if (itemsToUpdate.length === 0) {
      setWooError('هیچ کالایی برای بروزرسانی قیمت یا موجودی وجود ندارد.');
      return;
    }

    cancelRef.current = false;
    setIsPushingWoo(true);

    const chunkSize = 30;
    let totalUpdated = 0;
    let totalNotFound = 0;
    let totalFailed = 0;

    setWooProgress({ done: 0, total: itemsToUpdate.length, updated: 0, notFound: 0, failed: 0 });

    try {
      for (let i = 0; i < itemsToUpdate.length; i += chunkSize) {
        if (cancelRef.current) {
          setWooError('بروزرسانی در وردپرس متوقف شد.');
          setIsPushingWoo(false);
          return;
        }

        const chunk = itemsToUpdate.slice(i, i + chunkSize);
        const res = await fetch('/api/woocommerce/update-prices', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            siteUrl: cleanUrl,
            consumerKey: ck,
            consumerSecret: cs,
            updateStock: syncStock,
            items: chunk,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'خطا در بروزرسانی در وردپرس');
        }

        totalUpdated += Number(data.updatedCount || 0);
        totalNotFound += Number(data.notFoundCount || 0);
        totalFailed += Number(data.failedCount || 0);

        setWooProgress({
          done: Math.min(i + chunk.length, itemsToUpdate.length),
          total: itemsToUpdate.length,
          updated: totalUpdated,
          notFound: totalNotFound,
          failed: totalFailed,
        });
      }

      setWooDone(true);
    } catch (err) {
      setWooError(err instanceof Error ? err.message : 'خطا در ارتباط با وردپرس');
    } finally {
      setIsPushingWoo(false);
    }
  };

  const handleFetchOnly = async () => {
    if (queryableProducts.length === 0) {
      setFetchError('هیچ کالایی با شناسه یا لینک قابل استعلام در میز کار وجود ندارد.');
      return;
    }
    await fetchAllDailyPrices();
  };

  const handlePushOnly = async () => {
    await pushRegularPricesToWoo(
      syncableProducts.map((p) => ({
        sku: p.sku.trim(),
        regularPrice: p.regularPrice > 0 ? p.regularPrice : 0,
        inStock: syncStock ? Boolean(p.inStock) : undefined,
      }))
    );
  };

  const handleFetchAndSyncBoth = async () => {
    const cleanUrl = config.siteUrl.trim().replace(/\/+$/, '');
    const ck = config.consumerKey.trim();
    const cs = config.consumerSecret.trim();

    if (!cleanUrl || !ck || !cs) {
      setWooError('ابتدا آدرس سایت وردپرس، Consumer Key و Consumer Secret را در کادر پایین وارد کنید.');
      return;
    }

    if (queryableProducts.length === 0) {
      setFetchError('هیچ کالایی با شناسه قابل استعلام در میز کار وجود ندارد.');
      return;
    }

    const updatedItems = await fetchAllDailyPrices();
    if (!cancelRef.current && updatedItems.length > 0) {
      await pushRegularPricesToWoo(updatedItems);
    }
  };

  const fetchPct =
    fetchProgress.total > 0 ? Math.round((fetchProgress.done / fetchProgress.total) * 100) : 0;
  const wooPct =
    wooProgress.total > 0 ? Math.round((wooProgress.done / wooProgress.total) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="price-sync-title"
    >
      <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 my-auto space-y-5">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <h2 id="price-sync-title" className="text-lg font-semibold text-slate-900">
            بروزرسانی قیمت روز و موجودی انبار
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 cursor-pointer"
            aria-label="بستن پنجره"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Step 1: Fetch live daily price & stock */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3.5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              ۱. دریافت قیمت روز عادی {syncStock ? 'و وضعیت موجودی' : ''} (بدون تخفیف ویژه)
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              <strong className="text-slate-800">قیمت عادی (Regular Price)</strong> روز
              {syncStock ? ' همراه با وضعیت موجود/ناموجود انبار' : ''} برای{' '}
              <strong className="text-slate-900 tabular-nums">
                {new Intl.NumberFormat('fa-IR').format(queryableProducts.length)}
              </strong>{' '}
              کالا استعلام می‌شود و قیمت فروش ویژه خالی می‌ماند.
            </p>
          </div>

          <div className="space-y-2.5 text-xs">
            <div>
              <label htmlFor="sync-okala-store" className="block text-[11px] font-medium text-slate-700 mb-1">
                منبع استعلام قیمت و موجودی (شعبه اکالا)
              </label>
              <select
                id="sync-okala-store"
                value={selectedStoreId}
                disabled={isBusy}
                onChange={(e) => setSelectedStoreId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                <option value="2389">شعبه منتخب شما (#2389)</option>
                <option value="">تشخیص خودکار از شعب فعال اکالا (بررسی چند شعبه)</option>
                <option value="6965">فروشگاه مرکزی اکالا (#6965)</option>
                {availableStores
                  .filter((s) => s.storeId !== 2389 && s.storeId !== 6965)
                  .map((s) => (
                    <option key={s.storeId} value={String(s.storeId)}>
                      {s.name} (#{s.storeId})
                    </option>
                  ))}
              </select>
            </div>

            <label className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-emerald-950 cursor-pointer">
              <input
                type="checkbox"
                checked={syncStock}
                disabled={isBusy}
                onChange={(e) => setSyncStock(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-emerald-300 text-emerald-600"
              />
              <span>
                <strong className="font-semibold">بروزرسانی موجودی انبار همزمان با قیمت روز</strong>
                <span className="block text-[11px] text-emerald-800 mt-0.5">
                  وضعیت هر کالا (موجود در انبار / ناموجود) با{' '}
                  <strong>Stock management غیرفعال</strong> آپدیت می‌شود.
                </span>
              </span>
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-0.5">
              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={convertRialToToman}
                  disabled={isBusy}
                  onChange={(e) => setConvertRialToToman(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                />
                <span>تبدیل ریال به تومان (÷۱۰)</span>
              </label>

              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={roundToThousand}
                  disabled={isBusy}
                  onChange={(e) => setRoundToThousand(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                />
                <span>رند به ۱٬۰۰۰ تومان</span>
              </label>

              <div className="flex items-center gap-1.5">
                <span className="text-slate-600">تغییر درصدی:</span>
                <input
                  type="number"
                  dir="ltr"
                  disabled={isBusy}
                  value={profitPercent}
                  onChange={(e) => setProfitPercent(e.target.value)}
                  className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-center font-mono text-xs text-slate-900"
                />
                <span className="text-slate-600">%</span>
              </div>
            </div>
          </div>

          {isFetchingPrices && (
            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 text-xs text-slate-700 tabular-nums">
              <div className="flex items-center justify-between">
                <span>
                  در حال استعلام {syncStock ? 'قیمت و موجودی روز' : 'قیمت روز'}...{' '}
                  {new Intl.NumberFormat('fa-IR').format(fetchProgress.done)} از{' '}
                  {new Intl.NumberFormat('fa-IR').format(fetchProgress.total)}
                </span>
                <span className="font-semibold text-emerald-700">{fetchPct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div className="h-full bg-emerald-600 transition-all duration-300" style={{ width: `${fetchPct}%` }} />
              </div>
              <div className="text-[11px] text-slate-500">
                قیمت ثبت‌شده: {new Intl.NumberFormat('fa-IR').format(fetchProgress.updated)}
                {syncStock ? (
                  <>
                    {' '}· موجود: {new Intl.NumberFormat('fa-IR').format(fetchProgress.inStockCount)} · ناموجود:{' '}
                    {new Intl.NumberFormat('fa-IR').format(fetchProgress.outOfStockCount)}
                  </>
                ) : (
                  <>
                    {' '}· بدون قیمت فعال: {new Intl.NumberFormat('fa-IR').format(fetchProgress.missing)}
                  </>
                )}
              </div>
            </div>
          )}

          {fetchDone && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 tabular-nums">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>
                قیمت روز عادی برای {new Intl.NumberFormat('fa-IR').format(fetchProgress.updated)} محصول
                {syncStock
                  ? ` و وضعیت موجودی (${new Intl.NumberFormat('fa-IR').format(fetchProgress.inStockCount)} موجود، ${new Intl.NumberFormat('fa-IR').format(fetchProgress.outOfStockCount)} ناموجود)`
                  : ''}{' '}
                دریافت و در میز کار ثبت شد
                {!syncStock && fetchProgress.missing > 0
                  ? ` (${new Intl.NumberFormat('fa-IR').format(fetchProgress.missing)} کالا قیمت فعال نداشت).`
                  : '.'}
              </span>
            </div>
          )}

          {fetchError && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
              <span>{fetchError}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            {isFetchingPrices ? (
              <button
                type="button"
                onClick={() => {
                  cancelRef.current = true;
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <StopCircle className="h-4 w-4" />
                <span>توقف</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isBusy || queryableProducts.length === 0}
                onClick={handleFetchOnly}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>فقط دریافت {syncStock ? 'قیمت و موجودی' : 'قیمت'} در میز کار</span>
              </button>
            )}
          </div>
        </div>

        {/* Step 2: Push regular_price (and stock status) updates to WordPress */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              ۲. بروزرسانی {syncStock ? 'قیمت عادی و موجودی' : 'قیمت عادی'} در سایت وردپرس (مبتنی بر SKU)
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              بدون تغییر نام، تصویر یا دسته‌بندی، فقط{' '}
              <strong className="text-slate-800">قیمت عادی (regular_price)</strong>
              {syncStock ? (
                <>
                  {' '}و <strong className="text-slate-800">وضعیت موجودی انبار</strong> (با Stock management غیرفعال)
                </>
              ) : null}{' '}
              کالاهای شما روی سایت وردپرس آپدیت می‌شود.
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="sync-woo-url" className="block text-xs font-medium text-slate-700 mb-1">
                آدرس سایت وردپرس (با https)
              </label>
              <input
                id="sync-woo-url"
                type="url"
                dir="ltr"
                disabled={isBusy}
                placeholder="https://my-supermarket.ir"
                value={config.siteUrl}
                onChange={(e) => onConfigChange({ ...config, siteUrl: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="sync-woo-ck" className="block text-xs font-medium text-slate-700 mb-1">
                  Consumer Key
                </label>
                <input
                  id="sync-woo-ck"
                  type="text"
                  dir="ltr"
                  disabled={isBusy}
                  placeholder="ck_..."
                  value={config.consumerKey}
                  onChange={(e) => onConfigChange({ ...config, consumerKey: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="sync-woo-cs" className="block text-xs font-medium text-slate-700 mb-1">
                  Consumer Secret
                </label>
                <input
                  id="sync-woo-cs"
                  type="password"
                  dir="ltr"
                  disabled={isBusy}
                  placeholder="cs_..."
                  value={config.consumerSecret}
                  onChange={(e) => onConfigChange({ ...config, consumerSecret: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {isPushingWoo && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs text-slate-700 tabular-nums">
              <div className="flex items-center justify-between">
                <span>
                  در حال بروزرسانی {syncStock ? 'قیمت و موجودی' : 'قیمت'} در وردپرس...{' '}
                  {new Intl.NumberFormat('fa-IR').format(wooProgress.done)} از{' '}
                  {new Intl.NumberFormat('fa-IR').format(wooProgress.total)}
                </span>
                <span className="font-semibold text-emerald-700">{wooPct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div className="h-full bg-emerald-600 transition-all duration-300" style={{ width: `${wooPct}%` }} />
              </div>
              <div className="text-[11px] text-slate-500">
                آپدیت موفق: {new Intl.NumberFormat('fa-IR').format(wooProgress.updated)} · یافت‌نشده در سایت:{' '}
                {new Intl.NumberFormat('fa-IR').format(wooProgress.notFound)}
              </div>
            </div>
          )}

          {wooDone && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 tabular-nums">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>
                {syncStock ? 'قیمت عادی و وضعیت موجودی' : 'قیمت عادی'}{' '}
                {new Intl.NumberFormat('fa-IR').format(wooProgress.updated)} محصول در وردپرس بروزرسانی شد
                {wooProgress.notFound > 0
                  ? ` (${new Intl.NumberFormat('fa-IR').format(wooProgress.notFound)} SKU هنوز در سایت ثبت نشده بود).`
                  : '.'}
              </span>
            </div>
          )}

          {wooError && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
              <span>{wooError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              بستن
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {isPushingWoo ? (
                <button
                  type="button"
                  onClick={() => {
                    cancelRef.current = true;
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-100 cursor-pointer"
                >
                  <StopCircle className="h-4 w-4" />
                  <span>توقف</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isBusy || syncableProducts.length === 0}
                    onClick={handlePushOnly}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-white px-3.5 py-2 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:border-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>
                      ارسال {syncStock ? 'قیمت و موجودی' : 'قیمت‌های'} فعلی (
                      {new Intl.NumberFormat('fa-IR').format(syncableProducts.length)})
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy || queryableProducts.length === 0}
                    onClick={handleFetchAndSyncBoth}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    <span>دریافت {syncStock ? 'قیمت و موجودی' : 'قیمت'} روز + بروزرسانی در وردپرس</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
