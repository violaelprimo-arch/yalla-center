'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Building2,
  GraduationCap,
  Briefcase,
  QrCode,
  CalendarClock,
  FolderTree,
  FileSpreadsheet,
  Wallet,
  Bell,
  UserCircle,
  LucideIcon,
  ExternalLink,
  Layers,
  ChevronDown,
  BookOpen,
  Users,
  LogIn,
  ChevronLeft,
  ChevronRight,
  Video,
  Shield,
  CreditCard,
  Calculator,
  UserCog,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { useFirebaseAuthSession } from '@/lib/firebase/client';
import { UserRole } from '@/lib/dal/types';
import { useTenant } from './tenant-provider';
import { CenterAccountsModal } from './center-accounts-modal';
import { BrandLogo } from '@/components/brand/brand-logo';
import { BrandIcon } from '@/components/brand/brand-icon';
import { RTLIcon } from '@/components/ui/rtl-icon';
import { useMotionTheme } from '@/lib/motion/context';
import { cn } from '@/lib/utils';

export interface CenterNavItem {
  id: string;
  titleAr: string;
  href: (slug: string) => string;
  icon: LucideIcon;
  roles: UserRole[];
  badge?: string;
}

export const CENTER_NAV_ITEMS: CenterNavItem[] = [
  {
    id: 'dashboard',
    titleAr: 'لوحة التحكم',
    href: (slug) => `/center/${slug}`,
    icon: LayoutDashboard,
    roles: [
      'PLATFORM_OWNER',
      'CENTER_ADMIN',
      'BRANCH_MANAGER',
      'ACCOUNTANT',
      'RECEPTIONIST',
    ],
  },
  {
    id: 'admin',
    titleAr: 'مركز الإدارة والرقابة',
    href: (slug) => `/center/${slug}/admin`,
    icon: Shield,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN'],
  },
  {
    id: 'branch',
    titleAr: 'بوابة مدير الفرع',
    href: (slug) => `/center/${slug}/branch`,
    icon: Building2,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN', 'BRANCH_MANAGER'],
  },
  {
    id: 'accountant',
    titleAr: 'بوابة المحاسب',
    href: (slug) => `/center/${slug}/accountant`,
    icon: Calculator,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN', 'ACCOUNTANT'],
  },
  {
    id: 'student-portal',
    titleAr: 'بوابة الطالب',
    href: (slug) => `/center/${slug}/student-portal`,
    icon: GraduationCap,
    roles: ['PLATFORM_OWNER', 'STUDENT'],
    badge: 'طالب',
  },
  {
    id: 'parent-portal',
    titleAr: 'بوابة ولي الأمر',
    href: (slug) => `/center/${slug}/parent-portal`,
    icon: Users,
    roles: ['PLATFORM_OWNER', 'PARENT'],
    badge: 'متابعة',
  },
  {
    id: 'teacher-portal',
    titleAr: 'بوابة المعلم',
    href: (slug) => `/teacher/${slug}`,
    icon: Briefcase,
    roles: ['TEACHER'],
    badge: 'معلم',
  },
  {
    id: 'students',
    titleAr: 'شؤون الطلاب',
    href: (slug) => `/center/${slug}/students`,
    icon: GraduationCap,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST'],
  },
  {
    id: 'teachers',
    titleAr: 'شؤون المعلمين',
    href: (slug) => `/center/${slug}/teachers`,
    icon: Briefcase,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN'],
  },
  {
    id: 'reception',
    titleAr: 'الاستقبال والحضور',
    href: (slug) => `/center/${slug}/reception`,
    icon: QrCode,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST'],
    badge: 'سريع',
  },
  {
    id: 'sessions',
    titleAr: 'الحصص والمجموعات',
    href: (slug) => `/center/${slug}/sessions`,
    icon: CalendarClock,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN', 'BRANCH_MANAGER'],
  },
  {
    id: 'materials',
    titleAr: 'المذكرات والملازم',
    href: (slug) => `/center/${slug}/materials`,
    icon: FolderTree,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN', 'BRANCH_MANAGER', 'TEACHER'],
  },
  {
    id: 'videos',
    titleAr: 'الفيديوهات التعليمية',
    href: (slug) => `/center/${slug}/videos`,
    icon: Video,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN', 'BRANCH_MANAGER'],
    badge: 'LMS',
  },
  {
    id: 'exams',
    titleAr: 'الامتحانات الذكية',
    href: (slug) => `/center/${slug}/exams`,
    icon: FileSpreadsheet,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN', 'BRANCH_MANAGER', 'TEACHER'],
    badge: 'AI',
  },
  {
    id: 'finance',
    titleAr: 'الخزينة والمالية',
    href: (slug) => `/center/${slug}/finance`,
    icon: Wallet,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT'],
  },
  {
    id: 'notifications',
    titleAr: 'مركز الإشعارات',
    href: (slug) => `/center/${slug}/notifications`,
    icon: Bell,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN', 'BRANCH_MANAGER'],
  },
  {
    id: 'activity-log',
    titleAr: 'سجل النشاط',
    href: (slug) => `/center/${slug}/activity-log`,
    icon: Shield,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN'],
    badge: 'مراجعة',
  },
  {
    id: 'subscription',
    titleAr: 'اشتراك السنتر والفوترة',
    href: (slug) => `/center/${slug}/subscription`,
    icon: CreditCard,
    roles: ['PLATFORM_OWNER', 'CENTER_ADMIN'],
  },
  {
    id: 'profile',
    titleAr: 'الملف الشخصي',
    href: (slug) => `/center/${slug}/profile`,
    icon: UserCircle,
    roles: [
      'PLATFORM_OWNER',
      'CENTER_ADMIN',
      'BRANCH_MANAGER',
      'ACCOUNTANT',
      'RECEPTIONIST',
      'TEACHER',
      'STUDENT',
      'PARENT',
    ],
  },
];

export const MASTER_DATA_NAV = {
  id: 'master-data',
  titleAr: 'البيانات الأساسية',
  icon: Layers,
  roles: ['PLATFORM_OWNER', 'CENTER_ADMIN', 'BRANCH_MANAGER'] as UserRole[],
  items: [
    {
      id: 'stages',
      titleAr: 'قائمة المراحل التعليمية',
      href: (slug: string) => `/center/${slug}/stages`,
      icon: GraduationCap,
    },
    {
      id: 'subjects',
      titleAr: 'قائمة المواد الدراسية',
      href: (slug: string) => `/center/${slug}/subjects`,
      icon: BookOpen,
    },
    {
      id: 'branches-list',
      titleAr: 'قائمة الفروع',
      href: (slug: string) => `/center/${slug}/branches-list`,
      icon: Building2,
    },
  ],
};

const ROLE_LABELS: Record<UserRole, { label: string; color: string }> = {
  PLATFORM_OWNER: { label: 'مدير المنصة', color: 'bg-purple-500/20 text-purple-300 border-purple-500/30' },
  CENTER_ADMIN: { label: 'مدير السنتر', color: 'bg-brand-cyan-500/20 text-brand-cyan-400 border-brand-cyan-500/30' },
  BRANCH_MANAGER: { label: 'مدير الفرع', color: 'bg-blue-500/20 text-blue-300 border-blue-500/30' },
  ACCOUNTANT: { label: 'محاسب السنتر', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  RECEPTIONIST: { label: 'الاستقبال', color: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
  TEACHER: { label: 'معلم معتمد', color: 'bg-teal-500/20 text-teal-300 border-teal-500/30' },
  STUDENT: { label: 'طالب مقيد', color: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30' },
  PARENT: { label: 'ولي أمر', color: 'bg-orange-500/20 text-orange-300 border-orange-500/30' },
};

export function Sidebar({
  mobileOpen = false,
  collapsed = false,
  onToggleCollapse,
  onNavigate,
}: {
  mobileOpen?: boolean;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
}) {
  const { tenant, currentRole, currentUser, isOwnerMode } = useTenant();
  const auth = useFirebaseAuthSession();
  const pathname = usePathname();
  const { options } = useMotionTheme();
  const isReduced = options.reducedMotion;

  const isMasterDataActive =
    pathname.startsWith(`/center/${tenant.slug}/stages`) ||
    pathname.startsWith(`/center/${tenant.slug}/subjects`) ||
    pathname.startsWith(`/center/${tenant.slug}/branches-list`);

  const [isMasterDataOpen, setIsMasterDataOpen] = React.useState(isMasterDataActive);
  const [accountsModalOpen, setAccountsModalOpen] = React.useState(false);

  const canManageAccounts =
    currentRole === 'CENTER_ADMIN' || currentRole === 'PLATFORM_OWNER';
  const isAuthenticated = Boolean(
    auth.user || (auth.idToken && currentUser.id !== 'unverified-session')
  );

  React.useEffect(() => {
    if (isMasterDataActive) {
      setIsMasterDataOpen(true);
    }
  }, [isMasterDataActive]);

  const canViewMasterData = MASTER_DATA_NAV.roles.includes(currentRole);

  // Filter navigation items based on the active role
  const visibleNavItems = CENTER_NAV_ITEMS.filter((item) =>
    item.roles.includes(currentRole)
  );

  const roleMeta = ROLE_LABELS[currentRole] || {
    label: currentRole,
    color: 'bg-gray-500/20 text-gray-300 border-gray-500/30',
  };

  return (
    <aside
      className={cn(
        'h-dvh fixed right-0 top-0 z-30 flex-col bg-[#0B132B] text-[#F8FAFC] border-l border-[#1C2541] shadow-soft-lg select-none transition-all duration-300',
        collapsed ? 'w-64 lg:w-20' : 'w-64',
        mobileOpen ? 'flex' : 'hidden lg:flex'
      )}
      dir="rtl"
    >
      {/* Platform Owner Mode Top Banner */}
      {isOwnerMode && !collapsed && (
        <div className="bg-purple-950/80 border-b border-purple-800/40 px-3 py-1.5 text-xs text-purple-200 flex items-center justify-between">
          <span className="font-semibold">وضع مالك المنصة (وصول شامل)</span>
          <Link
            href="/owner"
            className="text-brand-cyan-400 hover:underline flex items-center gap-1 font-bold"
          >
            بوابة المالك <ExternalLink className="w-3 h-3" />
          </Link>
        </div>
      )}

      {/* Brand & Center Header */}
      <div className="p-4 border-b border-[#1C2541] flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <Link href={`/center/${tenant.slug}`} onClick={onNavigate} className="inline-block transition-transform hover:scale-[1.01] overflow-hidden">
            {collapsed ? (
              <BrandIcon size={34} priority />
            ) : (
              <BrandLogo theme="dark" width={140} height={34} priority />
            )}
          </Link>
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'توسيع القائمة' : 'طي القائمة'}
              className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
            >
              {collapsed ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          )}
        </div>
        {!collapsed && (
          <div className="flex items-center justify-between gap-2 mt-1">
            <span className="text-sm font-bold text-white truncate" title={tenant.nameAr}>
              {tenant.nameAr}
            </span>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-brand-cyan-500/15 text-brand-cyan-400 border border-brand-cyan-500/30 shrink-0">
              {tenant.subscriptionPlan === 'enterprise'
                ? 'مؤسسي'
                : tenant.subscriptionPlan === 'pro'
                ? 'برو'
                : 'بداية'}
            </span>
          </div>
        )}
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto p-3 space-y-1 custom-scrollbar">
        {visibleNavItems.map((item) => {
          const itemHref = item.href(tenant.slug);
          const isActive =
            itemHref === `/center/${tenant.slug}`
              ? pathname === itemHref
              : pathname.startsWith(itemHref);

          const Icon = item.icon;

          return (
            <React.Fragment key={item.id}>
              <Link
                href={itemHref}
                onClick={onNavigate}
                title={collapsed ? item.titleAr : undefined}
                className={cn(
                  'group relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150',
                  collapsed && 'justify-center px-2',
                  isActive
                    ? 'bg-[#111A38] text-brand-cyan-400 font-bold shadow-soft-sm'
                    : 'text-slate-300 hover:text-white hover:bg-[#111A38]/60'
                )}
              >
                {/* Electric Cyan Active Glow Indicator */}
                {isActive && (
                  <motion.span
                    layoutId={isReduced ? undefined : 'centerActiveNavIndicator'}
                    className="absolute right-0 top-1/2 -translate-y-1/2 w-1.5 h-6 bg-[#00A3FF] rounded-l-full shadow-[0_0_12px_#00A3FF]"
                  />
                )}

                <Icon
                  className={cn(
                    'w-5 h-5 shrink-0 transition-colors',
                    isActive
                      ? 'text-[#00A3FF]'
                      : 'text-slate-400 group-hover:text-slate-200'
                  )}
                />

                {!collapsed && <span className="flex-1 truncate">{item.titleAr}</span>}

                {!collapsed && item.badge && (
                  <span
                    className={cn(
                      'text-[10px] font-bold px-1.5 py-0.5 rounded text-white shrink-0',
                      item.badge === 'AI' ? 'bg-purple-600' : 'bg-emerald-600'
                    )}
                  >
                    {item.badge}
                  </span>
                )}
              </Link>

              {/* Master Data Collapsible Menu right below Dashboard */}
              {item.id === 'dashboard' && canViewMasterData && !collapsed && (
                <div className="space-y-1 my-1">
                  <button
                    type="button"
                    onClick={() => setIsMasterDataOpen((prev) => !prev)}
                    className={cn(
                      'group relative flex items-center justify-between w-full px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 cursor-pointer',
                      isMasterDataActive
                        ? 'bg-[#111A38] text-brand-cyan-400 font-bold shadow-soft-sm'
                        : 'text-slate-300 hover:text-white hover:bg-[#111A38]/60'
                    )}
                    aria-expanded={isMasterDataOpen}
                  >
                    <div className="flex items-center gap-3">
                      {isMasterDataActive && (
                        <span className="absolute right-0 top-1/2 -translate-y-1/2 w-1.5 h-6 bg-[#00A3FF] rounded-l-full shadow-[0_0_12px_#00A3FF]" />
                      )}
                      <Layers
                        className={cn(
                          'w-5 h-5 shrink-0 transition-colors',
                          isMasterDataActive ? 'text-[#00A3FF]' : 'text-slate-400 group-hover:text-slate-200'
                        )}
                      />
                      <span className="truncate">{MASTER_DATA_NAV.titleAr}</span>
                    </div>
                    <ChevronDown
                      className={cn(
                        'w-4 h-4 text-slate-400 transition-transform duration-200 shrink-0',
                        isMasterDataOpen ? 'rotate-180 text-brand-cyan-400' : ''
                      )}
                    />
                  </button>

                  {isMasterDataOpen && (
                    <div className="mr-4 pr-3 border-r border-[#1C2541] space-y-1 mt-1 transition-all">
                      {MASTER_DATA_NAV.items.map((subItem) => {
                        const subHref = subItem.href(tenant.slug);
                        const isSubActive = pathname === subHref || pathname.startsWith(subHref + '/');
                        const SubIcon = subItem.icon;

                        return (
                          <Link
                            key={subItem.id}
                            href={subHref}
                            onClick={onNavigate}
                            className={cn(
                              'group relative flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-all duration-150',
                              isSubActive
                                ? 'bg-brand-cyan-500/15 text-brand-cyan-400 font-bold border border-brand-cyan-500/30'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-[#111A38]/40'
                            )}
                          >
                            <SubIcon
                              className={cn(
                                'w-4 h-4 shrink-0',
                                isSubActive ? 'text-brand-cyan-400' : 'text-slate-500 group-hover:text-slate-300'
                              )}
                            />
                            <span className="truncate">{subItem.titleAr}</span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </React.Fragment>
          );
        })}

        {canManageAccounts && (
          <button
            type="button"
            onClick={() => setAccountsModalOpen(true)}
            title={collapsed ? 'إدارة حسابات الدخول' : undefined}
            className={cn(
              'w-full group relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 text-slate-300 hover:text-white hover:bg-[#111A38]/60 cursor-pointer',
              collapsed && 'justify-center px-2'
            )}
          >
            <UserCog className="w-5 h-5 shrink-0 text-brand-cyan-400" />
            {!collapsed && <span className="flex-1 text-right truncate">إدارة حسابات الدخول</span>}
          </button>
        )}
      </nav>

      {/* User Card Footer */}
      <div className="p-3 border-t border-[#1C2541] bg-[#070B19]/50">
        {isAuthenticated ? (
          <Link
            href={`/center/${tenant.slug}/profile`}
            className="flex items-center gap-3 p-2 rounded-xl hover:bg-[#111A38] transition-colors group"
          >
            <div className="relative w-9 h-9 rounded-full overflow-hidden border border-brand-cyan-500/40 bg-slate-800 shrink-0">
              {currentUser.avatarUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={currentUser.avatarUrl}
                  alt={currentUser.fullName}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as any).src =
                      'https://images.unsplash.com/photo-1534528741775-53994a69daeb';
                  }}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs font-bold text-slate-300">
                  {currentUser.fullName ? currentUser.fullName.charAt(0) : '?'}
                </div>
              )}
              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 border border-[#0B132B]" />
            </div>

            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-white truncate group-hover:text-brand-cyan-400 transition-colors">
                {currentUser.fullName}
              </p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span
                  className={cn(
                    'text-[10px] px-1.5 py-0.2 rounded border font-medium truncate',
                    roleMeta.color
                  )}
                >
                  {roleMeta.label}
                </span>
              </div>
            </div>

            <RTLIcon
              icon={ExternalLink}
              className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300"
            />
          </Link>
        ) : (
          <Link
            href="/login"
            className="flex items-center justify-center gap-2 p-2.5 rounded-xl bg-brand-cyan-600/20 text-brand-cyan-300 hover:bg-brand-cyan-600/30 border border-brand-cyan-500/30 text-xs font-bold transition-colors w-full"
          >
            <LogIn className="w-4 h-4 text-brand-cyan-400" />
            <span>تسجيل الدخول</span>
          </Link>
        )}
      </div>
      {canManageAccounts && (
        <CenterAccountsModal
          isOpen={accountsModalOpen}
          onClose={() => setAccountsModalOpen(false)}
        />
      )}
    </aside>
  );
}
