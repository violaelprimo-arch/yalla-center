'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { X, Key, Copy, Check, AlertTriangle, RefreshCw, Trash2, ShieldCheck, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getVideoAuthHeaders } from '@/lib/videos/client';
import type { EducationalVideo, VideoActivationCode } from '@/lib/videos/types';

export interface CodeGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  video: EducationalVideo;
  centerSlug: string;
}

export function CodeGeneratorModal({
  isOpen,
  onClose,
  video,
  centerSlug,
}: CodeGeneratorModalProps) {
  const [codes, setCodes] = useState<VideoActivationCode[]>([]);
  const [newlyGenerated, setNewlyGenerated] = useState<Array<{ id: string; rawCode: string }>>([]);
  const [count, setCount] = useState<number>(5);
  const [maxUses, setMaxUses] = useState<number>(1);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [error, setError] = useState('');

  const fetchCodes = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const headers = await getVideoAuthHeaders();
      const res = await fetch(`/api/center/${centerSlug}/videos/codes?videoId=${video.id}`, { headers });
      const data = await res.json();
      if (data.success) {
        setCodes(data.codes);
      } else {
        setError(data.error || 'تعذّر جلب الأكواد');
      }
    } catch {
      setError('تعذّر الاتصال بخدمة الأكواد');
    } finally {
      setLoading(false);
    }
  }, [centerSlug, video.id]);

  useEffect(() => {
    if (isOpen) {
      fetchCodes();
      setNewlyGenerated([]);
      setError('');
    }
  }, [isOpen, fetchCodes]);

  const handleGenerate = async () => {
    try {
      setGenerating(true);
      setError('');
      const headers = await getVideoAuthHeaders(undefined, true);
      const res = await fetch(`/api/center/${centerSlug}/videos/codes`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          videoId: video.id,
          count,
          maxUses,
          teacherName: video.teacherName,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setNewlyGenerated(data.codes);
        await fetchCodes();
      } else {
        setError(data.error || 'تعذّر توليد الأكواد');
      }
    } catch {
      setError('حدث خطأ أثناء توليد الأكواد');
    } finally {
      setGenerating(false);
    }
  };

  const handleRevoke = async (codeId: string) => {
    try {
      const headers = await getVideoAuthHeaders();
      const res = await fetch(`/api/center/${centerSlug}/videos/codes?codeId=${codeId}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json();
      if (data.success) {
        await fetchCodes();
      } else {
        setError(data.error || 'تعذّر إلغاء الكود');
      }
    } catch {
      setError('فشل إلغاء الكود');
    }
  };

  const copyCode = (rawCode: string, id: string) => {
    navigator.clipboard.writeText(rawCode);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const copyAllGenerated = () => {
    const text = newlyGenerated.map((c) => c.rawCode).join('\n');
    navigator.clipboard.writeText(text);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 2000);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm overflow-y-auto" dir="rtl">
      <div className="relative w-full max-w-2xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden my-8">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-border bg-muted/40">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-500 flex items-center justify-center">
              <Key className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-foreground">إدارة وتوليد أكواد التفعيل</h2>
              <p className="text-xs text-muted-foreground truncate max-w-sm">للفيديو: {video.title}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Generator HUD Card */}
          <div className="p-4 rounded-xl bg-gradient-to-r from-purple-500/10 via-cyan-500/5 to-transparent border border-purple-500/20 space-y-3">
            <h3 className="text-xs font-bold text-foreground flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-purple-500" />
              <span>توليد أكواد جديدة مشفرة وآمنة</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] text-muted-foreground block mb-1">عدد الأكواد المطلوبة:</label>
                <select
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                  className="w-full px-3 py-1.5 rounded-lg bg-background border border-border text-xs font-bold text-foreground"
                >
                  <option value={1}>1 كود فردي</option>
                  <option value={5}>5 أكواد دفعة واحدة</option>
                  <option value={10}>10 أكواد</option>
                  <option value={25}>25 كود لمجموعة</option>
                  <option value={50}>50 كود</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] text-muted-foreground block mb-1">الاستخدام لكل كود:</label>
                <select
                  value={maxUses}
                  onChange={(e) => setMaxUses(Number(e.target.value))}
                  className="w-full px-3 py-1.5 rounded-lg bg-background border border-border text-xs font-bold text-foreground"
                >
                  <option value={1}>طالب واحد فقط (أحادي الاستخدام)</option>
                  <option value={2}>استخدامان</option>
                  <option value={3}>3 استخدامات</option>
                </select>
              </div>

              <div className="flex items-end">
                <Button
                  onClick={handleGenerate}
                  disabled={generating}
                  className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs h-9 gap-1.5 shadow-sm"
                >
                  <Key className="w-3.5 h-3.5" />
                  <span>{generating ? 'جارٍ التوليد...' : 'توليد الأكواد الآن'}</span>
                </Button>
              </div>
            </div>
          </div>

          {/* Newly Generated Banner with Raw Codes (Temporary View for Copying) */}
          {newlyGenerated.length > 0 && (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-xs font-bold text-emerald-400">
                    تم توليد {newlyGenerated.length} أكواد جديدة بنجاح!
                  </span>
                </div>
                <button
                  onClick={copyAllGenerated}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-1 transition-colors"
                >
                  {copiedAll ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedAll ? 'تم نسخ الكل' : 'نسخ جميع الأكواد'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-36 overflow-y-auto p-2 rounded-lg bg-background/80 border border-emerald-500/20 font-mono text-xs">
                {newlyGenerated.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => copyCode(item.rawCode, item.id)}
                    className="p-1.5 rounded border border-border hover:border-emerald-500 flex items-center justify-between cursor-pointer bg-card transition-colors"
                  >
                    <span className="text-foreground font-bold">{item.rawCode}</span>
                    <span className="text-muted-foreground hover:text-foreground">
                      {copiedId === item.id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-muted-foreground">
                ملاحظة أمنية: يتم تخزين بصمة التشفير (SHA-256) للأكواد في قاعدة البيانات للحماية. احتفظ بهذه الأكواد لتوزيعها على الطلاب.
              </p>
            </div>
          )}

          {/* Existing Codes Management Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-foreground">سجل الأكواد السابقة ({codes.length})</h4>
              <button onClick={fetchCodes} className="text-xs text-cyan-500 hover:underline flex items-center gap-1">
                <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                <span>تحديث</span>
              </button>
            </div>

            {loading && codes.length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center">جارٍ تحميل سجل الأكواد...</p>
            ) : codes.length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center bg-muted/20 rounded-xl border border-dashed border-border">
                لم يتم توليد أي أكواد لهذا الفيديو بعد. اضغط على زر التوليد أعلاه.
              </p>
            ) : (
              <div className="rounded-xl border border-border overflow-hidden">
                <table className="w-full text-xs text-right">
                  <thead className="bg-muted/50 border-b border-border text-muted-foreground font-semibold">
                    <tr>
                      <th className="p-2.5 px-3">بادئة الكود</th>
                      <th className="p-2.5 px-3">الحالة</th>
                      <th className="p-2.5 px-3">الاستخدام</th>
                      <th className="p-2.5 px-3">طالب التفعيل</th>
                      <th className="p-2.5 px-3 text-center">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {codes.map((c) => (
                      <tr key={c.id} className="hover:bg-muted/20">
                        <td className="p-2.5 px-3 font-mono font-bold text-foreground">{c.codePrefix}••••</td>
                        <td className="p-2.5 px-3">
                          {c.status === 'active' ? (
                            <span className="text-[10px] font-bold text-emerald-500 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                              نشط ومتاح
                            </span>
                          ) : c.status === 'redeemed' ? (
                            <span className="text-[10px] font-bold text-cyan-500 bg-cyan-500/10 px-2 py-0.5 rounded-full border border-cyan-500/20">
                              تم التفعيل
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold text-rose-500 bg-rose-500/10 px-2 py-0.5 rounded-full border border-rose-500/20">
                              ملغي
                            </span>
                          )}
                        </td>
                        <td className="p-2.5 px-3 font-mono text-muted-foreground">
                          {c.timesUsed} / {c.maxUses}
                        </td>
                        <td className="p-2.5 px-3 text-foreground">{c.redeemedByStudentName || '—'}</td>
                        <td className="p-2.5 px-3 text-center">
                          {c.status === 'active' && (
                            <button
                              onClick={() => handleRevoke(c.id)}
                              className="p-1 rounded text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                              title="إلغاء صلاحية الكود"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-border bg-muted/20 flex justify-end">
          <Button variant="outline" onClick={onClose}>
            إغلاق
          </Button>
        </div>
      </div>
    </div>
  );
}
