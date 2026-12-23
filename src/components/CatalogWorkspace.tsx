import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Trash2,
  Download,
  SlidersHorizontal,
  Package,
  Image as ImageIcon,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  RefreshCw,
  Wand2,
} from 'lucide-react';
import type { SupermarketProduct, WorkspaceTab } from '../types/product';
import { SUPERMARKET_CATEGORIES } from '../data/starterCatalog';
import { generateSku, normalizePersianText, parseNumber } from '../utils/woocommerceCsv';

interface CatalogWorkspaceProps {
  products: SupermarketProduct[];
  onUpdateProduct: (id: string, patch: Partial<SupermarketProduct>) => void;
  onAddManualProduct: () => void;
  onDeleteProducts: (ids: string[]) => void;
  onBulkAdjustPrices: (ids: string[], percentDelta: number) => void;
  onBulkRoundPrices: (ids: string[]) => void;
  onBulkSetInStock: (ids: string[], inStock: boolean) => void;
  onBulkAutoRecategorize: (ids: string[]) => void;
  onRemoveDuplicates: () => void;
  onClearAllProducts: () => void;
  onOpenPriceSync: () => void;
  onOpenCategoryImages: () => void;
  onDownloadCsv: () => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
}

const PAGE_SIZE = 50;

export function CatalogWorkspace({
  products,
  onUpdateProduct,
  onAddManualProduct,
  onDeleteProducts,
  onBulkAdjustPrices,
  onBulkRoundPrices,
  onBulkSetInStock,
  onBulkAutoRecategorize,
  onRemoveDuplicates,
  onClearAllProducts,
  onOpenPriceSync,
  onOpenCategoryImages,
  onDownloadCsv,
  onNavigateTab,
}: CatalogWorkspaceProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('همه');
  const [pricingFilter, setPricingFilter] = useState<'all' | 'unpriced' | 'priced' | 'outofstock'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showBulkTools, setShowBulkTools] = useState(false);
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [percentInput, setPercentInput] = useState('10');
  const [editingImageId, setEditingImageId] = useState<string | null>(null);
  const [imageDraft, setImageDraft] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  const toolsMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showToolsMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setShowToolsMenu(false);
        setConfirmClearAll(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showToolsMenu]);

  const uniqueCategories = useMemo(() => {
    const cats = new Set<string>(SUPERMARKET_CATEGORIES);
    products.forEach((p) => {
      if (p.category) cats.add(p.category);
    });
    return Array.from(cats);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = normalizePersianText(searchQuery).toLowerCase();
    return products.filter((p) => {
      const matchCat = categoryFilter === 'همه' || p.category === categoryFilter;
      const matchState =
        pricingFilter === 'all'
          ? true
          : pricingFilter === 'unpriced'
            ? p.regularPrice === 0
            : pricingFilter === 'outofstock'
              ? !p.inStock
              : p.regularPrice > 0;
      const matchSearch =
        !q ||
        normalizePersianText(p.name).toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        normalizePersianText(p.brand).toLowerCase().includes(q);
      return matchCat && matchState && matchSearch;
    });
  }, [products, searchQuery, categoryFilter, pricingFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, categoryFilter, pricingFilter]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedProducts = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredProducts.slice(start, start + PAGE_SIZE);
  }, [filteredProducts, currentPage]);

  const stats = useMemo(() => {
    const activeCats = new Set(products.map((p) => p.category).filter(Boolean)).size;
    const unpricedCount = products.filter((p) => p.regularPrice === 0).length;
    const inStockCount = products.filter((p) => p.inStock).length;

    const seenKeys = new Set<string>();
    let duplicateCount = 0;
    for (const p of products) {
      const k = p.sku.trim().toLowerCase() || normalizePersianText(p.name).toLowerCase();
      if (!k) continue;
      if (seenKeys.has(k)) duplicateCount++;
      else seenKeys.add(k);
    }

    return { total: products.length, inStockCount, activeCats, unpricedCount, duplicateCount };
  }, [products]);

  const allFilteredSelected =
    filteredProducts.length > 0 && filteredProducts.every((p) => selectedIds.has(p.id));

  const toggleAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredProducts.map((p) => p.id)));
    }
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const targetIdsForBulk =
    selectedIds.size > 0 ? Array.from(selectedIds) : filteredProducts.map((p) => p.id);

  if (products.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-16 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600">
          <Package className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-slate-900">
          میز کار محصولات خالی است
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
          برای شروع، محصولات را مستقیم از شعبه ۲۳۸۹ اکالا یا فایل اکسل وارد کنید.
        </p>
        <div className="mt-6">
          <button
            type="button"
            onClick={() => onNavigateTab('import')}
            className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 cursor-pointer"
          >
            دریافت محصولات از اکالا
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Crisp 4-Column Metric Strip */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-y-0 sm:divide-x sm:divide-x-reverse">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">کل کالاها</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {new Intl.NumberFormat('fa-IR').format(stats.total)}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">کالاهای موجود</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">
            {new Intl.NumberFormat('fa-IR').format(stats.inStockCount)}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">بدون قیمت</div>
          <div
            className={`mt-1.5 text-2xl font-bold tabular-nums ${
              stats.unpricedCount > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {new Intl.NumberFormat('fa-IR').format(stats.unpricedCount)}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">دسته‌بندی‌ها</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {new Intl.NumberFormat('fa-IR').format(stats.activeCats)}
          </div>
        </div>
      </div>

      {/* Focused Workspace Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="جستجو نام، برند یا SKU..."
                className="w-full rounded-lg border border-slate-300 py-2 pr-9 pl-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="فیلتر دسته‌بندی"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-600 focus:outline-none"
            >
              <option value="همه">همه دسته‌ها</option>
              {uniqueCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={pricingFilter}
              onChange={(e) =>
                setPricingFilter(e.target.value as 'all' | 'unpriced' | 'priced' | 'outofstock')
              }
              aria-label="فیلتر وضعیت"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-600 focus:outline-none"
            >
              <option value="all">همه کالاها</option>
              <option value="priced">قیمت‌دار</option>
              <option value="unpriced">بدون قیمت</option>
              <option value="outofstock">ناموجود</option>
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenPriceSync}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>بروزرسانی قیمت و موجودی</span>
            </button>

            <button
              type="button"
              onClick={onOpenCategoryImages}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>تصاویر دسته‌بندی</span>
            </button>

            {/* Secondary Actions Dropdown */}
            <div className="relative" ref={toolsMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setShowToolsMenu((open) => !open);
                  setConfirmClearAll(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                aria-expanded={showToolsMenu}
                aria-haspopup="menu"
              >
                <span>ابزارها</span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
              </button>

              {showToolsMenu && (
                <div
                  role="menu"
                  className="absolute left-0 top-11 z-30 w-56 rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg text-xs"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowBulkTools((s) => !s);
                      setShowToolsMenu(false);
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-right text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
                    <span>{showBulkTools ? 'بستن عملیات دسته‌جمعی' : 'عملیات دسته‌جمعی'}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onAddManualProduct();
                      setShowToolsMenu(false);
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-right text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5 text-slate-500" />
                    <span>افزودن ردیف دستی</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onDownloadCsv();
                      setShowToolsMenu(false);
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-right text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-slate-500" />
                    <span>دانلود CSV ووکامرس</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onBulkAutoRecategorize(targetIdsForBulk);
                      setShowToolsMenu(false);
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-right text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Wand2 className="h-3.5 w-3.5 text-slate-500" />
                    <span>اصلاح خودکار دسته‌بندی</span>
                  </button>

                  {stats.duplicateCount > 0 && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onRemoveDuplicates();
                        setShowToolsMenu(false);
                      }}
                      className="flex w-full items-center justify-between px-3.5 py-2 text-right text-amber-800 hover:bg-amber-50 cursor-pointer"
                    >
                      <span>حذف کالاهای تکراری</span>
                      <span className="font-semibold tabular-nums">
                        {new Intl.NumberFormat('fa-IR').format(stats.duplicateCount)}
                      </span>
                    </button>
                  )}

                  <div className="my-1.5 border-t border-slate-100" />

                  {!confirmClearAll ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => setConfirmClearAll(true)}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-right text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>پاک کردن کل میز کار</span>
                    </button>
                  ) : (
                    <div className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onClearAllProducts();
                          setSelectedIds(new Set());
                          setConfirmClearAll(false);
                          setShowToolsMenu(false);
                        }}
                        className="flex-1 rounded-md bg-red-600 px-2 py-1.5 text-center font-medium text-white hover:bg-red-700 cursor-pointer"
                      >
                        تایید حذف ({new Intl.NumberFormat('fa-IR').format(products.length)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        انصراف
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Collapsible Bulk Tools Bar */}
        {(showBulkTools || selectedIds.size > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-600">
                اعمال روی:{' '}
                <strong className="text-slate-900 tabular-nums">
                  {selectedIds.size > 0
                    ? `${new Intl.NumberFormat('fa-IR').format(selectedIds.size)} ردیف انتخاب‌شده`
                    : `${new Intl.NumberFormat('fa-IR').format(filteredProducts.length)} ردیف فیلترشده`}
                </strong>
              </span>

              <span className="text-slate-300">|</span>

              <div className="inline-flex items-center gap-1.5">
                <input
                  type="number"
                  dir="ltr"
                  value={percentInput}
                  onChange={(e) => setPercentInput(e.target.value)}
                  className="w-16 rounded border border-slate-300 px-2 py-1 text-center font-mono text-xs text-slate-900"
                  aria-label="درصد تغییر قیمت"
                />
                <span className="text-slate-600">%</span>
                <button
                  type="button"
                  onClick={() => onBulkAdjustPrices(targetIdsForBulk, Number(percentInput) || 0)}
                  className="rounded border border-slate-300 bg-slate-50 px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-100 cursor-pointer"
                >
                  تغییر قیمت
                </button>
              </div>

              <button
                type="button"
                onClick={() => onBulkRoundPrices(targetIdsForBulk)}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                رند به ۱٬۰۰۰
              </button>

              <button
                type="button"
                onClick={() => onBulkSetInStock(targetIdsForBulk, true)}
                className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 hover:bg-emerald-100 cursor-pointer"
              >
                موجود کردن
              </button>

              <button
                type="button"
                onClick={() => onBulkSetInStock(targetIdsForBulk, false)}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                ناموجود کردن
              </button>

              <button
                type="button"
                onClick={() => onBulkAutoRecategorize(targetIdsForBulk)}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                اصلاح دسته‌بندی
              </button>
            </div>

            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => {
                  onDeleteProducts(Array.from(selectedIds));
                  setSelectedIds(new Set());
                }}
                className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-3 py-1 font-medium text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>حذف انتخاب‌شده‌ها</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Spacious 8-Column Editable Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full border-collapse text-right text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
              <th className="w-10 px-3 py-3 text-center">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleAllFiltered}
                  aria-label="انتخاب همه"
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600 cursor-pointer"
                />
              </th>
              <th className="w-12 px-2 py-3 text-center">تصویر</th>
              <th className="min-w-[260px] px-3 py-3">نام محصول</th>
              <th className="min-w-[180px] px-3 py-3">دسته‌بندی</th>
              <th className="w-32 px-3 py-3">کد SKU</th>
              <th className="w-36 px-3 py-3 text-left">قیمت عادی (تومان)</th>
              <th className="w-28 px-3 py-3 text-center">موجودی</th>
              <th className="w-12 px-3 py-3 text-center">حذف</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginatedProducts.map((item) => {
              const isSelected = selectedIds.has(item.id);
              const isEditingImg = editingImageId === item.id;

              return (
                <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="px-3 py-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleRow(item.id)}
                      aria-label={`انتخاب ${item.name}`}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600 cursor-pointer"
                    />
                  </td>

                  <td className="px-2 py-2.5 text-center relative">
                    <button
                      type="button"
                      onClick={() => {
                        if (isEditingImg) {
                          setEditingImageId(null);
                        } else {
                          setEditingImageId(item.id);
                          setImageDraft(item.imageUrl || '');
                        }
                      }}
                      title="ثبت یا ویرایش لینک تصویر"
                      className="mx-auto flex h-10 w-10 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-slate-400 hover:border-emerald-500 cursor-pointer"
                    >
                      {/^https?:\/\//i.test(item.imageUrl) ? (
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
                    </button>

                    {isEditingImg && (
                      <div className="absolute right-0 top-12 z-20 w-72 rounded-lg border border-slate-200 bg-white p-3 shadow-lg text-right">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          آدرس مستقیم تصویر (URL)
                        </label>
                        <input
                          type="url"
                          dir="ltr"
                          value={imageDraft}
                          onChange={(e) => setImageDraft(e.target.value)}
                          placeholder="https://..."
                          className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs font-mono text-slate-900"
                        />
                        <div className="mt-2 flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingImageId(null)}
                            className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            انصراف
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateProduct(item.id, { imageUrl: imageDraft.trim() });
                              setEditingImageId(null);
                            }}
                            className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700 cursor-pointer"
                          >
                            ذخیره
                          </button>
                        </div>
                      </div>
                    )}
                  </td>

                  <td className="px-3 py-2.5">
                    <input
                      type="text"
                      value={item.name}
                      onChange={(e) => onUpdateProduct(item.id, { name: e.target.value })}
                      className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-slate-900 hover:border-slate-200 focus:border-emerald-600 focus:bg-white focus:outline-none"
                    />
                  </td>

                  <td className="px-3 py-2.5">
                    <input
                      type="text"
                      list="woo-categories-datalist"
                      value={item.category}
                      onChange={(e) => onUpdateProduct(item.id, { category: e.target.value })}
                      className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-xs text-slate-700 hover:border-slate-200 focus:border-emerald-600 focus:bg-white focus:outline-none"
                    />
                  </td>

                  <td className="px-3 py-2.5">
                    <input
                      type="text"
                      dir="ltr"
                      value={item.sku}
                      onChange={(e) =>
                        onUpdateProduct(item.id, {
                          sku: e.target.value || generateSku('SM', 1),
                        })
                      }
                      className="w-full rounded border border-transparent bg-transparent px-2 py-1 font-mono text-xs text-slate-600 hover:border-slate-200 focus:border-emerald-600 focus:bg-white focus:outline-none"
                    />
                  </td>

                  <td className="px-3 py-2.5">
                    <input
                      type="text"
                      dir="ltr"
                      value={item.regularPrice}
                      onChange={(e) => {
                        const nextPrice = parseNumber(e.target.value);
                        onUpdateProduct(item.id, {
                          regularPrice: nextPrice,
                          published: nextPrice > 0 ? true : item.published,
                        });
                      }}
                      className={`w-full rounded border px-2 py-1 text-left font-mono text-xs font-medium tabular-nums focus:border-emerald-600 focus:bg-white focus:outline-none ${
                        item.regularPrice === 0
                          ? 'border-amber-200 bg-amber-50/70 text-amber-800'
                          : 'border-transparent bg-transparent text-slate-900 hover:border-slate-200'
                      }`}
                    />
                  </td>

                  <td className="px-3 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={() => onUpdateProduct(item.id, { inStock: !item.inStock })}
                      className={`text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                        item.inStock
                          ? 'text-emerald-700 hover:text-emerald-900'
                          : 'text-slate-400 hover:text-slate-700'
                      }`}
                    >
                      {item.inStock ? 'موجود' : 'ناموجود'}
                    </button>
                  </td>

                  <td className="px-3 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={() => onDeleteProducts([item.id])}
                      aria-label={`حذف ${item.name}`}
                      className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <datalist id="woo-categories-datalist">
          {uniqueCategories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>

        {/* Pagination Bar */}
        {filteredProducts.length > PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
            <span className="tabular-nums">
              نمایش {new Intl.NumberFormat('fa-IR').format((currentPage - 1) * PAGE_SIZE + 1)} تا{' '}
              {new Intl.NumberFormat('fa-IR').format(
                Math.min(currentPage * PAGE_SIZE, filteredProducts.length)
              )}{' '}
              از {new Intl.NumberFormat('fa-IR').format(filteredProducts.length)} کالا
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
                <span>قبلی</span>
              </button>
              <span className="font-medium text-slate-800 tabular-nums px-2">
                صفحه {new Intl.NumberFormat('fa-IR').format(currentPage)} از{' '}
                {new Intl.NumberFormat('fa-IR').format(totalPages)}
              </span>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <span>بعدی</span>
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
