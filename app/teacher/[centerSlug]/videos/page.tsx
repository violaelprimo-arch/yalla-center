'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Video,
  Plus,
  Search,
  Key,
  Trash2,
  Edit2,
  Play,
  CheckCircle2,
  Users,
  AlertTriangle,
  RefreshCw,
  ArrowRight,
  LogIn,
  ShieldAlert,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/brand/brand-logo';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { VideoEditorModal } from '@/components/videos/video-editor-modal';
import { CodeGeneratorModal } from '@/components/videos/code-generator-modal';
import { YouTubePlayer } from '@/components/videos/youtube-player';
import { useFirebaseAuthSession } from '@/lib/firebase/client';
import { getVideoAuthHeaders } from '@/lib/videos/client';
import type { EducationalVideo, VideoCreateInput } from '@/lib/videos/types';

interface VerifiedTeacherSession {
  uid: string;
  displayName: string;
  role: string;
  tenantNameAr?: string;
}

export default function TeacherVideosPage({
  params,
}: {
  params: { centerSlug: string };
}) {
  const { centerSlug } = params;
  const auth = useFirebaseAuthSession();
  const authToken = auth.idToken;

  const [sessionState, setSessionState] = useState<'loading' | 'unauthenticated' | 'unauthorized' | 'ready' | 'error'>('loading');
  const [teacherSession, setTeacherSession] = useState<VerifiedTeacherSession | null>(null);
  const [sessionError, setSessionError] = useState('');

  const [videos, setVideos] = useState<EducationalVideo[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('all');

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingVideo, setEditingVideo] = useState<EducationalVideo | null>(null);
  const [codeModalVideo, setCodeModalVideo] = useState<EducationalVideo | null>(null);
  const [playerVideo, setPlayerVideo] = useState<EducationalVideo | null>(null);
  const [error, setError] = useState('');

  // Verify teacher identity and membership via /api/auth/me (NEVER relies on TenantProvider or default center)
  useEffect(() => {
    if (auth.loading) {
      setSessionState('loading');
      return;
    }
    if (!authToken) {
      setTeacherSession(null);
      setSessionState('unauthenticated');
      return;
    }

    const controller = new AbortController();
    setSessionState('loading');
    setSessionError('');

    fetch('/api/auth/me', {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${authToken}` },
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (!res.ok || !data?.authenticated || !data?.user) {
          setSessionError(data?.error || 'يرجى تسجيل الدخول بحساب معلم معتمد');
          setSessionState('unauthenticated');
          return;
        }
        const role = String(data.user.role || '');
        const userTenantSlug = data.tenant?.slug ? String(data.tenant.slug) : '';
        const isAllowedRole = role === 'TEACHER' || role === 'PLATFORM_OWNER' || role === 'CENTER_ADMIN';
        const isAllowedTenant = role === 'PLATFORM_OWNER' || !userTenantSlug || userTenantSlug === centerSlug;

        if (!isAllowedRole || !isAllowedTenant) {
          setSessionError('هذا الحساب غير مخوّل لإدارة فيديوهات هذا السنتر.');
          setSessionState('unauthorized');
          return;
        }

        setTeacherSession({
          uid: String(data.user.uid),
          displayName: String(data.user.displayName || 'المعلم'),
          role,
          tenantNameAr: data.tenant?.nameAr ? String(data.tenant.nameAr) : undefined,
        });
        setSessionState('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSessionError('تعذّر التحقق من الجلسة الحالية. يرجى إعادة المحاولة.');
          setSessionState('error');
        }
      });

    return () => controller.abort();
  }, [auth.loading, authToken, centerSlug]);

  const fetchVideos = useCallback(async () => {
    if (!authToken || sessionState !== 'ready') return;
    try {
      setLoading(true);
      setError('');
      const headers = await getVideoAuthHeaders(authToken);
      const res = await fetch(`/api/center/${encodeURIComponent(centerSlug)}/videos`, {
        headers,
        cache: 'no-store',
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setVideos(data.videos || []);
      } else {
        setError(data?.error || 'تعذّر جلب الفيديوهات');
      }
    } catch {
      setError('تعذّر الاتصال بخدمة الفيديوهات');
    } finally {
      setLoading(false);
    }
  }, [centerSlug, authToken, sessionState]);

  useEffect(() => {
    if (sessionState === 'ready') {
      void fetchVideos();
    }
  }, [sessionState, fetchVideos]);

  const handleSaveVideo = async (input: VideoCreateInput) => {
    if (!teacherSession) throw new Error('يرجى تسجيل الدخول أولاً');
    const isEdit = Boolean(editingVideo);
    const url = isEdit
      ? `/api/center/${encodeURIComponent(centerSlug)}/videos/${editingVideo!.id}`
      : `/api/center/${encodeURIComponent(centerSlug)}/videos`;
    const method = isEdit ? 'PUT' : 'POST';

    const headers = await getVideoAuthHeaders(authToken, true);
    const res = await fetch(url, {
      method,
      headers,
      body: JSON.stringify({
        ...input,
        teacherName: teacherSession.displayName,
      }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'فشل حفظ الفيديو');
    }
    await fetchVideos();
  };

  const handleDeleteVideo = async (videoId: string) => {
    if (!confirm('هل أنت متأكد من رغبتك في حذف هذا الفيديو؟ سيتم إلغاء وصول الطلاب المرتبطين به.')) {
      return;
    }

    try {
      const headers = await getVideoAuthHeaders(authToken);
      const res = await fetch(`/api/center/${encodeURIComponent(centerSlug)}/videos/${videoId}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        await fetchVideos();
      } else {
        alert(data?.error || 'تعذّر حذف الفيديو');
      }
    } catch {
      alert('فشل الاتصال بالخادم لحذف الفيديو');
    }
  };

  const filteredVideos = videos.filter((v) => {
    if (selectedSubject !== 'all' && v.subjectId !== selectedSubject) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      return (
        v.title.toLowerCase().includes(q) ||
        v.subjectName.toLowerCase().includes(q) ||
        (v.unitName && v.unitName.toLowerCase().includes(q)) ||
        (v.lessonName && v.lessonName.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const totalCodesCount = videos.filter((v) => v.accessPolicy === 'requires_code').length;

  return (
    <div dir="rtl" className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link href={`/teacher/${centerSlug}`} className="inline-flex items-center shrink-0">
              <BrandLogo width={132} height={32} />
            </Link>
            <div className="h-6 w-px bg-border hidden sm:block" />
            <span className="px-2.5 py-1 rounded-full bg-brand-cyan-500/10 text-brand-cyan-600 dark:text-brand-cyan-400 border border-brand-cyan-500/20 text-xs font-bold">
              مكتبة فيديوهات المعلم
            </span>
          </div>

          <Link
            href={`/teacher/${centerSlug}`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-card hover:bg-muted text-xs font-bold text-foreground transition-colors"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span>العودة لبوابة المعلم</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-8">
        {sessionState === 'loading' && (
          <div className="py-24 text-center space-y-3">
            <div className="inline-block w-8 h-8 border-2 border-brand-cyan-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm font-bold text-muted-foreground">جارٍ التحقق من صلاحيات المعلم…</p>
          </div>
        )}

        {sessionState === 'unauthenticated' && (
          <div className="max-w-lg mx-auto card-elevated rounded-3xl border border-border bg-card p-8 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-brand-cyan-500/10 text-brand-cyan-600 flex items-center justify-center mx-auto">
              <LogIn className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-black text-foreground">تسجيل دخول المعلم مطلوب</h1>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              {sessionError || `سجّل الدخول بحساب المعلم المعتمد داخل سنتر /${centerSlug} لعرض وإدارة فيديوهاتك التعليمية فقط.`}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Link href={`/teacher/${centerSlug}`}>
                <Button variant="cyan" className="gap-2 font-bold">
                  <LogIn className="w-4 h-4" />
                  <span>دخول المعلم</span>
                </Button>
              </Link>
              <Link href={`/login?redirect=${encodeURIComponent(`/teacher/${centerSlug}/videos`)}`}>
                <Button variant="outline" className="font-bold">بوابة الدخول الموحدة</Button>
              </Link>
            </div>
          </div>
        )}

        {(sessionState === 'unauthorized' || sessionState === 'error') && (
          <div className="max-w-lg mx-auto card-elevated rounded-3xl border border-rose-500/30 bg-rose-500/5 p-8 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-black text-foreground">
              {sessionState === 'unauthorized' ? 'غير مصرح بالوصول' : 'تعذّر التحقق من الجلسة'}
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">{sessionError}</p>
            <div className="flex items-center justify-center gap-3 pt-2">
              {sessionState === 'error' ? (
                <Button variant="cyan" onClick={() => window.location.reload()} className="gap-2 font-bold">
                  <RefreshCw className="w-4 h-4" />
                  <span>إعادة المحاولة</span>
                </Button>
              ) : (
                <Link href={`/teacher/${centerSlug}`}>
                  <Button variant="outline" className="font-bold">تبديل الحساب</Button>
                </Link>
              )}
            </div>
          </div>
        )}

        {sessionState === 'ready' && teacherSession && (
          <div className="space-y-6 pb-12">
            {/* Header Banner */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-600 flex items-center justify-center">
                  <Video className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-2xl font-black text-foreground">مكتبة الفيديوهات التعليمية</h1>
                    <Badge variant="cyan">بوابة المعلم</Badge>
                  </div>
                  <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                    إدارة شروحات وحصص الفيديو المعتمدة — {teacherSession.tenantNameAr || `/${centerSlug}`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  onClick={() => {
                    setEditingVideo(null);
                    setIsEditorOpen(true);
                  }}
                  variant="cyan"
                  className="gap-2 font-bold shadow-soft-sm"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة درس فيديو جديد</span>
                </Button>
              </div>
            </div>

            {error && (
              <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 text-xs flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {error}
                </span>
                <button type="button" onClick={fetchVideos} className="underline font-bold">
                  إعادة المحاولة
                </button>
              </div>
            )}

            {/* KPI Stats HUD */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-4 rounded-2xl bg-card border border-border">
                <span className="text-xs text-muted-foreground block">إجمالي الدروس المسجلة</span>
                <span className="text-2xl font-black font-mono text-foreground mt-1 block">{videos.length}</span>
              </div>

              <div className="p-4 rounded-2xl bg-card border border-border">
                <span className="text-xs text-cyan-600 block">دروس تتطلب كود تفعيل</span>
                <span className="text-2xl font-black font-mono text-cyan-600 mt-1 block">{totalCodesCount}</span>
              </div>

              <div className="p-4 rounded-2xl bg-card border border-border">
                <span className="text-xs text-emerald-600 block">دروس منشورة ومتاحة</span>
                <span className="text-2xl font-black font-mono text-emerald-600 mt-1 block">
                  {videos.filter((v) => v.status === 'published').length}
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-card border border-border">
                <span className="text-xs text-purple-600 block">سياسة الأمان</span>
                <span className="text-xs font-bold text-foreground mt-2 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 text-purple-600" />
                  YouTube API رسمي
                </span>
              </div>
            </div>

            {/* Search & Filter Bar */}
            <div className="flex flex-col sm:flex-row items-center gap-3">
              <div className="relative flex-1 w-full">
                <Search className="w-4 h-4 text-muted-foreground absolute right-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث بعنوان الفيديو، الوحدة، المادة..."
                  className="w-full pr-10 pl-4 py-2 rounded-xl bg-card border border-border text-xs sm:text-sm text-foreground focus:outline-none focus:border-cyan-500"
                />
              </div>

              <select
                value={selectedSubject}
                onChange={(e) => setSelectedSubject(e.target.value)}
                className="px-3 py-2 rounded-xl bg-card border border-border text-xs font-bold text-foreground"
              >
                <option value="all">كل المواد</option>
                {Array.from(new Map(videos.map((v) => [v.subjectId, v.subjectName])).entries()).map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>

              <button
                onClick={fetchVideos}
                className="p-2.5 rounded-xl border border-border hover:bg-muted text-muted-foreground hover:text-foreground shrink-0 transition-colors"
                title="تحديث القائمة"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {/* Video Cards Grid */}
            {loading && videos.length === 0 ? (
              <div className="py-24 text-center">
                <div className="inline-block w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
                <p className="text-sm text-muted-foreground mt-3">جارٍ تحميل مكتبة الفيديوهات التعليمية...</p>
              </div>
            ) : filteredVideos.length === 0 ? (
              <div className="p-12 text-center rounded-2xl bg-card border border-dashed border-border space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 text-cyan-600 flex items-center justify-center mx-auto">
                  <Video className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-foreground">لا توجد دروس فيديو مطابقة</h3>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  {videos.length === 0
                    ? 'ابدأ بنشر أول درس فيديو لطلابك، مع تحديد حدود المشاهدات وتوليد أكواد التفعيل المخصصة.'
                    : 'لم نجد أي نتائج تطابق البحث الحالي.'}
                </p>
                <Button
                  onClick={() => {
                    setEditingVideo(null);
                    setIsEditorOpen(true);
                  }}
                  variant="cyan"
                  size="sm"
                  className="gap-2 font-bold mt-2"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة درس فيديو الآن</span>
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredVideos.map((video) => (
                  <div
                    key={video.id}
                    className="group bg-card border border-border hover:border-cyan-500/50 rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative aspect-video bg-black overflow-hidden cursor-pointer" onClick={() => setPlayerVideo(video)}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={video.thumbnailUrl || `https://img.youtube.com/vi/${video.youtubeVideoId}/hqdefault.jpg`}
                          alt={video.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 opacity-90 group-hover:opacity-100"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/20 flex items-center justify-center">
                          <div className="w-12 h-12 rounded-full bg-cyan-500/90 text-white flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                            <Play className="w-5 h-5 fill-white mr-0.5" />
                          </div>
                        </div>
                        <div className="absolute top-2.5 right-2.5">
                          {video.accessPolicy === 'requires_code' ? (
                            <span className="px-2 py-0.5 rounded-full bg-purple-900/90 border border-purple-500/40 text-purple-200 text-[10px] font-bold flex items-center gap-1 shadow-sm">
                              <Key className="w-3 h-3 text-purple-400" />
                              يتطلب كود
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-900/90 border border-emerald-500/40 text-emerald-200 text-[10px] font-bold flex items-center gap-1 shadow-sm">
                              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                              متاح للمجموعة
                            </span>
                          )}
                        </div>
                        <div className="absolute bottom-2.5 left-2.5 text-[10px] font-mono font-bold bg-black/70 px-2 py-0.5 rounded text-slate-300 border border-white/10">
                          الحد الأقصى: {video.maxAuthorizedViews} مشاهدات
                        </div>
                      </div>

                      <div className="p-4 space-y-2.5">
                        <div className="flex items-center gap-1.5 text-[11px] text-cyan-600 dark:text-cyan-400 font-semibold">
                          <span>{video.subjectName}</span>
                          {video.unitName && (
                            <>
                              <span>•</span>
                              <span>{video.unitName}</span>
                            </>
                          )}
                          {video.lessonName && (
                            <>
                              <span>•</span>
                              <span>{video.lessonName}</span>
                            </>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-foreground line-clamp-2 hover:text-cyan-600 transition-colors">
                          {video.title}
                        </h3>
                        {video.description && (
                          <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">{video.description}</p>
                        )}
                        <div className="flex items-center gap-2 pt-1 text-[11px] text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Users className="w-3.5 h-3.5" />
                            <span>{video.assignedGroupIds?.length || 0} مجموعات</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="p-3 bg-muted/30 border-t border-border flex items-center justify-between gap-2">
                      {video.accessPolicy === 'requires_code' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setCodeModalVideo(video)}
                          className="text-xs font-bold gap-1.5 h-8 border-purple-500/30 text-purple-600 dark:text-purple-400 hover:bg-purple-500/10"
                        >
                          <Key className="w-3.5 h-3.5" />
                          <span>إدارة الأكواد</span>
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setPlayerVideo(video)}
                          className="text-xs font-bold gap-1.5 h-8 text-cyan-600"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>معاينة الدرس</span>
                        </Button>
                      )}

                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => {
                            setEditingVideo(video);
                            setIsEditorOpen(true);
                          }}
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                          title="تعديل الفيديو"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteVideo(video.id)}
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                          title="حذف الفيديو"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <VideoEditorModal
              isOpen={isEditorOpen}
              onClose={() => setIsEditorOpen(false)}
              onSave={handleSaveVideo}
              initialVideo={editingVideo}
              teacherId={teacherSession.uid}
            />

            {codeModalVideo && (
              <CodeGeneratorModal
                isOpen={Boolean(codeModalVideo)}
                onClose={() => setCodeModalVideo(null)}
                video={codeModalVideo}
                centerSlug={centerSlug}
              />
            )}

            {playerVideo && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md" dir="rtl">
                <div className="relative w-full max-w-4xl bg-card border border-border rounded-3xl p-5 shadow-2xl space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-border">
                    <div>
                      <h3 className="text-base font-bold text-foreground">{playerVideo.title}</h3>
                      <p className="text-xs text-muted-foreground">معاينة تشغيل الدرس المعتمد</p>
                    </div>
                    <button onClick={() => setPlayerVideo(null)} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <YouTubePlayer
                    videoId={playerVideo.id}
                    youtubeVideoId={playerVideo.youtubeVideoId}
                    centerSlug={centerSlug}
                    remainingSessions={playerVideo.maxAuthorizedViews}
                    maxSessions={playerVideo.maxAuthorizedViews}
                    studentName={`${teacherSession.displayName} (معاينة)`}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
