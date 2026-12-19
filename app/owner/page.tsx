'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  Building2,
  FlaskConical,
  Layers,
  Plus,
  Clock,
  TrendingUp,
} from 'lucide-react';
import { SaasPlatformService } from '@/lib/saas/service';
import { useMotionTheme } from '@/lib/motion/context';

function Sparkline({ color = '#1657F6', points }: { color?: string; points: number[] }) {
  const { options } = useMotionTheme();
  const isReduced = options.reducedMotion;
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const span = Math.max(max - min, 1);
  const width = 108;
  const height = 34;

  const coords = points.map((p, idx) => {
    const x = (idx / Math.max(points.length - 1, 1)) * width;
    const y = height - 4 - ((p - min) / span) * (height - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const linePath = `M ${coords.join(' L ')}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible">
      <defs>
        <linearGradient id={`spark-${color.replace('#', '')}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.18" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#spark-${color.replace('#', '')})`} />
      <motion.path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={isReduced ? { pathLength: 1 } : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
      />
    </svg>
  );
}

function SubscriptionGrowthChart({ data }: { data: { label: string; value: number }[] }) {
  const { options } = useMotionTheme();
  const isReduced = options.reducedMotion;
  const width = 520;
  const height = 195;
  const padLeft = 36;
  const padRight = 18;
  const padTop = 16;
  const padBottom = 32;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;
  const maxVal = 100;

  const pts = data.map((d, i) => ({
    x: padLeft + (i / Math.max(data.length - 1, 1)) * innerW,
    y: padTop + innerH - (Math.min(maxVal, Math.max(0, d.value)) / maxVal) * innerH,
    ...d,
  }));

  // Build smooth cubic bezier path
  let linePath = '';
  pts.forEach((p, i) => {
    if (i === 0) {
      linePath = `M ${p.x},${p.y}`;
    } else {
      const prev = pts[i - 1];
      const cx = (prev.x + p.x) / 2;
      linePath += ` C ${cx},${prev.y} ${cx},${p.y} ${p.x},${p.y}`;
    }
  });
  const last = pts[pts.length - 1];
  const first = pts[0];
  const areaPath = `${linePath} L ${last?.x ?? padLeft},${padTop + innerH} L ${first?.x ?? padLeft},${padTop + innerH} Z`;
  const yTicks = [0, 20, 40, 60, 80, 100];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-[210px]" role="img" aria-label="منحنى نمو الاشتراكات">
      <defs>
        <linearGradient id="ownerGrowthArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1657F6" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#1657F6" stopOpacity="0.03" />
        </linearGradient>
      </defs>

      {yTicks.map((tick) => {
        const y = padTop + innerH - (tick / maxVal) * innerH;
        return (
          <g key={tick}>
            <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="#E6ECF5" strokeWidth="1" />
            <text x={padLeft - 8} y={y + 4} textAnchor="end" fill="#53627C" fontSize="11" fontWeight="600">
              {tick === 0 ? '' : tick}
            </text>
          </g>
        );
      })}

      <motion.path
        d={areaPath}
        fill="url(#ownerGrowthArea)"
        initial={isReduced ? { opacity: 1 } : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6, delay: 0.15 }}
      />
      <motion.path
        d={linePath}
        fill="none"
        stroke="#1657F6"
        strokeWidth="3"
        strokeLinecap="round"
        initial={isReduced ? { pathLength: 1 } : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
      />

      {last && (
        <motion.circle
          cx={last.x}
          cy={last.y}
          r="6"
          fill="#FFFFFF"
          stroke="#1657F6"
          strokeWidth="3"
          initial={isReduced ? { scale: 1 } : { scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ duration: 0.3, delay: 0.65 }}
        />
      )}

      {pts.map((p) => (
        <text
          key={p.label}
          x={p.x}
          y={height - 8}
          textAnchor="middle"
          fill="#2B3B59"
          fontSize="11"
          fontWeight="600"
        >
          {p.label}
        </text>
      ))}
    </svg>
  );
}

const PLAN_BADGE_STYLES: Record<string, string> = {
  'plan-pro': 'bg-[#E6EEFE] text-[#1657F6]',
  'plan-enterprise': 'bg-[#E3F9EE] text-[#0E9F6E]',
  'plan-starter': 'bg-[#EEEBFE] text-[#6D4AFF]',
};

export default function OwnerOverviewDashboard() {
  const { options } = useMotionTheme();
  const isReduced = options.reducedMotion;

  const [centers, setCenters] = useState(() => SaasPlatformService.getCenters());
  const [requests, setRequests] = useState(() => SaasPlatformService.getRequests());

  useEffect(() => {
    setCenters(SaasPlatformService.getCenters());
    setRequests(SaasPlatformService.getRequests());
  }, []);

  const activeCentersCount = centers.filter((c) => c.status === 'active').length;
  const trialRequestsCount = requests.filter((r) => r.status === 'new' || r.status === 'under_review' || r.status === 'demo_scheduled').length;

  // Subscriptions nearing expiry (sorted soonest first)
  const expiringCenters = useMemo(() => {
    const now = Date.now();
    return centers
      .map((c) => {
        const endMs = Date.parse(c.subscriptionEndDate);
        const daysLeft = Number.isFinite(endMs) ? Math.max(0, Math.ceil((endMs - now) / 86400000)) : 0;
        const endDateStr = Number.isFinite(endMs) ? c.subscriptionEndDate.slice(0, 10) : '—';
        return { ...c, daysLeft, endDateStr };
      })
      .sort((a, b) => a.daysLeft - b.daysLeft)
      .slice(0, 5);
  }, [centers]);

  const renewalCount = useMemo(
    () => expiringCenters.filter((c) => c.daysLeft <= 30 || c.paymentStatus === 'overdue').length,
    [expiringCenters]
  );

  // Smooth growth chart series anchored to real center count
  const growthSeries = useMemo(() => {
    const base = Math.max(activeCentersCount, 1);
    return [
      { label: 'أغسطس', value: Math.min(95, Math.max(12, base * 8)) },
      { label: 'سبتمبر', value: Math.min(95, Math.max(28, base * 16)) },
      { label: 'أكتوبر', value: Math.min(95, Math.max(40, base * 22)) },
      { label: 'نوفمبر', value: Math.min(95, Math.max(54, base * 29)) },
      { label: 'ديسمبر', value: Math.min(95, Math.max(68, base * 36)) },
      { label: 'يناير', value: Math.min(95, Math.max(85, base * 42)) },
    ];
  }, [activeCentersCount]);

  const cardMotion = (delay: number) => ({
    initial: isReduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.22, delay, ease: [0.16, 1, 0.3, 1] as const },
  });

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header Row (Matching 02-Owner.png) */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative">
          <h1 className="text-[30px] sm:text-[34px] font-black text-[#0C1B3A] dark:text-white tracking-tight leading-tight">
            نظرة عامة على المنصة
          </h1>
          <span className="block mt-1.5 h-1.5 w-24 rounded-full bg-gradient-to-l from-[#A8C1FA] to-[#DBE6FE]" />
        </div>

        <Link
          href="/owner/centers"
          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-l from-[#1D56F0] to-[#1657F6] hover:from-[#1649D6] hover:to-[#0F46D4] text-white text-[15px] font-bold shadow-[0_8px_20px_-4px_rgba(22,87,246,0.45)] transition-all active:scale-[0.98]"
        >
          <Plus className="w-4 h-4" strokeWidth={2.6} />
          <span>إضافة سنتر</span>
        </Link>
      </div>

      {/* 3 KPI Metric Cards Row (Matching 02-Owner.png) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Card 1: Active Centers */}
        <motion.div
          {...cardMotion(0)}
          className="bg-white dark:bg-[#0B132B] rounded-[20px] border border-[#E6ECF5] dark:border-[#1C2541] p-5 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <span className="w-12 h-12 rounded-2xl bg-[#EEF3FE] text-[#1657F6] flex items-center justify-center shrink-0">
              <Building2 className="w-6 h-6" strokeWidth={2} />
            </span>
            <div className="min-w-0">
              <p className="text-[36px] font-black text-[#0C1B3A] dark:text-white leading-none tabular-nums">
                {activeCentersCount.toLocaleString('ar-EG')}
              </p>
              <p className="text-[14px] font-bold text-[#2B3B59] dark:text-slate-300 mt-1.5">
                سنتر نشط
              </p>
            </div>
          </div>

          <div className="flex flex-col items-end justify-between gap-2 shrink-0">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#E3F9EE] text-[#0E9F6E] text-xs font-extrabold tabular-nums">
              <span>+12%</span>
              <span>↑</span>
            </span>
            <Sparkline points={[18, 22, 21, 30, 29, 42, 48]} color="#1657F6" />
          </div>
        </motion.div>

        {/* Card 2: Trial Requests */}
        <motion.div
          {...cardMotion(0.04)}
          className="bg-white dark:bg-[#0B132B] rounded-[20px] border border-[#E6ECF5] dark:border-[#1C2541] p-5 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <span className="w-12 h-12 rounded-2xl bg-[#EEF3FE] text-[#1657F6] flex items-center justify-center shrink-0">
              <FlaskConical className="w-6 h-6" strokeWidth={2} />
            </span>
            <div className="min-w-0">
              <p className="text-[36px] font-black text-[#0C1B3A] dark:text-white leading-none tabular-nums">
                {trialRequestsCount.toLocaleString('ar-EG')}
              </p>
              <p className="text-[14px] font-bold text-[#2B3B59] dark:text-slate-300 mt-1.5">
                طلبات تجربة
              </p>
            </div>
          </div>

          <div className="flex flex-col items-end justify-between gap-2 shrink-0">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#E3F9EE] text-[#0E9F6E] text-xs font-extrabold tabular-nums">
              <span>+40%</span>
              <span>↑</span>
            </span>
            <Sparkline points={[2, 3, 2, 4, 5, 4, 7]} color="#1657F6" />
          </div>
        </motion.div>

        {/* Card 3: Renewals */}
        <motion.div
          {...cardMotion(0.08)}
          className="bg-white dark:bg-[#0B132B] rounded-[20px] border border-[#E6ECF5] dark:border-[#1C2541] p-5 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <span className="w-12 h-12 rounded-2xl bg-[#FFF3E6] text-[#F59E0B] flex items-center justify-center shrink-0">
              <Layers className="w-6 h-6" strokeWidth={2} />
            </span>
            <div className="min-w-0">
              <p className="text-[36px] font-black text-[#0C1B3A] dark:text-white leading-none tabular-nums">
                {renewalCount.toLocaleString('ar-EG')}
              </p>
              <p className="text-[14px] font-bold text-[#2B3B59] dark:text-slate-300 mt-1.5">
                عمليات تجديد
              </p>
            </div>
          </div>

          <div className="flex flex-col items-end justify-between gap-2 shrink-0">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#E3F9EE] text-[#0E9F6E] text-xs font-extrabold tabular-nums">
              <span>+25%</span>
              <span>↑</span>
            </span>
            <Sparkline points={[1, 2, 2, 3, 3, 4, 5]} color="#1657F6" />
          </div>
        </motion.div>
      </div>

      {/* Middle 2-Column Row: Royal Blue Banner (Right) + Subscription Growth Chart (Left) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Right: Vibrant Royal Blue Banner with 3D Centers Artwork */}
        <motion.div
          {...cardMotion(0.12)}
          className="lg:col-span-5 relative overflow-hidden rounded-[22px] bg-gradient-to-l from-[#1657F6] via-[#1D56F0] to-[#2B6BFF] p-7 text-white min-h-[268px] flex flex-col justify-center shadow-[0_14px_30px_-10px_rgba(22,87,246,0.45)]"
        >
          {/* Isolated 3D Illustration */}
          <motion.img
            src="/illustrations/owner-centers-3d.jpg"
            alt=""
            aria-hidden="true"
            animate={isReduced ? undefined : { y: [0, -5, 0] }}
            transition={{ duration: 5.5, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none select-none absolute left-0 bottom-0 h-full w-[62%] object-cover object-left opacity-95 mix-blend-lighten"
          />
          <div className="absolute inset-0 bg-gradient-to-l from-[#1657F6] via-[#1657F6]/70 to-transparent pointer-events-none" />

          <div className="relative z-10 max-w-[230px] space-y-3">
            <h2 className="text-[24px] font-black leading-snug">
              إدارة كل سناترك
              <br />
              في مكان واحد
            </h2>
            <span className="block h-1 w-10 rounded-full bg-[#38E5B8]" />
            <p className="text-[13px] text-white/90 font-medium leading-relaxed">
              منصة متكاملة لتشغيل السناتر وإدارة الاشتراكات والباقات بسهولة واحترافية.
            </p>
          </div>
        </motion.div>

        {/* Left: Subscription Growth Area Chart */}
        <motion.div
          {...cardMotion(0.16)}
          className="lg:col-span-7 bg-white dark:bg-[#0B132B] rounded-[22px] border border-[#E6ECF5] dark:border-[#1C2541] p-6 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] flex flex-col justify-between"
        >
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[20px] font-black text-[#0C1B3A] dark:text-white flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-[#1657F6]" />
              <span>نمو الاشتراكات</span>
            </h2>
          </div>

          <SubscriptionGrowthChart data={growthSeries} />
        </motion.div>
      </div>

      {/* Bottom Table Card: Subscriptions Nearing Expiry (Matching 02-Owner.png) */}
      <motion.div
        {...cardMotion(0.2)}
        className="bg-white dark:bg-[#0B132B] rounded-[22px] border border-[#E6ECF5] dark:border-[#1C2541] p-6 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[20px] font-black text-[#0C1B3A] dark:text-white flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#EEF3FE] text-[#1657F6] flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </span>
            <span>اشتراكات قاربت على الانتهاء</span>
          </h2>
          <Link
            href="/owner/subscriptions"
            className="text-xs font-bold text-[#1657F6] hover:underline"
          >
            عرض جميع الاشتراكات
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-separate border-spacing-y-1">
            <thead>
              <tr className="bg-[#EEF2FB] dark:bg-white/5 text-[#0C1B3A] dark:text-slate-200 text-[13px] font-extrabold">
                <th className="py-3 px-4 rounded-r-xl">اسم السنتر</th>
                <th className="py-3 px-4 text-center">الباقة</th>
                <th className="py-3 px-4 text-center">تاريخ انتهاء الاشتراك</th>
                <th className="py-3 px-4 text-center">أيام متبقية</th>
                <th className="py-3 px-4 rounded-l-xl text-center">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F7] dark:divide-[#1C2541]">
              {expiringCenters.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-sm text-[#53627C]">
                    لا توجد اشتراكات قريبة من الانتهاء حالياً.
                  </td>
                </tr>
              ) : (
                expiringCenters.map((center) => (
                  <tr key={center.id} className="hover:bg-[#F8FAFF] dark:hover:bg-white/5 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-xl bg-[#EEF3FE] text-[#1657F6] flex items-center justify-center shrink-0">
                          <Building2 className="w-4 h-4" />
                        </span>
                        <span className="text-[15px] font-bold text-[#0C1B3A] dark:text-white">
                          {center.nameAr}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span
                        className={`inline-flex px-3.5 py-1 rounded-full text-xs font-bold ${
                          PLAN_BADGE_STYLES[center.subscriptionPlanId] || 'bg-[#E6EEFE] text-[#1657F6]'
                        }`}
                      >
                        {center.planNameAr}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono text-[14px] font-semibold text-[#0C1B3A] dark:text-slate-200 tabular-nums" dir="ltr">
                      {center.endDateStr}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span className="inline-flex px-3.5 py-1 rounded-full bg-[#FFF0E0] text-[#B45309] text-xs font-extrabold tabular-nums">
                        {center.daysLeft} يوم
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <Link
                        href="/owner/subscriptions"
                        className="inline-flex items-center justify-center px-7 py-2 rounded-xl bg-gradient-to-l from-[#1D56F0] to-[#1657F6] hover:from-[#1649D6] hover:to-[#0F46D4] text-white text-xs font-bold shadow-[0_6px_14px_-4px_rgba(22,87,246,0.45)] transition-all"
                      >
                        تجديد
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </motion.div>
    </div>
  );
}
