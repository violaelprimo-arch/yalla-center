'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, UserPlus, CheckCircle2, AlertCircle, RefreshCw, ShieldCheck, Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { getFreshFirebaseIdToken } from '@/lib/firebase/client';

interface AccountRow {
  username: string;
  role: string;
  displayName: string;
  studentCode?: string | null;
  guardianPhone?: string | null;
}

const ROLE_LABELS: Record<string, string> = {
  BRANCH_MANAGER: 'مدير فرع / مساعد',
  ACCOUNTANT: 'محاسب',
  RECEPTIONIST: 'استقبال / مساعد',
  STUDENT: 'طالب',
  PARENT: 'ولي أمر',
  TEACHER: 'معلم',
  CENTER_ADMIN: 'مدير السنتر',
};

export function AccountsManagerPanel({ centerSlug }: { centerSlug: string }) {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showPass, setShowPass] = useState(false);

  const [role, setRole] = useState<'RECEPTIONIST' | 'ACCOUNTANT' | 'BRANCH_MANAGER' | 'STUDENT' | 'PARENT'>('STUDENT');
  const [fullName, setFullName] = useState('');
  const [studentCode, setStudentCode] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const token = await getFreshFirebaseIdToken();
      if (!token) {
        setLoading(false);
        return;
      }
      const res = await fetch(`/api/center/${encodeURIComponent(centerSlug)}/accounts`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setAccounts(data.accounts || []);
      }
    } catch {
      // silent fallback
    } finally {
      setLoading(false);
    }
  }, [centerSlug]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  // Auto-fill default credentials for Student and Parent per user rules:
  // Student: username = studentCode, password = guardianPhone
  // Parent: username = p_<studentCode>, password = guardianPhone
  const applyDefaults = (nextRole: typeof role, code: string, gPhone: string) => {
    const cleanCode = code.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    if (nextRole === 'STUDENT') {
      if (cleanCode) setUsername(cleanCode);
      if (gPhone.trim()) setPassword(gPhone.trim());
    } else if (nextRole === 'PARENT') {
      if (cleanCode) setUsername(`p_${cleanCode}`);
      if (gPhone.trim()) setPassword(gPhone.trim());
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const token = await getFreshFirebaseIdToken();
      if (!token) {
        setErr('يرجى تسجيل الدخول بحساب مدير السنتر أولاً.');
        setBusy(false);
        return;
      }
      const res = await fetch(`/api/center/${encodeURIComponent(centerSlug)}/accounts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          role,
          fullName: fullName.trim(),
          username: username.trim().toLowerCase(),
          password,
          studentCode: studentCode.trim() || undefined,
          guardianPhone: guardianPhone.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErr(data?.error || 'تعذّر حفظ بيانات الحساب.');
        setBusy(false);
        return;
      }
      setMsg(`تم إنشاء/تحديث حساب (${data.account.username}) لدور ${ROLE_LABELS[role]} بنجاح ويمكن تسجيل الدخول به فوراً من صفحة /login.`);
      setFullName('');
      setUsername('');
      setPassword('');
      setStudentCode('');
      setGuardianPhone('');
      await loadAccounts();
    } catch {
      setErr('تعذّر الاتصال بالخادم لحفظ الحساب.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-white dark:bg-[#0B132B] rounded-[24px] border border-[#E6ECF5] dark:border-[#1C2541] p-6 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] space-y-5" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2F7] dark:border-[#1C2541] pb-4">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#EEF3FE] text-[#1657F6] flex items-center justify-center">
            <KeyRound className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-lg font-black text-[#0C1B3A] dark:text-white">
              إدارة حسابات الدخول الموحدة (مساعدين / طلاب / أولياء أمور)
            </h2>
            <p className="text-xs text-[#53627C]">
              الافتراضي للطالب: اسم المستخدم = الكود، كلمة المرور = رقم ولي الأمر · الافتراضي لولي الأمر: <span dir="ltr" className="font-mono">p_كود_الطالب</span>، كلمة المرور = رقم ولي الأمر
            </p>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={loadAccounts} className="gap-1.5 text-xs font-bold">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث</span>
        </Button>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end bg-[#F8FAFF] dark:bg-white/5 p-4 rounded-2xl border border-[#E6ECF5] dark:border-[#1C2541]">
        <div className="space-y-1">
          <label className="text-xs font-bold text-[#0C1B3A] dark:text-slate-200">الدور</label>
          <select
            value={role}
            onChange={(e) => {
              const next = e.target.value as typeof role;
              setRole(next);
              applyDefaults(next, studentCode, guardianPhone);
            }}
            className="w-full h-10 px-3 rounded-xl border border-[#DCE6F5] bg-white dark:bg-background text-xs font-bold"
          >
            <option value="STUDENT">طالب</option>
            <option value="PARENT">ولي أمر</option>
            <option value="RECEPTIONIST">مساعد استقبال</option>
            <option value="ACCOUNTANT">محاسب</option>
            <option value="BRANCH_MANAGER">مدير فرع</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-bold text-[#0C1B3A] dark:text-slate-200">الاسم الكامل *</label>
          <input
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="مثال: عمر أحمد"
            className="w-full h-10 px-3 rounded-xl border border-[#DCE6F5] bg-white dark:bg-background text-xs"
          />
        </div>

        {(role === 'STUDENT' || role === 'PARENT') && (
          <>
            <div className="space-y-1">
              <label className="text-xs font-bold text-[#0C1B3A] dark:text-slate-200">كود الطالب</label>
              <input
                dir="ltr"
                value={studentCode}
                onChange={(e) => {
                  setStudentCode(e.target.value);
                  applyDefaults(role, e.target.value, guardianPhone);
                }}
                placeholder="STD-1001"
                className="w-full h-10 px-3 rounded-xl border border-[#DCE6F5] bg-white dark:bg-background text-xs font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-[#0C1B3A] dark:text-slate-200">رقم ولي الأمر</label>
              <input
                dir="ltr"
                value={guardianPhone}
                onChange={(e) => {
                  setGuardianPhone(e.target.value);
                  applyDefaults(role, studentCode, e.target.value);
                }}
                placeholder="01012345678"
                className="w-full h-10 px-3 rounded-xl border border-[#DCE6F5] bg-white dark:bg-background text-xs font-mono"
              />
            </div>
          </>
        )}

        <div className="space-y-1">
          <label className="text-xs font-bold text-[#0C1B3A] dark:text-slate-200">اسم المستخدم *</label>
          <input
            required
            dir="ltr"
            value={username}
            onChange={(e) => setUsername(e.target.value.toLowerCase())}
            placeholder="username"
            className="w-full h-10 px-3 rounded-xl border border-[#DCE6F5] bg-white dark:bg-background text-xs font-mono"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-bold text-[#0C1B3A] dark:text-slate-200">كلمة المرور *</label>
          <div className="relative">
            <input
              required
              dir="ltr"
              type={showPass ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              placeholder="6 أحرف فأكثر"
              className="w-full h-10 px-3 pl-9 rounded-xl border border-[#DCE6F5] bg-white dark:bg-background text-xs font-mono"
            />
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#53627C]"
              aria-label="إظهار أو إخفاء كلمة المرور"
            >
              {showPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <div className={role === 'STUDENT' || role === 'PARENT' ? 'md:col-span-6 flex justify-end' : ''}>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 h-10 px-6 rounded-xl bg-gradient-to-l from-[#1D56F0] to-[#1657F6] hover:from-[#1649D6] hover:to-[#0F46D4] text-white text-xs font-bold shadow-[0_6px_14px_-4px_rgba(22,87,246,0.45)] disabled:opacity-60"
          >
            <UserPlus className="w-4 h-4" />
            <span>{busy ? 'جارٍ الحفظ...' : 'إنشاء / تحديث الحساب'}</span>
          </button>
        </div>
      </form>

      {accounts.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs border-separate border-spacing-y-1">
            <thead>
              <tr className="bg-[#EEF2FB] dark:bg-white/5 text-[#0C1B3A] dark:text-slate-200 font-extrabold">
                <th className="py-2.5 px-3 rounded-r-xl">الاسم</th>
                <th className="py-2.5 px-3">اسم المستخدم</th>
                <th className="py-2.5 px-3">الدور</th>
                <th className="py-2.5 px-3 rounded-l-xl">كود الطالب / هاتف ولي الأمر</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F7] dark:divide-[#1C2541]">
              {accounts.map((acc) => (
                <tr key={acc.username}>
                  <td className="py-2.5 px-3 font-bold text-[#0C1B3A] dark:text-white">{acc.displayName}</td>
                  <td className="py-2.5 px-3 font-mono font-bold text-[#1657F6]" dir="ltr">{acc.username}</td>
                  <td className="py-2.5 px-3">
                    <Badge variant="outline" className="text-[10px]">
                      <ShieldCheck className="w-3 h-3 ml-1" />
                      {ROLE_LABELS[acc.role] || acc.role}
                    </Badge>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[#53627C]">
                    {[acc.studentCode, acc.guardianPhone].filter(Boolean).join(' • ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
