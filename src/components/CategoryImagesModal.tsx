import { useEffect, useMemo, useState } from 'react';
import {
  X,
  Image as ImageIcon,
  Download,
  Send,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  RefreshCw,
  Shuffle,
  Search,
  Sparkles,
} from 'lucide-react';
import type { SupermarketProduct, WooConnectionConfig } from '../types/product';
import {
  buildCategoryVisualPlan,
  fetchAssetBytes,
  renderStudioCompositedPngBytes,
  renderStudioVectorDataUrl,
  type CategoryVisualPlanItem,
  type OkalaCategoryTreeParent,
} from '../utils/categoryGraphics';
import { buildZipBlob, type ZipEntryInput } from '../utils/zipBuilder';

interface CategoryImagesModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: SupermarketProduct[];
  config: WooConnectionConfig;
  onConfigChange: (next: WooConnectionConfig) => void;
}

const OVERRIDES_STORAGE_KEY = 'woomarket_cat_image_overrides_v2';
const CHOICES_STORAGE_KEY = 'woomarket_cat_candidate_choices_v2';

export function CategoryImagesModal({
  isOpen,
  onClose,
  products,
  config,
  onConfigChange,
}: CategoryImagesModalProps) {
  const [customUrls, setCustomUrls] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(OVERRIDES_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });
  const [candidateChoices, setCandidateChoices] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(CHOICES_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, number>) : {};
    } catch {
      return {};
    }
  });
  const [forceStudioMode, setForceStudioMode] = useState<Record<string, boolean>>({});
  const [okalaTree, setOkalaTree] = useState<OkalaCategoryTreeParent[]>([]);
  const [vectorPreviews, setVectorPreviews] = useState<Record<string, string>>({});

  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'parents' | 'children'>('all');
  const [targetSize, setTargetSize] = useState<128 | 256>(128);

  const [isDownloadingZip, setIsDownloadingZip] = useState(false);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsMediaGuide, setNeedsMediaGuide] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setVectorPreviews({
      breakfast: renderStudioVectorDataUrl('breakfast', targetSize),
      nuts: renderStudioVectorDataUrl('nuts', targetSize),
      spices: renderStudioVectorDataUrl('spices', targetSize),
      tobacco: renderStudioVectorDataUrl('tobacco', targetSize),
      household: renderStudioVectorDataUrl('household', targetSize),
    });

    if (okalaTree.length === 0) {
      fetch('/api/okala/categories')
        .then((r) => r.json())
        .then((d) => {
          if (Array.isArray(d?.categories)) {
            setOkalaTree(d.categories);
          }
        })
        .catch(() => {
          // Safe fallback using workspace product categories
        });
    }
  }, [isOpen, okalaTree.length, targetSize]);

  const updateCustomUrl = (fullPath: string, val: string) => {
    setCustomUrls((prev) => {
      const next = { ...prev };
      if (val.trim()) next[fullPath] = val;
      else delete next[fullPath];
      try {
        localStorage.setItem(OVERRIDES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  const cycleCandidateImage = (item: CategoryVisualPlanItem) => {
    const count = item.candidateProductImages.length;
    if (count === 0) return;

    // Ensure studio override is turned off when picking a real product visual
    if (forceStudioMode[item.fullPath]) {
      setForceStudioMode((prev) => ({ ...prev, [item.fullPath]: false }));
    }

    const nextIdx = (item.selectedCandidateIdx + 1) % count;
    setCandidateChoices((prev) => {
      const next = { ...prev, [item.fullPath]: nextIdx };
      try {
        localStorage.setItem(CHOICES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  const toggleStudioMode = (item: CategoryVisualPlanItem) => {
    setForceStudioMode((prev) => ({
      ...prev,
      [item.fullPath]: !prev[item.fullPath],
    }));
  };

  const visualPlan = useMemo(
    () =>
      buildCategoryVisualPlan(products, okalaTree, {
        customUrls,
        candidateChoices,
        forceStudioMode,
        targetSize,
      }),
    [products, okalaTree, customUrls, candidateChoices, forceStudioMode, targetSize]
  );

  const handleRebuildAllDistinct = () => {
    setErrorMsg(null);
    setResultMsg(null);
    const nextChoices: Record<string, number> = {};
    const nextStudio: Record<string, boolean> = {};
    const used = new Set<string>();

    for (const item of visualPlan) {
      if (item.isParent && item.studioTheme.assetPath) {
        nextStudio[item.fullPath] = true;
        continue;
      }
      if (item.candidateProductImages.length > 0) {
        // Advance offset to pick fresh clear non-repeating item images across all leaves
        const offset = Math.floor(Math.random() * item.candidateProductImages.length);
        let pickedIdx = offset;
        for (let step = 0; step < item.candidateProductImages.length; step++) {
          const idx = (offset + step) % item.candidateProductImages.length;
          if (!used.has(item.candidateProductImages[idx])) {
            pickedIdx = idx;
            break;
          }
        }
        used.add(item.candidateProductImages[pickedIdx]);
        nextChoices[item.fullPath] = pickedIdx;
      }
    }

    setForceStudioMode(nextStudio);
    setCandidateChoices(nextChoices);
    try {
      localStorage.setItem(CHOICES_STORAGE_KEY, JSON.stringify(nextChoices));
    } catch {
      // Ignore storage errors
    }
    setResultMsg(
      `تصویر ${new Intl.NumberFormat('fa-IR').format(visualPlan.length)} دسته‌بندی به صورت اختصاصی و غیرتکراری بازسازی شد.`
    );
  };

  const stats = useMemo(() => {
    const uniqueVisuals = new Set<string>();
    let parentCount = 0;
    let childCount = 0;

    for (const item of visualPlan) {
      if (item.isParent) parentCount++;
      else childCount++;
      const key = item.previewUrl || item.studioTheme.key;
      uniqueVisuals.add(key);
    }

    return {
      total: visualPlan.length,
      uniqueVisualCount: uniqueVisuals.size,
      parentCount,
      childCount,
    };
  }, [visualPlan]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visualPlan.filter((item) => {
      if (kindFilter === 'parents' && !item.isParent) return false;
      if (kindFilter === 'children' && item.isParent) return false;
      if (!q) return true;
      return (
        item.fullPath.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.parentName.toLowerCase().includes(q)
      );
    });
  }, [visualPlan, kindFilter, searchQuery]);

  if (!isOpen) return null;

  const getPreviewSrc = (item: CategoryVisualPlanItem): string => {
    if (item.previewUrl) return item.previewUrl;
    if (item.studioTheme.assetPath) return item.studioTheme.assetPath;
    if (item.studioTheme.vectorStyle && vectorPreviews[item.studioTheme.vectorStyle]) {
      return vectorPreviews[item.studioTheme.vectorStyle];
    }
    return '';
  };

  const handleDownloadPack = async () => {
    setErrorMsg(null);
    setResultMsg(null);
    setIsDownloadingZip(true);
    setZipProgress({ done: 0, total: visualPlan.length });

    try {
      const entries: ZipEntryInput[] = [];
      const concurrency = 6;
      let cursor = 0;

      const worker = async () => {
        while (cursor < visualPlan.length) {
          const item = visualPlan[cursor++];
          try {
            let bytes: Uint8Array | null = null;
            if (item.sourceKind === 'studio' && item.studioTheme.assetPath) {
              bytes = await renderStudioCompositedPngBytes(item.studioTheme.assetPath, targetSize, true);
            } else if ((item.sourceKind === 'product' || item.sourceKind === 'custom') && item.previewUrl) {
              try {
                bytes = await renderStudioCompositedPngBytes(item.previewUrl, targetSize, false);
              } catch {
                if (item.studioTheme.assetPath) {
                  bytes = await renderStudioCompositedPngBytes(item.studioTheme.assetPath, targetSize, true);
                }
              }
            } else if (item.studioTheme.assetPath) {
              bytes = await renderStudioCompositedPngBytes(item.studioTheme.assetPath, targetSize, true);
            } else if (item.studioTheme.vectorStyle) {
              const dataUrl =
                vectorPreviews[item.studioTheme.vectorStyle] ||
                renderStudioVectorDataUrl(item.studioTheme.vectorStyle, targetSize);
              if (dataUrl) bytes = await fetchAssetBytes(dataUrl);
            }

            if (bytes && bytes.byteLength > 0) {
              entries.push({ filename: item.filename, data: bytes });
            }
          } catch {
            // Skip single corrupted item gracefully
          } finally {
            setZipProgress((prev) =>
              prev ? { done: Math.min(prev.total, prev.done + 1), total: prev.total } : null
            );
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      if (entries.length === 0) {
        throw new Error('هیچ تصویری برای ساخت پکیج یافت نشد.');
      }

      const zipBlob = buildZipBlob(entries);
      const sizeKb = Math.max(1, Math.round(zipBlob.size / 1024));
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `woomarket-categories-${targetSize}px-${entries.length}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setResultMsg(
        `پکیج ZIP شامل ${new Intl.NumberFormat('fa-IR').format(entries.length)} تصویر کم‌حجم (${new Intl.NumberFormat('fa-IR').format(targetSize)}×${new Intl.NumberFormat('fa-IR').format(targetSize)} پیکسل · حجم کل ${new Intl.NumberFormat('fa-IR').format(sizeKb)} کیلوبایت) آماده و دانلود شد.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در آماده‌سازی فایل فشرده تصاویر');
    } finally {
      setIsDownloadingZip(false);
      setZipProgress(null);
    }
  };

  const handleSyncToWoo = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResultMsg(null);
    setNeedsMediaGuide(false);

    const cleanConfig: WooConnectionConfig = {
      siteUrl: config.siteUrl.trim().replace(/\/+$/, ''),
      consumerKey: config.consumerKey.trim(),
      consumerSecret: config.consumerSecret.trim(),
    };

    if (!cleanConfig.siteUrl || !cleanConfig.consumerKey || !cleanConfig.consumerSecret) {
      setErrorMsg('لطفاً آدرس سایت، Consumer Key و Consumer Secret را وارد کنید.');
      return;
    }

    setIsSyncing(true);
    try {
      const payloadItems = visualPlan.map((item) => ({
        category: item.name,
        parentCategory: item.parentName,
        mediaSlug: item.mediaSlug,
        imageUrl: item.remoteSyncUrl,
      }));

      let totalUpdated = 0;
      let totalFailed = 0;
      let totalMatchedMedia = 0;
      let needsUploadFlag = false;

      // Send in chunks of 180 categories to respect server payload caps
      const chunkSize = 180;
      for (let i = 0; i < payloadItems.length; i += chunkSize) {
        const chunk = payloadItems.slice(i, i + chunkSize);
        setSyncProgress(
          `در حال ارسال ${new Intl.NumberFormat('fa-IR').format(Math.min(i + chunk.length, payloadItems.length))} از ${new Intl.NumberFormat('fa-IR').format(payloadItems.length)} دسته‌بندی...`
        );

        const res = await fetch('/api/woocommerce/sync-category-images', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            siteUrl: cleanConfig.siteUrl,
            consumerKey: cleanConfig.consumerKey,
            consumerSecret: cleanConfig.consumerSecret,
            items: chunk,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (data.needsMediaUpload) setNeedsMediaGuide(true);
          throw new Error(data.error || 'خطا در ثبت تصاویر دسته‌بندی‌ها در وردپرس');
        }

        totalUpdated += Number(data.updatedCount || 0);
        totalFailed += Number(data.failedCount || 0);
        totalMatchedMedia = Math.max(totalMatchedMedia, Number(data.matchedFromMediaCount || 0));
        if (data.needsMediaUpload) needsUploadFlag = true;
      }

      if (needsUploadFlag || (totalUpdated === 0 && totalFailed > 0)) {
        setNeedsMediaGuide(true);
        setErrorMsg(
          'برخی تصاویر محلی به دلیل محدودیت دسترسی مستقیم سرور وردپرس منتقل نشدند. پکیج ZIP زیر را دانلود کرده، در بخش «رسانه ← افزودن» وردپرس آپلود کنید و دوباره دکمه ثبت را بزنید.'
        );
      } else {
        setResultMsg(
          `تصویر اختصاصی ${new Intl.NumberFormat('fa-IR').format(totalUpdated)} دسته‌بندی (اصلی و فرعی) بدون تکرار در وردپرس ثبت شد${
            totalMatchedMedia > 0 ? ' (متصل‌شده از کتابخانه رسانه سایت)' : ''
          }.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطای ارتباط با سرور وردپرس');
    } finally {
      setIsSyncing(false);
      setSyncProgress(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cat-images-title"
    >
      <div className="my-auto w-full max-w-5xl rounded-xl border border-slate-200 bg-white p-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 id="cat-images-title" className="text-lg font-bold text-slate-900">
              بازسازی و مدیریت تصاویر اختصاصی دسته‌بندی‌ها
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              تخصیص تصویر یکتا و واضح برای تک‌تک دسته‌های اصلی و زیرمجموعه‌ها بدون تکرار تصاویر تکراری در فروشگاه
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSyncing || isDownloadingZip}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 cursor-pointer"
            aria-label="بستن پنجره"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Summary & Controls Toolbar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700 tabular-nums">
            <span>
              کل دسته‌های فعال:{' '}
              <strong className="font-semibold text-slate-900">
                {new Intl.NumberFormat('fa-IR').format(stats.total)}
              </strong>
            </span>
            <span className="text-slate-300" aria-hidden="true">
              |
            </span>
            <span>
              تصاویر متمایز و غیرتکراری:{' '}
              <strong className="font-semibold text-emerald-700">
                {new Intl.NumberFormat('fa-IR').format(stats.uniqueVisualCount)}
              </strong>
            </span>
            <span className="text-slate-300" aria-hidden="true">
              |
            </span>
            <span>
              اصلی:{' '}
              <strong className="font-semibold text-slate-900">
                {new Intl.NumberFormat('fa-IR').format(stats.parentCount)}
              </strong>
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>
              زیرمجموعه:{' '}
              <strong className="font-semibold text-slate-900">
                {new Intl.NumberFormat('fa-IR').format(stats.childCount)}
              </strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTargetSize(128)}
                disabled={isSyncing || isDownloadingZip}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer tabular-nums ${
                  targetSize === 128
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ۱۲۸×۱۲۸ پیکسل (کم‌حجم)
              </button>
              <button
                type="button"
                onClick={() => setTargetSize(256)}
                disabled={isSyncing || isDownloadingZip}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer tabular-nums ${
                  targetSize === 256
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ۲۵۶×۲۵۶
              </button>
            </div>

            <button
              type="button"
              onClick={handleRebuildAllDistinct}
              disabled={isSyncing || isDownloadingZip}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>بازسازی خودکار و حذف تصاویر تکراری</span>
            </button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setKindFilter('all')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                kindFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              همه ({new Intl.NumberFormat('fa-IR').format(stats.total)})
            </button>
            <button
              type="button"
              onClick={() => setKindFilter('parents')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                kindFilter === 'parents'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              دسته‌های اصلی ({new Intl.NumberFormat('fa-IR').format(stats.parentCount)})
            </button>
            <button
              type="button"
              onClick={() => setKindFilter('children')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                kindFilter === 'children'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              زیرمجموعه‌ها ({new Intl.NumberFormat('fa-IR').format(stats.childCount)})
            </button>
          </div>

          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو در نام دسته‌بندی یا زیرمجموعه..."
              className="w-full rounded-lg border border-slate-200 bg-white pr-9 pl-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
            />
          </div>
        </div>

        <form onSubmit={handleSyncToWoo} className="mt-3 space-y-4">
          {/* Clear Large-Preview Category List */}
          <div className="max-h-[370px] overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
            {filteredItems.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                دسته‌بندی مطابق جستجو پیدا نشد.
              </div>
            ) : (
              filteredItems.map((item) => {
                const previewSrc = getPreviewSrc(item);
                const hasOverride = Boolean(customUrls[item.fullPath]?.trim());
                const canCycleProduct = item.candidateProductImages.length > 1;
                const isForcedStudio = Boolean(forceStudioMode[item.fullPath]);

                return (
                  <div
                    key={item.fullPath}
                    className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 hover:bg-slate-50/70"
                  >
                    <div className="flex items-center gap-3.5 min-w-[260px] flex-1">
                      <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-[#F2F5F8]">
                        {previewSrc ? (
                          <img
                            src={previewSrc}
                            alt={item.fullPath}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className={`h-full w-full ${
                              item.sourceKind === 'studio'
                                ? 'object-cover'
                                : 'object-contain p-1.5 mix-blend-multiply'
                            }`}
                          />
                        ) : (
                          <ImageIcon className="h-6 w-6 text-slate-400" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {item.name}
                          </span>
                          <span className="text-xs text-slate-400">
                            {item.isParent ? 'دسته اصلی' : `زیرمجموعه ${item.parentName}`}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                          <span>{new Intl.NumberFormat('fa-IR').format(item.productCount)} کالا</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {item.sourceKind === 'custom'
                              ? 'لینک دلخواه'
                              : item.sourceKind === 'product'
                              ? 'تصویر شاخص کالای این دسته'
                              : 'تصویر گرافیکی استودیویی'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-slate-400">{item.filename}</span>
                        </div>

                        {/* Quick per-category image switches */}
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {canCycleProduct && (
                            <button
                              type="button"
                              onClick={() => cycleCandidateImage(item)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              <Shuffle className="h-3 w-3 text-emerald-600" />
                              <span>
                                کالای دیگر ({new Intl.NumberFormat('fa-IR').format(item.selectedCandidateIdx + 1)} از{' '}
                                {new Intl.NumberFormat('fa-IR').format(item.candidateProductImages.length)})
                              </span>
                            </button>
                          )}
                          {item.studioTheme.assetPath && item.candidateProductImages.length > 0 && (
                            <button
                              type="button"
                              onClick={() => toggleStudioMode(item)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                                isForcedStudio
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              <Sparkles className="h-3 w-3" />
                              <span>{isForcedStudio ? 'بازگشت به کالای دسته' : 'استفاده از کاور استودیویی'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto sm:min-w-[260px]">
                      <input
                        type="url"
                        dir="ltr"
                        value={customUrls[item.fullPath] || ''}
                        onChange={(e) => updateCustomUrl(item.fullPath, e.target.value)}
                        placeholder="لینک تصویر دلخواه (اختیاری https://...)"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono text-slate-800 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                      />
                      {hasOverride && (
                        <button
                          type="button"
                          onClick={() => updateCustomUrl(item.fullPath, '')}
                          title="بازگشت به تصویر اختصاصی خودکار"
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Connection Inputs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="cat-site-url" className="block text-xs font-medium text-slate-700 mb-1">
                آدرس سایت وردپرس (با https)
              </label>
              <input
                id="cat-site-url"
                type="url"
                dir="ltr"
                placeholder="https://my-supermarket.ir"
                value={config.siteUrl}
                onChange={(e) => onConfigChange({ ...config, siteUrl: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cat-woo-ck" className="block text-xs font-medium text-slate-700 mb-1">
                Consumer Key
              </label>
              <input
                id="cat-woo-ck"
                type="text"
                dir="ltr"
                placeholder="ck_..."
                value={config.consumerKey}
                onChange={(e) => onConfigChange({ ...config, consumerKey: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cat-woo-cs" className="block text-xs font-medium text-slate-700 mb-1">
                Consumer Secret
              </label>
              <input
                id="cat-woo-cs"
                type="password"
                dir="ltr"
                placeholder="cs_..."
                value={config.consumerSecret}
                onChange={(e) => onConfigChange({ ...config, consumerSecret: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs leading-6 text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {needsMediaGuide && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 text-xs leading-6 text-amber-950 space-y-1">
              <div className="font-semibold">راهنمای اتصال تضمینی از کتابخانه رسانه وردپرس:</div>
              <div>۱. روی دکمه «دانلود پکیج تصاویر بازسازی‌شده (ZIP)» کلیک کنید و فایل‌های داخل آن را استخراج کنید.</div>
              <div>۲. در پیشخوان وردپرس وارد بخش «رسانه ← افزودن» شوید و فایل‌ها را داخل صفحه رها کنید.</div>
              <div>۳. دوباره دکمه «ثبت تصاویر در دسته‌بندی‌های وردپرس» را بزنید تا هر فایل خودکار به دسته هم‌نامش متصل شود.</div>
            </div>
          )}

          {resultMsg && (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />
              <span>{resultMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={handleDownloadPack}
              disabled={isDownloadingZip || isSyncing}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer tabular-nums"
            >
              {isDownloadingZip ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              <span>
                {zipProgress
                  ? `در حال فشرده‌سازی ${new Intl.NumberFormat('fa-IR').format(targetSize)}px (${new Intl.NumberFormat('fa-IR').format(zipProgress.done)} از ${new Intl.NumberFormat('fa-IR').format(zipProgress.total)})...`
                  : `دانلود پکیج کم‌حجم (ZIP · ${new Intl.NumberFormat('fa-IR').format(targetSize)}px)`}
              </span>
            </button>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                disabled={isSyncing || isDownloadingZip}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                بستن
              </button>

              <button
                type="submit"
                disabled={isSyncing || isDownloadingZip}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:bg-slate-300 whitespace-nowrap cursor-pointer"
              >
                {isSyncing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span>{syncProgress || 'ثبت تصاویر در دسته‌بندی‌های وردپرس'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
