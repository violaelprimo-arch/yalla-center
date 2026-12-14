import { it, expect, vi } from 'vitest';
import { studentAudience } from '@/lib/videos/student-audience';
import type { EducationalVideo } from '@/lib/videos/types';
vi.mock('@/lib/dal/factory', () => ({
  getDataProvider: () => ({
    getUsers: async () => [{ id: 's', grade: 'g1', stage: 'primary', isActive: true }],
    getEnrollments: async () => [{ studentId: 's', groupId: 'group1', isActive: true }],
  }),
}));
it('shows only published lessons for the enrolled student and matching class', async () => {
  const allowed = await studentAudience('Bearer demo', 'center', 's');
  const video = { tenantId: 'center', grade: 'g1', stage: 'primary', status: 'published', assignedGroupIds: ['group1'] } as EducationalVideo;
  expect(allowed(video)).toBe(true);
  expect(allowed({ ...video, assignedGroupIds: [] })).toBe(true);
  expect(allowed({ ...video, grade: 'g2' })).toBe(false);
  expect(allowed({ ...video, assignedGroupIds: ['group2'] })).toBe(false);
  expect(allowed({ ...video, status: 'draft' })).toBe(false);
  expect(allowed({ ...video, expirationDate: '2000-01-01' })).toBe(false);
  await expect(studentAudience('Bearer demo', 'center', 'unknown')).rejects.toThrow();
});
