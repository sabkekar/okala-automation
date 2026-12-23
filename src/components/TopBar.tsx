import { Send } from 'lucide-react';
import type { WorkspaceTab } from '../types/product';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  productCount: number;
  onOpenWooPush: () => void;
}

const NAV_ITEMS: { id: WorkspaceTab; label: string }[] = [
  { id: 'import', label: 'دریافت از اکالا' },
  { id: 'catalog', label: 'میز کار محصولات' },
  { id: 'guide', label: 'راهنما و اتوماسیون' },
];

export function TopBar({ activeTab, onSelectTab, productCount, onOpenWooPush }: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-6 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('catalog');
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          سوپرمارکت‌ساز ووکامرس
        </a>

        {/* Zone 2: Three Clean Nav Links */}
        <nav className="hidden md:flex items-center gap-7" aria-label="بخش‌های اصلی">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded ${
                  isActive
                    ? 'text-emerald-700'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{item.label}</span>
                {item.id === 'catalog' && productCount > 0 && (
                  <span className="mr-1.5 text-xs text-slate-400 tabular-nums">
                    ({new Intl.NumberFormat('fa-IR').format(productCount)})
                  </span>
                )}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[15px] h-0.5 bg-emerald-600"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenWooPush}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>ارسال به وردپرس</span>
          </button>
        </div>
      </div>

      {/* Mobile Navigation Row */}
      <nav
        className="flex md:hidden items-center gap-5 overflow-x-auto border-t border-slate-100 px-4 py-2"
        aria-label="منوی موبایل"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                isActive ? 'text-emerald-700 underline underline-offset-8 decoration-2' : 'text-slate-600'
              }`}
            >
              {item.label}
              {item.id === 'catalog' && productCount > 0 && (
                <span className="mr-1 tabular-nums opacity-70">
                  ({new Intl.NumberFormat('fa-IR').format(productCount)})
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
