'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  GraduationCap,
  Users,
  LogOut,
  ArrowRight,
  Calendar,
  Award,
  BookOpen,
  Wallet,
} from 'lucide-react';
import { Sidebar } from './sidebar';
import { Header } from './header';
import { useTenant } from './tenant-provider';
import { BrandLogo } from '@/components/brand/brand-logo';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { MobileBottomNav } from '@/components/ui/collapsible-sidebar';
import { signOutFirebaseStaff } from '@/lib/firebase/client';

export function TenantLayout({ children }: { children: React.ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const { tenant, currentRole, currentUser } = useTenant();

  const normalizedPath = pathname.replace(/\/+$/, '');
  const isVerifiedSession = currentUser.id !== 'unverified-session';
  const isStudentPortalRoute =
    normalizedPath === `/center/${tenant.slug}/student-portal` ||
    normalizedPath.startsWith(`/center/${tenant.slug}/student-portal/`) ||
    (isVerifiedSession && currentRole === 'STUDENT');
  const isParentPortalRoute =
    normalizedPath === `/center/${tenant.slug}/parent-portal` ||
    normalizedPath.startsWith(`/center/${tenant.slug}/parent-portal/`) ||
    (isVerifiedSession && currentRole === 'PARENT');
  const isTeacherSubroute =
    normalizedPath === `/center/${tenant.slug}/teacher` ||
    normalizedPath.startsWith(`/center/${tenant.slug}/teacher/`);

  const isAdminPreviewing = ['PLATFORM_OWNER', 'CENTER_ADMIN'].includes(currentRole);

  const handlePortalSignOut = async () => {
    await signOutFirebaseStaff();
    if (typeof document !== 'undefined') {
      document.cookie = 'yc_role=; path=/; max-age=0';
      document.cookie = 'yc_tenant=; path=/; max-age=0';
      document.cookie = 'yc_user_id=; path=/; max-age=0';
    }
    router.push('/login');
  };

  // Independent shell for Teacher (/center/[slug]/teacher exact route or child route, never /teachers)
  if (normalizedPath === `/center/${tenant.slug}/videos` &&
      (!isVerifiedSession || currentRole === 'TEACHER')) {
    return <main dir="rtl" className="mx-auto max-w-6xl p-4 space-y-4">
      <Link href={`/teacher/${tenant.slug}`} prefetch={false} className="inline-flex gap-2 items-center">
        <ArrowRight size={16} /> العودة إلى بوابة المعلم
      </Link>
      {children}
    </main>;
  }
  if (isTeacherSubroute) {
    return <>{children}</>;
  }

  // Strictly isolated shell for Student Portal and Parent Portal (each provides its own dedicated sidebar matching 05-Student & 06-Parent)
  if (isStudentPortalRoute || isParentPortalRoute) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex" dir="rtl">
      {/* Persistent Deep Midnight Navy Sidebar */}
      {menuOpen && (
        <button
          aria-label="إغلاق القائمة"
          className="fixed inset-0 z-20 bg-black/40 lg:hidden"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <Sidebar
        mobileOpen={menuOpen}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onNavigate={() => setMenuOpen(false)}
      />

      {/* Main Content Area with dynamic RTL offset */}
      <div
        className={`tenant-content flex-1 flex flex-col min-w-0 transition-all duration-300 ${
          sidebarCollapsed ? 'lg:pr-20' : 'lg:pr-[280px]'
        }`}
      >
        <Header onMenuToggle={() => setMenuOpen((value) => !value)} menuOpen={menuOpen} />
        <main className="flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
