'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/components/layout/tenant-provider';
import type { Classroom, Group, PricingModel } from '@/lib/dal/types';
import { PricingFields, pricingFormInput, pricingFormValues } from '@/components/finance/pricing-fields';
import {
  groupInputSchema, WEEKDAYS, weeklySlots, type WeeklySlot,
} from '@/lib/timetable/group-schedule';

export interface ScheduleTeacher {
  id: string;
  fullName: string;
  isActive: boolean;
  stageIds?: string[];
  subjectIds?: string[];
}

const control = 'w-full min-w-0 rounded-lg border border-border bg-background px-2.5 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan-500';

function Field({ title, children }: { title: string; children: ReactNode }) {
  return <label className="min-w-0 space-y-1 text-sm font-semibold"><span>{title}</span>{children}</label>;
}

export function GroupEditor({ group, classrooms, teachers, onClose, onSaved }: {
  group?: Group;
  classrooms: Classroom[];
  teachers: ScheduleTeacher[];
  onClose: () => void;
  onSaved: (group: Group) => void;
}) {
  const { branches, activeBranchId, masterData, groupData } = useTenant();
  const { stages, subjects } = masterData.data;
  const dialog = useRef<HTMLDialogElement>(null);
  const [id] = useState(() => group?.id ?? `group-${crypto.randomUUID()}`);
  const originalSubject = subjects.find(subject => subject.id === group?.subjectId);
  const originalPricing = group?.pricing;
  const [nameAr, setName] = useState(group?.nameAr ?? '');
  const [stageId, setStage] = useState(group?.stageId ?? originalSubject?.stage ?? '');
  const [gradeId, setGrade] = useState(group?.gradeId ?? originalSubject?.grade ?? '');
  const [subjectId, setSubject] = useState(group?.subjectId ?? '');
  const [teacherId, setTeacher] = useState(group?.teacherId ?? '');
  const [branchId, setBranch] = useState(group?.branchId ?? activeBranchId ?? '');
  const [maxStudents, setMaxStudents] = useState(group ? String(group.maxStudents) : '');
  const [slots, setSlots] = useState<WeeklySlot[]>(() => group
    ? weeklySlots(group).map(slot => ({ ...slot, classroomId: slot.classroomId || group.classroomId }))
    : [{ id: crypto.randomUUID(), scheduleDay: 6, startTime: '14:00', endTime: '15:00', classroomId: '' }]);
  const [model, setModel] = useState<PricingModel>(group?.pricingModel ?? 'center');
  const [values, setValues] = useState(() => originalPricing ? pricingFormValues(originalPricing)
    : group && group.pricingModel !== 'per_session' ? { monthlyFee: String(group.monthlyFee) } : {});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const grades = stages.find(stage => stage.id === stageId)?.grades ?? [];
  const matchingSubjects = subjects.filter(subject => subject.stage === stageId && subject.grade === gradeId);
  const rooms = classrooms.filter(room => room.branchId === branchId);
  const activeTeachers = teachers.filter(teacher => teacher.isActive);
  const qualifiedTeachers = activeTeachers.filter(teacher => {
    const matchesStage = !stageId || !teacher.stageIds || teacher.stageIds.length === 0 || teacher.stageIds.includes(stageId);
    const matchesSubject = !subjectId || !teacher.subjectIds || teacher.subjectIds.length === 0 || teacher.subjectIds.includes(subjectId);
    return matchesStage && matchesSubject;
  });
  const displayTeachers = qualifiedTeachers.length > 0 ? qualifiedTeachers : activeTeachers;
  const activeBranches = branches.filter(branch => branch.isActive);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);

  function updateSlot(slotId: string, changes: Partial<WeeklySlot>) {
    setSlots(previous => previous.map(slot => slot.id === slotId ? { ...slot, ...changes } : slot));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (saving) return;
    const result = groupInputSchema.safeParse({
      id, version: group?.version ?? 0, nameAr, branchId, stageId, gradeId, subjectId, teacherId,
      weeklySlots: slots, pricing: pricingFormInput(model, values),
      maxStudents: maxStudents === '' ? undefined : Number(maxStudents),
    });
    if (!result.success) {
      setError(result.error.issues[0].message);
      return;
    }
    setSaving(true);
    try {
      onSaved(await groupData.save(result.data));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ المجموعة');
    } finally {
      setSaving(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="group-editor-title"
    onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}
    className="m-auto w-[calc(100%-1rem)] max-w-3xl max-h-[92dvh] overflow-y-auto rounded-2xl border border-border bg-card text-foreground shadow-2xl backdrop:bg-black/55"
    dir="rtl">
    <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-3 sm:px-6">
      <h2 id="group-editor-title" className="text-lg font-black">{group ? 'تعديل المجموعة' : 'إضافة مجموعة'}</h2>
      <Button variant="ghost" size="icon" aria-label="إغلاق" disabled={saving} onClick={onClose}><X size={18} /></Button>
    </div>
    <form onSubmit={submit} className="space-y-5 p-4 sm:p-6">
      {error && <p role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
        <Field title="اسم المجموعة"><input className={control} autoFocus required maxLength={120}
          value={nameAr} onChange={event => setName(event.target.value)} /></Field>
        <Field title="المرحلة"><select className={control} value={stageId} required
          onChange={event => { setStage(event.target.value); setGrade(''); setSubject(''); }}>
          <option value="">اختر المرحلة</option>
          {stages.map(stage => <option key={stage.id} value={stage.id}>{stage.nameAr}</option>)}
        </select></Field>
        <Field title="الصف الدراسي"><select className={control} value={gradeId} required disabled={!stageId}
          onChange={event => { setGrade(event.target.value); setSubject(''); }}>
          <option value="">اختر الصف</option>
          {grades.map(grade => <option key={grade.id} value={grade.id}>{grade.nameAr}</option>)}
        </select></Field>
        <Field title="المادة"><select className={control} value={subjectId} required disabled={!gradeId}
          onChange={event => setSubject(event.target.value)}>
          <option value="">{gradeId && !matchingSubjects.length ? 'لا توجد مواد مضافة لهذا الصف' : 'اختر المادة'}</option>
          {matchingSubjects.map(subject => <option key={subject.id} value={subject.id}>{subject.nameAr}</option>)}
        </select></Field>
        <Field title="المعلم"><select aria-label="المعلم" className={control} value={teacherId} required onChange={event => setTeacher(event.target.value)}>
          <option value="">اختر المعلم المسؤول</option>
          {displayTeachers.map(teacher => <option key={teacher.id} value={teacher.id}>{teacher.fullName}</option>)}
        </select></Field>
        <Field title="الفرع"><select className={control} value={branchId} required onChange={event => {
          setBranch(event.target.value);
          setSlots(previous => previous.map(slot => ({ ...slot, classroomId: '' })));
        }}>
          <option value="">اختر الفرع</option>
          {activeBranches.map(branch => <option key={branch.id} value={branch.id}>{branch.nameAr}</option>)}
        </select></Field>
        <Field title="سعة المجموعة (اختياري)"><input type="number" className={control} min={1} max={1000}
          placeholder="حسب سعة القاعات" value={maxStudents} onChange={event => setMaxStudents(event.target.value)} /></Field>
      </div>

      <section className="space-y-2 border-t border-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">المواعيد الأسبوعية</h3>
          <Button type="button" variant="outline" size="sm" disabled={slots.length >= 28} onClick={() => {
            setSlots(previous => [...previous, {
              ...previous[previous.length - 1], id: crypto.randomUUID(),
              scheduleDay: (previous[previous.length - 1].scheduleDay + 1) % 7,
            }]);
          }}><Plus size={16} /> إضافة موعد</Button>
        </div>
        {branchId && !rooms.length && <p className="text-sm text-amber-700 dark:text-amber-300">أضف قاعة للفرع من «البيانات الأساسية ← قائمة الفروع».</p>}
        {slots.map(slot => <div key={slot.id} className="grid grid-cols-2 gap-2 rounded-lg border border-border p-2 sm:grid-cols-[1fr_1fr_1fr_1.45fr_auto] sm:items-end">
          <Field title="اليوم"><select className={control} value={slot.scheduleDay}
            onChange={event => updateSlot(slot.id, { scheduleDay: Number(event.target.value) })}>
            {WEEKDAYS.map(([day, label]) => <option key={day} value={day}>{label}</option>)}
          </select></Field>
          <Field title="وقت البداية"><input className={control} type="time" required dir="ltr" value={slot.startTime}
            onChange={event => updateSlot(slot.id, { startTime: event.target.value })} /></Field>
          <Field title="وقت النهاية"><input className={control} type="time" required dir="ltr" value={slot.endTime}
            onChange={event => updateSlot(slot.id, { endTime: event.target.value })} /></Field>
          <Field title="القاعة"><select className={control} value={slot.classroomId} required
            onChange={event => updateSlot(slot.id, { classroomId: event.target.value })}>
            <option value="">اختر القاعة</option>
            {rooms.map(room => <option key={room.id} value={room.id}>{room.nameAr}</option>)}
          </select></Field>
          {slots.length > 1 && <Button type="button" variant="ghost" size="icon" aria-label="حذف الموعد"
            onClick={() => setSlots(previous => previous.filter(item => item.id !== slot.id))}><Trash2 size={16} /></Button>}
        </div>)}
      </section>

      <section className="space-y-3 border-t border-border pt-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-brand-cyan-500" />
            <h3 className="font-bold text-foreground">نظام محاسبة المعلم</h3>
          </div>
          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-brand-cyan-500/10 text-brand-cyan-600 dark:text-brand-cyan-400 border border-brand-cyan-500/20">
            اتفاق مالي مستقل على مستوى المجموعة
          </span>
        </div>

        {teacherId ? (
          <>
            <PricingFields
              model={model}
              values={values}
              control={control}
              label="طريقة حساب مستحقات المعلم"
              required
              onModel={setModel}
              onAmount={(field, value) => setValues(previous => ({ ...previous, [field]: value }))}
            />
            {group?.pricing && (
              <p className="text-xs text-muted-foreground">
                تطبق تغييرات المواعيد والأسعار على الحصص والفواتير الجديدة، ولا تتأثر الحصص المنتهية بالفعل.
              </p>
            )}
          </>
        ) : (
          <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground bg-muted/20">
            اختر المعلم المسؤول أولاً لعرض وتحديد نظام المحاسبة المالي لهذه المجموعة.
          </div>
        )}
      </section>
      <div className="flex justify-end gap-2 border-t border-border pt-3">
        <Button type="button" variant="outline" disabled={saving} onClick={onClose}>إلغاء</Button>
        <Button type="submit" disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ المجموعة'}</Button>
      </div>
    </form>
  </dialog>;
}
