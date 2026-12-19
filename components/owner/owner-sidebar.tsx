'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Home,
  Building2,
  CreditCard,
  Layers,
  FlaskConical,
  Settings,
  Wallet,
  Globe,
  LogOut,
  X,
  FileSpreadsheet,
  Receipt,
  ArrowUpRight,
  TrendingUp,
  Download,
  Calendar,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { BrandLogo } from '@/components/brand/brand-logo';
import { BrandIcon } from '@/components/brand/brand-icon';
import { useMotionTheme } from '@/lib/motion/context';

export const FINANCE_SUB_TABS = [
  { id: 'overview', title: 'نظرة عامة', href: '/owner/finance?tab=overview', icon: Wallet },
  { id: 'sheet', title: 'شيت حسابات السناتر', href: '/owner/finance?tab=sheet', icon: FileSpreadsheet },
  { id: 'invoices', title: 'فواتير الاشتراكات', href: '/owner/finance?tab=invoices', icon: Receipt },
  { id: 'payments', title: 'التحصيلات والمدفوعات', href: '/owner/finance?tab=payments', icon: CreditCard },
  { id: 'expenses', title: 'المصروفات', href: '/owner/finance?tab=expenses', icon: ArrowUpRight },
  { id: 'reports', title: 'الأرباح والتقارير المالية', href: '/owner/finance?tab=reports', icon: TrendingUp },
  { id: 'calendar', title: 'تقويم المواعيد والتجديدات', href: '/owner/finance?tab=calendar', icon: Calendar },
  { id: 'export', title: 'النسخ والتصدير', href: '/owner/finance?tab=export', icon: Download },
];

export const OWNER_NAV_TABS = [
  {
    title: 'نظرة عامة',
    href: '/owner',
    exact: true,
    icon: Home,
    badgeKey: null as null | 'centers' | 'requests' | 'plans' | 'website' | 'ai',
  },
  {
    title: 'السناتر',
    href: '/owner/centers',
    icon: Building2,
    badgeKey: 'centers' as const,
  },
  {
    title: 'الاشتراكات',
    href: '/owner/subscriptions',
    icon: CreditCard,
    badgeKey: null as null,
  },
  {
    title: 'الباقات',
    href: '/owner/plans',
    icon: Layers,
    badgeKey: 'plans' as const,
  },
  {
    title: 'طلبات التجربة',
    href: '/owner/requests',
    icon: FlaskConical,
    badgeKey: 'requests' as const,
  },
  {
    title: 'إعدادات المنصة',
    href: '/owner/settings',
    icon: Settings,
    badgeKey: 'ai' as const,
  },
  {
    title: 'الحسابات والمواعيد',
    href: '/owner/finance',
    icon: Wallet,
    badgeKey: null,
  },
  {
    title: 'الموقع العام (CMS)',
    href: '/owner/website',
    icon: Globe,
    badgeKey: 'website' as const,
  },
];

export function OwnerSidebar({
  mobileOpen = false,
  collapsed = false,
  onToggleCollapse,
  onClose,
}: {
  mobileOpen?: boolean;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onClose?: () => void;
}) {
  const pathname = usePathname();
  const { options } = useMotionTheme();
  const isReduced = options.reducedMotion;
  const [counts, setCounts] = useState({ centers: 0, requests: 0, plans: 0 });

  useEffect(() => {
    // Kept lightweight and safe for hydration
    void counts;
  }, [counts]);

  const isTabActive = (href: string, exact = false) => {
    if (exact) return pathname === href;
    return pathname.startsWith(href);
  };

  // Primary 6 tabs match 02-Owner.png exactly; secondary tabs are tucked cleanly below a subtle divider
  const primaryTabs = OWNER_NAV_TABS.slice(0, 6);
  const secondaryTabs = OWNER_NAV_TABS.slice(6);

  return (
    <>
      {mobileOpen && (
        <div
          role="button"
          tabIndex={0}
          aria-label="إغلاق القائمة"
          onClick={onClose}
          onKeyDown={(e) => e.key === 'Escape' && onClose?.()}
          className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40 lg:hidden"
        />
      )}

      <aside
        className={`h-screen fixed right-0 top-0 z-50 flex flex-col bg-white dark:bg-[#0B132B] text-[#0C1B3A] dark:text-[#F8FAFC] border-l border-[#E6ECF5] dark:border-[#1C2541] shadow-[0_0_24px_rgba(12,27,58,0.04)] select-none transition-all duration-300 ease-in-out lg:translate-x-0 ${
          collapsed ? 'w-[270px] lg:w-20' : 'w-[270px]'
        } ${mobileOpen ? 'translate-x-0' : 'translate-x-full'}`}
        dir="rtl"
      >
        {/* Brand & Owner Role Pill (Matching 02-Owner.png) */}
        <div className="pt-6 pb-4 px-5 flex flex-col items-center gap-3 relative">
          <div className="w-full flex items-center justify-center relative">
            <Link
              href="/owner"
              onClick={onClose}
              className="inline-flex items-center justify-center transition-transform hover:scale-[1.01]"
            >
              {collapsed ? (
                <BrandIcon size={36} priority />
              ) : (
                <BrandLogo theme="auto" width={165} height={48} priority />
              )}
            </Link>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق القائمة الجانبية"
              className="lg:hidden absolute left-0 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {!collapsed && (
            <span className="inline-flex items-center justify-center px-6 py-1.5 rounded-full bg-[#EEF2F9] dark:bg-white/10 text-[#0C1B3A] dark:text-slate-200 text-xs font-bold">
              مالك المنصة
            </span>
          )}

          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
              className="hidden lg:inline-flex absolute -left-3 top-8 w-6 h-6 items-center justify-center rounded-full bg-white dark:bg-[#111A38] border border-[#E6ECF5] dark:border-[#1C2541] text-slate-400 hover:text-[#1657F6] shadow-sm transition-colors"
            >
              {collapsed ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>

        {/* Primary Navigation Tabs (6 items matching 02-Owner.png) */}
        <nav className="flex-1 overflow-y-auto px-4 pt-3 pb-2 space-y-1.5">
          {primaryTabs.map((tab) => {
            const active = isTabActive(tab.href, tab.exact);
            const Icon = tab.icon;

            return (
              <Link
                key={tab.href}
                href={tab.href}
                onClick={onClose}
                title={collapsed ? tab.title : undefined}
                className={`relative flex items-center ${
                  collapsed ? 'justify-center px-2' : 'gap-3.5 px-4'
                } py-3 rounded-xl text-[15px] font-bold transition-all duration-150 ${
                  active
                    ? 'text-white shadow-[0_8px_20px_-4px_rgba(22,87,246,0.45)]'
                    : 'text-[#0C1B3A] dark:text-slate-300 hover:bg-[#F4F7FE] dark:hover:bg-white/5 hover:text-[#1657F6]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={isReduced ? undefined : 'ownerActivePill'}
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-gradient-to-l from-[#1D56F0] to-[#1657F6] -z-0"
                  />
                )}
                <Icon
                  className={`w-5 h-5 shrink-0 relative z-10 ${
                    active ? 'text-white' : 'text-[#2B3B59] dark:text-slate-400'
                  }`}
                  strokeWidth={active ? 2.2 : 1.9}
                />
                {!collapsed && <span className="truncate relative z-10">{tab.title}</span>}
              </Link>
            );
          })}

          {/* Subtle divider keeping Finance & Website CMS accessible without cluttering top 6 */}
          <div className="pt-3 mt-3 border-t border-[#E6ECF5] dark:border-[#1C2541] space-y-1">
            {secondaryTabs.map((tab) => {
              const active = isTabActive(tab.href, tab.exact);
              const Icon = tab.icon;
              const isFinanceTab = tab.href === '/owner/finance';

              return (
                <div key={tab.href} className="space-y-1">
                  <Link
                    href={tab.href}
                    onClick={onClose}
                    title={collapsed ? tab.title : undefined}
                    className={`relative flex items-center ${
                      collapsed ? 'justify-center px-2' : 'gap-3 px-4'
                    } py-2.5 rounded-xl text-[13px] font-semibold transition-all ${
                      active
                        ? 'bg-[#E8EEFE] dark:bg-white/10 text-[#1657F6] dark:text-cyan-300 font-bold'
                        : 'text-[#53627C] dark:text-slate-400 hover:bg-[#F4F7FE] dark:hover:bg-white/5 hover:text-[#0C1B3A]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {!collapsed && <span className="truncate">{tab.title}</span>}
                  </Link>

                  {isFinanceTab && active && !collapsed && (
                    <div className="pr-5 pl-2 py-1 space-y-1 border-r border-[#E6ECF5] dark:border-[#1C2541] mr-3 my-1">
                      {FINANCE_SUB_TABS.map((sub) => {
                        const SubIcon = sub.icon;
                        return (
                          <Link
                            key={sub.id}
                            href={sub.href}
                            onClick={onClose}
                            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[#53627C] hover:text-[#1657F6] hover:bg-[#F4F7FE] transition-colors"
                          >
                            <SubIcon className="w-3 h-3 shrink-0" />
                            <span className="truncate">{sub.title}</span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </nav>

        {/* Bottom Actions */}
        <div className="p-3 border-t border-[#E6ECF5] dark:border-[#1C2541] space-y-1">
          <Link
            href="/"
            onClick={onClose}
            className={`flex items-center ${
              collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
            } py-2 rounded-xl text-xs font-semibold text-[#53627C] hover:text-[#0C1B3A] hover:bg-[#F4F7FE] transition-colors`}
          >
            <Globe className="w-4 h-4 shrink-0" />
            {!collapsed && <span>الموقع العام</span>}
          </Link>
          <Link
            href="/login"
            onClick={onClose}
            className={`flex items-center ${
              collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
            } py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>تسجيل الخروج</span>}
          </Link>
        </div>
      </aside>
    </>
  );
}
