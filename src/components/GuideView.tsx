import { ArrowLeft, Clock, Server, Workflow, Plug } from 'lucide-react';
import type { WorkspaceTab } from '../types/product';

interface GuideViewProps {
  onNavigateTab: (tab: WorkspaceTab) => void;
}

export function GuideView({ onNavigateTab }: GuideViewProps) {
  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-bold text-slate-900">
          راهنمای کار سریع و خودکارسازی بروزرسانی
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
          مسیر ساده برای دریافت کالاها از شعبه ۲۳۸۹ اکالا، مدیریت در میز کار، و روش‌های زمان‌بندی خودکار قیمت و موجودی.
        </p>
      </div>

      {/* Section 1: 3-Step Workflow */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          ۱. روند کار روزانه در ۳ گام ساده
        </h2>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <div className="text-xs font-semibold text-emerald-700">گام اول</div>
            <h3 className="text-sm font-bold text-slate-900">دریافت از اکالا</h3>
            <p className="text-xs leading-6 text-slate-600">
              در بخش «دریافت از اکالا»، شعبه ۲۳۸۹ به‌صورت پیش‌فرض فعال است. کافی است دسته‌ها را بررسی کرده و دکمه دریافت را بزنید.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <div className="text-xs font-semibold text-emerald-700">گام دوم</div>
            <h3 className="text-sm font-bold text-slate-900">بررسی در میز کار</h3>
            <p className="text-xs leading-6 text-slate-600">
              قیمت عادی (تومان) و وضعیت موجود/ناموجود کالاها را در میز کار بررسی کنید. ابزارهای کمکی داخل منوی «ابزارها» جمع شده‌اند.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <div className="text-xs font-semibold text-emerald-700">گام سوم</div>
            <h3 className="text-sm font-bold text-slate-900">ارسال یا بروزرسانی وردپرس</h3>
            <p className="text-xs leading-6 text-slate-600">
              با دکمه «ارسال به وردپرس» در نوار بالا محصولات را با تصاویر WebP بفرستید و هر زمان خواستید از دکمه «بروزرسانی قیمت و موجودی» استفاده کنید.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => onNavigateTab('import')}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 cursor-pointer"
          >
            <span>رفتن به دریافت از اکالا</span>
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('catalog')}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            مشاهده میز کار محصولات
          </button>
        </div>
      </section>

      {/* Section 2: Scheduled Automation Options */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex items-start gap-3 border-b border-slate-100 pb-4">
          <Clock className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              ۲. چطور بروزرسانی قیمت و موجودی را کاملاً اتوماتیک (زمان‌بندی‌شده) کنیم؟
            </h2>
            <p className="mt-1 text-xs leading-6 text-slate-600">
              این برنامه تحت مرورگر اجرا می‌شود و وقتی صفحه آن بسته است نمی‌تواند به‌تنهایی کار کند. برای اینکه قیمت و موجودی شعبه ۲۳۸۹ هر چند ساعت یک‌بار خودکار روی وردپرس آپدیت شود، یکی از ۳ روش زیر لازم است:
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          <div className="py-4 first:pt-0 flex items-start gap-3.5">
            <Plug className="h-5 w-5 text-slate-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-900">
                روش اول (پیشنهادی برای وردپرس): افزونه سبک WP-Cron داخل خود سایت
              </h3>
              <p className="text-xs leading-6 text-slate-600">
                یک افزونه اختصاصی کوچک روی وردپرس نصب می‌شود که هر X ساعت (مثلاً هر ۴ یا ۶ ساعت) مستقیم از سرور سایت به شعبه ۲۳۸۹ اکالا درخواست می‌زند و فقط قیمت عادی و وضعیت موجود/ناموجود کالاهای دارای کد ZBL را آپدیت می‌کند. نیاز به سرور جداگانه ندارد.
              </p>
            </div>
          </div>

          <div className="py-4 flex items-start gap-3.5">
            <Workflow className="h-5 w-5 text-slate-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-900">
                روش دوم (بدون هزینه سرور): زمان‌بند ابری (GitHub Actions)
              </h3>
              <p className="text-xs leading-6 text-slate-600">
                یک اسکریپت زمان‌بندی‌شده (مثلاً هر ۳ ساعت یک‌بار) در فضای ابری اجرا می‌شود. کلیدهای ووکامرس در بخش امن Secrets ذخیره می‌شوند و هیچ سروری نیاز نیست روشن نگه دارید. تنها نکته: ممکن است آی‌پی سرورهای خارجی توسط سایت مبدا محدود شود که باید تست شود.
              </p>
            </div>
          </div>

          <div className="py-4 last:pb-0 flex items-start gap-3.5">
            <Server className="h-5 w-5 text-slate-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-900">
                روش سوم (پایدارترین برای فروشگاه‌های بزرگ): سرور VPS + Cron Job
              </h3>
              <p className="text-xs leading-6 text-slate-600">
                قرار دادن یک اسکریپت Node.js روی سرور مجازی (ترجیحاً با آی‌پی ایران) همراه با زمان‌بند Cron. این روش دقیق‌ترین کنترل را روی سرعت، لاگ خطاها و مدیریت موجودی (غیرفعال نگه‌داشتن manage_stock) می‌دهد و برای کاتالوگ‌های بالای ۲٬۰۰۰ کالا بهترین گزینه است.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
