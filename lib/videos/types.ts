/**
 * Yalla Center - Educational Video LMS Data Types & Interfaces
 * Path: lib/videos/types.ts
 */

export interface EducationalVideo {
  id: string;
  tenantId: string;
  teacherId: string;
  teacherName: string;
  title: string;
  description?: string;
  sourceType: 'youtube';
  sourceUrl: string;
  youtubeVideoId: string;
  stage: string;
  grade: string;
  stageName?: string;
  gradeName?: string;
  subjectId: string;
  subjectName: string;
  unitName?: string;
  lessonName?: string;
  assignedGroupIds: string[];
  status: 'draft' | 'published' | 'archived';
  isPublished?: boolean;
  isFreePreview?: boolean;
  availableFrom?: string;
  expirationDate?: string;
  accessPolicy: 'open_for_group' | 'requires_code';
  maxAuthorizedViews: number;
  maxAllowedSessions?: number;
  durationSeconds?: number;
  thumbnailUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VideoActivationCode {
  id: string;
  tenantId: string;
  videoId: string;
  videoTitle?: string;
  codePrefix: string;
  codeHash: string;
  teacherId: string;
  teacherName?: string;
  maxUses: number;
  timesUsed: number;
  status: 'active' | 'redeemed' | 'revoked' | 'expired';
  expiresAt?: string;
  redeemedByStudentId?: string;
  redeemedByStudentName?: string;
  redeemedAt?: string;
  createdAt: string;
}

export interface VideoStudentEntitlement {
  id: string; // `${studentId}_${videoId}`
  tenantId: string;
  studentId: string;
  studentName?: string;
  videoId: string;
  videoTitle?: string;
  codeId?: string;
  grantedAt: string;
  expiresAt?: string;
  maxSessions: number;
  consumedSessions: number;
  lastSessionAt?: string;
  isActive: boolean;
}

export interface VideoPlaybackSession {
  id: string;
  tenantId: string;
  videoId: string;
  videoTitle?: string;
  studentId: string;
  studentName?: string;
  startedAt: string;
  endedAt?: string;
  watchedSeconds: number;
  totalDurationSeconds: number;
  completionPercentage: number;
  isCountedSession: boolean;
  consumedSessions?: number;
  sessionToken: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface VideoCreateInput {
  title: string;
  description?: string;
  sourceUrl: string;
  stage: string;
  grade: string;
  subjectId: string;
  subjectName: string;
  unitName?: string;
  lessonName?: string;
  assignedGroupIds: string[];
  status?: 'draft' | 'published';
  availableFrom?: string;
  expirationDate?: string;
  accessPolicy: 'open_for_group' | 'requires_code';
  maxAuthorizedViews?: number;
}
