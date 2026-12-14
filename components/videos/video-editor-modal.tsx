'use client';

import React, { useState, useEffect } from 'react';
import { X, Video, Sparkles, Check, AlertTriangle, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { EducationalVideo, VideoCreateInput } from '@/lib/videos/types';
import { extractYouTubeVideoId } from '@/lib/videos/youtube-utils';
import { useTenant } from '@/components/layout/tenant-provider';

export interface VideoEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (input: VideoCreateInput) => Promise<void>;
  initialVideo?: EducationalVideo | null;
  initialData?: EducationalVideo | null;
  teacherId?: string;
  centerSlug?: string;
}

export function VideoEditorModal({
  isOpen,
  onClose,
  onSave,
  initialVideo,
  initialData,
  teacherId,
  centerSlug,
}: VideoEditorModalProps) {
  const activeVideo = initialVideo || initialData;
  const { masterData, groupData } = useTenant();
  const { stages, subjects } = masterData.data;
  const { groups } = groupData;

  const [formData, setFormData] = useState<VideoCreateInput>({
    title: '',
    description: '',
    sourceUrl: '',
    stage: '',
    grade: '',
    subjectId: '',
    subjectName: '',
    unitName: '',
    lessonName: '',
    assignedGroupIds: [],
    status: 'published',
    accessPolicy: 'open_for_group',
    maxAuthorizedViews: 5,
  });

  const [previewId, setPreviewId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (activeVideo) {
      setFormData({
        title: activeVideo.title,
        description: activeVideo.description || '',
        sourceUrl: activeVideo.sourceUrl,
        stage: activeVideo.stage,
        grade: activeVideo.grade,
        subjectId: activeVideo.subjectId,
        subjectName: activeVideo.subjectName,
        unitName: activeVideo.unitName || '',
        lessonName: activeVideo.lessonName || '',
        assignedGroupIds: activeVideo.assignedGroupIds || [],
        status: activeVideo.status === 'archived' ? 'published' : activeVideo.status,
        accessPolicy: activeVideo.accessPolicy,
        maxAuthorizedViews: activeVideo.maxAuthorizedViews,
      });
      setPreviewId(activeVideo.youtubeVideoId);
    } else {
      const initialSubject = subjects.find(sub => sub.stage === stages[0]?.id && sub.grade === stages[0]?.grades[0]?.id);
      setFormData({
        title: '',
        description: '',
        sourceUrl: '',
        stage: stages[0]?.id || '',
        grade: stages[0]?.grades[0]?.id || '',
        subjectId: initialSubject?.id || '',
        subjectName: initialSubject?.nameAr || '',
        unitName: '',
        lessonName: '',
        assignedGroupIds: [],
        status: 'published',
        accessPolicy: 'open_for_group',
        maxAuthorizedViews: 5,
      });
      setPreviewId(null);
    }
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVideo, isOpen]);

  const handleUrlChange = (url: string) => {
    setFormData((prev) => ({ ...prev, sourceUrl: url }));
    const id = extractYouTubeVideoId(url);
    setPreviewId(id);
    if (!id && url.trim().length > 10) {
      setError('يرجى التأكد من كتابة رابط يوتيوب صالح (مثال: https://www.youtube.com/watch?v=...)');
    } else {
      setError('');
    }
  };

  const selectClass = (stage: string, grade: string) => {
    const subject = subjects.find(sub => sub.stage === stage && sub.grade === grade);
    setFormData(prev => ({ ...prev, stage, grade, subjectId: subject?.id || '',
      subjectName: subject?.nameAr || '', assignedGroupIds: [] }));
  };
  const handleStageChange = (stageId: string) =>
    selectClass(stageId, stages.find(s => s.id === stageId)?.grades[0]?.id || '');

  const handleSubjectChange = (subjectId: string) => {
    const sub = subjects.find((s) => s.id === subjectId);
    setFormData((prev) => ({
      ...prev,
      subjectId,
      assignedGroupIds: [],
      subjectName: sub?.nameAr || '',
    }));
  };

  const toggleGroup = (groupId: string) => {
    setFormData((prev) => {
      const exists = prev.assignedGroupIds.includes(groupId);
      return {
        ...prev,
        assignedGroupIds: exists
          ? prev.assignedGroupIds.filter((id) => id !== groupId)
          : [...prev.assignedGroupIds, groupId],
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.stage || !formData.grade || !formData.subjectId || !eligibleSubjects.some(sub => sub.id === formData.subjectId)) {
      setError('اختر المرحلة والصف ومادة مرتبطة بالصف قبل النشر');
      return;
    }
    if (!formData.title.trim()) {
      setError('عنوان الفيديو مطلوب');
      return;
    }
    if (!previewId) {
      setError('رابط يوتيوب صالح مطلوب');
      return;
    }

    try {
      setIsSaving(true);
      setError('');
      await onSave(formData);
      onClose();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'تعذّر حفظ الفيديو';
      setError(message);
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const currentStage = stages.find((s) => s.id === formData.stage);
  const eligibleSubjects = subjects.filter(sub => sub.stage === formData.stage && sub.grade === formData.grade);
  const teacherGroups = groups.filter(g => g.subjectId === formData.subjectId && (!teacherId || g.teacherId === teacherId));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm overflow-y-auto" dir="rtl">
      <div className="relative w-full max-w-2xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden my-8">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-border bg-muted/40">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-500 flex items-center justify-center">
              <Video className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-foreground">
                {initialVideo ? 'تعديل الفيديو التعليمي' : 'إضافة درس فيديو تعليمي جديد'}
              </h2>
              <p className="text-xs text-muted-foreground">ربط الدروس بصفوف ومجموعات محددة مع سياسات وصول متقدمة</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* YouTube URL & Live Preview */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-foreground block">
              رابط فيديو YouTube <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={formData.sourceUrl}
              onChange={(e) => handleUrlChange(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=... أو https://youtu.be/..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border text-sm text-foreground focus:outline-none focus:border-cyan-500 font-mono"
            />
            {previewId && (
              <div className="mt-2 p-2 rounded-xl bg-muted/40 border border-border flex items-center gap-3">
                <img
                  src={`https://img.youtube.com/vi/${previewId}/hqdefault.jpg`}
                  alt="Thumbnail"
                  className="w-24 h-16 object-cover rounded-lg border border-border shrink-0"
                />
                <div className="text-xs space-y-1">
                  <span className="font-semibold text-emerald-500 flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    تم التحقق من معرّف يوتيوب: {previewId}
                  </span>
                  <p className="text-muted-foreground text-[11px]">جاهز للعرض عبر مشغل يوتيوب الرسمي المعتمد</p>
                </div>
              </div>
            )}
          </div>

          {/* Video Title */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground block">
              عنوان الدرس <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={formData.title}
              onChange={(e) => setFormData((prev) => ({ ...prev, title: e.target.value }))}
              placeholder="مثال: شرح الاتزان الكيميائي وقاعدة لوشاتيليه"
              className="w-full px-3.5 py-2 rounded-xl bg-background border border-border text-sm text-foreground focus:outline-none focus:border-cyan-500"
            />
          </div>

          {/* Educational Taxonomy: Stage, Grade, Subject */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground block">المرحلة التعليمية</label>
              <select
                value={formData.stage}
                onChange={(e) => handleStageChange(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-xs text-foreground focus:outline-none focus:border-cyan-500"
              >
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nameAr}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground block">الصف الدراسي</label>
              <select
                value={formData.grade}
                onChange={(e) => selectClass(formData.stage, e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-xs text-foreground focus:outline-none focus:border-cyan-500"
              >
                {currentStage?.grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.nameAr}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground block">المادة الدراسية</label>
              <select
                value={formData.subjectId}
                onChange={(e) => handleSubjectChange(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-xs text-foreground focus:outline-none focus:border-cyan-500"
              >
                {!eligibleSubjects.length && <option value="">لا توجد مادة لهذا الصف</option>}
                {eligibleSubjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.nameAr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Unit & Lesson */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground block">اسم الوحدة / الباب</label>
              <input
                type="text"
                value={formData.unitName || ''}
                onChange={(e) => setFormData((prev) => ({ ...prev, unitName: e.target.value }))}
                placeholder="مثال: الباب الثالث"
                className="w-full px-3.5 py-2 rounded-xl bg-background border border-border text-xs text-foreground focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground block">اسم الحصة / الدرس</label>
              <input
                type="text"
                value={formData.lessonName || ''}
                onChange={(e) => setFormData((prev) => ({ ...prev, lessonName: e.target.value }))}
                placeholder="مثال: الحصة الرابعة"
                className="w-full px-3.5 py-2 rounded-xl bg-background border border-border text-xs text-foreground focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Access Policy & Playback Limits */}
          <div className="p-4 rounded-xl bg-muted/40 border border-border space-y-3">
            <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-cyan-500" />
              <span>سياسة الوصول وحدود المشاهدة</span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center gap-2 p-2.5 rounded-lg border border-border bg-background cursor-pointer">
                <input
                  type="radio"
                  name="accessPolicy"
                  value="open_for_group"
                  checked={formData.accessPolicy === 'open_for_group'}
                  onChange={() => setFormData((prev) => ({ ...prev, accessPolicy: 'open_for_group' }))}
                  className="text-cyan-500 focus:ring-0"
                />
                <div className="text-xs">
                  <span className="font-bold block">متاح لجميع طلاب المجموعة</span>
                  <span className="text-[10px] text-muted-foreground">مشاهدة مباشرة بدون كود</span>
                </div>
              </label>

              <label className="flex items-center gap-2 p-2.5 rounded-lg border border-border bg-background cursor-pointer">
                <input
                  type="radio"
                  name="accessPolicy"
                  value="requires_code"
                  checked={formData.accessPolicy === 'requires_code'}
                  onChange={() => setFormData((prev) => ({ ...prev, accessPolicy: 'requires_code' }))}
                  className="text-cyan-500 focus:ring-0"
                />
                <div className="text-xs">
                  <span className="font-bold block">يتطلب كود تفعيل</span>
                  <span className="text-[10px] text-muted-foreground">توليد أكواد وتوزيعها على الطلاب</span>
                </div>
              </label>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="text-xs text-foreground">الحد الأقصى لمرات المشاهدة لكل طالب:</label>
              <select
                value={formData.maxAuthorizedViews}
                onChange={(e) => setFormData((prev) => ({ ...prev, maxAuthorizedViews: Number(e.target.value) }))}
                className="px-3 py-1.5 rounded-lg bg-background border border-border text-xs text-foreground font-bold"
              >
                <option value={3}>3 مشاهدات</option>
                <option value={5}>5 مشاهدات (موصى به)</option>
                <option value={10}>10 مشاهدات</option>
                <option value={20}>20 مشاهدة</option>
              </select>
            </div>
          </div>

          {/* Assigned Groups Selection */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-foreground block">
              المجموعات المصرح لها بمشاهدة الفيديو (اختياري، اتركه فارغاً لكل المجموعات)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto p-2 rounded-xl bg-background border border-border">
              {teacherGroups.length === 0 ? (
                <p className="text-xs text-muted-foreground col-span-2 py-2 text-center">لا توجد مجموعات دراسية مرتبطة</p>
              ) : (
                teacherGroups.map((g) => (
                  <label key={g.id} className="flex items-center gap-2 text-xs p-1.5 rounded hover:bg-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.assignedGroupIds.includes(g.id)}
                      onChange={() => toggleGroup(g.id)}
                      className="rounded border-border text-cyan-500 focus:ring-0"
                    />
                    <span className="truncate">{g.nameAr}</span>
                  </label>
                ))
              )}
            </div>
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground block">وصف أو ملاحظات للطلاب</label>
            <textarea
              rows={2}
              value={formData.description || ''}
              onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
              placeholder="اكتب نبذة عن محتوى الفيديو، أو روابط للمذكرات المرفقة..."
              className="w-full px-3.5 py-2 rounded-xl bg-background border border-border text-xs text-foreground focus:outline-none focus:border-cyan-500"
            />
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-border">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
              إلغاء
            </Button>
            <Button type="submit" variant="cyan" disabled={isSaving || !previewId || !formData.subjectId} className="gap-2">
              <Check className="w-4 h-4" />
              <span>{isSaving ? 'جارٍ الحفظ...' : initialVideo ? 'تحديث الفيديو' : 'نشر الفيديو الآن'}</span>
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
