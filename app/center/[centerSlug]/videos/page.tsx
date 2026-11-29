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
  ExternalLink,
  Play,
  Eye,
  CheckCircle2,
  Sparkles,
  Layers,
  Users,
  AlertTriangle,
  RefreshCw,
  BookOpen,
  ShieldCheck,
} from 'lucide-react';
import { useTenant } from '@/components/layout/tenant-provider';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { VideoEditorModal } from '@/components/videos/video-editor-modal';
import { CodeGeneratorModal } from '@/components/videos/code-generator-modal';
import { YouTubePlayer } from '@/components/videos/youtube-player';
import { getVideoAuthHeaders } from '@/lib/videos/client';
import type { EducationalVideo, VideoCreateInput } from '@/lib/videos/types';

export default function CenterVideosManagementPage() {
  const { tenant, currentUser, masterData } = useTenant();
  const centerSlug = tenant.slug;
  const authToken = masterData.auth.idToken;

  const [videos, setVideos] = useState<EducationalVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('all');

  // Modals
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingVideo, setEditingVideo] = useState<EducationalVideo | null>(null);
  const [codeModalVideo, setCodeModalVideo] = useState<EducationalVideo | null>(null);
  const [playerVideo, setPlayerVideo] = useState<EducationalVideo | null>(null);
  const [error, setError] = useState('');

  const fetchVideos = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const headers = await getVideoAuthHeaders(authToken);
      const res = await fetch(`/api/center/${centerSlug}/videos`, { headers });
      const data = await res.json();
      if (data.success) {
        setVideos(data.videos || []);
      } else {
        setError(data.error || 'تعذّر جلب الفيديوهات');
      }
    } catch {
      setError('تعذّر الاتصال بخدمة الفيديوهات');
    } finally {
      setLoading(false);
    }
  }, [centerSlug, authToken]);

  useEffect(() => {
    fetchVideos();
  }, [fetchVideos]);

  const handleSaveVideo = async (input: VideoCreateInput) => {
    const isEdit = Boolean(editingVideo);
    const url = isEdit
      ? `/api/center/${centerSlug}/videos/${editingVideo!.id}`
      : `/api/center/${centerSlug}/videos`;
    const method = isEdit ? 'PUT' : 'POST';

    const headers = await getVideoAuthHeaders(authToken, true);
    const res = await fetch(url, {
      method,
      headers,
      body: JSON.stringify({
        ...input,
        teacherName: currentUser.fullName,
      }),
    });

    const data = await res.json();
    if (!data.success) {
      throw new Error(data.error || 'فشل حفظ الفيديو');
    }
    await fetchVideos();
  };

  const handleDeleteVideo = async (videoId: string) => {
    if (!confirm('هل أنت متأكد من رغبتك في حذف هذا الفيديو؟ سيتم إلغاء وصول الطلاب المرتبطين به.')) {
      return;
    }

    try {
      const headers = await getVideoAuthHeaders(authToken);
      const res = await fetch(`/api/center/${centerSlug}/videos/${videoId}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json();
      if (data.success) {
        await fetchVideos();
      } else {
        alert(data.error || 'تعذّر حذف الفيديو');
      }
    } catch {
      alert('خطأ في الاتصال بالخادم');
    }
  };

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

  return (
    <div className="space-y-6" dir="rtl">
      {/* Top Banner */}
      <div className="card-elevated p-6 rounded-2xl border border-brand-cyan-500/30 bg-gradient-to-r from-card to-brand-cyan-500/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-brand-cyan-500/15 border border-brand-cyan-500/30 text-brand-cyan-600 dark:text-brand-cyan-400 flex items-center justify-center font-bold text-2xl shadow-soft-sm shrink-0">
            <Video className="w-7 h-7" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-foreground">إدارة الفيديوهات التعليمية (LMS)</h1>
              <Badge variant="cyan" className="text-xs">إدارة المركز</Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              مكتبة المحاضرات والدروس الرقمية، إصدار أكواد المشاهدة المشفرة، ومتابعة استهلاك الجلسات
            </p>
          </div>
        </div>

        <Button
          onClick={() => {
            setEditingVideo(null);
            setIsEditorOpen(true);
          }}
          variant="cyan"
          className="text-xs font-bold gap-2 shadow-soft-sm h-10 px-4"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة فيديو تعليمي جديد</span>
        </Button>
      </div>

      {/* KPI Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="card-elevated p-4 rounded-xl border border-border">
          <span className="text-[11px] text-muted-foreground block">إجمالي الفيديوهات</span>
          <span className="text-2xl font-black text-foreground mt-1 block">{videos.length}</span>
        </div>
        <div className="card-elevated p-4 rounded-xl border border-border">
          <span className="text-[11px] text-muted-foreground block">فيديوهات منشورة</span>
          <span className="text-2xl font-black text-emerald-500 mt-1 block">
            {videos.filter((v) => v.isPublished ?? v.status === 'published').length}
          </span>
        </div>
        <div className="card-elevated p-4 rounded-xl border border-border">
          <span className="text-[11px] text-muted-foreground block">معاينات مجانية</span>
          <span className="text-2xl font-black text-brand-cyan-500 mt-1 block">
            {videos.filter((v) => v.isFreePreview).length}
          </span>
        </div>
        <div className="card-elevated p-4 rounded-xl border border-border">
          <span className="text-[11px] text-muted-foreground block">مواد مرتبطة</span>
          <span className="text-2xl font-black text-purple-500 mt-1 block">{subjects.length}</span>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="ابحث بالعنوان أو المعلم..."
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

      {/* Videos List / Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-64 rounded-2xl bg-muted/40 animate-pulse border border-border" />
          ))}
        </div>
      ) : error ? (
        <div className="p-8 text-center rounded-2xl border border-destructive/20 bg-destructive/5 space-y-3">
          <AlertTriangle className="w-10 h-10 text-destructive mx-auto" />
          <p className="text-sm font-bold text-destructive">{error}</p>
          <Button size="sm" variant="outline" onClick={fetchVideos} className="text-xs">
            <RefreshCw className="w-3.5 h-3.5 mr-1" /> إعادة المحاولة
          </Button>
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="p-12 text-center rounded-2xl border border-border bg-card space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mx-auto text-muted-foreground">
            <Video className="w-8 h-8" />
          </div>
          <h3 className="text-base font-bold text-foreground">لا توجد فيديوهات مسجلة بعد</h3>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            أضف أول فيديو تعليمي مع رابط يوتيوب وحدد المرحلة والمادة لإصدار أكواد المشاهدة للطلاب.
          </p>
          <Button
            onClick={() => {
              setEditingVideo(null);
              setIsEditorOpen(true);
            }}
            variant="cyan"
            size="sm"
            className="text-xs font-bold gap-2"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>إضافة فيديو جديد</span>
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredVideos.map((video) => (
            <Card
              key={video.id}
              className="overflow-hidden border border-border hover:border-brand-cyan-500/50 transition-all flex flex-col justify-between group"
            >
              <div>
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

                  <div className="absolute top-3 right-3 left-3 flex items-center justify-between pointer-events-none">
                    {video.subjectName ? (
                      <Badge variant="cyan" className="text-[10px] font-bold">
                        {video.subjectName}
                      </Badge>
                    ) : <span />}

                    <div className="flex items-center gap-1">
                      {video.isFreePreview && (
                        <Badge className="bg-emerald-500/90 text-white text-[10px] font-bold">
                          مجاني
                        </Badge>
                      )}
                      <Badge
                        variant={(video.isPublished ?? video.status === 'published') ? 'success' : 'outline'}
                        className="text-[10px] font-bold"
                      >
                        {(video.isPublished ?? video.status === 'published') ? 'منشور' : 'مسودة'}
                      </Badge>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPlayerVideo(video)}
                    className="absolute inset-0 flex items-center justify-center group-hover:bg-black/30 transition-colors"
                  >
                    <div className="w-12 h-12 rounded-full bg-brand-cyan-600 text-white flex items-center justify-center shadow-soft-lg group-hover:scale-110 transition-transform">
                      <Play className="w-5 h-5 fill-white mr-0.5" />
                    </div>
                  </button>
                </div>

                <CardHeader className="p-4 pb-2 space-y-1">
                  <CardTitle className="text-sm font-bold text-foreground line-clamp-1">
                    {video.title}
                  </CardTitle>
                  <p className="text-xs text-muted-foreground line-clamp-2">
                    {video.description || 'لا يوجد وصف مضاف لهذا الدرس.'}
                  </p>
                </CardHeader>

                <CardContent className="px-4 pb-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between text-muted-foreground text-[11px] pt-1 border-t border-border/60">
                    <span>المعلم: <strong className="text-foreground">{video.teacherName || 'غير محدد'}</strong></span>
                    <span>{video.maxAllowedSessions ?? video.maxAuthorizedViews ?? 5} جلسات</span>
                  </div>
                </CardContent>
              </div>

              {/* Action Buttons */}
              <div className="p-4 pt-0 flex items-center gap-2">
                <Button
                  onClick={() => setCodeModalVideo(video)}
                  variant="outline"
                  size="sm"
                  className="flex-1 text-xs font-bold gap-1.5 h-8 border-brand-cyan-500/40 text-brand-cyan-500 hover:bg-brand-cyan-500/10"
                >
                  <Key className="w-3.5 h-3.5" />
                  <span>الأكواد</span>
                </Button>

                <Button
                  onClick={() => {
                    setEditingVideo(video);
                    setIsEditorOpen(true);
                  }}
                  variant="outline"
                  size="sm"
                  className="text-xs h-8 px-2.5"
                  title="تعديل"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </Button>

                <Button
                  onClick={() => handleDeleteVideo(video.id)}
                  variant="outline"
                  size="sm"
                  className="text-xs h-8 px-2.5 text-destructive border-destructive/40 hover:bg-destructive/10"
                  title="حذف"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Editor Modal */}
      <VideoEditorModal
        isOpen={isEditorOpen}
        onClose={() => {
          setIsEditorOpen(false);
          setEditingVideo(null);
        }}
        initialData={editingVideo}
        centerSlug={centerSlug}
        onSave={handleSaveVideo}
      />

      {/* Code Generator Modal */}
      {codeModalVideo && (
        <CodeGeneratorModal
          isOpen={Boolean(codeModalVideo)}
          onClose={() => setCodeModalVideo(null)}
          video={codeModalVideo}
          centerSlug={centerSlug}
        />
      )}

      {/* Player Modal */}
      {playerVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md" dir="rtl">
          <div className="relative w-full max-w-4xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col">
            <div className="p-4 border-b border-border bg-muted/40 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-foreground">{playerVideo.title}</h3>
                <p className="text-[11px] text-muted-foreground">{playerVideo.teacherName} • {playerVideo.subjectName}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPlayerVideo(null)}
                className="text-xs h-8"
              >
                إغلاق
              </Button>
            </div>

            <div className="p-4 bg-black">
              <YouTubePlayer
                videoId={playerVideo.id}
                youtubeVideoId={playerVideo.youtubeVideoId}
                centerSlug={centerSlug}
                studentName="معاينة إدارية"
                studentCode="ADMIN-PREVIEW"
                remainingSessions={playerVideo.maxAllowedSessions ?? playerVideo.maxAuthorizedViews ?? 5}
                maxSessions={playerVideo.maxAllowedSessions ?? playerVideo.maxAuthorizedViews ?? 5}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
