import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { User as FirebaseUser } from 'firebase/auth';
import { TeacherStudentsTab } from '@/components/teachers/teacher-students-tab';
import { TeacherWeeklyTimetable } from '@/components/teachers/teacher-weekly-timetable';
import { TeacherProfileTab } from '@/components/teachers/teacher-profile-tab';
import { AvatarCropperModal } from '@/components/teachers/avatar-cropper-modal';
import type { TeacherPortalData } from '@/lib/firebase/teacher-service';

function makePortal(overrides?: Partial<TeacherPortalData['teacher']>): TeacherPortalData {
  return {
    tenant: {
      id: 'tenant-1',
      slug: 'elmaher',
      nameAr: 'سنتر الماهر',
    },
    teacher: {
      id: 'teacher-1',
      uid: 'uid-zizo',
      fullName: 'أحمد عبد العزيز',
      phone: '01121320507',
      phone2: '',
      avatarData: null,
      avatarUrl: null,
      username: 'zizo',
      email: 'ahmed@example.com',
      linkedGoogleEmail: null,
      bio: 'مدرس رياضيات ثانوي',
      stages: ['secondary'],
      specialties: ['تفاضل وتكامل'],
      subjectIds: ['subj-math'],
      subjects: [{ id: 'subj-math', nameAr: 'الرياضيات' }],
      availableStages: [{ id: 'secondary', nameAr: 'المرحلة الثانوية' }],
      availableSubjects: [{ id: 'subj-math', nameAr: 'الرياضيات', stage: 'secondary', grade: '3_sec' }],
      active: true,
      version: 3,
      updatedAt: '2026-12-01T10:00:00Z',
      contracts: [{ model: 'private', value: 100, level: 'secondary' }],
      permissions: ['viewStudents', 'viewSchedule', 'viewAccount', 'requestExtraSession', 'viewStudentDetails'],
      tabs: ['account', 'schedule', 'students', 'extraSession', 'materials', 'exams', 'profile'],
      ...overrides,
    },
    schedule: [],
    assignedGroups: [
      {
        id: 'grp-1',
        name: '3ث - رياضيات - السبت و الثلاثاء 10ص',
        branchId: 'b1',
        branchName: 'بيجام',
        stageId: 'secondary',
        stageName: 'المرحلة الثانوية',
        gradeId: '3_sec',
        gradeName: 'الصف الثالث الثانوي',
        subjectId: 'subj-math',
        subjectName: 'الرياضيات',
        classroomId: 'room-1',
        classroomName: 'قاعة 1',
        scheduleDay: 6,
        startTime: '10:00',
        endTime: '13:00',
        weeklySlots: [],
        maxStudents: 120,
        studentCount: 1,
      },
    ],
    groups: [{ id: 'grp-1', name: '3ث - رياضيات - السبت و الثلاثاء 10ص' }],
    students: [
      {
        id: 'std-mariam',
        name: 'مريم محمد عبد الفتاح',
        code: '3240',
        isActive: true,
        groupIds: ['grp-1'],
        enrolledGroups: [
          {
            id: 'grp-1',
            name: '3ث - رياضيات - السبت و الثلاثاء 10ص',
            subjectId: 'subj-math',
            subjectName: 'الرياضيات',
            branchId: 'b1',
            branchName: 'بيجام',
            gradeId: '3_sec',
            gradeName: 'الصف الثالث الثانوي',
            enrolledAt: '2026-11-28T20:29:56.596Z',
          },
        ],
        attendanceRate: 100,
        presentCount: 2,
        lateCount: 0,
        absentCount: 0,
        totalAttendanceRecords: 2,
        performanceAverage: 90,
        gradedExamsCount: 1,
        lastActivityAt: '2026-11-29T10:05:00Z',
        phone: '01140146898',
        guardianPhone: '01126250744',
        stage: 'secondary',
        stageName: 'المرحلة الثانوية',
        grade: '3_sec',
        gradeName: 'الصف الثالث الثانوي',
        division: 'scientific_math',
      },
    ],
    studentSummary: {
      totalStudents: 1,
      activeStudents: 1,
      totalGroups: 1,
      averageAttendanceRate: 100,
      averagePerformance: 90,
    },
    timetable: {
      today: '2026-12-01',
      windowFrom: '2026-11-10',
      windowThrough: '2027-01-05',
      sessions: [
        {
          id: 'sess-1',
          groupId: 'grp-1',
          groupName: '3ث - رياضيات - السبت و الثلاثاء 10ص',
          date: '2026-12-01',
          startTime: '10:00',
          endTime: '13:00',
          classroomId: 'room-1',
          classroomName: 'قاعة 1',
          branchId: 'b1',
          branchName: 'بيجام',
          stageId: 'secondary',
          stageName: 'المرحلة الثانوية',
          gradeId: '3_sec',
          gradeName: 'الصف الثالث الثانوي',
          subjectId: 'subj-math',
          subjectName: 'الرياضيات',
          status: 'scheduled',
          notes: undefined,
          enrolledCount: 1,
        },
      ],
      roomOccupancy: [
        {
          id: 'sess-1',
          date: '2026-12-01',
          startTime: '10:00',
          endTime: '13:00',
          classroomId: 'room-1',
          classroomName: 'قاعة 1',
          branchId: 'b1',
          groupId: 'grp-1',
          isOwnTeacher: true,
          label: '3ث - رياضيات - السبت و الثلاثاء 10ص',
          status: 'scheduled',
        },
      ],
      classrooms: [
        { id: 'room-1', nameAr: 'قاعة 1', branchId: 'b1', branchName: 'بيجام', capacity: 120, equipment: { projector: true, airConditioning: true }, status: 'available' },
        { id: 'room-2', nameAr: 'قاعة 2', branchId: 'b1', branchName: 'بيجام', capacity: 50, equipment: { projector: false, airConditioning: false }, status: 'out_of_service' },
      ],
      branches: [{ id: 'b1', tenantId: 't1', nameAr: 'بيجام', address: '', phone: '', isActive: true, createdAt: '' }],
      extraSessionRequests: [],
    },
    account: null,
  };
}

describe('Teacher Portal UI Components (Phases 2, 3, 4, 6, 7)', () => {
  it('renders TeacherStudentsTab KPIs, search filter, and opens authorized Student Detail Drawer', () => {
    const portal = makePortal();
    render(<TeacherStudentsTab portal={portal} />);

    expect(screen.getByText('طلابي')).toBeInTheDocument();
    expect(screen.getByText('مريم محمد عبد الفتاح')).toBeInTheDocument();
    expect(screen.getByText('#3240')).toBeInTheDocument();

    // Search miss & reset
    const search = screen.getByLabelText('بحث في طلابي');
    fireEvent.change(search, { target: { value: 'غير موجود' } });
    expect(screen.getByText('لا توجد نتائج مطابقة لخيارات البحث الحالية')).toBeInTheDocument();
    fireEvent.click(screen.getByText('إظهار جميع الطلاب'));
    expect(screen.getByText('مريم محمد عبد الفتاح')).toBeInTheDocument();

    // Open Student Detail Drawer
    fireEvent.click(screen.getByRole('button', { name: /التفاصيل/ }));
    const dialog = screen.getByRole('dialog', { name: /ملف الطالب مريم محمد عبد الفتاح/ });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText('01140146898')).toBeInTheDocument();
  });

  it('hides student phone in Student Detail Drawer when viewStudentDetails permission is revoked', () => {
    const portal = makePortal({ permissions: ['viewStudents'] });
    render(<TeacherStudentsTab portal={portal} />);
    fireEvent.click(screen.getByRole('button', { name: /التفاصيل/ }));
    expect(screen.getByText(/بيانات الاتصال الكاملة محجوبة/)).toBeInTheDocument();
  });

  it('renders TeacherWeeklyTimetable with Arabic days, classroom availability, and Lesson Detail Drawer', () => {
    const portal = makePortal();
    const onRequestExtra = vi.fn();
    render(
      <TeacherWeeklyTimetable
        centerName="سنتر الماهر"
        portal={portal}
        onRequestExtraSession={onRequestExtra}
      />
    );

    expect(screen.getByText('جدول الحصص الأسبوعي')).toBeInTheDocument();
    expect(screen.getByText('حالة القاعات والفترات المتاحة')).toBeInTheDocument();
    expect(screen.getByText('خارج الخدمة')).toBeInTheDocument();

    // Click session card to open Lesson Detail Drawer (may appear in desktop + mobile view)
    const sessionButtons = screen.getAllByRole('button', { name: /3ث - رياضيات/ });
    fireEvent.click(sessionButtons[0]);
    expect(screen.getByRole('dialog', { name: /تفاصيل الحصة/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /طلب موعد إضافي/ }));
    expect(onRequestExtra).toHaveBeenCalledWith(expect.objectContaining({ groupId: 'grp-1', date: '2026-12-01' }));
  });

  it('renders TeacherProfileTab with Read-Only Permissions and hides local Change Password when Google-only', () => {
    const portal = makePortal();
    const googleOnlyUser = {
      uid: 'uid-zizo',
      email: 'ahmed@gmail.com',
      providerData: [{ providerId: 'google.com', email: 'ahmed@gmail.com' }],
    } as unknown as FirebaseUser;

    render(
      <TeacherProfileTab
        centerSlug="elmaher"
        centerName="سنتر الماهر"
        portal={portal}
        firebaseUser={googleOnlyUser}
        onRefreshPortal={vi.fn()}
      />
    );

    expect(screen.getByText('الصلاحيات المعتمدة')).toBeInTheDocument();
    expect(screen.getByText('للقراءة فقط (Read Only)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /تعديل الملف الشخصي/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /تغيير اسم المستخدم/ })).toBeInTheDocument();
    // Google-only user must NOT see "تغيير كلمة المرور", instead sees "إعداد كلمة مرور محلية"
    expect(screen.queryByRole('button', { name: 'تغيير كلمة المرور' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'إعداد كلمة مرور محلية' })).toBeInTheDocument();

    // Open Profile Editing Modal and verify allowed personal fields
    fireEvent.click(screen.getByRole('button', { name: /تعديل الملف الشخصي/ }));
    const editDialog = screen.getByRole('dialog', { name: /تعديل الملف الشخصي/ });
    expect(editDialog).toBeInTheDocument();
    expect(within(editDialog).getByDisplayValue('أحمد عبد العزيز')).toBeInTheDocument();
    expect(within(editDialog).getByDisplayValue('01121320507')).toBeInTheDocument();
  });

  it('validates AvatarCropperModal accepts JPEG/PNG/WebP <=10MB and rejects unsupported or oversized files', () => {
    render(
      <AvatarCropperModal
        open={true}
        centerSlug="elmaher"
        currentAvatarUrl={null}
        teacherName="أحمد عبد العزيز"
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'تعديل الصورة الشخصية' });
    const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    const invalidFile = new File(['hello'], 'doc.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [invalidFile] } });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('JPEG وPNG وWebP فقط');

    const hugeFile = new File([new Uint8Array(1024)], 'big.png', { type: 'image/png' });
    Object.defineProperty(hugeFile, 'size', { value: 11 * 1024 * 1024 });
    fireEvent.change(fileInput, { target: { files: [hugeFile] } });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('10 ميجابايت');
  });
});
