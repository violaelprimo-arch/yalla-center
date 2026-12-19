'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, ImagePlus, Loader2, RotateCcw, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { authorizedFetch } from '@/lib/firebase/client';

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_RAW_FILE_BYTES = 10 * 1024 * 1024;
const CROP_VIEW_SIZE = 260;
const EXPORT_SIZE = 400;

export interface AvatarCropperModalProps {
  open: boolean;
  centerSlug: string;
  currentAvatarUrl: string | null;
  teacherName: string;
  onClose: () => void;
  onSuccess: (nextAvatarUrl: string | null) => void;
}

export function AvatarCropperModal({
  open,
  centerSlug,
  currentAvatarUrl,
  teacherName,
  onClose,
  onSuccess,
}: AvatarCropperModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);

  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setBusy(false);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    return () => {
      if (previewSrc && previewSrc.startsWith('blob:')) {
        URL.revokeObjectURL(previewSrc);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!previewSrc) {
      imgRef.current = null;
      setImgLoaded(false);
      return;
    }
    let canceled = false;
    const img = new Image();
    img.onload = () => {
      if (canceled) return;
      imgRef.current = img;
      setImgLoaded(true);
    };
    img.onerror = () => {
      if (canceled) return;
      setError('تعذّر قراءة الصورة المختارة. جرّب صورة أخرى.');
      setPreviewSrc(null);
    };
    img.src = previewSrc;
    return () => {
      canceled = true;
    };
  }, [previewSrc]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !imgLoaded) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, CROP_VIEW_SIZE, CROP_VIEW_SIZE);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, CROP_VIEW_SIZE, CROP_VIEW_SIZE);

    const baseScale = Math.max(CROP_VIEW_SIZE / img.naturalWidth, CROP_VIEW_SIZE / img.naturalHeight);
    const scale = baseScale * zoom;
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const drawX = (CROP_VIEW_SIZE - drawW) / 2 + offset.x;
    const drawY = (CROP_VIEW_SIZE - drawH) / 2 + offset.y;

    ctx.drawImage(img, drawX, drawY, drawW, drawH);

    // Subtle circular crop guide
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 163, 255, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(CROP_VIEW_SIZE / 2, CROP_VIEW_SIZE / 2, CROP_VIEW_SIZE / 2 - 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }, [imgLoaded, zoom, offset]);

  if (!open) return null;

  function handleSelectFile(file?: File) {
    setError('');
    if (!file) return;
    if (!ALLOWED_TYPES.has(file.type.toLowerCase())) {
      setError('الصيغ المسموحة هي JPEG وPNG وWebP فقط.');
      return;
    }
    if (file.size > MAX_RAW_FILE_BYTES) {
      setError('حجم الصورة يجب ألا يتجاوز 10 ميجابايت قبل المعالجة.');
      return;
    }
    if (previewSrc && previewSrc.startsWith('blob:')) {
      URL.revokeObjectURL(previewSrc);
    }
    const objUrl = URL.createObjectURL(file);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setImgLoaded(false);
    setPreviewSrc(objUrl);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!imgLoaded) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      offsetX: offset.x,
      offsetY: offset.y,
    };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const start = dragStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    setOffset({
      x: Math.max(-CROP_VIEW_SIZE, Math.min(CROP_VIEW_SIZE, start.offsetX + dx)),
      y: Math.max(-CROP_VIEW_SIZE, Math.min(CROP_VIEW_SIZE, start.offsetY + dy)),
    });
  }

  function handlePointerUp() {
    dragStartRef.current = null;
  }

  async function renderCroppedBlob(): Promise<Blob> {
    const img = imgRef.current;
    if (!img) throw new Error('اختر صورة صالحة أولاً');
    const outCanvas = document.createElement('canvas');
    outCanvas.width = EXPORT_SIZE;
    outCanvas.height = EXPORT_SIZE;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) throw new Error('تعذّر تجهيز أداة القص');

    const ratio = EXPORT_SIZE / CROP_VIEW_SIZE;
    const baseScale = Math.max(CROP_VIEW_SIZE / img.naturalWidth, CROP_VIEW_SIZE / img.naturalHeight);
    const scale = baseScale * zoom * ratio;
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const drawX = (EXPORT_SIZE - drawW) / 2 + offset.x * ratio;
    const drawY = (EXPORT_SIZE - drawH) / 2 + offset.y * ratio;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
    ctx.drawImage(img, drawX, drawY, drawW, drawH);

    const makeBlob = (mime: string, quality: number) =>
      new Promise<Blob | null>((resolve) => outCanvas.toBlob(resolve, mime, quality));

    let blob = await makeBlob('image/webp', 0.86);
    if (!blob || blob.type !== 'image/webp') {
      blob = await makeBlob('image/jpeg', 0.88);
    }
    if (!blob) throw new Error('تعذّر ضغط الصورة قبل الرفع');
    return blob;
  }

  async function handleUpload() {
    setError('');
    setBusy(true);
    try {
      const blob = await renderCroppedBlob();
      const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
      const formData = new FormData();
      formData.append('file', blob, `avatar.${ext}`);

      const res = await authorizedFetch(`/api/teacher/${centerSlug}/avatar`, {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; avatarUrl?: string; error?: string };
      if (!res.ok || !data.success || !data.avatarUrl) {
        throw new Error(data.error || 'تعذّر حفظ الصورة في التخزين السحابي');
      }

      onSuccess(data.avatarUrl);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء رفع الصورة');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCurrent() {
    setError('');
    setBusy(true);
    try {
      const res = await authorizedFetch(`/api/teacher/${centerSlug}/avatar`, {
        method: 'DELETE',
      });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'تعذّر حذف الصورة الشخصية');
      }
      onSuccess(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حذف الصورة الشخصية');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="تعديل الصورة الشخصية"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md rounded-3xl border border-border bg-card text-card-foreground shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-border px-5 py-4 bg-muted/40">
          <div className="flex items-center gap-2.5">
            <span className="h-9 w-9 rounded-xl bg-brand-cyan-500/15 text-brand-cyan-600 flex items-center justify-center">
              <Camera className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-base font-black text-foreground">الصورة الشخصية</h3>
              <p className="text-xs text-muted-foreground">JPEG أو PNG أو WebP بحد أقصى 10 ميجابايت</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="h-9 w-9 rounded-xl hover:bg-muted flex items-center justify-center text-muted-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => handleSelectFile(e.target.files?.[0])}
          />

          {previewSrc ? (
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-2">
                <canvas
                  ref={canvasRef}
                  width={CROP_VIEW_SIZE}
                  height={CROP_VIEW_SIZE}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="rounded-2xl border-2 border-brand-cyan-500/40 shadow-inner cursor-grab active:cursor-grabbing touch-none"
                />
                <p className="text-[11px] font-medium text-muted-foreground">
                  اسحب الصورة لضبط الموضع واستخدم شريط التكبير أدناه
                </p>
              </div>

              <div className="flex items-center gap-3 bg-muted/40 rounded-2xl px-3.5 py-2.5 border border-border">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(1, Number((z - 0.15).toFixed(2))))}
                  aria-label="تصغير"
                  className="p-1.5 rounded-lg hover:bg-background text-muted-foreground"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <input
                  type="range"
                  min={1}
                  max={3.5}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  aria-label="مستوى التكبير"
                  className="flex-1 accent-brand-cyan-500"
                />
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.15).toFixed(2))))}
                  aria-label="تكبير"
                  className="p-1.5 rounded-lg hover:bg-background text-muted-foreground"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setOffset({ x: 0, y: 0 });
                  }}
                  aria-label="إعادة ضبط الموضع"
                  className="p-1.5 rounded-lg hover:bg-background text-muted-foreground"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 py-4">
              {currentAvatarUrl ? (
                <img
                  src={currentAvatarUrl}
                  alt={teacherName}
                  className="w-28 h-28 rounded-3xl object-cover border-2 border-brand-cyan-500/30 shadow-md"
                />
              ) : (
                <div className="w-28 h-28 rounded-3xl bg-brand-cyan-500/15 text-brand-cyan-600 flex items-center justify-center border-2 border-dashed border-brand-cyan-500/35">
                  <ImagePlus className="w-10 h-10" />
                </div>
              )}

              <Button
                type="button"
                variant="cyan"
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
                className="w-full"
              >
                <ImagePlus className="w-4 h-4 ml-2" />
                {currentAvatarUrl ? 'استبدال الصورة بصورة جديدة' : 'اختيار صورة من الجهاز'}
              </Button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-bold text-red-600"
            >
              {error}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-4 bg-muted/20">
          <div className="flex items-center gap-2">
            {currentAvatarUrl && (
              <Button
                type="button"
                variant="outline"
                onClick={handleDeleteCurrent}
                disabled={busy}
                className="text-red-600 border-red-500/30 hover:bg-red-500/10"
              >
                <Trash2 className="w-4 h-4 ml-1.5" />
                حذف الصورة
              </Button>
            )}
            {previewSrc && (
              <Button
                type="button"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
              >
                اختيار أخرى
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              إلغاء
            </Button>
            {previewSrc && (
              <Button type="button" variant="cyan" onClick={handleUpload} disabled={busy || !imgLoaded}>
                {busy ? <Loader2 className="w-4 h-4 ml-1.5 animate-spin" /> : <Check className="w-4 h-4 ml-1.5" />}
                {busy ? 'جارٍ الرفع والحفظ...' : 'حفظ الصورة'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
