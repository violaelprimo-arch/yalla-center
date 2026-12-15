import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StudentPage from '@/app/center/[centerSlug]/student-portal/page';

const fixture = vi.hoisted(() => {
  const empty = async () => [];
  return {
    role: 'PLATFORM_OWNER',
    dal: {
      getUsers: async () => [
        { id: 'first', fullName: 'First Preview', balanceDue: 250 },
        { id: 'second', fullName: 'Second Preview', balanceDue: 0 },
      ],
      getInvoices: vi.fn(empty), getStudentEnrollmentDetails: empty,
      getStudentAttendanceHistory: empty, getMaterials: empty, getExams: empty,
    },
  };
});
vi.mock('@/lib/dal/factory', () => ({ getDataProvider: () => fixture.dal }));
vi.mock('@/components/layout/tenant-provider', () => ({
  useTenant: () => ({
    currentRole: fixture.role, tenant: { id: 'qa', slug: 'qa' },
    currentUser: { id: fixture.role === 'STUDENT' ? 'second' : 'admin' },
    masterData: { auth: { loading: false, idToken: 'fixture' } },
  }),
}));
vi.mock('@/components/motion/animated-metric', () => ({ AnimatedMetric: ({ value }: {value: number}) => <span>{value}</span> }));
vi.mock('@/components/motion/grade-progress-animation', () => ({ GradeProgressAnimation: () => null }));
vi.mock('@/components/ui/interactive-chart', () => ({ InteractiveBarChart: () => null }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
describe('student preview', () => {
  it('changes the visible profile and invoice query together', async () => {
    fixture.role = 'PLATFORM_OWNER';
    render(<StudentPage />);
    const select = await screen.findByLabelText('اختيار الطالب للمعاينة');
    expect(screen.getByText('250')).toBeTruthy();
    fireEvent.change(select, { target: { value: 'second' } });
    expect(await screen.findByRole('heading', {name:'Second Preview'})).toBeTruthy();
    expect(screen.queryByText('250')).toBeNull();
    expect(fixture.dal.getInvoices).toHaveBeenLastCalledWith('qa', {studentId:'second'});
  });
  it('keeps student login on the linked record without a selector', async () => {
    fixture.role = 'STUDENT';
    render(<StudentPage />);
    expect(await screen.findByRole('heading', {name:'Second Preview'})).toBeTruthy();
    expect(screen.queryByLabelText('اختيار الطالب للمعاينة')).toBeNull();
    expect(screen.queryByText('First Preview')).toBeNull();
  });
});
