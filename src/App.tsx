import { useEffect, useState } from 'react';
import { TopBar } from './components/TopBar';
import { CatalogWorkspace } from './components/CatalogWorkspace';
import { ImportHub, type CsvPriceUpdateRow } from './components/ImportHub';
import { GuideView } from './components/GuideView';
import { WooPushModal } from './components/WooPushModal';
import { PriceSyncModal } from './components/PriceSyncModal';
import { CategoryImagesModal } from './components/CategoryImagesModal';
import { STARTER_CATALOG } from './data/starterCatalog';
import type { SupermarketProduct, WooConnectionConfig, WorkspaceTab } from './types/product';
import { downloadWooCommerceCsv, generateSku, normalizePersianText } from './utils/woocommerceCsv';
import { classifySupermarketCategory } from './utils/sitemapParser';

const STORAGE_KEY = 'woomarket_products_v1';
const CAT_MIGRATION_KEY = 'woomarket_cat_migrated_v2';

function deduplicateProducts(list: SupermarketProduct[]): {
  unique: SupermarketProduct[];
  removedCount: number;
} {
  const byKey = new Map<string, SupermarketProduct>();
  const order: string[] = [];
  let removedCount = 0;

  const scoreItem = (item: SupermarketProduct): number => {
    let score = 0;
    if (item.regularPrice > 0) score += 4;
    if (item.imageUrl) score += 2;
    if (item.barcode) score += 1;
    if (item.stock > 0) score += 1;
    return score;
  };

  for (const item of list) {
    const skuKey = item.sku?.trim().toLowerCase();
    const nameKey = normalizePersianText(item.name || '').toLowerCase();
    const dedupKey = skuKey ? `sku:${skuKey}` : nameKey ? `name:${nameKey}` : `id:${item.id}`;

    const existing = byKey.get(dedupKey);
    if (!existing) {
      byKey.set(dedupKey, item);
      order.push(dedupKey);
    } else {
      removedCount++;
      if (scoreItem(item) > scoreItem(existing)) {
        byKey.set(dedupKey, item);
      }
    }
  }

  return {
    unique: order.map((k) => byKey.get(k)!),
    removedCount,
  };
}

function loadInitialProducts(): SupermarketProduct[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const needsCatMigration = localStorage.getItem(CAT_MIGRATION_KEY) !== '1';
        const migrated = parsed.map((item: SupermarketProduct) => {
          if (item.source === 'sitemap' || item.sku?.startsWith('OKL-')) {
            return {
              ...item,
              sku: item.sku?.startsWith('OKL-') ? item.sku.replace(/^OKL-/, 'ZBL-') : item.sku,
              category: needsCatMigration && item.name
                ? classifySupermarketCategory(item.name)
                : item.category,
              stock: typeof item.stock === 'number' ? item.stock : 0,
              inStock: true,
              published: true,
            };
          }
          return item;
        });
        if (needsCatMigration) {
          localStorage.setItem(CAT_MIGRATION_KEY, '1');
        }
        return deduplicateProducts(migrated).unique;
      }
    }
  } catch {
    // Fallback to initial sample
  }
  return STARTER_CATALOG.slice(0, 12);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('import');
  const [products, setProducts] = useState<SupermarketProduct[]>(loadInitialProducts);
  const [isWooModalOpen, setIsWooModalOpen] = useState(false);
  const [isPriceSyncOpen, setIsPriceSyncOpen] = useState(false);
  const [isCatImagesOpen, setIsCatImagesOpen] = useState(false);
  const [wooConfig, setWooConfig] = useState<WooConnectionConfig>(() => {
    try {
      const savedSite = localStorage.getItem('woomarket_site_url') || '';
      return { siteUrl: savedSite, consumerKey: '', consumerSecret: '' };
    } catch {
      return { siteUrl: '', consumerKey: '', consumerSecret: '' };
    }
  });
  const [notice, setNotice] = useState<string | null>(null);

  const handleWooConfigChange = (next: WooConnectionConfig) => {
    setWooConfig(next);
    try {
      localStorage.setItem('woomarket_site_url', next.siteUrl);
    } catch {
      // Ignore storage error
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
    } catch {
      // Ignore storage quota errors
    }
  }, [products]);

  const showNotice = (message: string) => {
    setNotice(message);
    window.setTimeout(() => {
      setNotice((current) => (current === message ? null : current));
    }, 4500);
  };

  const handleAddProducts = (incoming: SupermarketProduct[]) => {
    const seenSkus = new Set(
      products.map((p) => p.sku.trim().toLowerCase()).filter(Boolean)
    );
    const seenNames = new Set(
      products.map((p) => normalizePersianText(p.name).toLowerCase()).filter(Boolean)
    );
    const uniqueIncoming: SupermarketProduct[] = [];
    let skippedDuplicates = 0;

    for (const item of incoming) {
      const skuKey = item.sku.trim().toLowerCase();
      const nameKey = normalizePersianText(item.name).toLowerCase();
      if ((skuKey && seenSkus.has(skuKey)) || (!skuKey && nameKey && seenNames.has(nameKey))) {
        skippedDuplicates++;
        continue;
      }
      if (skuKey) seenSkus.add(skuKey);
      if (nameKey) seenNames.add(nameKey);
      uniqueIncoming.push({
        ...item,
        id: `${item.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      });
    }

    if (uniqueIncoming.length > 0) {
      setProducts((prev) => [...uniqueIncoming, ...prev]);
      showNotice(
        `${new Intl.NumberFormat('fa-IR').format(uniqueIncoming.length)} محصول به میز کار اضافه شد${
          skippedDuplicates > 0
            ? ` (${new Intl.NumberFormat('fa-IR').format(skippedDuplicates)} محصول تکراری نادیده گرفته شد)`
            : ''
        }.`
      );
    } else {
      showNotice('کالاهای انتخابی قبلاً با همین کد SKU در میز کار وجود داشتند.');
    }
  };

  const handleRemoveDuplicates = () => {
    const { unique, removedCount } = deduplicateProducts(products);
    if (removedCount === 0) {
      showNotice('هیچ کالای تکراری در میز کار یافت نشد.');
      return;
    }
    setProducts(unique);
    showNotice(
      `${new Intl.NumberFormat('fa-IR').format(removedCount)} ردیف تکراری از میز کار حذف شد.`
    );
  };

  const handleReplaceProducts = (incoming: SupermarketProduct[]) => {
    const { unique } = deduplicateProducts(incoming);
    const fresh = unique.map((item) => ({
      ...item,
      id: `${item.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    }));
    setProducts(fresh);
    showNotice(`میز کار بازنشانی شد و ${new Intl.NumberFormat('fa-IR').format(fresh.length)} محصول جدید جایگزین شدند.`);
  };

  const handleClearAllProducts = () => {
    setProducts([]);
    showNotice('همه کالاهای میز کار پاک شدند.');
  };

  const handleUpdateProduct = (id: string, patch: Partial<SupermarketProduct>) => {
    setProducts((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const handleAddManualProduct = () => {
    const newRow: SupermarketProduct = {
      id: `man-${Date.now()}`,
      sku: generateSku('SM', products.length + 1),
      barcode: '',
      name: 'کالای جدید سوپرمارکتی',
      brand: '',
      weightOrVolume: '',
      category: 'خواربار > برنج و حبوبات',
      regularPrice: 50000,
      stock: 20,
      inStock: true,
      published: true,
      shortDescription: '',
      description: '',
      imageUrl: '',
      source: 'manual',
    };
    setProducts((prev) => [newRow, ...prev]);
  };

  const handleDeleteProducts = (ids: string[]) => {
    const idSet = new Set(ids);
    setProducts((prev) => prev.filter((item) => !idSet.has(item.id)));
  };

  const handleBulkAdjustPrices = (ids: string[], percentDelta: number) => {
    if (!Number.isFinite(percentDelta) || percentDelta === 0) return;
    const idSet = new Set(ids);
    const factor = 1 + percentDelta / 100;
    setProducts((prev) =>
      prev.map((item) => {
        if (!idSet.has(item.id)) return item;
        const nextReg = Math.max(0, Math.round(item.regularPrice * factor));
        const nextSale =
          typeof item.salePrice === 'number' && item.salePrice > 0
            ? Math.max(0, Math.round(item.salePrice * factor))
            : undefined;
        return { ...item, regularPrice: nextReg, salePrice: nextSale };
      })
    );
    showNotice(`قیمت ${new Intl.NumberFormat('fa-IR').format(ids.length)} محصول به‌روزرسانی شد.`);
  };

  const handleBulkRoundPrices = (ids: string[]) => {
    const idSet = new Set(ids);
    const roundToThousand = (val: number) => Math.round(val / 1000) * 1000;
    setProducts((prev) =>
      prev.map((item) => {
        if (!idSet.has(item.id)) return item;
        return {
          ...item,
          regularPrice: roundToThousand(item.regularPrice),
          salePrice:
            typeof item.salePrice === 'number' && item.salePrice > 0
              ? roundToThousand(item.salePrice)
              : undefined,
        };
      })
    );
    showNotice('قیمت‌ها به نزدیک‌ترین ۱٬۰۰۰ تومان رند شدند.');
  };

  const handleBulkSetInStock = (ids: string[], inStock: boolean) => {
    const idSet = new Set(ids);
    setProducts((prev) =>
      prev.map((item) => (idSet.has(item.id) ? { ...item, inStock } : item))
    );
    showNotice(
      `وضعیت موجودی ${new Intl.NumberFormat('fa-IR').format(ids.length)} کالا به «${
        inStock ? 'موجود' : 'ناموجود'
      }» تغییر یافت.`
    );
  };

  const handleBulkAutoRecategorize = (ids: string[]) => {
    const idSet = new Set(ids);
    let changedCount = 0;
    setProducts((prev) =>
      prev.map((item) => {
        if (!idSet.has(item.id) || !item.name) return item;
        const nextCategory = classifySupermarketCategory(item.name);
        if (nextCategory !== item.category) {
          changedCount++;
          return { ...item, category: nextCategory };
        }
        return item;
      })
    );
    showNotice(
      changedCount > 0
        ? `دسته‌بندی ${new Intl.NumberFormat('fa-IR').format(changedCount)} محصول به‌صورت خودکار اصلاح شد.`
        : 'دسته‌بندی همه محصولات انتخابی هم‌اکنون دقیق است.'
    );
  };

  const handleApplyCsvPriceMatch = (rows: CsvPriceUpdateRow[]): number => {
    const bySku = new Map<string, CsvPriceUpdateRow>();
    const byName = new Map<string, CsvPriceUpdateRow>();
    for (const r of rows) {
      if (r.sku) bySku.set(r.sku.toLowerCase(), r);
      if (r.name) byName.set(normalizePersianText(r.name).toLowerCase(), r);
    }

    let matched = 0;
    setProducts((prev) =>
      prev.map((item) => {
        const match =
          (item.sku && bySku.get(item.sku.trim().toLowerCase())) ||
          byName.get(normalizePersianText(item.name).toLowerCase());
        if (!match) return item;
        matched++;
        return {
          ...item,
          regularPrice: match.regularPrice,
          salePrice: match.salePrice,
          barcode: match.barcode ?? item.barcode,
          stock: typeof match.stock === 'number' ? match.stock : item.stock,
          inStock: typeof match.stock === 'number' ? match.stock > 0 : item.inStock,
          published: match.regularPrice > 0,
        };
      })
    );

    if (matched > 0) {
      showNotice(`قیمت ${new Intl.NumberFormat('fa-IR').format(matched)} محصول به‌روزرسانی شد.`);
    }
    return matched;
  };

  const handleApplyRegularPrices = (
    updates: Array<{ id: string; regularPrice: number; stock?: number; inStock?: boolean }>
  ) => {
    const map = new Map<string, { regularPrice: number; stock?: number; inStock?: boolean }>();
    for (const u of updates) {
      if (u.regularPrice > 0 || typeof u.inStock === 'boolean') {
        map.set(u.id, {
          regularPrice: u.regularPrice,
          stock: typeof u.stock === 'number' ? u.stock : undefined,
          inStock: typeof u.inStock === 'boolean' ? u.inStock : undefined,
        });
      }
    }
    if (map.size === 0) return;
    setProducts((prev) =>
      prev.map((item) => {
        const next = map.get(item.id);
        if (!next) return item;
        const resolvedInStock = next.inStock !== undefined ? next.inStock : item.inStock;
        const resolvedStock =
          next.stock !== undefined
            ? next.stock
            : next.inStock !== undefined
              ? next.inStock
                ? item.stock > 0
                  ? item.stock
                  : 10
                : 0
              : item.stock;
        return {
          ...item,
          regularPrice: next.regularPrice > 0 ? next.regularPrice : item.regularPrice,
          salePrice: next.regularPrice > 0 ? undefined : item.salePrice,
          stock: resolvedStock,
          inStock: resolvedInStock,
        };
      })
    );
  };

  const handleDownloadCsv = () => {
    if (products.length === 0) return;
    downloadWooCommerceCsv(products);
    showNotice('فایل CSV استاندارد ووکامرس (با پشتیبانی فارسی UTF-8 BOM) دانلود شد.');
  };

  return (
    <div id="top" className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        productCount={products.length}
        onOpenWooPush={() => setIsWooModalOpen(true)}
      />

      <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {notice && (
          <div
            role="status"
            className="mb-5 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900"
          >
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs font-medium text-emerald-700 hover:text-emerald-900 cursor-pointer"
            >
              بستن
            </button>
          </div>
        )}

        {activeTab === 'catalog' && (
          <CatalogWorkspace
            products={products}
            onUpdateProduct={handleUpdateProduct}
            onAddManualProduct={handleAddManualProduct}
            onDeleteProducts={handleDeleteProducts}
            onBulkAdjustPrices={handleBulkAdjustPrices}
            onBulkRoundPrices={handleBulkRoundPrices}
            onBulkSetInStock={handleBulkSetInStock}
            onBulkAutoRecategorize={handleBulkAutoRecategorize}
            onRemoveDuplicates={handleRemoveDuplicates}
            onClearAllProducts={handleClearAllProducts}
            onOpenPriceSync={() => setIsPriceSyncOpen(true)}
            onOpenCategoryImages={() => setIsCatImagesOpen(true)}
            onDownloadCsv={handleDownloadCsv}
            onNavigateTab={setActiveTab}
          />
        )}

        {activeTab === 'import' && (
          <ImportHub
            existingProductCount={products.length}
            onImportProducts={handleAddProducts}
            onReplaceProducts={handleReplaceProducts}
            onApplyCsvPriceMatch={handleApplyCsvPriceMatch}
            onGoToCatalog={() => setActiveTab('catalog')}
          />
        )}

        {activeTab === 'guide' && <GuideView onNavigateTab={setActiveTab} />}
      </main>

      <footer className="border-t border-slate-200 bg-white py-3.5">
        <div className="mx-auto flex max-w-[1400px] items-center justify-center px-4 text-xs text-slate-500 sm:px-6 lg:px-8">
          <span>سوپرمارکت‌ساز ووکامرس · هماهنگ با شعبه ۲۳۸۹ اکالا</span>
        </div>
      </footer>

      <WooPushModal
        isOpen={isWooModalOpen}
        onClose={() => setIsWooModalOpen(false)}
        products={products}
        config={wooConfig}
        onConfigChange={handleWooConfigChange}
      />

      <PriceSyncModal
        isOpen={isPriceSyncOpen}
        onClose={() => setIsPriceSyncOpen(false)}
        products={products}
        config={wooConfig}
        onConfigChange={handleWooConfigChange}
        onApplyRegularPrices={handleApplyRegularPrices}
      />

      <CategoryImagesModal
        isOpen={isCatImagesOpen}
        onClose={() => setIsCatImagesOpen(false)}
        products={products}
        config={wooConfig}
        onConfigChange={handleWooConfigChange}
      />
    </div>
  );
}
