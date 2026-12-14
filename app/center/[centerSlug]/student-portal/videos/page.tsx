'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Video,
  Play,
  Key,
  Lock,
  Eye,
  CheckCircle2,
  Clock,
  Sparkles,
  ArrowRight,
  BookOpen,
  ShieldCheck,
  AlertCircle,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useTenant } from '@/components/layout/tenant-provider';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { YouTubePlayer } from '@/components/videos/youtube-player';
import { CodeRedeemModal } from '@/components/videos/code-redeem-modal';
import { getVideoAuthHeaders } from '@/lib/videos/client';
import type { EducationalVideo, VideoStudentEntitlement } from '@/lib/videos/types';

export default function StudentVideosPage({ params }: { params: { centerSlug: string } }) {
  const { tenant, currentUser, masterData } = useTenant();
  const centerSlug = params?.centerSlug || tenant.slug;
  const authToken = masterData.auth.idToken;

  const [videos, setVideos] = useState<EducationalVideo[]>([]);
  const [entitlements, setEntitlements] = useState<Record<string, VideoStudentEntitlement>>({});
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('all');

  // Player & Redeem Modals
  const [isRedeemOpen, setIsRedeemOpen] = useState(false);
  const [activeVideo, setActiveVideo] = useState<EducationalVideo | null>(null);
  const [error, setError] = useState('');

  const fetchVideosAndEntitlements = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const headers = await getVideoAuthHeaders(authToken);
      const res = await fetch(`/api/center/${centerSlug}/videos?isPublished=true`, { headers });
      const data = await res.json();
      if (data.success) {
        setVideos(data.videos || []);
        setEntitlements(data.entitlements || {});
      } else {
        setError(data.error || 'تعذّر جلب الفيديوهات المتاحة');
      }
    } catch {
      setError('تعذّر الاتصال بخدمة الفيديوهات');
    } finally {
      setLoading(false);
    }
  }, [centerSlug, authToken]);

  useEffect(() => {
    fetchVideosAndEntitlements();
  }, [fetchVideosAndEntitlements]);

  // Extract subjects for filter
  const subjects = Array.from(
    new Set(videos.map((v) => v.subjectName).filter(Boolean))
  );

  const filteredVideos = videos.filter((v) => {
    const matchesSearch =
      v.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (v.description && v.description.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (v.teacherName && v.teacherName.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesSubject = selectedSubject === 'all' || v.subjectName === selectedSubject;
    return matchesSearch && matchesSubject;
  });

  const handleRedeemSuccess = (entitlement: VideoStudentEntitlement, video: EducationalVideo) => {
    setEntitlements((prev) => ({
      ...prev,
      [entitlement.videoId]: entitlement,
    }));
    setActiveVideo(video);
  };

  const currentEntitlement = activeVideo ? entitlements[activeVideo.id] : undefined;

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header Banner */}
      <div className="card-elevated p-6 rounded-2xl border border-brand-cyan-500/30 bg-gradient-to-r from-card to-brand-cyan-500/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-brand-cyan-500/15 border border-brand-cyan-500/30 text-brand-cyan-600 dark:text-brand-cyan-400 flex items-center justify-center font-bold text-2xl shadow-soft-sm shrink-0">
            <Video className="w-7 h-7" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-foreground">الفيديوهات والمحاضرات التعليمية</h1>
              <Badge variant="cyan" className="text-xs">LMS</Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              شاهد المحاضرات المسجلة بدقة عالية مع حماية حقوق الملكية والتحكم في مرات المشاهدة
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            onClick={() => setIsRedeemOpen(true)}
            variant="cyan"
            className="text-xs font-bold gap-2 shadow-soft-sm h-10 px-4"
          >
            <Key className="w-4 h-4" />
            <span>تفعيل كود محاضرة جديدة</span>
          </Button>

          <Link href={`/center/${centerSlug}/student-portal`}>
            <Button variant="outline" size="sm" className="text-xs gap-1 h-10">
              <span>العودة للبوابة</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </Link>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="ابحث باسم المحاضرة أو المدرس..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-3 pr-9 py-2 rounded-xl text-xs bg-card border border-border focus:outline-none focus:ring-2 focus:ring-brand-cyan-500"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto w-full sm:w-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedSubject('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
              selectedSubject === 'all'
                ? 'bg-brand-cyan-600 text-white'
                : 'bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            جميع المواد ({videos.length})
          </button>
          {subjects.map((sub) => (
            <button
              key={sub}
              type="button"
              onClick={() => setSelectedSubject(sub!)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                selectedSubject === sub
                  ? 'bg-brand-cyan-600 text-white'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              }`}
            >
              {sub}
            </button>
          ))}
        </div>
      </div>

      {/* Video Content Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-64 rounded-2xl bg-muted/40 animate-pulse border border-border" />
          ))}
        </div>
      ) : error ? (
        <div className="p-8 text-center rounded-2xl border border-destructive/20 bg-destructive/5 space-y-3">
          <AlertCircle className="w-10 h-10 text-destructive mx-auto" />
          <p className="text-sm font-bold text-destructive">{error}</p>
          <Button size="sm" variant="outline" onClick={fetchVideosAndEntitlements} className="text-xs">
            <RefreshCw className="w-3.5 h-3.5 mr-1" /> إعادة المحاولة
          </Button>
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="p-12 text-center rounded-2xl border border-border bg-card space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mx-auto text-muted-foreground">
            <Video className="w-8 h-8" />
          </div>
          <h3 className="text-base font-bold text-foreground">لا توجد محاضرات تعليمية متاحة حالياً</h3>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            إذا حصلت على كود تفعيل من معلمك، اضغط على زر تفعيل كود لبدء المشاهدة فوراً.
          </p>
          <Button onClick={() => setIsRedeemOpen(true)} variant="cyan" size="sm" className="text-xs font-bold gap-2">
            <Key className="w-3.5 h-3.5" />
            <span>تفعيل كود المشاهدة</span>
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredVideos.map((video) => {
            const ent = entitlements[video.id];
            const isUnlocked = Boolean(ent) || video.isFreePreview || video.accessPolicy === 'open_for_group';
            const remaining = ent ? Math.max(0, ent.maxSessions - ent.consumedSessions) : video.maxAuthorizedViews;
            const isExhausted = ent && remaining <= 0;

            return (
              <Card
                key={video.id}
                className="overflow-hidden border border-border hover:border-brand-cyan-500/50 transition-all flex flex-col justify-between group"
              >
                <div>
                  {/* Thumbnail / Header */}
                  <div className="relative aspect-video bg-muted overflow-hidden flex items-center justify-center">
                    {video.thumbnailUrl ? (
                      <img
                        src={video.thumbnailUrl}
                        alt={video.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center text-muted-foreground gap-1">
                        <Video className="w-10 h-10 opacity-40" />
                        <span className="text-[11px]">معاينة غير متوفرة</span>
                      </div>
                    )}

                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

                    {/* Top Badges */}
                    <div className="absolute top-3 right-3 left-3 flex items-center justify-between pointer-events-none">
                      {video.subjectName ? (
                        <Badge variant="cyan" className="text-[10px] font-bold">
                          {video.subjectName}
                        </Badge>
                      ) : <span />}

                      {video.isFreePreview ? (
                        <Badge className="bg-emerald-500/90 text-white text-[10px] font-bold">
                          معاينة مجانية
                        </Badge>
                      ) : isUnlocked ? (
                        <Badge className="bg-emerald-600 text-white text-[10px] font-bold flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>مفعّلة ({remaining} مشاهدة)</span>
                        </Badge>
                      ) : (
                        <Badge className="bg-black/60 backdrop-blur-sm text-slate-200 text-[10px] font-bold flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          <span>محمية بكود</span>
                        </Badge>
                      )}
                    </div>

                    {/* Quick Play Trigger */}
                    <button
                      type="button"
                      onClick={() => {
                        if (isExhausted) return;
                        if (isUnlocked) {
                          setActiveVideo(video);
                        } else {
                          setIsRedeemOpen(true);
                        }
                      }}
                      className="absolute inset-0 flex items-center justify-center group-hover:bg-black/30 transition-colors"
                    >
                      <div className="w-12 h-12 rounded-full bg-brand-cyan-600 text-white flex items-center justify-center shadow-soft-lg group-hover:scale-110 transition-transform">
                        {isUnlocked && !isExhausted ? (
                          <Play className="w-5 h-5 fill-white mr-0.5" />
                        ) : (
                          <Key className="w-5 h-5" />
                        )}
                      </div>
                    </button>
                  </div>

                  {/* Body Content */}
                  <CardHeader className="p-4 pb-2 space-y-1">
                    <CardTitle className="text-sm font-bold text-foreground line-clamp-1">
                      {video.title}
                    </CardTitle>
                    <p className="text-xs text-muted-foreground line-clamp-2">
                      {video.description || 'شرح شامل للمحاضرة وتطبيقاتها النموذجية.'}
                    </p>
                  </CardHeader>

                  <CardContent className="px-4 pb-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-muted-foreground text-[11px] pt-1 border-t border-border/60">
                      <span>المعلم: <strong className="text-foreground">{video.teacherName || 'مدرس المادة'}</strong></span>
                      {video.stageName && <span>{video.stageName}</span>}
                    </div>
                  </CardContent>
                </div>

                {/* Footer Action */}
                <div className="p-4 pt-0">
                  {isUnlocked && !isExhausted ? (
                    <Button
                      onClick={() => setActiveVideo(video)}
                      variant="cyan"
                      className="w-full text-xs font-bold gap-2 h-9"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>مشاهدة المحاضرة الآن</span>
                    </Button>
                  ) : isExhausted ? (
                    <Button
                      onClick={() => setIsRedeemOpen(true)}
                      variant="outline"
                      className="w-full text-xs font-bold gap-2 h-9 text-amber-500 border-amber-500/40 hover:bg-amber-500/10"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>استنفدت المشاهدات — تجديد الكود</span>
                    </Button>
                  ) : (
                    <Button
                      onClick={() => setIsRedeemOpen(true)}
                      variant="outline"
                      className="w-full text-xs font-bold gap-2 h-9 hover:bg-brand-cyan-500/10 hover:text-brand-cyan-500"
                    >
                      <Key className="w-3.5 h-3.5" />
                      <span>تفعيل الكود للبدء</span>
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Video Player Modal */}
      {activeVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md" dir="rtl">
          <div className="relative w-full max-w-4xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col">
            <div className="p-4 border-b border-border bg-muted/40 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-foreground">{activeVideo.title}</h3>
                <p className="text-[11px] text-muted-foreground">{activeVideo.teacherName} • {activeVideo.subjectName}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setActiveVideo(null)}
                className="text-xs h-8"
              >
                إغلاق المشغل
              </Button>
            </div>

            <div className="p-4 bg-black">
              <YouTubePlayer
                videoId={activeVideo.id}
                youtubeVideoId={activeVideo.youtubeVideoId}
                centerSlug={centerSlug}
                studentName={currentUser.fullName}
                studentCode={currentUser.id}
                remainingSessions={currentEntitlement ? Math.max(0, currentEntitlement.maxSessions - currentEntitlement.consumedSessions) : activeVideo.maxAuthorizedViews}
                maxSessions={currentEntitlement ? currentEntitlement.maxSessions : activeVideo.maxAuthorizedViews}
                onSessionCounted={(consumed, remaining) => {
                  setEntitlements((prev) => {
                    const existing = prev[activeVideo.id];
                    if (!existing) return { ...prev, [activeVideo.id]: {
                      id: currentUser.id + '_' + activeVideo.id, videoId: activeVideo.id,
                      studentId: currentUser.id, tenantId: tenant.id, isActive: true,
                      grantedAt: new Date().toISOString(), consumedSessions: consumed,
                      maxSessions: consumed + remaining,
                    } };
                    return {
                      ...prev,
                      [activeVideo.id]: {
                        ...existing,
                        consumedSessions: consumed,
                      },
                    };
                  });
                }}
              />
            </div>

            <div className="p-4 border-t border-border bg-muted/20 flex flex-wrap items-center justify-between text-xs gap-3">
              <div className="flex items-center gap-2 text-muted-foreground">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span>جلسة مشاهدة مؤمنة بنظام العلامة المائية المتغيرة ورصد استهلاك الحصة</span>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setActiveVideo(null)}
                className="text-xs h-8"
              >
                إنهاء المشاهدة
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Code Redeem Modal */}
      <CodeRedeemModal
        isOpen={isRedeemOpen}
        onClose={() => setIsRedeemOpen(false)}
        centerSlug={centerSlug}
        studentName={currentUser.fullName}
        onSuccess={handleRedeemSuccess}
      />
    </div>
  );
}
