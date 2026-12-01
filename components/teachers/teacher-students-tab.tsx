'use client';

import React, { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Eye,
  Filter,
  GraduationCap,
  Layers,
  Lock,
  Phone,
  RotateCcw,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { KpiCard } from '@/components/ui/kpi-card';
import type { TeacherPortalData } from '@/lib/firebase/teacher-service';

type PortalStudent = TeacherPortalData['students'][number];

const PAGE_SIZE = 12;

function attendanceBucket(rate: number | null): 'high' | 'medium' | 'low' | 'unrecorded' {
  if (rate === null) return 'unrecorded';
  if (rate >= 80) return 'high';
  if (rate >= 50) return 'medium';
  return 'low';
}

function performanceBucket(avg: number | null): 'excellent' | 'good' | 'needs_support' | 'ungraded' {
  if (avg === null) return 'ungraded';
  if (avg >= 85) return 'excellent';
  if (avg >= 65) return 'good';
  return 'needs_support';
}

export interface TeacherStudentsTabProps {
  portal: TeacherPortalData;
  loading?: boolean;
}

export function TeacherStudentsTab({ portal, loading = false }: TeacherStudentsTabProps) {
  const students = portal.students;
  const summary = portal.studentSummary;
  const hasDetailPermission = portal.teacher.permissions.includes('viewStudentDetails');

  const [searchQuery, setSearchQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [gradeFilter, setGradeFilter] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [attendanceFilter, setAttendanceFilter] = useState<'all' | 'high' | 'medium' | 'low' | 'unrecorded'>('all');
  const [performanceFilter, setPerformanceFilter] = useState<'all' | 'excellent' | 'good' | 'needs_support' | 'ungraded'>('all');
  const [page, setPage] = useState(1);
  const [selectedStudent, setSelectedStudent] = useState<PortalStudent | null>(null);

  const filterOptions = useMemo(() => {
    const groupsMap = new Map<string, string>();
    const gradesMap = new Map<string, string>();
    const subjectsMap = new Map<string, string>();

    for (const g of portal.assignedGroups) {
      groupsMap.set(g.id, g.name);
      if (g.gradeId) gradesMap.set(g.gradeId, g.gradeName || g.gradeId);
      if (g.subjectId) subjectsMap.set(g.subjectId, g.subjectName || g.subjectId);
    }
    for (const s of students) {
      for (const eg of s.enrolledGroups ?? []) {
        groupsMap.set(eg.id, eg.name);
        if (eg.gradeId) gradesMap.set(eg.gradeId, eg.gradeName || eg.gradeId);
        if (eg.subjectId) subjectsMap.set(eg.subjectId, eg.subjectName || eg.subjectId);
      }
    }

    return {
      groups: Array.from(groupsMap.entries()).map(([id, name]) => ({ id, name })),
      grades: Array.from(gradesMap.entries()).map(([id, name]) => ({ id, name })),
      subjects: Array.from(subjectsMap.entries()).map(([id, name]) => ({ id, name })),
    };
  }, [portal.assignedGroups, students]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((student) => {
      if (q) {
        const matchesText =
          student.name.toLowerCase().includes(q) ||
          (student.code || '').toLowerCase().includes(q) ||
          (student.phone || '').toLowerCase().includes(q);
        if (!matchesText) return false;
      }
      if (groupFilter !== 'all' && !(student.groupIds ?? []).includes(groupFilter)) {
        return false;
      }
      if (
        gradeFilter !== 'all' &&
        student.grade !== gradeFilter &&
        !(student.enrolledGroups ?? []).some((eg) => eg.gradeId === gradeFilter)
      ) {
        return false;
      }
      if (
        subjectFilter !== 'all' &&
        !(student.enrolledGroups ?? []).some((eg) => eg.subjectId === subjectFilter)
      ) {
        return false;
      }
      if (attendanceFilter !== 'all' && attendanceBucket(student.attendanceRate) !== attendanceFilter) {
        return false;
      }
      if (performanceFilter !== 'all' && performanceBucket(student.performanceAverage) !== performanceFilter) {
        return false;
      }
      return true;
    });
  }, [students, searchQuery, groupFilter, gradeFilter, subjectFilter, attendanceFilter, performanceFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedStudents = useMemo(
    () => filteredStudents.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredStudents, safePage]
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    groupFilter !== 'all' ||
    gradeFilter !== 'all' ||
    subjectFilter !== 'all' ||
    attendanceFilter !== 'all' ||
    performanceFilter !== 'all';

  function resetFilters() {
    setSearchQuery('');
    setGroupFilter('all');
    setGradeFilter('all');
    setSubjectFilter('all');
    setAttendanceFilter('all');
    setPerformanceFilter('all');
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-foreground flex items-center gap-2">
            <Users className="w-6 h-6 text-brand-cyan-500" />
            <span>طلابي</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            الطلاب المقيدون فعليًا في مجموعاتك المسندة مع متابعة الحضور والأداء الأكاديمي
          </p>
        </div>
        <Badge variant="cyan" className="font-bold">
          {filteredStudents.length} من أصل {students.length} طالب
        </Badge>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <KpiCard
          title="إجمالي الطلاب"
          value={summary?.totalStudents ?? students.length}
          icon={Users}
          tone="cyan"
          loading={loading}
        />
        <KpiCard
          title="المجموعات"
          value={summary?.totalGroups ?? portal.assignedGroups.length}
          icon={Layers}
          tone="navy"
          loading={loading}
        />
        <KpiCard
          title="الطلاب النشطون"
          value={summary?.activeStudents ?? students.filter((s) => s.isActive).length}
          icon={UserCheck}
          tone="success"
          loading={loading}
        />
        <KpiCard
          title="نسبة الحضور"
          value={summary?.averageAttendanceRate !== null && summary?.averageAttendanceRate !== undefined ? summary.averageAttendanceRate : '—'}
          suffix={summary?.averageAttendanceRate !== null && summary?.averageAttendanceRate !== undefined ? '%' : undefined}
          icon={Activity}
          tone="cyan"
          loading={loading}
        />
        <KpiCard
          title="متوسط الأداء"
          value={summary?.averagePerformance !== null && summary?.averagePerformance !== undefined ? summary.averagePerformance : '—'}
          suffix={summary?.averagePerformance !== null && summary?.averagePerformance !== undefined ? '%' : undefined}
          icon={Award}
          tone="warning"
          loading={loading}
        />
      </div>

      {/* Search & Filter Controls */}
      <Card className="p-4 space-y-3 border border-border">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted-foreground absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="ابحث باسم الطالب أو الكود أو رقم الهاتف..."
              aria-label="بحث في طلابي"
              className="w-full h-10 rounded-xl border border-input bg-background pr-10 pl-3 text-sm font-semibold"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            <select
              value={groupFilter}
              onChange={(e) => {
                setGroupFilter(e.target.value);
                setPage(1);
              }}
              aria-label="تصفية بالمجموعة"
              className="h-10 rounded-xl border border-input bg-background px-2.5 text-xs font-bold"
            >
              <option value="all">كل المجموعات</option>
              {filterOptions.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>

            <select
              value={gradeFilter}
              onChange={(e) => {
                setGradeFilter(e.target.value);
                setPage(1);
              }}
              aria-label="تصفية بالصف"
              className="h-10 rounded-xl border border-input bg-background px-2.5 text-xs font-bold"
            >
              <option value="all">كل الصفوف</option>
              {filterOptions.grades.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>

            <select
              value={subjectFilter}
              onChange={(e) => {
                setSubjectFilter(e.target.value);
                setPage(1);
              }}
              aria-label="تصفية بالمادة"
              className="h-10 rounded-xl border border-input bg-background px-2.5 text-xs font-bold"
            >
              <option value="all">كل المواد</option>
              {filterOptions.subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>

            <select
              value={attendanceFilter}
              onChange={(e) => {
                setAttendanceFilter(e.target.value as typeof attendanceFilter);
                setPage(1);
              }}
              aria-label="تصفية بنسبة الحضور"
              className="h-10 rounded-xl border border-input bg-background px-2.5 text-xs font-bold"
            >
              <option value="all">الحضور: الكل</option>
              <option value="high">منتظم (≥ 80%)</option>
              <option value="medium">متوسط (50% - 79%)</option>
              <option value="low">يحتاج متابعة (&lt; 50%)</option>
              <option value="unrecorded">لم يُسجل بعد</option>
            </select>

            <select
              value={performanceFilter}
              onChange={(e) => {
                setPerformanceFilter(e.target.value as typeof performanceFilter);
                setPage(1);
              }}
              aria-label="تصفية بمستوى الأداء"
              className="h-10 rounded-xl border border-input bg-background px-2.5 text-xs font-bold"
            >
              <option value="all">الأداء: الكل</option>
              <option value="excellent">متفوق (≥ 85%)</option>
              <option value="good">جيد (65% - 84%)</option>
              <option value="needs_support">يحتاج دعم (&lt; 65%)</option>
              <option value="ungraded">بدون اختبارات بعد</option>
            </select>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="flex items-center justify-between pt-1 border-t border-border/60 text-xs">
            <span className="text-muted-foreground flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-brand-cyan-500" />
              تم عرض {filteredStudents.length} طالب وفق الفلاتر المحددة
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="font-bold text-brand-cyan-600 hover:underline flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              مسح الفلاتر
            </button>
          </div>
        )}
      </Card>

      {/* Students List */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-40 rounded-2xl border border-border bg-muted/40 animate-pulse" />
          ))}
        </div>
      ) : paginatedStudents.length === 0 ? (
        <Card className="p-10 text-center space-y-3 border border-border">
          <GraduationCap className="w-10 h-10 mx-auto text-muted-foreground/60" />
          <p className="text-base font-black text-foreground">
            {students.length === 0
              ? 'لا يوجد طلاب مقيدون في مجموعاتك المسندة حاليًا'
              : 'لا توجد نتائج مطابقة لخيارات البحث الحالية'}
          </p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            {students.length === 0
              ? 'عند قيام إدارة السنتر بتقييد الطلاب داخل مجموعاتك، ستظهر بطاقاتهم تلقائيًا هنا.'
              : 'جرّب تعديل كلمات البحث أو مسح الفلاتر لعرض جميع طلابك.'}
          </p>
          {hasActiveFilters && (
            <Button type="button" variant="outline" onClick={resetFilters}>
              إظهار جميع الطلاب
            </Button>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {paginatedStudents.map((student) => (
            <Card
              key={student.id}
              className="p-4 border border-border hover:border-brand-cyan-500/50 transition-all hover:shadow-md flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-11 w-11 rounded-2xl bg-brand-cyan-500/15 text-brand-cyan-600 font-black flex items-center justify-center shrink-0">
                      {student.name.trim().charAt(0) || 'ط'}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-black text-foreground truncate">{student.name}</h3>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        {student.code && (
                          <span className="font-mono font-bold bg-muted px-1.5 py-0.5 rounded" dir="ltr">
                            #{student.code}
                          </span>
                        )}
                        {student.gradeName && <span>{student.gradeName}</span>}
                      </div>
                    </div>
                  </div>
                  <Badge variant={student.isActive ? 'success' : 'outline'}>
                    {student.isActive ? 'نشط' : 'موقوف'}
                  </Badge>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(student.enrolledGroups ?? []).map((eg) => (
                    <Badge key={eg.id} variant="outline" className="text-[11px] font-semibold">
                      <BookOpen className="w-3 h-3 ml-1 text-brand-cyan-500" />
                      {eg.name}
                    </Badge>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="rounded-xl bg-muted/40 p-2.5">
                    <div className="text-[10px] font-bold text-muted-foreground">الحضور</div>
                    <div className="text-sm font-black text-foreground">
                      {student.attendanceRate !== null ? `${student.attendanceRate}%` : 'لم يُسجل'}
                    </div>
                    {student.totalAttendanceRecords > 0 && (
                      <div className="text-[10px] text-muted-foreground">
                        حضر {student.presentCount + student.lateCount} / {student.totalAttendanceRecords}
                      </div>
                    )}
                  </div>
                  <div className="rounded-xl bg-muted/40 p-2.5">
                    <div className="text-[10px] font-bold text-muted-foreground">الأداء والاختبارات</div>
                    <div className="text-sm font-black text-foreground">
                      {student.performanceAverage !== null ? `${student.performanceAverage}%` : 'لا توجد درجات'}
                    </div>
                    {student.gradedExamsCount > 0 && (
                      <div className="text-[10px] text-muted-foreground">
                        {student.gradedExamsCount} تقييم مسجل
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-border/70">
                <span className="text-[11px] text-muted-foreground truncate">
                  {hasDetailPermission && student.phone ? (
                    <span dir="ltr">{student.phone}</span>
                  ) : (
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {student.lastActivityAt ? student.lastActivityAt.slice(0, 10) : 'مسجل بالمجموعة'}
                    </span>
                  )}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSelectedStudent(student)}
                >
                  <Eye className="w-3.5 h-3.5 ml-1" />
                  التفاصيل
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-border pt-4">
          <p className="text-xs text-muted-foreground">
            صفحة {safePage} من {totalPages}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronRight className="w-4 h-4 ml-1" />
              السابق
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              التالي
              <ChevronLeft className="w-4 h-4 mr-1" />
            </Button>
          </div>
        </div>
      )}

      {/* Student Detail Drawer */}
      {selectedStudent && (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label={`ملف الطالب ${selectedStudent.name}`}
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setSelectedStudent(null)}
        >
          <div
            className="w-full max-w-md h-full bg-card text-card-foreground border-r border-border shadow-2xl overflow-y-auto p-6 space-y-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-brand-cyan-500/15 text-brand-cyan-600 text-lg font-black flex items-center justify-center">
                  {selectedStudent.name.trim().charAt(0) || 'ط'}
                </div>
                <div>
                  <h3 className="text-lg font-black text-foreground">{selectedStudent.name}</h3>
                  <p className="text-xs text-muted-foreground">
                    كود الطالب: <span dir="ltr" className="font-mono font-bold">{selectedStudent.code || '—'}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudent(null)}
                aria-label="إغلاق تفاصيل الطالب"
                className="h-9 w-9 rounded-xl hover:bg-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-border bg-muted/30 p-3.5">
                <div className="text-xs font-bold text-muted-foreground">نسبة الحضور</div>
                <div className="text-xl font-black text-foreground mt-1">
                  {selectedStudent.attendanceRate !== null ? `${selectedStudent.attendanceRate}%` : '—'}
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">
                  حضور: {selectedStudent.presentCount} · تأخير: {selectedStudent.lateCount} · غياب: {selectedStudent.absentCount}
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-muted/30 p-3.5">
                <div className="text-xs font-bold text-muted-foreground">متوسط الدرجات</div>
                <div className="text-xl font-black text-foreground mt-1">
                  {selectedStudent.performanceAverage !== null ? `${selectedStudent.performanceAverage}%` : '—'}
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">
                  عدد التقييمات: {selectedStudent.gradedExamsCount}
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <h4 className="text-sm font-black text-foreground">المجموعات المشتركة معك</h4>
              {(selectedStudent.enrolledGroups ?? []).map((eg) => (
                <div key={eg.id} className="rounded-2xl border border-border bg-muted/20 p-3.5 space-y-1">
                  <div className="text-sm font-bold text-foreground">{eg.name}</div>
                  <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                    {eg.subjectName && <span>المادة: {eg.subjectName}</span>}
                    {eg.branchName && <span>· الفرع: {eg.branchName}</span>}
                    {eg.enrolledAt && <span>· تاريخ القيد: {eg.enrolledAt.slice(0, 10)}</span>}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-2.5">
              <h4 className="text-sm font-black text-foreground">البيانات الأكاديمية والتواصل المصرح بها</h4>
              {hasDetailPermission ? (
                <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">المرحلة / الصف:</span>
                    <span className="font-bold">
                      {[selectedStudent.stageName || selectedStudent.stage, selectedStudent.gradeName || selectedStudent.grade]
                        .filter(Boolean)
                        .join(' — ') || 'غير محدد'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">هاتف الطالب:</span>
                    <span className="font-bold flex items-center gap-1" dir="ltr">
                      <Phone className="w-3 h-3 text-brand-cyan-500" />
                      {selectedStudent.phone || 'غير مسجل'}
                    </span>
                  </div>
                  {selectedStudent.guardianPhone && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">هاتف ولي الأمر:</span>
                      <span className="font-bold" dir="ltr">
                        {selectedStudent.guardianPhone}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>بيانات الاتصال الكاملة محجوبة لعدم تفعيل صلاحية &quot;الاطلاع على بيانات الطلاب&quot;.</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
