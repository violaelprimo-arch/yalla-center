import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Educational Video LMS Cloud Firestore Security Rules Invariants', () => {
  const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

  it('declares assumed data models for all four Educational Video LMS collections', () => {
    expect(rules).toContain('Collection: center_videos');
    expect(rules).toContain('Document ID: {videoId}');
    expect(rules).toContain('Collection: center_video_codes');
    expect(rules).toContain('Document ID: {codeId}');
    expect(rules).toContain('Collection: center_video_entitlements');
    expect(rules).toContain('Document ID: {entitlementId} ({studentId}_{videoId})');
    expect(rules).toContain('Collection: center_video_sessions');
    expect(rules).toContain('Document ID: {sessionId}');
  });

  it('declares domain validator helper functions for all four collections', () => {
    expect(rules).toContain('function isValidEducationalVideo(data)');
    expect(rules).toContain('function isValidVideoActivationCode(data)');
    expect(rules).toContain('function isValidVideoEntitlement(data)');
    expect(rules).toContain('function isValidVideoPlaybackSession(data)');
  });

  it('enforces RBAC, tenant isolation, and field validation on center_videos/{videoId}', () => {
    expect(rules).toMatch(/match \/center_videos\/\{videoId\}\s*\{/);

    // Read: staff member of tenant OR authenticated user if published
    expect(rules).toMatch(/allow read:\s*if isStaffMember\(resource\.data\.tenantId\) \|\| \(\s*isSignedIn\(\) && \(\s*resource\.data\.isPublished == true \|\|\s*\('status' in resource\.data && resource\.data\.status == 'published'\)\s*\)\s*\);/);

    // Create: Platform Owner, Center Admin, or Teacher matching teacherId
    const videoBlock = rules.match(/match \/center_videos\/\{videoId\}[\s\S]*?\n\s*\}/)![0];
    expect(videoBlock).toContain('isPlatformOwner()');
    expect(videoBlock).toContain('isCenterAdmin(request.resource.data.tenantId)');
    expect(videoBlock).toContain("staffRole() == 'TEACHER'");
    expect(videoBlock).toContain('matchesTeacher(request.resource.data.teacherId)');
    expect(videoBlock).toContain('request.resource.data.id == videoId');
    expect(videoBlock).toContain('isValidTenantId(request.resource.data.tenantId)');
    expect(videoBlock).toContain('request.resource.data.title.size() > 0');
    expect(videoBlock).toContain('request.resource.data.youtubeVideoId.size() > 0');
    expect(videoBlock).toContain('maxAllowedSessions >= 1');
    expect(videoBlock).toContain('isValidEducationalVideo(request.resource.data)');

    // Update: Platform Owner, Center Admin, or owning Teacher with tenantId & id immutable
    expect(videoBlock).toContain('request.resource.data.tenantId == resource.data.tenantId');
    expect(videoBlock).toContain('request.resource.data.id == resource.data.id');
    expect(videoBlock).toContain('matchesTeacher(resource.data.teacherId)');

    // Delete: Platform Owner, Center Admin, or owning Teacher
    expect(videoBlock).toContain('allow delete: if isPlatformOwner() ||');
  });

  it('enforces confidential lockdown on center_video_codes/{codeId}', () => {
    expect(rules).toMatch(/match \/center_video_codes\/\{codeId\}\s*\{/);

    const codeBlock = rules.match(/match \/center_video_codes\/\{codeId\}[\s\S]*?\n\s*\}/)![0];

    // Read: Strictly confidential - only Platform Owner, Center Admin, or issuing Teacher
    expect(codeBlock).toContain('allow read: if isPlatformOwner() ||');
    expect(codeBlock).toContain('isCenterAdmin(resource.data.tenantId)');
    expect(codeBlock).toContain('matchesTeacher(resource.data.teacherId)');
    expect(codeBlock).not.toContain('isStudentOwner');
    expect(codeBlock).not.toContain('isSignedIn()');

    // Create: Platform Owner, Center Admin, or Teacher matching teacherId
    expect(codeBlock).toContain('isValidVideoActivationCode(request.resource.data)');
    expect(codeBlock).toContain('request.resource.data.id == codeId');

    // Update: Platform Owner, Center Admin, or owning Teacher with codeHash immutable
    expect(codeBlock).toContain('request.resource.data.codeHash == resource.data.codeHash');

    // Delete: Strictly Platform Owner or Center Admin
    expect(codeBlock).toMatch(/allow delete:\s*if isPlatformOwner\(\) \|\| isCenterAdmin\(resource\.data\.tenantId\);/);
  });

  it('enforces student & staff RBAC on center_video_entitlements/{entitlementId}', () => {
    expect(rules).toMatch(/match \/center_video_entitlements\/\{entitlementId\}\s*\{/);

    const entBlock = rules.match(/match \/center_video_entitlements\/\{entitlementId\}[\s\S]*?\n\s*\}/)![0];

    // Read: staff OR student reading own entitlement
    expect(entBlock).toContain('isStaffMember(resource.data.tenantId)');
    expect(entBlock).toContain('request.auth.uid == resource.data.studentId');

    // Create & Update: Platform Owner, Center Admin, or teacher management
    expect(entBlock).toContain('isValidVideoEntitlement(request.resource.data)');
    expect(entBlock).toContain("entitlementId == request.resource.data.studentId + '_' + request.resource.data.videoId");
    expect(entBlock).toContain('request.resource.data.studentId == resource.data.studentId');
    expect(entBlock).toContain('request.resource.data.videoId == resource.data.videoId');

    // Delete: Platform Owner or Center Admin
    expect(entBlock).toMatch(/allow delete:\s*if isPlatformOwner\(\) \|\| isCenterAdmin\(resource\.data\.tenantId\);/);
  });

  it('enforces student playback recording on center_video_sessions/{sessionId}', () => {
    expect(rules).toMatch(/match \/center_video_sessions\/\{sessionId\}\s*\{/);

    const sessBlock = rules.match(/match \/center_video_sessions\/\{sessionId\}[\s\S]*?\n\s*\}/)![0];

    // Read: staff OR student reading own sessions
    expect(sessBlock).toContain('isStaffMember(resource.data.tenantId)');
    expect(sessBlock).toContain('request.auth.uid == resource.data.studentId');

    // Create: authenticated users within tenant recording valid metrics
    expect(sessBlock).toContain('request.auth.uid == request.resource.data.studentId');
    expect(sessBlock).toContain('isValidVideoPlaybackSession(request.resource.data)');

    // Update: Platform Owner, Center Admin, or student owner
    expect(sessBlock).toContain('request.resource.data.sessionToken == resource.data.sessionToken');

    // Delete: Platform Owner or Center Admin
    expect(sessBlock).toMatch(/allow delete:\s*if isPlatformOwner\(\) \|\| isCenterAdmin\(resource\.data\.tenantId\);/);
  });

  describe('Emulated Decision Logic for Educational Video LMS', () => {
    type AuthContext = {
      uid: string | null;
      role?: string;
      tenantId?: string;
      teacherId?: string;
      isActive?: boolean;
    };

    function isPlatformOwner(auth: AuthContext): boolean {
      return Boolean(auth.uid && auth.isActive && auth.role === 'PLATFORM_OWNER');
    }

    function isCenterAdmin(auth: AuthContext, tenantId: string): boolean {
      if (!auth.uid || !auth.isActive) return false;
      return auth.role === 'PLATFORM_OWNER' || (auth.role === 'CENTER_ADMIN' && auth.tenantId === tenantId);
    }

    function isStaffMember(auth: AuthContext, tenantId: string): boolean {
      if (!auth.uid || !auth.isActive) return false;
      const staffRoles = ['PLATFORM_OWNER', 'CENTER_ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT', 'TEACHER'];
      return auth.role === 'PLATFORM_OWNER' || (staffRoles.includes(auth.role ?? '') && auth.tenantId === tenantId);
    }

    function matchesTeacher(auth: AuthContext, teacherId: string): boolean {
      if (!auth.uid) return false;
      if (auth.role !== 'TEACHER') return true;
      return auth.teacherId === teacherId || auth.uid === teacherId;
    }

    function evalVideoRead(auth: AuthContext, video: { tenantId: string; isPublished?: boolean; status?: string }): boolean {
      if (!auth.uid) return false;
      if (isStaffMember(auth, video.tenantId)) return true;
      return video.isPublished === true || video.status === 'published';
    }

    function evalVideoCreate(auth: AuthContext, video: { tenantId: string; teacherId: string; title: string; youtubeVideoId: string; maxAllowedSessions?: number }): boolean {
      if (!auth.uid || !auth.isActive) return false;
      const isRoleAllowed =
        isPlatformOwner(auth) ||
        isCenterAdmin(auth, video.tenantId) ||
        (auth.role === 'TEACHER' && auth.tenantId === video.tenantId && matchesTeacher(auth, video.teacherId));
      if (!isRoleAllowed) return false;
      if (!video.tenantId || !video.title || !video.youtubeVideoId) return false;
      if (video.maxAllowedSessions !== undefined && video.maxAllowedSessions < 1) return false;
      return true;
    }

    function evalCodeRead(auth: AuthContext, code: { tenantId: string; teacherId: string }): boolean {
      if (!auth.uid || !auth.isActive) return false;
      if (isPlatformOwner(auth)) return true;
      if (isCenterAdmin(auth, code.tenantId)) return true;
      if (auth.role === 'TEACHER' && auth.tenantId === code.tenantId && matchesTeacher(auth, code.teacherId)) return true;
      return false; // Student can NEVER read arbitrary activation codes!
    }

    function evalSessionCreate(auth: AuthContext, session: { tenantId: string; studentId: string; watchedSeconds: number; totalDurationSeconds: number }): boolean {
      if (!auth.uid) return false;
      const isAllowed = isStaffMember(auth, session.tenantId) || auth.uid === session.studentId;
      if (!isAllowed) return false;
      return session.watchedSeconds >= 0 && session.totalDurationSeconds >= 0;
    }

    const tenantA = 'center-a';
    const tenantB = 'center-b';

    const platformOwner: AuthContext = { uid: 'owner-1', role: 'PLATFORM_OWNER', isActive: true };
    const adminCenterA: AuthContext = { uid: 'admin-a', role: 'CENTER_ADMIN', tenantId: tenantA, isActive: true };
    const teacherZaid: AuthContext = { uid: 'teacher-zaid', role: 'TEACHER', tenantId: tenantA, teacherId: 'teacher-zaid', isActive: true };
    const teacherAmr: AuthContext = { uid: 'teacher-amr', role: 'TEACHER', tenantId: tenantA, teacherId: 'teacher-amr', isActive: true };
    const studentAlice: AuthContext = { uid: 'student-alice', role: 'STUDENT', tenantId: tenantA, isActive: true };
    const studentBobOtherCenter: AuthContext = { uid: 'student-bob', role: 'STUDENT', tenantId: tenantB, isActive: true };

    it('allows students to read published videos but denies unpublished drafts', () => {
      const published = { tenantId: tenantA, isPublished: true, status: 'published' };
      const draft = { tenantId: tenantA, isPublished: false, status: 'draft' };

      expect(evalVideoRead(studentAlice, published)).toBe(true);
      expect(evalVideoRead(studentAlice, draft)).toBe(false);
      expect(evalVideoRead({ uid: null }, published)).toBe(false); // Unauthenticated denied
    });

    it('allows teacher to create their own videos but rejects cross-teacher or invalid videos', () => {
      const validPayload = {
        tenantId: tenantA,
        teacherId: 'teacher-zaid',
        title: 'شرح الفيزياء الكهربية',
        youtubeVideoId: 'dQw4w9WgXcQ',
        maxAllowedSessions: 5,
      };

      expect(evalVideoCreate(teacherZaid, validPayload)).toBe(true);
      expect(evalVideoCreate(adminCenterA, validPayload)).toBe(true);
      expect(evalVideoCreate(platformOwner, validPayload)).toBe(true);

      // Teacher Amr cannot create a video claiming to be Teacher Zaid
      expect(evalVideoCreate(teacherAmr, validPayload)).toBe(false);

      // Student cannot create videos
      expect(evalVideoCreate(studentAlice, validPayload)).toBe(false);

      // Invalid: maxAllowedSessions < 1
      expect(evalVideoCreate(teacherZaid, { ...validPayload, maxAllowedSessions: 0 })).toBe(false);
    });

    it('strictly locks down activation code reads from students and cross-teachers', () => {
      const zaidCode = { tenantId: tenantA, teacherId: 'teacher-zaid' };

      // Issuing teacher, admin, and platform owner have access
      expect(evalCodeRead(teacherZaid, zaidCode)).toBe(true);
      expect(evalCodeRead(adminCenterA, zaidCode)).toBe(true);
      expect(evalCodeRead(platformOwner, zaidCode)).toBe(true);

      // Peer teacher Amr is denied access to Zaid's codes
      expect(evalCodeRead(teacherAmr, zaidCode)).toBe(false);

      // Students are strictly denied access to query activation codes
      expect(evalCodeRead(studentAlice, zaidCode)).toBe(false);
      expect(evalCodeRead(studentBobOtherCenter, zaidCode)).toBe(false);
    });

    it('allows authenticated students to record playback session metrics', () => {
      const session = {
        tenantId: tenantA,
        studentId: 'student-alice',
        watchedSeconds: 65,
        totalDurationSeconds: 1200,
      };

      // Alice can record her own playback metrics
      expect(evalSessionCreate(studentAlice, session)).toBe(true);

      // Another student cannot forge Alice's playback session
      expect(evalSessionCreate(studentBobOtherCenter, session)).toBe(false);

      // Unauthenticated denied
      expect(evalSessionCreate({ uid: null }, session)).toBe(false);
    });
  });
});
