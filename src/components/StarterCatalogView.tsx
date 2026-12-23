import { useMemo, useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import { STARTER_CATALOG, SUPERMARKET_CATEGORIES } from '../data/starterCatalog';
import type { SupermarketProduct } from '../types/product';
import { formatToman } from '../utils/woocommerceCsv';

interface StarterCatalogViewProps {
  existingSkus: Set<string>;
  onAddProducts: (items: SupermarketProduct[]) => void;
}

export function StarterCatalogView({ existingSkus, onAddProducts }: StarterCatalogViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('همه');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return STARTER_CATALOG.filter((item) => {
      const catMatch = selectedCategory === 'همه' || item.category === selectedCategory;
      const qMatch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q);
      return catMatch && qMatch;
    });
  }, [selectedCategory, searchQuery]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAddSelected = () => {
    const chosen = STARTER_CATALOG.filter((item) => selectedIds.has(item.id));
    if (chosen.length === 0) return;
    onAddProducts(chosen);
    setSelectedIds(new Set());
  };

  const handleAddAllFiltered = () => {
    const toAdd = filteredItems.filter((item) => !existingSkus.has(item.sku));
    if (toAdd.length > 0) {
      onAddProducts(toAdd);
    }
  };

  const availableInFilterCount = filteredItems.filter((i) => !existingSkus.has(i.sku)).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="text-2xl font-bold text-slate-900">
            کاتالوگ آماده اقلام پرفروش سوپرمارکت
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            برای شروع سریع فروشگاه وردپرسی، دسته‌بندی‌ها و کالاهای پرمصرف با ساختار استاندارد ووکامرس، بارکد و دسته‌بندی سلسله‌مراتبی آماده شده‌اند. پس از افزودن به میز کار می‌توانید قیمت‌ها را گروهی تغییر دهید.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={handleAddSelected}
              className="inline-flex items-center gap-2 rounded-lg border border-emerald-600 bg-white px-4 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50 whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>افزودن {new Intl.NumberFormat('fa-IR').format(selectedIds.size)} مورد انتخابی</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleAddAllFiltered}
            disabled={availableInFilterCount === 0}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>
              افزودن همه موارد جدید ({new Intl.NumberFormat('fa-IR').format(availableInFilterCount)})
            </span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-sm">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجو در نام کالا، برند یا کد SKU..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-10 pl-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCategory('همه')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              selectedCategory === 'همه'
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
          >
            همه دسته‌ها
          </button>
          {SUPERMARKET_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat.split(' > ')[1] || cat}
            </button>
          ))}
        </div>
      </div>

      {/* Clean Data Grid */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full border-collapse text-right text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
              <th className="w-10 px-4 py-3 text-center">انتخاب</th>
              <th className="px-4 py-3">نام محصول</th>
              <th className="px-4 py-3">دسته‌بندی ووکامرس</th>
              <th className="px-4 py-3">برند و حجم</th>
              <th className="px-4 py-3 font-mono">SKU / بارکد</th>
              <th className="px-4 py-3 text-left">قیمت عادی (تومان)</th>
              <th className="px-4 py-3 text-left">وضعیت</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredItems.map((item) => {
              const alreadyAdded = existingSkus.has(item.sku);
              const isSelected = selectedIds.has(item.id);
              return (
                <tr
                  key={item.id}
                  className={`transition-colors ${
                    alreadyAdded ? 'bg-slate-50/50 text-slate-400' : 'hover:bg-slate-50'
                  }`}
                >
                  <td className="px-4 py-3 text-center">
                    <input
                      type="checkbox"
                      disabled={alreadyAdded}
                      checked={isSelected}
                      onChange={() => toggleSelect(item.id)}
                      aria-label={`انتخاب ${item.name}`}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600 cursor-pointer disabled:cursor-not-allowed"
                    />
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {item.name}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {item.category}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {item.brand} · {item.weightOrVolume}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums" dir="ltr">
                    {item.sku} · {item.barcode}
                  </td>
                  <td className="px-4 py-3 text-left font-medium text-slate-900 tabular-nums">
                    {formatToman(item.regularPrice)}
                  </td>
                  <td className="px-4 py-3 text-left">
                    {alreadyAdded ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 whitespace-nowrap">
                        <Check className="h-3.5 w-3.5" />
                        <span>در میز کار</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onAddProducts([item])}
                        className="text-xs font-medium text-emerald-700 hover:text-emerald-800 hover:underline whitespace-nowrap cursor-pointer"
                      >
                        + افزودن
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
