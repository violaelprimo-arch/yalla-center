'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Play, Pause, AlertTriangle, Eye, ShieldCheck, Lock } from 'lucide-react';
import { getVideoAuthHeaders } from '@/lib/videos/client';
import { buildPolicyCompliantEmbedUrl } from '@/lib/videos/youtube-utils';

export interface YouTubePlayerProps {
  videoId: string;
  youtubeVideoId: string;
  centerSlug: string;
  studentName?: string;
  studentCode?: string;
  remainingSessions: number;
  maxSessions: number;
  onSessionCounted?: (consumed: number, remaining: number) => void;
  className?: string;
}

export function YouTubePlayer({
  videoId,
  youtubeVideoId,
  centerSlug,
  studentName,
  studentCode,
  remainingSessions,
  maxSessions,
  onSessionCounted,
  className = '',
}: YouTubePlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [sessionToken] = useState(() => `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const [isPlaying, setIsPlaying] = useState(false);
  const [watchedSeconds, setWatchedSeconds] = useState(0);
  const [hasReportedThreshold, setHasReportedThreshold] = useState(false);
  const [watermarkPos, setWatermarkPos] = useState({ top: '15%', left: '20%' });

  // Policy-compliant embed URL
  const embedUrl = buildPolicyCompliantEmbedUrl(youtubeVideoId);

  // Dynamic floating watermark position (shifts slightly every 20s to deter static cropping)
  useEffect(() => {
    const interval = setInterval(() => {
      const top = `${10 + Math.floor(Math.random() * 65)}%`;
      const left = `${10 + Math.floor(Math.random() * 65)}%`;
      setWatermarkPos({ top, left });
    }, 20000);
    return () => clearInterval(interval);
  }, []);

  // Playback timer & progress reporter
  const reportProgress = useCallback(
    async (seconds: number) => {
      try {
        const headers = await getVideoAuthHeaders(undefined, true);
        const res = await fetch(`/api/center/${centerSlug}/videos/playback`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            videoId,
            sessionToken,
            watchedSeconds: seconds,
            totalDurationSeconds: 600, // Estimated baseline if duration unavailable from iframe
            studentName,
          }),
        });
        const data = await res.json();
        if (data.success && data.counted && !hasReportedThreshold) {
          setHasReportedThreshold(true);
          onSessionCounted?.(data.consumedSessions, data.remainingSessions);
        }
      } catch {
        // Non-blocking report
      }
    },
    [centerSlug, videoId, sessionToken, studentName, hasReportedThreshold, onSessionCounted]
  );

  // Track playback time
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (isPlaying) {
      timer = setInterval(() => {
        setWatchedSeconds((prev) => {
          const next = prev + 1;
          // Report every 30 seconds
          if (next === 45 || next % 30 === 0) {
            reportProgress(next);
          }
          return next;
        });
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [isPlaying, reportProgress]);

  // YouTube postMessage API listener for play/pause events
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      try {
        if (typeof event.data === 'string') {
          const data = JSON.parse(event.data);
          if (data.event === 'onStateChange') {
            // YouTube states: 1 = playing, 2 = paused, 0 = ended
            if (data.info === 1) setIsPlaying(true);
            else if (data.info === 2 || data.info === 0) setIsPlaying(false);
          }
        }
      } catch {
        // Ignored
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  if (remainingSessions <= 0) {
    return (
      <div
        className={`relative aspect-video rounded-2xl bg-slate-900 border border-rose-500/30 flex flex-col items-center justify-center p-6 text-center text-white ${className}`}
        dir="rtl"
      >
        <div className="w-16 h-16 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center mb-4">
          <Lock className="w-8 h-8" />
        </div>
        <h3 className="text-lg font-bold">استنفذت جلسات المشاهدة المصرحة</h3>
        <p className="text-xs text-slate-400 mt-1 max-w-sm">
          لقد شاهدت هذا الفيديو {maxSessions} مرات وهو الحد الأقصى المسموح به لك. إذا كنت بحاجة لمشاهدة إضافية، يرجى التواصل مع مدرس المادة.
        </p>
      </div>
    );
  }

  return (
    <div className={`relative flex flex-col space-y-3 ${className}`} dir="rtl">
      {/* HUD Header Bar */}
      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800 text-xs text-slate-300">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span className="font-semibold">مشغل الدروس التعليمية المعتمد</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[11px] text-cyan-400 bg-cyan-950/60 border border-cyan-800/60 px-2 py-0.5 rounded-md font-mono">
            المتبقي: {remainingSessions} من {maxSessions} جلسات
          </span>
          {watchedSeconds > 0 && (
            <span className="text-[11px] text-slate-400 font-mono">
              الوقت: {Math.floor(watchedSeconds / 60)}:{(watchedSeconds % 60).toString().padStart(2, '0')}
            </span>
          )}
        </div>
      </div>

      {/* Video Container Frame */}
      <div ref={containerRef} className="relative aspect-video rounded-2xl overflow-hidden bg-black shadow-2xl border border-slate-800">
        {/* Official YouTube IFrame Player */}
        <iframe
          src={embedUrl}
          title="مشغل الفيديو التعليمي"
          className="w-full h-full border-0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
        />

        {/* Dynamic Forensically-Shifted Watermark (Policy compliant, non-blocking) */}
        {studentName && (
          <div
            style={{ top: watermarkPos.top, left: watermarkPos.left }}
            className="absolute pointer-events-none z-10 transition-all duration-1000 select-none opacity-20 hover:opacity-10 text-[10px] font-mono text-white bg-black/40 px-2 py-1 rounded backdrop-blur-[1px]"
          >
            <span>{studentName}</span>
            {studentCode && <span> · {studentCode}</span>}
          </div>
        )}
      </div>

      {/* Policy and Protection Footer */}
      <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
        <span className="flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5 text-cyan-500" />
          <span>محتوى تعليمي محمي ومربوط بحساب الطالب المسجل</span>
        </span>
        <span>تشغيل رسمي متوافق مع معايير YouTube API</span>
      </div>
    </div>
  );
}
