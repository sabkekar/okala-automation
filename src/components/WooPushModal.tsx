import { useRef, useState } from 'react';
import {
  Send,
  X,
  AlertCircle,
  CheckCircle2,
  Loader2,
  StopCircle,
  Trash2,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
} from 'lucide-react';
import type { SupermarketProduct, WooConnectionConfig } from '../types/product';

interface WooPushModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: SupermarketProduct[];
  config: WooConnectionConfig;
  onConfigChange: (next: WooConnectionConfig) => void;
}

type PushMode = 'create' | 'sync_categories' | 'update_prices' | 'fix_stock' | 'delete_all';

function formatBytesFa(bytes: number): string {
  if (bytes <= 0) return '۰ کیلوبایت';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toLocaleString('fa-IR', { maximumFractionDigits: 1 })} مگابایت`;
  }
  return `${Math.round(bytes / 1024).toLocaleString('fa-IR')} کیلوبایت`;
}

export function WooPushModal({
  isOpen,
  onClose,
  products,
  config,
  onConfigChange,
}: WooPushModalProps) {
  const [pushMode, setPushMode] = useState<PushMode>('create');
  const [batchSize, setBatchSize] = useState<number>(5);
  const [startFromRow, setStartFromRow] = useState<number>(1);
  const [skipImages, setSkipImages] = useState<boolean>(false);

  // WebP optimization settings
  const [convertImagesToWebp, setConvertImagesToWebp] = useState<boolean>(true);
  const [webpMaxSize, setWebpMaxSize] = useState<number>(600);
  const [webpQuality, setWebpQuality] = useState<number>(75);
  const [showWpMediaAuth, setShowWpMediaAuth] = useState<boolean>(false);

  // Delete-all state
  const [confirmDeleteAll, setConfirmDeleteAll] = useState<boolean>(false);
  const [deleteProgress, setDeleteProgress] = useState({
    deleted: 0,
    remaining: 0,
    phase: 'any' as 'any' | 'trash',
  });
  const [deleteDone, setDeleteDone] = useState(false);

  // Fix-stock (disable Stock management & set all existing products to instock) state
  const [stockProgress, setStockProgress] = useState({
    updated: 0,
    failed: 0,
    totalProducts: 0,
    page: 0,
    totalPages: 0,
  });
  const [stockDone, setStockDone] = useState(false);

  const [isSending, setIsSending] = useState(false);
  const [progress, setProgress] = useState({
    sent: 0,
    total: 0,
    created: 0,
    failed: 0,
    duplicateSku: 0,
    otherErrors: 0,
    webpUploaded: 0,
    webpUrlOptimized: 0,
    bytesSaved: 0,
  });
  const [sampleErrors, setSampleErrors] = useState<
    Array<{ sku: string; name: string; code: string; message: string }>
  >([]);
  const [mediaWarnings, setMediaWarnings] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [suggestedResumeRow, setSuggestedResumeRow] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  const cancelRef = useRef(false);

  if (!isOpen) return null;

  const hasWpMediaAuth = Boolean(config.wpUsername?.trim() && config.wpAppPassword?.trim());

  const resetMessages = () => {
    setErrorMsg(null);
    setSuggestedResumeRow(null);
    setSampleErrors([]);
    setMediaWarnings([]);
    setDone(false);
    setDeleteDone(false);
    setStockDone(false);
  };

  const pushChunkWithFallback = async (
    chunk: SupermarketProduct[],
    cleanConfig: WooConnectionConfig
  ): Promise<{
    created: number;
    failed: number;
    duplicateSku: number;
    otherErrors: number;
    webpUploaded: number;
    webpUrlOptimized: number;
    bytesSaved: number;
    mediaWarnings: string[];
    errorDetails: Array<{ sku: string; name: string; code: string; message: string }>;
  }> => {
    if (pushMode === 'sync_categories') {
      const res = await fetch('/api/woocommerce/sync-categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteUrl: cleanConfig.siteUrl,
          consumerKey: cleanConfig.consumerKey,
          consumerSecret: cleanConfig.consumerSecret,
          items: chunk.map((p) => ({ sku: p.sku, category: p.category })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if ((res.status === 504 || res.status === 524) && chunk.length > 1) {
        const mid = Math.ceil(chunk.length / 2);
        const firstHalf = await pushChunkWithFallback(chunk.slice(0, mid), cleanConfig);
        const secondHalf = await pushChunkWithFallback(chunk.slice(mid), cleanConfig);
        return {
          created: firstHalf.created + secondHalf.created,
          failed: firstHalf.failed + secondHalf.failed,
          duplicateSku: 0,
          otherErrors: firstHalf.otherErrors + secondHalf.otherErrors,
          webpUploaded: 0,
          webpUrlOptimized: 0,
          bytesSaved: 0,
          mediaWarnings: [],
          errorDetails: [],
        };
      }
      if (!res.ok) {
        throw new Error(data.error || 'خطا در اصلاح دسته‌بندی محصولات');
      }
      const failed = Number(data.notFoundCount || 0) + Number(data.failedCount || 0);
      return {
        created: Number(data.updatedCount || 0),
        failed,
        duplicateSku: 0,
        otherErrors: failed,
        webpUploaded: 0,
        webpUrlOptimized: 0,
        bytesSaved: 0,
        mediaWarnings: [],
        errorDetails: [],
      };
    }

    if (pushMode === 'update_prices') {
      const res = await fetch('/api/woocommerce/update-prices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteUrl: cleanConfig.siteUrl,
          consumerKey: cleanConfig.consumerKey,
          consumerSecret: cleanConfig.consumerSecret,
          items: chunk.map((p) => ({ sku: p.sku, regularPrice: p.regularPrice })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'خطا در بروزرسانی قیمت محصولات');
      }
      const failed = Number(data.notFoundCount || 0) + Number(data.failedCount || 0);
      return {
        created: Number(data.updatedCount || 0),
        failed,
        duplicateSku: 0,
        otherErrors: failed,
        webpUploaded: 0,
        webpUrlOptimized: 0,
        bytesSaved: 0,
        mediaWarnings: [],
        errorDetails: [],
      };
    }

    const payloadProducts = skipImages
      ? chunk.map((p) => ({ ...p, imageUrl: '' }))
      : chunk;

    const res = await fetch('/api/woocommerce/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        siteUrl: cleanConfig.siteUrl,
        consumerKey: cleanConfig.consumerKey,
        consumerSecret: cleanConfig.consumerSecret,
        wpUsername: !skipImages && convertImagesToWebp ? cleanConfig.wpUsername : '',
        wpAppPassword: !skipImages && convertImagesToWebp ? cleanConfig.wpAppPassword : '',
        convertImagesToWebp: !skipImages && convertImagesToWebp,
        webpMaxSize,
        webpQuality,
        products: payloadProducts,
      }),
    });

    const data = await res.json().catch(() => ({}));

    // Auto-split and retry once on gateway timeout (504/524) if chunk has > 1 item
    if ((res.status === 504 || res.status === 524) && chunk.length > 1) {
      const mid = Math.ceil(chunk.length / 2);
      const firstHalf = await pushChunkWithFallback(chunk.slice(0, mid), cleanConfig);
      const secondHalf = await pushChunkWithFallback(chunk.slice(mid), cleanConfig);
      return {
        created: firstHalf.created + secondHalf.created,
        failed: firstHalf.failed + secondHalf.failed,
        duplicateSku: firstHalf.duplicateSku + secondHalf.duplicateSku,
        otherErrors: firstHalf.otherErrors + secondHalf.otherErrors,
        webpUploaded: firstHalf.webpUploaded + secondHalf.webpUploaded,
        webpUrlOptimized: firstHalf.webpUrlOptimized + secondHalf.webpUrlOptimized,
        bytesSaved: firstHalf.bytesSaved + secondHalf.bytesSaved,
        mediaWarnings: [...firstHalf.mediaWarnings, ...secondHalf.mediaWarnings].slice(0, 3),
        errorDetails: [...firstHalf.errorDetails, ...secondHalf.errorDetails].slice(0, 4),
      };
    }

    if (!res.ok) {
      throw new Error(data.error || 'خطا در ارسال محصولات به ووکامرس');
    }

    return {
      created: Number(data.createdCount || 0),
      failed: Number(data.failedCount || 0),
      duplicateSku: Number(data.duplicateSkuCount || 0),
      otherErrors: Number(data.otherErrorCount || 0),
      webpUploaded: Number(data.webpUploadedCount || 0),
      webpUrlOptimized: Number(data.webpOptimizedUrlCount || 0),
      bytesSaved: Number(data.bytesSaved || 0),
      mediaWarnings: Array.isArray(data.mediaWarnings) ? data.mediaWarnings : [],
      errorDetails: Array.isArray(data.errorDetails) ? data.errorDetails : [],
    };
  };

  const handleDeleteAll = async (cleanConfig: WooConnectionConfig) => {
    if (!confirmDeleteAll) {
      setErrorMsg('برای شروع حذف کامل، ابتدا تیک تأیید حذف همه محصولات را بزنید.');
      return;
    }

    cancelRef.current = false;
    setIsSending(true);
    let totalDeleted = 0;
    setDeleteProgress({ deleted: 0, remaining: 0, phase: 'any' });

    try {
      const phases: Array<'any' | 'trash'> = ['any', 'trash'];
      for (const phase of phases) {
        let zeroStreak = 0;
        let safetyCounter = 0;
        while (safetyCounter < 200) {
          safetyCounter++;
          if (cancelRef.current) {
            setErrorMsg(
              `حذف محصولات متوقف شد. تا این لحظه ${new Intl.NumberFormat('fa-IR').format(totalDeleted)} محصول به‌طور کامل حذف شد.`
            );
            setIsSending(false);
            return;
          }

          setDeleteProgress((prev) => ({ ...prev, phase }));
          const res = await fetch('/api/woocommerce/delete-all-products', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              siteUrl: cleanConfig.siteUrl,
              consumerKey: cleanConfig.consumerKey,
              consumerSecret: cleanConfig.consumerSecret,
              status: phase,
              batchSize: 30,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data.error || 'خطا در حذف محصولات از ووکامرس');
          }

          const deletedNow = Number(data.deletedCount || 0);
          const remaining = Number(data.remainingEstimate || 0);
          totalDeleted += deletedNow;

          setDeleteProgress({
            deleted: totalDeleted,
            remaining,
            phase,
          });

          if (data.done) {
            break;
          }

          if (deletedNow === 0) {
            zeroStreak++;
            if (zeroStreak >= 2) {
              break;
            }
          } else {
            zeroStreak = 0;
          }
        }
      }

      setDeleteDone(true);
      setConfirmDeleteAll(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطای نامشخص هنگام حذف محصولات');
    } finally {
      setIsSending(false);
    }
  };

  const handleSetAllInStock = async (cleanConfig: WooConnectionConfig) => {
    cancelRef.current = false;
    setIsSending(true);
    let totalUpdated = 0;
    let totalFailed = 0;
    let page = 1;
    setStockProgress({ updated: 0, failed: 0, totalProducts: 0, page: 1, totalPages: 0 });

    try {
      while (page <= 300) {
        if (cancelRef.current) {
          setErrorMsg(
            `موجود کردن محصولات متوقف شد. تا این لحظه ${new Intl.NumberFormat('fa-IR').format(totalUpdated)} محصول بروزرسانی شد.`
          );
          setIsSending(false);
          return;
        }

        const res = await fetch('/api/woocommerce/set-all-instock', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            siteUrl: cleanConfig.siteUrl,
            consumerKey: cleanConfig.consumerKey,
            consumerSecret: cleanConfig.consumerSecret,
            page,
            batchSize: 40,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'خطا در بروزرسانی موجودی محصولات');
        }

        totalUpdated += Number(data.updatedCount || 0);
        totalFailed += Number(data.failedCount || 0);
        const totalProducts = Number(data.totalProducts || 0);
        const totalPages = Number(data.totalPages || page);

        setStockProgress({
          updated: totalUpdated,
          failed: totalFailed,
          totalProducts,
          page,
          totalPages,
        });

        if (data.done) {
          break;
        }
        page++;
      }

      setStockDone(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطای نامشخص هنگام بروزرسانی موجودی');
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    const cleanConfig: WooConnectionConfig = {
      siteUrl: config.siteUrl.trim().replace(/\/+$/, ''),
      consumerKey: config.consumerKey.trim(),
      consumerSecret: config.consumerSecret.trim(),
      wpUsername: config.wpUsername?.trim() || '',
      wpAppPassword: config.wpAppPassword?.trim() || '',
    };

    if (!cleanConfig.siteUrl || !cleanConfig.consumerKey || !cleanConfig.consumerSecret) {
      setErrorMsg('لطفاً آدرس سایت، Consumer Key و Consumer Secret را کامل وارد کنید.');
      return;
    }

    if (pushMode === 'delete_all') {
      await handleDeleteAll(cleanConfig);
      return;
    }

    if (pushMode === 'fix_stock') {
      await handleSetAllInStock(cleanConfig);
      return;
    }

    if (products.length === 0) {
      setErrorMsg('هیچ محصولی در میز کار برای ارسال وجود ندارد.');
      return;
    }

    const clampedStart = Math.min(Math.max(1, startFromRow), products.length);
    const itemsToSend = products.slice(clampedStart - 1);

    cancelRef.current = false;
    setIsSending(true);
    let totalCreated = 0;
    let totalFailed = 0;
    let totalDupSku = 0;
    let totalOtherErr = 0;
    let totalWebpUploaded = 0;
    let totalWebpUrlOpt = 0;
    let totalBytesSaved = 0;
    const collectedSamples: Array<{ sku: string; name: string; code: string; message: string }> = [];
    const collectedWarnings: string[] = [];
    let currentIndex = 0;
    setProgress({
      sent: 0,
      total: itemsToSend.length,
      created: 0,
      failed: 0,
      duplicateSku: 0,
      otherErrors: 0,
      webpUploaded: 0,
      webpUrlOptimized: 0,
      bytesSaved: 0,
    });

    try {
      for (let i = 0; i < itemsToSend.length; i += batchSize) {
        if (cancelRef.current) {
          const resumeRow = clampedStart + i;
          setSuggestedResumeRow(resumeRow);
          setErrorMsg(
            `ارسال در ردیف ${new Intl.NumberFormat('fa-IR').format(resumeRow)} متوقف شد.`
          );
          setIsSending(false);
          return;
        }

        currentIndex = i;
        const chunk = itemsToSend.slice(i, i + batchSize);
        const result = await pushChunkWithFallback(chunk, cleanConfig);

        totalCreated += result.created;
        totalFailed += result.failed;
        totalDupSku += result.duplicateSku;
        totalOtherErr += result.otherErrors;
        totalWebpUploaded += result.webpUploaded;
        totalWebpUrlOpt += result.webpUrlOptimized;
        totalBytesSaved += result.bytesSaved;

        if (result.errorDetails.length > 0 && collectedSamples.length < 4) {
          for (const d of result.errorDetails) {
            if (collectedSamples.length >= 4) break;
            if (!collectedSamples.some((s) => s.code === d.code && s.message === d.message)) {
              collectedSamples.push(d);
            }
          }
          setSampleErrors([...collectedSamples]);
        }

        if (result.mediaWarnings.length > 0 && collectedWarnings.length < 3) {
          for (const w of result.mediaWarnings) {
            if (collectedWarnings.length >= 3) break;
            if (!collectedWarnings.includes(w)) {
              collectedWarnings.push(w);
            }
          }
          setMediaWarnings([...collectedWarnings]);
        }

        setProgress({
          sent: Math.min(i + chunk.length, itemsToSend.length),
          total: itemsToSend.length,
          created: totalCreated,
          failed: totalFailed,
          duplicateSku: totalDupSku,
          otherErrors: totalOtherErr,
          webpUploaded: totalWebpUploaded,
          webpUrlOptimized: totalWebpUrlOpt,
          bytesSaved: totalBytesSaved,
        });
      }
      setDone(true);
      setStartFromRow(1);
    } catch (err) {
      const resumeRow = clampedStart + currentIndex;
      setSuggestedResumeRow(resumeRow);
      const baseMsg = err instanceof Error ? err.message : 'خطای نامشخص در ارتباط با سرور وردپرس';
      setErrorMsg(baseMsg);
    } finally {
      setIsSending(false);
    }
  };

  const handleStop = () => {
    cancelRef.current = true;
  };

  const pct = progress.total > 0 ? Math.round((progress.sent / progress.total) * 100) : 0;
  const deleteTotalEstimate = deleteProgress.deleted + deleteProgress.remaining;
  const deletePct =
    deleteTotalEstimate > 0
      ? Math.min(99, Math.round((deleteProgress.deleted / deleteTotalEstimate) * 100))
      : deleteDone
        ? 100
        : 0;
  const stockPct =
    stockProgress.totalPages > 0
      ? Math.min(100, Math.round((stockProgress.page / stockProgress.totalPages) * 100))
      : stockDone
        ? 100
        : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="woo-push-title"
    >
      <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 my-auto">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <h2 id="woo-push-title" className="text-lg font-semibold text-slate-900">
            مدیریت و ارسال مستقیم به WooCommerce
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isSending}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 cursor-pointer"
            aria-label="بستن پنجره"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 text-[11px] sm:grid-cols-5">
            <button
              type="button"
              disabled={isSending}
              onClick={() => {
                resetMessages();
                setPushMode('create');
                setBatchSize(hasWpMediaAuth ? 3 : 5);
              }}
              className={`rounded-md px-1.5 py-1.5 font-medium cursor-pointer ${
                pushMode === 'create'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ایجاد محصولات
            </button>
            <button
              type="button"
              disabled={isSending}
              onClick={() => {
                resetMessages();
                setPushMode('fix_stock');
              }}
              className={`rounded-md px-1.5 py-1.5 font-medium cursor-pointer ${
                pushMode === 'fix_stock'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-emerald-700 hover:bg-emerald-50'
              }`}
            >
              موجود کردن همه
            </button>
            <button
              type="button"
              disabled={isSending}
              onClick={() => {
                resetMessages();
                setPushMode('sync_categories');
                setBatchSize(25);
              }}
              className={`rounded-md px-1.5 py-1.5 font-medium cursor-pointer ${
                pushMode === 'sync_categories'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              اصلاح دسته‌بندی
            </button>
            <button
              type="button"
              disabled={isSending}
              onClick={() => {
                resetMessages();
                setPushMode('update_prices');
                setBatchSize(25);
              }}
              className={`rounded-md px-1.5 py-1.5 font-medium cursor-pointer ${
                pushMode === 'update_prices'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              بروزرسانی قیمت
            </button>
            <button
              type="button"
              disabled={isSending}
              onClick={() => {
                resetMessages();
                setPushMode('delete_all');
              }}
              className={`col-span-2 rounded-md px-1.5 py-1.5 font-medium cursor-pointer sm:col-span-1 ${
                pushMode === 'delete_all'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'text-red-600 hover:bg-red-50'
              }`}
            >
              حذف همه
            </button>
          </div>

          <p className="text-xs leading-relaxed text-slate-600">
            کلید API را از{' '}
            <span className="font-medium text-slate-800">
              ووکامرس ← پیکربندی ← پیشرفته ← REST API
            </span>{' '}
            بگیرید (دسترسی خواندن و نوشتن).{' '}
            {pushMode === 'sync_categories'
              ? 'در این حالت دسته‌بندی کالاهای قبلی بر اساس کد SKU اصلاح می‌شود.'
              : pushMode === 'update_prices'
                ? 'در این حالت فقط قیمت عادی کالاهای دارای قیمت بر اساس SKU آپدیت می‌شود.'
                : pushMode === 'fix_stock'
                  ? 'برای همه محصولات فعلی سایت، گزینه Stock management غیرفعال و وضعیت موجودی انبار روی «موجود در انبار» تنظیم می‌شود.'
                  : pushMode === 'delete_all'
                    ? 'این بخش برای پاکسازی کامل فروشگاه قبل از ایمپورت تمیز و جلوگیری از SKU تکراری است.'
                    : 'همه محصولات با Stock management غیرفعال و وضعیت «موجود در انبار» ثبت می‌شوند و تصاویر به‌طور پیش‌فرض به WebP کم‌حجم بهینه می‌شوند.'}
          </p>

          <div>
            <label htmlFor="woo-site-url" className="block text-sm font-medium text-slate-700 mb-1.5">
              آدرس سایت وردپرس (با https)
            </label>
            <input
              id="woo-site-url"
              type="url"
              dir="ltr"
              placeholder="https://my-supermarket.ir"
              value={config.siteUrl}
              onChange={(e) => onConfigChange({ ...config, siteUrl: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="woo-ck" className="block text-sm font-medium text-slate-700 mb-1.5">
                Consumer Key
              </label>
              <input
                id="woo-ck"
                type="text"
                dir="ltr"
                placeholder="ck_..."
                value={config.consumerKey}
                onChange={(e) => onConfigChange({ ...config, consumerKey: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>

            <div>
              <label htmlFor="woo-cs" className="block text-sm font-medium text-slate-700 mb-1.5">
                Consumer Secret
              </label>
              <input
                id="woo-cs"
                type="password"
                dir="ltr"
                placeholder="cs_..."
                value={config.consumerSecret}
                onChange={(e) => onConfigChange({ ...config, consumerSecret: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>
          </div>

          {pushMode === 'fix_stock' ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 text-xs leading-6 text-emerald-950 space-y-1.5">
              <div className="font-semibold flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>تنظیم خودکار وضعیت موجودی برای تمام محصولات فعلی سایت</span>
              </div>
              <p className="text-emerald-900">
                بدون تغییر نام، قیمت، تصویر یا دسته‌بندی، روی تمام محصولات فعلی سایت وردپرس این دو
                تغییر اعمال می‌شود:
              </p>
              <ul className="list-disc pr-5 text-emerald-900 space-y-0.5">
                <li>
                  <strong>Stock management</strong> (پیگیری تعداد موجودی) غیرفعال می‌شود.
                </li>
                <li>
                  <strong>وضعیت موجودی انبار</strong> روی <strong>«موجود در انبار»</strong> قرار
                  می‌گیرد.
                </li>
              </ul>
            </div>
          ) : pushMode === 'delete_all' ? (
            <div className="rounded-lg border border-red-200 bg-red-50/80 p-4 space-y-3">
              <div className="flex items-start gap-2.5 text-xs leading-6 text-red-900">
                <Trash2 className="h-4 w-4 shrink-0 text-red-600 mt-1" />
                <div>
                  <div className="font-semibold">هشدار: حذف کامل و دائمی تمام محصولات سایت</div>
                  <p className="mt-1 text-red-800">
                    تمامی محصولات منتشرشده، پیش‌نویس، خصوصی و زباله‌دان سایت وردپرس به‌صورت کامل
                    (Force Delete) حذف می‌شوند تا کدهای SKU بلافاصله آزاد شوند و ایمپورت جدید بدون
                    تداخل انجام شود.
                  </p>
                </div>
              </div>
              <label className="inline-flex items-start gap-2 text-xs font-medium text-red-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmDeleteAll}
                  disabled={isSending}
                  onChange={(e) => setConfirmDeleteAll(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-red-300 text-red-600"
                />
                <span>تأیید می‌کنم همه محصولات فعلی سایت وردپرس به‌طور کامل حذف شوند.</span>
              </label>
            </div>
          ) : (
            <>
              {/* Batch Size & Resume Controls */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div>
                  <label htmlFor="woo-batch-size" className="block text-xs font-medium text-slate-700 mb-1">
                    تعداد محصول در هر بسته
                  </label>
                  <select
                    id="woo-batch-size"
                    value={batchSize}
                    disabled={isSending}
                    onChange={(e) => setBatchSize(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value={3}>۳ محصول (پیشنهادی برای آپلود مستقیم WebP)</option>
                    <option value={5}>۵ محصول (پیشنهادی با تصویر)</option>
                    <option value={10}>۱۰ محصول (سرور سریع)</option>
                    <option value={25}>۲۵ محصول (فقط بدون تصویر)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="woo-start-row" className="block text-xs font-medium text-slate-700 mb-1">
                    شروع ارسال از ردیف (ادامه از قطع‌شده)
                  </label>
                  <input
                    id="woo-start-row"
                    type="number"
                    dir="ltr"
                    min={1}
                    max={Math.max(1, products.length)}
                    disabled={isSending}
                    value={startFromRow}
                    onChange={(e) => setStartFromRow(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                {pushMode === 'create' && (
                  <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipImages}
                      disabled={isSending}
                      onChange={(e) => setSkipImages(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                    />
                    <span>ارسال بدون دانلود تصویر (جلوگیری کامل از Timeout در هاست‌های کند)</span>
                  </label>
                )}
              </div>

              {/* WebP Optimization Panel */}
              {pushMode === 'create' && !skipImages && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-emerald-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={convertImagesToWebp}
                        disabled={isSending}
                        onChange={(e) => setConvertImagesToWebp(e.target.checked)}
                        className="h-4 w-4 rounded border-emerald-300 text-emerald-600"
                      />
                      <span className="inline-flex items-center gap-1.5">
                        <ImageIcon className="h-3.5 w-3.5 text-emerald-700" />
                        تبدیل خودکار تصاویر به WebP کم‌حجم قبل از ارسال (کاهش تا ۹۰٪ حجم)
                      </span>
                    </label>
                  </div>

                  {convertImagesToWebp && (
                    <>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <label htmlFor="webp-size" className="block text-[11px] font-medium text-slate-700 mb-1">
                            حداکثر ابعاد تصویر
                          </label>
                          <select
                            id="webp-size"
                            value={webpMaxSize}
                            disabled={isSending}
                            onChange={(e) => setWebpMaxSize(Number(e.target.value))}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                          >
                            <option value={500}>۵۰۰×۵۰۰ پیکسل (فوق‌العاده سبک ~۱۸ KB)</option>
                            <option value={600}>۶۰۰×۶۰۰ پیکسل (پیشنهادی ~۲۵ KB)</option>
                            <option value={800}>۸۰۰×۸۰۰ پیکسل (کیفیت بالا)</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor="webp-quality" className="block text-[11px] font-medium text-slate-700 mb-1">
                            کیفیت فشرده‌سازی WebP
                          </label>
                          <select
                            id="webp-quality"
                            value={webpQuality}
                            disabled={isSending}
                            onChange={(e) => setWebpQuality(Number(e.target.value))}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                          >
                            <option value={65}>۶۵٪ (حداقل حجم)</option>
                            <option value={75}>۷۵٪ (متعادل و پیشنهادی)</option>
                            <option value={85}>۸۵٪ (کیفیت بسیار بالا)</option>
                          </select>
                        </div>
                      </div>

                      <div className="border-t border-emerald-200/80 pt-2">
                        <button
                          type="button"
                          onClick={() => setShowWpMediaAuth((prev) => !prev)}
                          className="flex w-full items-center justify-between text-xs font-medium text-emerald-900 hover:text-emerald-700 cursor-pointer"
                        >
                          <span>
                            تبدیل محلی و آپلود مستقیم فایل .webp به رسانه وردپرس (اختیاری)
                            {hasWpMediaAuth ? ' · فعال' : ''}
                          </span>
                          {showWpMediaAuth ? (
                            <ChevronUp className="h-4 w-4 shrink-0" />
                          ) : (
                            <ChevronDown className="h-4 w-4 shrink-0" />
                          )}
                        </button>

                        {showWpMediaAuth && (
                          <div className="mt-2.5 space-y-2.5">
                            <p className="text-[11px] leading-5 text-slate-600">
                              در حالت عادی، لینک تصاویر اکالا به‌صورت خودکار با فرمت کم‌حجم WebP ارسال
                              می‌شود. اگر می‌خواهید <strong>فایل واقعی .webp</strong> روی هاست شما
                              تبدیل و آپلود شود، نام کاربری مدیر و رمز برنامه را از{' '}
                              <span className="font-medium text-slate-800">
                                کاربران ← شناسنامه ← رمزهای برنامه
                              </span>{' '}
                              وارد کنید (این رمز فقط موقتاً در حافظه مرورگر می‌ماند و ذخیره نمی‌شود).
                            </p>
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <div>
                                <label htmlFor="wp-media-user" className="block text-[11px] font-medium text-slate-700 mb-1">
                                  نام کاربری مدیر وردپرس
                                </label>
                                <input
                                  id="wp-media-user"
                                  type="text"
                                  dir="ltr"
                                  disabled={isSending}
                                  placeholder="admin"
                                  value={config.wpUsername || ''}
                                  onChange={(e) =>
                                    onConfigChange({ ...config, wpUsername: e.target.value })
                                  }
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-emerald-600 focus:outline-none"
                                />
                              </div>
                              <div>
                                <label htmlFor="wp-media-pass" className="block text-[11px] font-medium text-slate-700 mb-1">
                                  Application Password وردپرس
                                </label>
                                <input
                                  id="wp-media-pass"
                                  type="password"
                                  dir="ltr"
                                  disabled={isSending}
                                  placeholder="xxxx xxxx xxxx xxxx"
                                  value={config.wpAppPassword || ''}
                                  onChange={(e) =>
                                    onConfigChange({ ...config, wpAppPassword: e.target.value })
                                  }
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-emerald-600 focus:outline-none"
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {errorMsg && (
            <div className="flex flex-col gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs leading-6 text-red-800">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
              {pushMode !== 'delete_all' && suggestedResumeRow && suggestedResumeRow > 1 && (
                <div className="flex items-center gap-2 pr-6">
                  <button
                    type="button"
                    onClick={() => setStartFromRow(suggestedResumeRow)}
                    className="rounded border border-red-300 bg-white px-2.5 py-1 text-[11px] font-medium text-red-800 hover:bg-red-100 cursor-pointer"
                  >
                    ادامه از ردیف {new Intl.NumberFormat('fa-IR').format(suggestedResumeRow)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStartFromRow(1)}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    شروع از ردیف ۱
                  </button>
                </div>
              )}
            </div>
          )}

          {isSending && pushMode === 'fix_stock' && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 space-y-2 text-xs text-emerald-950 tabular-nums">
              <div className="flex items-center justify-between">
                <span>
                  در حال موجود کردن محصولات سایت... صفحه{' '}
                  {new Intl.NumberFormat('fa-IR').format(stockProgress.page)}
                  {stockProgress.totalPages > 0
                    ? ` از ${new Intl.NumberFormat('fa-IR').format(stockProgress.totalPages)}`
                    : ''}
                </span>
                {stockProgress.totalPages > 0 && (
                  <span className="font-semibold text-emerald-700">{stockPct}%</span>
                )}
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-emerald-100">
                <div
                  className="h-full bg-emerald-600 transition-all duration-300"
                  style={{ width: `${stockProgress.totalPages > 0 ? stockPct : 35}%` }}
                />
              </div>
              <div className="text-[11px] text-emerald-800">
                موجودشده تا این لحظه: {new Intl.NumberFormat('fa-IR').format(stockProgress.updated)}
                {stockProgress.failed > 0
                  ? ` · خطا: ${new Intl.NumberFormat('fa-IR').format(stockProgress.failed)}`
                  : ''}
              </div>
            </div>
          )}

          {isSending && pushMode === 'delete_all' && (
            <div className="rounded-lg border border-red-200 bg-red-50/60 p-3 space-y-2 text-xs text-red-900 tabular-nums">
              <div className="flex items-center justify-between">
                <span>
                  در حال حذف{' '}
                  {deleteProgress.phase === 'trash' ? 'محصولات زباله‌دان' : 'محصولات فعال و پیش‌نویس'}
                  ... ({new Intl.NumberFormat('fa-IR').format(deleteProgress.deleted)} حذف‌شده)
                </span>
                {deleteTotalEstimate > 0 && (
                  <span className="font-semibold text-red-700">{deletePct}%</span>
                )}
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-red-100">
                <div
                  className="h-full bg-red-600 transition-all duration-300"
                  style={{ width: `${deleteTotalEstimate > 0 ? deletePct : 35}%` }}
                />
              </div>
              {deleteProgress.remaining > 0 && (
                <div className="text-[11px] text-red-700">
                  باقیمانده تقریبی: {new Intl.NumberFormat('fa-IR').format(deleteProgress.remaining)} محصول
                </div>
              )}
            </div>
          )}

          {isSending && pushMode !== 'delete_all' && pushMode !== 'fix_stock' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs text-slate-700 tabular-nums">
              <div className="flex items-center justify-between">
                <span>
                  در حال ارسال... {new Intl.NumberFormat('fa-IR').format(progress.sent)} از{' '}
                  {new Intl.NumberFormat('fa-IR').format(progress.total)} محصول
                </span>
                <span className="font-semibold text-emerald-700">{pct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full bg-emerald-600 transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="text-[11px] text-slate-500">
                ثبت موفق: {new Intl.NumberFormat('fa-IR').format(progress.created)}
                {pushMode === 'create' ? (
                  <>
                    {' '}· SKU تکراری: {new Intl.NumberFormat('fa-IR').format(progress.duplicateSku)}
                    {progress.otherErrors > 0
                      ? ` · سایر خطاها: ${new Intl.NumberFormat('fa-IR').format(progress.otherErrors)}`
                      : ''}
                    {progress.webpUploaded > 0
                      ? ` · آپلود WebP: ${new Intl.NumberFormat('fa-IR').format(progress.webpUploaded)} (${formatBytesFa(progress.bytesSaved)} صرفه‌جویی)`
                      : progress.webpUrlOptimized > 0
                        ? ` · لینک WebP بهینه: ${new Intl.NumberFormat('fa-IR').format(progress.webpUrlOptimized)}`
                        : ''}
                  </>
                ) : (
                  <> · یافت‌نشده/خطا: {new Intl.NumberFormat('fa-IR').format(progress.failed)}</>
                )}
              </div>
            </div>
          )}

          {stockDone && pushMode === 'fix_stock' && (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 tabular-nums">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />
              <span>
                بروزرسانی موجودی انجام شد:{' '}
                {new Intl.NumberFormat('fa-IR').format(stockProgress.updated)} محصول با{' '}
                <strong>Stock management غیرفعال</strong> و وضعیت{' '}
                <strong>«موجود در انبار»</strong> ثبت شد
                {stockProgress.failed > 0
                  ? ` (${new Intl.NumberFormat('fa-IR').format(stockProgress.failed)} مورد خطا داشت).`
                  : '.'}
              </span>
            </div>
          )}

          {deleteDone && pushMode === 'delete_all' && (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 tabular-nums">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />
              <span>
                پاکسازی کامل انجام شد:{' '}
                {new Intl.NumberFormat('fa-IR').format(deleteProgress.deleted)} محصول (همراه با
                زباله‌دان) به‌طور دائمی از سایت وردپرس حذف شد. اکنون می‌توانید محصولات جدید را با
                تصاویر WebP و وضعیت «موجود در انبار» ارسال کنید.
              </span>
            </div>
          )}

          {done && pushMode !== 'delete_all' && pushMode !== 'fix_stock' && (
            <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 tabular-nums">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />
                <span>
                  {pushMode === 'sync_categories'
                    ? `دسته‌بندی ${new Intl.NumberFormat('fa-IR').format(progress.created)} محصول با موفقیت به دسته اصلی خودش در وردپرس متصل شد`
                    : pushMode === 'update_prices'
                      ? `قیمت عادی ${new Intl.NumberFormat('fa-IR').format(progress.created)} محصول با موفقیت بروزرسانی شد`
                      : `ارسال انجام شد: ${new Intl.NumberFormat('fa-IR').format(progress.created)} محصول جدید ثبت شد`}
                  {progress.failed > 0 && pushMode === 'create'
                    ? ` (${new Intl.NumberFormat('fa-IR').format(progress.duplicateSku)} مورد با SKU تکراری در سایت یا زباله‌دان وردپرس${
                        progress.otherErrors > 0
                          ? ` و ${new Intl.NumberFormat('fa-IR').format(progress.otherErrors)} مورد با خطای دیگر`
                          : ''
                      }).`
                    : progress.failed > 0
                      ? ` (${new Intl.NumberFormat('fa-IR').format(progress.failed)} مورد در سایت یافت نشد).`
                      : '.'}
                </span>
              </div>

              {pushMode === 'create' && (progress.webpUploaded > 0 || progress.webpUrlOptimized > 0) && (
                <div className="border-t border-emerald-200/80 pt-2 pr-7 text-xs text-emerald-800">
                  {progress.webpUploaded > 0 && (
                    <div>
                      {new Intl.NumberFormat('fa-IR').format(progress.webpUploaded)} تصویر به‌صورت فایل واقعی WebP روی رسانه وردپرس آپلود شد
                      {progress.bytesSaved > 0 ? ` (${formatBytesFa(progress.bytesSaved)} کاهش حجم).` : '.'}
                    </div>
                  )}
                  {progress.webpUrlOptimized > 0 && (
                    <div>
                      {new Intl.NumberFormat('fa-IR').format(progress.webpUrlOptimized)} تصویر با لینک بهینه WebP کم‌حجم به ووکامرس ارسال شد.
                    </div>
                  )}
                </div>
              )}

              {mediaWarnings.length > 0 && (
                <div className="border-t border-amber-200 pt-2 pr-7 text-xs text-amber-800 space-y-1">
                  <div className="font-medium">یادداشت آپلود مستقیم رسانه:</div>
                  {mediaWarnings.map((w, idx) => (
                    <div key={`warn-${idx}`}>{w}</div>
                  ))}
                </div>
              )}

              {sampleErrors.length > 0 && (
                <div className="border-t border-emerald-200/80 pt-2 pr-7 text-xs text-slate-700 space-y-1">
                  <div className="font-medium text-slate-800">نمونه پیام دریافتی از وردپرس:</div>
                  {sampleErrors.map((err, idx) => (
                    <div key={`${err.code}-${idx}`} className="leading-5">
                      <span className="font-mono text-slate-600" dir="ltr">{err.sku || '—'}</span>
                      {err.message ? ` — ${err.message}` : ` (${err.code})`}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            {isSending ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <StopCircle className="h-4 w-4" />
                <span>توقف موقت</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                بستن
              </button>
            )}

            {pushMode === 'fix_stock' ? (
              <button
                type="submit"
                disabled={isSending}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300 cursor-pointer"
              >
                {isSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                <span>موجود کردن همه محصولات سایت</span>
              </button>
            ) : pushMode === 'delete_all' ? (
              <button
                type="submit"
                disabled={isSending || !confirmDeleteAll}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-slate-300 cursor-pointer"
              >
                {isSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                <span>حذف دائمی همه محصولات سایت</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={isSending || products.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300 cursor-pointer"
              >
                {isSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span>
                  {pushMode === 'sync_categories'
                    ? 'اصلاح دسته‌بندی'
                    : pushMode === 'update_prices'
                      ? 'بروزرسانی قیمت عادی'
                      : 'ارسال'}{' '}
                  {new Intl.NumberFormat('fa-IR').format(Math.max(0, products.length - startFromRow + 1))} محصول
                  {startFromRow > 1 ? ` (از ردیف ${new Intl.NumberFormat('fa-IR').format(startFromRow)})` : ''}
                </span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
