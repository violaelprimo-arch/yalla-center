import { getDataProvider } from '@/lib/dal/factory';
import { extractBearerToken } from '@/lib/firebase/server';
import { VideoServiceError } from '@/lib/firebase/video-service';
import type { EducationalVideo } from '@/lib/videos/types';

export async function studentAudience(header: string | null, tenantId: string, uid: string, email?: string | null) {
  const dal = getDataProvider(extractBearerToken(header) || undefined);
  const students = await dal.getUsers(tenantId, { role: 'STUDENT' });
  const student = students.find(s => s.id === uid) ||
    students.find(s => email && s.email?.toLowerCase() === email.toLowerCase());
  if (!student || student.isActive === false) throw new VideoServiceError(403, 'لا يوجد ملف طالب نشط مرتبط بالحساب');
  const groups = new Set((await dal.getEnrollments(tenantId, { studentId: student.id }))
    .filter(e => e.studentId === student.id && e.isActive).map(e => e.groupId));
  return (v: EducationalVideo) =>
    v.tenantId === tenantId && v.status === 'published' &&
    (!v.stage || v.stage === 'all' || v.stage === student.stage) &&
    (!v.grade || v.grade === 'all' || v.grade === student.grade) &&
    (!v.availableFrom || Date.parse(v.availableFrom) <= Date.now()) &&
    (!v.expirationDate || Date.parse(v.expirationDate) > Date.now()) &&
    (!v.assignedGroupIds?.length || v.assignedGroupIds.some(id => groups.has(id)));
}
