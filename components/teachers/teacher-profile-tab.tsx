'use client';

import React, { useEffect, useState } from 'react';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  linkWithPopup,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  updatePassword,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  AlertCircle,
  AtSign,
  BadgeCheck,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  Edit3,
  KeyRound,
  Layers,
  Lock,
  Mail,
  Phone,
  Shield,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  authorizedFetch,
  getFirebaseClientServices,
  syncServerAuthSession,
} from '@/lib/firebase/client';
import { TEACHER_PERMISSIONS, type TeacherPermission } from '@/lib/teachers/profile';
import type { TeacherPortalData } from '@/lib/firebase/teacher-service';
import { AvatarCropperModal } from './avatar-cropper-modal';

const STAGE_LABELS: Record<string, string> = {
  primary: 'المرحلة الابتدائية',
  preparatory: 'المرحلة الإعدادية',
  secondary: 'المرحلة الثانوية',
  kindergarten: 'رياض الأطفال',
};

const MODEL_LABELS: Record<string, string> = {
  center: 'نسبة من اشتراك السنتر',
  fixed_session: 'أجر ثابت للحصة',
  private: 'حصة / مجموعة خاصة',
  per_attendee: 'حساب بالحضور لكل طالب',
};

function mapFirebaseSecurityError(err: unknown, fallback: string): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
    return 'كلمة المرور الحالية غير صحيحة.';
  }
  if (code === 'auth/weak-password') {
    return 'كلمة المرور الجديدة ضعيفة. استخدم 8 أحرف على الأقل مع أرقام أو رموز.';
  }
  if (code === 'auth/requires-recent-login') {
    return 'لأسباب أمنية، يرجى إعادة تأكيد تسجيل الدخول ثم المحاولة فوراً.';
  }
  if (code === 'auth/credential-already-in-use' || code === 'auth/email-already-in-use') {
    return 'حساب Google هذا مرتبط بحساب آخر بالفعل ولا يمكن تكراره.';
  }
  if (code === 'auth/provider-already-linked') {
    return 'حساب Google مرتبط بهذا الحساب بالفعل.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'تم إغلاق نافذة Google قبل إتمام الربط.';
  }
  if (code === 'auth/network-request-failed') {
    return 'تعذّر الاتصال بخدمة المصادقة. تأكد من اتصالك بالإنترنت.';
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

export interface TeacherProfileTabProps {
  centerSlug: string;
  centerName: string;
  portal: TeacherPortalData;
  firebaseUser: FirebaseUser | null;
  onRefreshPortal: () => Promise<void> | void;
}

export function TeacherProfileTab({
  centerSlug,
  centerName,
  portal,
  firebaseUser,
  onRefreshPortal,
}: TeacherProfileTabProps) {
  const { teacher } = portal;

  const [avatarOpen, setAvatarOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [usernameModalOpen, setUsernameModalOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);

  // Personal Profile edit form state
  const [fullName, setFullName] = useState(teacher.fullName);
  const [phone, setPhone] = useState(teacher.phone || '');
  const [phone2, setPhone2] = useState(teacher.phone2 || '');
  const [email, setEmail] = useState(teacher.email || '');
  const [bio, setBio] = useState(teacher.bio || '');
  const [stages, setStages] = useState<string[]>(teacher.stages ?? []);
  const [subjectIds, setSubjectIds] = useState<string[]>(teacher.subjectIds ?? []);
  const [specialtiesText, setSpecialtiesText] = useState((teacher.specialties ?? []).join('، '));
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Username change state
  const [newUsername, setNewUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [usernameBusy, setUsernameBusy] = useState(false);
  const [usernameFeedback, setUsernameFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Google account state
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleFeedback, setGoogleFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setFullName(teacher.fullName);
    setPhone(teacher.phone || '');
    setPhone2(teacher.phone2 || '');
    setEmail(teacher.email || '');
    setBio(teacher.bio || '');
    setStages(teacher.stages ?? []);
    setSubjectIds(teacher.subjectIds ?? []);
    setSpecialtiesText((teacher.specialties ?? []).join('، '));
  }, [teacher]);

  const providerIds = new Set(firebaseUser?.providerData?.map((p) => p.providerId) ?? []);
  const hasPasswordProvider = providerIds.has('password');
  const hasGoogleProvider = providerIds.has('google.com') || Boolean(teacher.linkedGoogleEmail);
  const linkedGoogleEmail =
    firebaseUser?.providerData?.find((p) => p.providerId === 'google.com')?.email ||
    teacher.linkedGoogleEmail ||
    null;

  const availableStageOptions =
    teacher.availableStages && teacher.availableStages.length > 0
      ? teacher.availableStages
      : [
          { id: 'primary', nameAr: STAGE_LABELS.primary },
          { id: 'preparatory', nameAr: STAGE_LABELS.preparatory },
          { id: 'secondary', nameAr: STAGE_LABELS.secondary },
        ];

  const availableSubjectOptions = teacher.availableSubjects ?? [];

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileMsg(null);
    setProfileBusy(true);
    try {
      const specialties = specialtiesText
        .split(/[،,]+/)
        .map((item) => item.trim())
        .filter(Boolean);

      const res = await authorizedFetch(`/api/teacher/${centerSlug}/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim(),
          phone2: phone2.trim(),
          email: email.trim() || null,
          bio: bio.trim() || null,
          stages,
          subjectIds,
          specialties,
          version: teacher.version,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'تعذّر حفظ تعديلات الملف الشخصي');
      }
      setProfileMsg({ type: 'ok', text: 'تم حفظ بيانات الملف الشخصي بنجاح.' });
      setEditOpen(false);
      await onRefreshPortal();
    } catch (err) {
      setProfileMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذّر حفظ التعديلات',
      });
    } finally {
      setProfileBusy(false);
    }
  }

  async function checkUsernameAvailability(candidate: string) {
    const clean = candidate.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(clean) || clean === (teacher.username || '').toLowerCase()) {
      setUsernameStatus('idle');
      return;
    }
    setUsernameStatus('checking');
    try {
      const res = await authorizedFetch(
        `/api/center/${centerSlug}/teachers/check-username?username=${encodeURIComponent(clean)}`
      );
      const data = (await res.json().catch(() => ({}))) as { available?: boolean };
      setUsernameStatus(data.available ? 'available' : 'taken');
    } catch {
      setUsernameStatus('idle');
    }
  }

  async function handleUsernameSubmit(e: React.FormEvent) {
    e.preventDefault();
    setUsernameFeedback(null);
    setUsernameBusy(true);
    try {
      const res = await authorizedFetch(`/api/teacher/${centerSlug}/account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'changeUsername',
          newUsername: newUsername.trim().toLowerCase(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; username?: string; error?: string };
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'تعذّر تغيير اسم المستخدم');
      }
      setUsernameFeedback({
        type: 'ok',
        text: `تم تحديث اسم المستخدم إلى "${data.username}" بنجاح مع الحفاظ على الحساب الحالي.`,
      });
      setNewUsername('');
      setUsernameStatus('idle');
      setUsernameModalOpen(false);
      await onRefreshPortal();
    } catch (err) {
      setUsernameFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذّر تغيير اسم المستخدم',
      });
    } finally {
      setUsernameBusy(false);
    }
  }

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPasswordFeedback(null);
    if (newPassword.length < 8) {
      setPasswordFeedback({ type: 'err', text: 'كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({ type: 'err', text: 'تأكيد كلمة المرور غير متطابق.' });
      return;
    }

    const services = getFirebaseClientServices();
    const user = services?.auth.currentUser;
    if (!user) {
      setPasswordFeedback({ type: 'err', text: 'يرجى تحديث الصفحة لإعادة تحميل جلسة المصادقة.' });
      return;
    }

    setPasswordBusy(true);
    try {
      if (hasPasswordProvider) {
        if (!currentPassword) {
          throw new Error('أدخل كلمة المرور الحالية لإتمام إعادة التحقق.');
        }
        const credentialEmail = user.email || '';
        if (!credentialEmail) {
          throw new Error('تعذّر تحديد معرف المصادقة المحلي لهذا الحساب.');
        }
        const cred = EmailAuthProvider.credential(credentialEmail, currentPassword);
        await reauthenticateWithCredential(user, cred);
        await updatePassword(user, newPassword);
      } else {
        // Secure password setup for Google-only account (preserving same UID)
        const googleProvider = new GoogleAuthProvider();
        await reauthenticateWithPopup(user, googleProvider);
        const targetEmail = user.email || linkedGoogleEmail || '';
        if (!targetEmail) {
          throw new Error('لا يوجد بريد إلكتروني مرتبط لإعداد كلمة المرور.');
        }
        const emailCred = EmailAuthProvider.credential(targetEmail, newPassword);
        await linkWithCredential(user, emailCred);
      }

      const freshToken = await user.getIdToken(true);
      await syncServerAuthSession(freshToken);

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordModalOpen(false);
      setPasswordFeedback({
        type: 'ok',
        text: hasPasswordProvider
          ? 'تم تغيير كلمة المرور بنجاح مع الإبقاء على جلستك الحالية آمنة.'
          : 'تم إعداد كلمة مرور محلية لحسابك بنجاح دون تغيير معرف الحساب.',
      });
    } catch (err) {
      setPasswordFeedback({
        type: 'err',
        text: mapFirebaseSecurityError(err, 'تعذّر تحديث كلمة المرور'),
      });
    } finally {
      setPasswordBusy(false);
    }
  }

  async function handleLinkGoogle() {
    setGoogleFeedback(null);
    const services = getFirebaseClientServices();
    const user = services?.auth.currentUser;
    if (!user) {
      setGoogleFeedback({ type: 'err', text: 'تأكد من نشاط الجلسة ثم أعد المحاولة.' });
      return;
    }
    setGoogleBusy(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const prevUid = user.uid;
      const result = await linkWithPopup(user, provider);
      if (result.user.uid !== prevUid) {
        throw new Error('حدث تعارض في معرف الحساب أثناء الربط.');
      }
      const googleEmail =
        result.user.providerData.find((p) => p.providerId === 'google.com')?.email ||
        result.user.email ||
        '';
      const freshToken = await result.user.getIdToken(true);
      await syncServerAuthSession(freshToken);

      const res = await authorizedFetch(`/api/teacher/${centerSlug}/account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'syncGoogleLink', googleEmail }),
      });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; linkedGoogleEmail?: string; error?: string };
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'تعذّر حفظ ارتباط حساب Google في قاعدة البيانات');
      }
      setGoogleFeedback({
        type: 'ok',
        text: `تم ربط حساب Google (${data.linkedGoogleEmail || googleEmail}) بنجاح بنفس الحساب.`,
      });
      await onRefreshPortal();
    } catch (err) {
      setGoogleFeedback({
        type: 'err',
        text: mapFirebaseSecurityError(err, 'تعذّر ربط حساب Google'),
      });
    } finally {
      setGoogleBusy(false);
    }
  }

  const resolvedAvatar = teacher.avatarUrl || teacher.avatarData || null;

  return (
    <div className="space-y-6">
      {/* Personal Profile Card */}
      <Card className="overflow-hidden border border-border">
        <div className="bg-gradient-to-l from-brand-cyan-500/12 via-brand-navy-900/5 to-transparent p-6 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="relative group">
              {resolvedAvatar ? (
                <img
                  src={resolvedAvatar}
                  alt={teacher.fullName}
                  className="w-20 h-20 rounded-2xl object-cover border-2 border-brand-cyan-500/40 shadow-md"
                />
              ) : (
                <div className="w-20 h-20 rounded-2xl bg-brand-cyan-500/15 text-brand-cyan-600 flex items-center justify-center border border-brand-cyan-500/30 text-2xl font-black">
                  {teacher.fullName.trim().charAt(0) || 'م'}
                </div>
              )}
              <button
                type="button"
                onClick={() => setAvatarOpen(true)}
                aria-label="تعديل الصورة الشخصية"
                className="absolute -bottom-2 -left-2 h-8 w-8 rounded-xl bg-brand-cyan-600 text-white shadow-md hover:bg-brand-cyan-500 flex items-center justify-center transition-transform hover:scale-105"
              >
                <Camera className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-black text-foreground">{teacher.fullName}</h2>
                <Badge variant={teacher.active ? 'success' : 'outline'}>
                  <BadgeCheck className="w-3.5 h-3.5 ml-1" />
                  {teacher.active ? 'حساب معلم مفعّل' : 'غير مفعّل'}
                </Badge>
              </div>
              <p className="text-xs font-medium text-muted-foreground">
                {centerName} · {teacher.username ? `@${teacher.username}` : 'بدون اسم مستخدم محلي'}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => setAvatarOpen(true)}
                  className="text-xs font-bold text-brand-cyan-600 hover:underline"
                >
                  {resolvedAvatar ? 'تغيير أو قص الصورة' : 'رفع صورة شخصية'}
                </button>
              </div>
            </div>
          </div>

          <Button type="button" variant="cyan" onClick={() => setEditOpen(true)}>
            <Edit3 className="w-4 h-4 ml-2" />
            تعديل الملف الشخصي
          </Button>
        </div>

        <div className="p-6 space-y-5">
          {profileMsg && (
            <div
              role="status"
              className={`rounded-2xl px-4 py-3 text-sm font-bold flex items-center gap-2 border ${
                profileMsg.type === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-600'
              }`}
            >
              {profileMsg.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              <span>{profileMsg.text}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-border bg-muted/25 p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                <UserIcon className="w-3.5 h-3.5 text-brand-cyan-500" />
                الاسم الكامل
              </div>
              <p className="text-sm font-black text-foreground">{teacher.fullName}</p>
            </div>

            <div className="rounded-2xl border border-border bg-muted/25 p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                <Phone className="w-3.5 h-3.5 text-brand-cyan-500" />
                رقم الهاتف الأساسي
              </div>
              <p className="text-sm font-bold text-foreground" dir="ltr">
                {teacher.phone || 'غير مسجل'}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-muted/25 p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                <Phone className="w-3.5 h-3.5 text-brand-cyan-500" />
                رقم الهاتف الإضافي
              </div>
              <p className="text-sm font-bold text-foreground" dir="ltr">
                {teacher.phone2 || 'غير مسجل'}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-muted/25 p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                <Mail className="w-3.5 h-3.5 text-brand-cyan-500" />
                البريد الإلكتروني
              </div>
              <p className="text-sm font-bold text-foreground truncate" dir="ltr">
                {teacher.email || linkedGoogleEmail || 'غير مسجل'}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-muted/25 p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                <AtSign className="w-3.5 h-3.5 text-brand-cyan-500" />
                اسم المستخدم
              </div>
              <p className="text-sm font-bold text-foreground" dir="ltr">
                {teacher.username || '—'}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-muted/25 p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                <ShieldCheck className="w-3.5 h-3.5 text-brand-cyan-500" />
                بيانات الحساب والمعرف
              </div>
              <p className="text-xs font-semibold text-foreground truncate" dir="ltr">
                ID: {teacher.id}
              </p>
              <p className="text-[11px] text-muted-foreground">
                الحالة: {teacher.active ? 'مفعل' : 'موقوف'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                <Layers className="w-4 h-4 text-brand-cyan-500" />
                المراحل التعليمية
              </div>
              <div className="flex flex-wrap gap-2">
                {(teacher.stages ?? []).length > 0 ? (
                  (teacher.stages ?? []).map((stId) => {
                    const found = availableStageOptions.find((opt) => opt.id === stId);
                    return (
                      <Badge key={stId} variant="navy">
                        {found?.nameAr || STAGE_LABELS[stId] || stId}
                      </Badge>
                    );
                  })
                ) : (
                  <span className="text-xs text-muted-foreground">لم تُحدد مراحل تعليمية بعد</span>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                <BookOpen className="w-4 h-4 text-brand-cyan-500" />
                المواد الدراسية والتخصصات
              </div>
              <div className="flex flex-wrap gap-2">
                {teacher.subjects && teacher.subjects.length > 0 ? (
                  teacher.subjects.map((sub) => (
                    <Badge key={sub.id} variant="default" className="bg-brand-cyan-500/15 text-brand-cyan-700 dark:text-brand-cyan-300 border-brand-cyan-500/30">
                      {sub.nameAr}
                    </Badge>
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground">لا توجد مواد محددة</span>
                )}
                {(teacher.specialties ?? []).map((spec) => (
                  <Badge key={spec} variant="outline">
                    <Sparkles className="w-3 h-3 ml-1 text-brand-cyan-500" />
                    {spec}
                  </Badge>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-1.5">
            <div className="text-xs font-bold text-muted-foreground">نبذة تعريفية عن المعلم</div>
            <p className="text-sm leading-relaxed text-foreground/90 whitespace-pre-line">
              {teacher.bio || 'لم يضف المعلم نبذة تعريفية بعد. اضغط "تعديل الملف الشخصي" لإضافتها.'}
            </p>
          </div>
        </div>
      </Card>

      {/* Account & Security Settings */}
      <Card className="p-6 space-y-5 border border-border">
        <div className="flex items-center justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-center gap-3">
            <span className="h-10 w-10 rounded-xl bg-brand-navy-900/10 dark:bg-brand-cyan-500/15 text-brand-cyan-600 flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-lg font-black text-foreground">إعدادات الحساب والأمان</h3>
              <p className="text-xs text-muted-foreground">
                إدارة اسم المستخدم، كلمة المرور، وربط حساب Google مع الحفاظ على نفس المعرّف الآمن
              </p>
            </div>
          </div>
        </div>

        {(usernameFeedback || passwordFeedback || googleFeedback) && (
          <div className="space-y-2">
            {[usernameFeedback, passwordFeedback, googleFeedback].filter(Boolean).map((fb, idx) => (
              <div
                key={idx}
                role="status"
                className={`rounded-xl px-4 py-2.5 text-xs font-bold flex items-center gap-2 border ${
                  fb!.type === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-500/10 border-red-500/30 text-red-600'
                }`}
              >
                {fb!.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                <span>{fb!.text}</span>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Username */}
          <div className="rounded-2xl border border-border bg-muted/20 p-4 flex flex-col justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                <AtSign className="w-4 h-4 text-brand-cyan-500" />
                اسم المستخدم الحالي
              </div>
              <p className="text-sm font-black text-foreground" dir="ltr">
                {teacher.username || 'غير مفعّل باسم مستخدم'}
              </p>
              <p className="text-[11px] text-muted-foreground">
                يتم التحقق ذريًا من عدم تكراره وتحديث خريطة الدخول دون إنشاء حساب جديد.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setUsernameFeedback(null);
                setNewUsername(teacher.username || '');
                setUsernameModalOpen(true);
              }}
            >
              تغيير اسم المستخدم
            </Button>
          </div>

          {/* Password */}
          <div className="rounded-2xl border border-border bg-muted/20 p-4 flex flex-col justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                <KeyRound className="w-4 h-4 text-brand-cyan-500" />
                {hasPasswordProvider ? 'كلمة المرور' : 'كلمة مرور محلية (اختياري)'}
              </div>
              <p className="text-sm font-bold text-foreground">
                {hasPasswordProvider ? 'مفعّلة ومحمية عبر Firebase Auth' : 'حساب مرتبط عبر Google فقط'}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {hasPasswordProvider
                  ? 'يتطلب إعادة التحقق بكلمة المرور الحالية ولا تُخزن كلمة المرور في قاعدة البيانات.'
                  : 'يمكنك إعداد كلمة مرور محلية إضافية بعد إعادة التحقق بحساب Google.'}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPasswordFeedback(null);
                setCurrentPassword('');
                setNewPassword('');
                setConfirmPassword('');
                setPasswordModalOpen(true);
              }}
            >
              {hasPasswordProvider ? 'تغيير كلمة المرور' : 'إعداد كلمة مرور محلية'}
            </Button>
          </div>

          {/* Google Account */}
          <div className="rounded-2xl border border-border bg-muted/20 p-4 flex flex-col justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                <Mail className="w-4 h-4 text-brand-cyan-500" />
                حساب Google المرتبط
              </div>
              <p className="text-sm font-bold text-foreground truncate" dir="ltr">
                {hasGoogleProvider ? linkedGoogleEmail || 'مرتبط بحساب Google' : 'غير مرتبط بعد'}
              </p>
              <p className="text-[11px] text-muted-foreground">
                يسمح بتسجيل الدخول السريع عبر Google دون تغيير Firebase UID الخاص بك.
              </p>
            </div>
            {hasGoogleProvider ? (
              <Badge variant="success" className="w-fit py-1.5 px-3">
                <CheckCircle2 className="w-3.5 h-3.5 ml-1" />
                حساب Google مرتبط ومؤكد
              </Badge>
            ) : (
              <Button type="button" variant="outline" onClick={handleLinkGoogle} disabled={googleBusy}>
                {googleBusy ? 'جارٍ الربط...' : 'ربط حساب Google'}
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Read-only Permissions & Center Agreements */}
      <Card className="p-6 space-y-5 border border-border bg-muted/10">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-center gap-3">
            <span className="h-10 w-10 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-lg font-black text-foreground">الصلاحيات المعتمدة</h3>
              <p className="text-xs text-muted-foreground">
                بيانات إدارية ومالية للقراءة فقط — لا يمكن تعديل الصلاحيات أو نسب المحاسبة أو المجموعات المسندة إلا من إدارة السنتر
              </p>
            </div>
          </div>
          <Badge variant="outline" className="gap-1.5">
            <Shield className="w-3.5 h-3.5" />
            للقراءة فقط (Read Only)
          </Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {(Object.keys(TEACHER_PERMISSIONS) as TeacherPermission[]).map((perm) => {
            const granted = teacher.permissions.includes(perm);
            return (
              <div
                key={perm}
                className={`rounded-2xl border p-3.5 flex items-center justify-between ${
                  granted ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-border bg-background/60 opacity-75'
                }`}
              >
                <span className="text-sm font-bold text-foreground">{TEACHER_PERMISSIONS[perm]}</span>
                <Badge variant={granted ? 'success' : 'outline'}>
                  {granted ? 'مفعّلة' : 'غير ممنوحة'}
                </Badge>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          <div className="rounded-2xl border border-border bg-background/70 p-4 space-y-2">
            <div className="text-xs font-bold text-muted-foreground">اتفاقات المحاسبة المعتمدة (للقراءة فقط)</div>
            {teacher.contracts && teacher.contracts.length > 0 ? (
              <div className="space-y-1.5">
                {teacher.contracts.map((c, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs font-semibold border-b border-border/50 pb-1.5 last:border-none">
                    <span>{STAGE_LABELS[c.level] || c.level}</span>
                    <span className="text-brand-cyan-600 font-bold">
                      {MODEL_LABELS[c.model] || c.model}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">تطبق تسعيرات كل مجموعة وفق إعدادات إدارة السنتر.</p>
            )}
          </div>

          <div className="rounded-2xl border border-border bg-background/70 p-4 space-y-2">
            <div className="text-xs font-bold text-muted-foreground">المجموعات المسندة إداريًا (للقراءة فقط)</div>
            {portal.assignedGroups.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {portal.assignedGroups.map((g) => (
                  <Badge key={g.id} variant="cyan">
                    {g.name} ({g.studentCount} طالب)
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">لا توجد مجموعات مسندة حاليًا. يتم الإسناد من إدارة السنتر.</p>
            )}
          </div>
        </div>
      </Card>

      {/* Avatar Cropper Modal */}
      <AvatarCropperModal
        open={avatarOpen}
        centerSlug={centerSlug}
        currentAvatarUrl={resolvedAvatar}
        teacherName={teacher.fullName}
        onClose={() => setAvatarOpen(false)}
        onSuccess={async () => {
          setProfileMsg({ type: 'ok', text: 'تم حفظ الصورة الشخصية وتحديثها عبر النظام.' });
          await onRefreshPortal();
        }}
      />

      {/* Profile Editing Modal */}
      {editOpen && (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label="تعديل الملف الشخصي"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
        >
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-3xl border border-border bg-card text-card-foreground shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-border px-6 py-4 bg-muted/40">
              <div>
                <h3 className="text-lg font-black text-foreground">تعديل الملف الشخصي</h3>
                <p className="text-xs text-muted-foreground">تحديث بياناتك الشخصية والمهنية المعتمدة</p>
              </div>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                aria-label="إغلاق"
                className="h-9 w-9 rounded-xl hover:bg-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-foreground">الاسم الكامل *</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full h-11 rounded-xl border border-input bg-background px-3 text-sm font-semibold"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-foreground">البريد الإلكتروني للتواصل</span>
                  <input
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="teacher@example.com"
                    className="w-full h-11 rounded-xl border border-input bg-background px-3 text-sm font-semibold"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-foreground">رقم الهاتف الأساسي *</span>
                  <input
                    type="tel"
                    dir="ltr"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full h-11 rounded-xl border border-input bg-background px-3 text-sm font-semibold"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-foreground">رقم الهاتف الإضافي</span>
                  <input
                    type="tel"
                    dir="ltr"
                    value={phone2}
                    onChange={(e) => setPhone2(e.target.value)}
                    placeholder="اختياري"
                    className="w-full h-11 rounded-xl border border-input bg-background px-3 text-sm font-semibold"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-bold text-foreground block">المراحل التعليمية</span>
                <div className="flex flex-wrap gap-2">
                  {availableStageOptions.map((st) => {
                    const selected = stages.includes(st.id);
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() =>
                          setStages((prev) =>
                            prev.includes(st.id) ? prev.filter((item) => item !== st.id) : [...prev, st.id]
                          )
                        }
                        className={`rounded-xl px-3 py-1.5 text-xs font-bold border transition-colors ${
                          selected
                            ? 'bg-brand-cyan-600 text-white border-brand-cyan-600'
                            : 'bg-background text-muted-foreground border-border hover:text-foreground'
                        }`}
                      >
                        {st.nameAr}
                      </button>
                    );
                  })}
                </div>
              </div>

              {availableSubjectOptions.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-bold text-foreground block">المواد الدراسية</span>
                  <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto p-2 rounded-2xl border border-border bg-muted/20">
                    {availableSubjectOptions.map((sub) => {
                      const selected = subjectIds.includes(sub.id);
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() =>
                            setSubjectIds((prev) =>
                              prev.includes(sub.id) ? prev.filter((item) => item !== sub.id) : [...prev, sub.id]
                            )
                          }
                          className={`rounded-xl px-3 py-1.5 text-xs font-bold border transition-colors ${
                            selected
                              ? 'bg-brand-cyan-600 text-white border-brand-cyan-600'
                              : 'bg-background text-muted-foreground border-border hover:text-foreground'
                          }`}
                        >
                          {sub.nameAr}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-foreground">التخصصات الدقيقة (افصل بينها بفاصلة)</span>
                <input
                  type="text"
                  value={specialtiesText}
                  onChange={(e) => setSpecialtiesText(e.target.value)}
                  placeholder="مثال: تفاضل وتكامل، جبر وهندسة فراغية، تأسيس ثانوية عامة"
                  className="w-full h-11 rounded-xl border border-input bg-background px-3 text-sm font-semibold"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-foreground">نبذة تعريفية عن المعلم</span>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="اكتب نبذة مختصرة عن خبرتك وأسلوب الشرح..."
                  className="w-full rounded-xl border border-input bg-background p-3 text-sm font-semibold"
                />
              </label>

              {profileMsg?.type === 'err' && (
                <p role="alert" className="text-xs font-bold text-red-600">
                  {profileMsg.text}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-4 bg-muted/20">
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)} disabled={profileBusy}>
                إلغاء
              </Button>
              <Button type="submit" variant="cyan" disabled={profileBusy}>
                <Check className="w-4 h-4 ml-1.5" />
                {profileBusy ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Change Username Modal */}
      {usernameModalOpen && (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label="تغيير اسم المستخدم"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
        >
          <form
            onSubmit={handleUsernameSubmit}
            className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-foreground">تغيير اسم المستخدم</h3>
              <button
                type="button"
                onClick={() => setUsernameModalOpen(false)}
                className="h-8 w-8 rounded-lg hover:bg-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-muted/40 p-3 text-xs">
              اسم المستخدم الحالي:{' '}
              <strong dir="ltr" className="text-foreground">
                {teacher.username || 'غير محدد'}
              </strong>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-foreground">اسم المستخدم الجديد</span>
              <input
                type="text"
                dir="ltr"
                required
                minLength={3}
                maxLength={32}
                value={newUsername}
                onChange={(e) => {
                  const v = e.target.value;
                  setNewUsername(v);
                  void checkUsernameAvailability(v);
                }}
                placeholder="ahmed_math2026"
                className="w-full h-11 rounded-xl border border-input bg-background px-3 text-sm font-semibold"
              />
              {usernameStatus === 'checking' && <p className="text-[11px] text-muted-foreground">جارٍ التحقق...</p>}
              {usernameStatus === 'available' && <p className="text-[11px] font-bold text-emerald-600">اسم المستخدم متاح للاستخدام.</p>}
              {usernameStatus === 'taken' && <p className="text-[11px] font-bold text-red-600">اسم المستخدم مستخدم في حساب آخر.</p>}
            </label>

            {usernameFeedback?.type === 'err' && (
              <p role="alert" className="text-xs font-bold text-red-600">
                {usernameFeedback.text}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setUsernameModalOpen(false)} disabled={usernameBusy}>
                إلغاء
              </Button>
              <Button type="submit" variant="cyan" disabled={usernameBusy || usernameStatus === 'taken'}>
                {usernameBusy ? 'جارٍ التحديث...' : 'تأكيد التغيير'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Change Password Modal */}
      {passwordModalOpen && (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label="تغيير كلمة المرور"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
        >
          <form
            onSubmit={handlePasswordSubmit}
            className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-foreground">
                {hasPasswordProvider ? 'تغيير كلمة المرور' : 'إعداد كلمة مرور محلية'}
              </h3>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                className="h-8 w-8 rounded-lg hover:bg-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {hasPasswordProvider && (
              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-foreground">كلمة المرور الحالية</span>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full h-11 rounded-xl border border-input bg-background px-3 text-sm font-semibold"
                />
              </label>
            )}

            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-foreground">كلمة المرور الجديدة (8 أحرف فأكثر)</span>
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full h-11 rounded-xl border border-input bg-background px-3 text-sm font-semibold"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-foreground">تأكيد كلمة المرور الجديدة</span>
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full h-11 rounded-xl border border-input bg-background px-3 text-sm font-semibold"
              />
            </label>

            {passwordFeedback?.type === 'err' && (
              <p role="alert" className="text-xs font-bold text-red-600">
                {passwordFeedback.text}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPasswordModalOpen(false)} disabled={passwordBusy}>
                إلغاء
              </Button>
              <Button type="submit" variant="cyan" disabled={passwordBusy}>
                {passwordBusy ? 'جارٍ التحديث...' : 'حفظ كلمة المرور'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
