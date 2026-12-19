'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, Calendar, ChevronDown, Menu, User } from 'lucide-react';
import { OwnerSidebar } from './owner-sidebar';
import { ThemeToggle } from '@/components/ui/theme-toggle';

export function OwnerShell({ children }: { children: React.ReactNode }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [dateLabel, setDateLabel] = useState('');

  useEffect(() => {
    try {
      const formatted = new Intl.DateTimeFormat('ar-EG', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Africa/Cairo',
      }).format(new Date());
      setDateLabel(formatted);
    } catch {
      setDateLabel('');
    }
  }, []);

  return (
    <div className="min-h-screen bg-[#F4F7FE] dark:bg-background text-[#0C1B3A] dark:text-foreground flex" dir="rtl">
      <OwnerSidebar
        mobileOpen={mobileMenuOpen}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((c) => !c)}
        onClose={() => setMobileMenuOpen(false)}
      />

      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-300 ${
          collapsed ? 'lg:pr-20' : 'lg:pr-[270px]'
        }`}
      >
        {/* Minimalist Clean White Top Bar (Matching 02-Owner.png) */}
        <header className="sticky top-0 z-30 h-14 bg-white/90 dark:bg-[#0B132B]/90 backdrop-blur border-b border-[#E6ECF5] dark:border-[#1C2541] px-4 sm:px-7 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="فتح القائمة الجانبية"
              className="lg:hidden p-2 rounded-xl border border-[#E6ECF5] bg-white text-[#0C1B3A] hover:bg-[#F4F7FE]"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-[13px] font-semibold text-[#2B3B59] dark:text-slate-300">
              <Calendar className="w-4 h-4 text-[#53627C]" />
              <span suppressHydrationWarning>{dateLabel || '—'}</span>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <ThemeToggle />

            <Link
              href="/owner/requests"
              aria-label="التنبيهات وطلبات التجربة"
              className="relative p-2 rounded-xl hover:bg-[#F4F7FE] dark:hover:bg-white/10 text-[#0C1B3A] dark:text-slate-200 transition-colors"
            >
              <Bell className="w-5 h-5" />
              <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-[#FF9F43] border-2 border-white dark:border-[#0B132B]" />
            </Link>

            <div className="h-6 w-px bg-[#E6ECF5] dark:bg-[#1C2541]" />

            <Link
              href="/owner/settings"
              className="flex items-center gap-2.5 hover:bg-[#F4F7FE] dark:hover:bg-white/10 px-2 py-1 rounded-xl transition-colors"
            >
              <span className="w-8 h-8 rounded-full bg-[#E8EEFE] text-[#1657F6] flex items-center justify-center border border-[#D4E0FC]">
                <User className="w-4 h-4" />
              </span>
              <span className="text-[13px] font-bold text-[#0C1B3A] dark:text-slate-100 hidden sm:inline">
                مالك المنصة
              </span>
              <ChevronDown className="w-4 h-4 text-[#53627C] hidden sm:inline" />
            </Link>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-7 max-w-[1320px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
