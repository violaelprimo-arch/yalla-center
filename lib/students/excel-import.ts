import * as XLSX from 'xlsx';
import type { MasterData } from '@/lib/dal/master-data';
export type EducationalStage = MasterData['stages'][number];
import type { User } from '@/lib/dal/types';

export interface ParsedStudentImportRow {
  rowNumber: number;
  fullName: string;
  phone: string;
  guardianPhone: string;
  stageInput: string;
  gradeInput: string;
  resolvedStageId: string;
  resolvedGradeId: string;
  studentCode: string;
  schoolName: string;
  email: string;
  status: 'valid' | 'error' | 'duplicate';
  errors: string[];
}

export interface StudentImportPreview {
  rows: ParsedStudentImportRow[];
  validCount: number;
  errorCount: number;
  duplicateCount: number;
}

const EGYPTIAN_MOBILE_RE = /^01[0125]\d{8}$/;

export function normalizeImportPhone(raw: unknown): string {
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const str = String(raw ?? '')
    .trim()
    .replace(/[٠-٩]/g, (ch) => String(arabicDigits.indexOf(ch)))
    .replace(/[\s\-().+]/g, '');
  if (str.startsWith('201') && str.length === 12) return str.slice(1);
  if (str.startsWith('00201') && str.length === 14) return str.slice(3);
  if (str.length === 10 && /^1[0125]\d{8}$/.test(str)) return `0${str}`;
  return str;
}

function pickColumn(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const foundKey = Object.keys(record).find(
      (k) => k.trim().toLowerCase() === key.trim().toLowerCase()
    );
    if (foundKey !== undefined && record[foundKey] !== undefined && record[foundKey] !== null) {
      const val = String(record[foundKey]).trim();
      if (val) return val;
    }
  }
  return '';
}

export function validateStudentImportRecords(
  rawRows: Array<Record<string, unknown>>,
  options: {
    stages?: EducationalStage[];
    existingStudents?: Array<Pick<User, 'id' | 'studentCode' | 'phone' | 'fullName'>>;
  } = {}
): StudentImportPreview {
  const stages = options.stages ?? [];
  const existingStudents = options.existingStudents ?? [];

  const existingCodes = new Set(
    existingStudents.map((s) => (s.studentCode || '').trim().toLowerCase()).filter(Boolean)
  );
  const existingPhones = new Set(
    existingStudents.map((s) => normalizeImportPhone(s.phone || '')).filter(Boolean)
  );

  const seenCodesInFile = new Set<string>();
  const seenPhonesInFile = new Set<string>();

  const rows: ParsedStudentImportRow[] = rawRows.map((raw, idx) => {
    const rowNumber = idx + 2; // 1-based + header row
    const fullName = pickColumn(raw, [
      'الاسم بالكامل',
      'اسم الطالب',
      'الاسم',
      'fullName',
      'name',
      'student_name',
    ]);
    const phone = normalizeImportPhone(
      pickColumn(raw, ['هاتف الطالب', 'رقم الطالب', 'الموبايل', 'الهاتف', 'phone', 'mobile'])
    );
    const guardianPhone = normalizeImportPhone(
      pickColumn(raw, [
        'هاتف ولي الأمر',
        'رقم ولي الأمر',
        'ولي الأمر',
        'guardianPhone',
        'parentPhone',
      ])
    );
    const stageInput = pickColumn(raw, ['المرحلة', 'المرحلة التعليمية', 'stage']);
    const gradeInput = pickColumn(raw, ['الصف', 'الصف الدراسي', 'grade']);
    const studentCode = pickColumn(raw, ['كود الطالب', 'الكود', 'studentCode', 'code']);
    const schoolName = pickColumn(raw, ['المدرسة', 'schoolName', 'school']);
    const email = pickColumn(raw, ['البريد الإلكتروني', 'الإيميل', 'email']);

    const errors: string[] = [];

    if (!fullName || fullName.length < 2) {
      errors.push('اسم الطالب مطلوب (حرفان على الأقل).');
    }

    if (!phone && !guardianPhone) {
      errors.push('يجب إدخال رقم هاتف الطالب أو هاتف ولي الأمر.');
    }
    if (phone && !EGYPTIAN_MOBILE_RE.test(phone)) {
      errors.push('رقم هاتف الطالب غير صحيح (يجب أن يكون 11 رقمًا يبدأ بـ 010/011/012/015).');
    }
    if (guardianPhone && !EGYPTIAN_MOBILE_RE.test(guardianPhone)) {
      errors.push('رقم هاتف ولي الأمر غير صحيح (يجب أن يكون 11 رقمًا يبدأ بـ 010/011/012/015).');
    }

    let resolvedStageId = '';
    let resolvedGradeId = '';
    if (stages.length > 0) {
      const matchedStage = stages.find(
        (st) =>
          st.id.toLowerCase() === stageInput.toLowerCase() ||
          st.nameAr.trim() === stageInput.trim()
      );
      if (stageInput && !matchedStage) {
        errors.push(`المرحلة "${stageInput}" غير مسجلة في السنتر.`);
      } else if (matchedStage) {
        resolvedStageId = matchedStage.id;
      }

      if (gradeInput) {
        const searchStages = matchedStage ? [matchedStage] : stages;
        let matchedGradeId = '';
        for (const st of searchStages) {
          const g = st.grades.find(
            (gr) =>
              gr.id.toLowerCase() === gradeInput.toLowerCase() ||
              gr.nameAr.trim() === gradeInput.trim()
          );
          if (g) {
            matchedGradeId = g.id;
            if (!resolvedStageId) resolvedStageId = st.id;
            break;
          }
        }
        if (!matchedGradeId) {
          errors.push(`الصف "${gradeInput}" غير مسجل في السنتر.`);
        } else {
          resolvedGradeId = matchedGradeId;
        }
      }
    } else {
      resolvedStageId = stageInput;
      resolvedGradeId = gradeInput;
    }

    let isDuplicate = false;
    const codeKey = studentCode.trim().toLowerCase();
    if (codeKey) {
      if (existingCodes.has(codeKey) || seenCodesInFile.has(codeKey)) {
        isDuplicate = true;
        errors.push(`كود الطالب (${studentCode}) مكرر أو مسجل بالفعل.`);
      }
      seenCodesInFile.add(codeKey);
    }
    if (phone && EGYPTIAN_MOBILE_RE.test(phone)) {
      if (existingPhones.has(phone) || seenPhonesInFile.has(phone)) {
        isDuplicate = true;
        errors.push(`رقم الهاتف (${phone}) مكرر أو مسجل لطالب آخر.`);
      }
      seenPhonesInFile.add(phone);
    }

    const status: ParsedStudentImportRow['status'] =
      errors.length > 0 ? (isDuplicate ? 'duplicate' : 'error') : 'valid';

    return {
      rowNumber,
      fullName,
      phone,
      guardianPhone,
      stageInput,
      gradeInput,
      resolvedStageId,
      resolvedGradeId,
      studentCode,
      schoolName,
      email,
      status,
      errors,
    };
  });

  return {
    rows,
    validCount: rows.filter((r) => r.status === 'valid').length,
    errorCount: rows.filter((r) => r.status === 'error').length,
    duplicateCount: rows.filter((r) => r.status === 'duplicate').length,
  };
}

export async function parseStudentsSpreadsheetFile(
  file: File,
  options: {
    stages?: EducationalStage[];
    existingStudents?: Array<Pick<User, 'id' | 'studentCode' | 'phone' | 'fullName'>>;
  } = {}
): Promise<StudentImportPreview> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { rows: [], validCount: 0, errorCount: 0, duplicateCount: 0 };
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  return validateStudentImportRecords(rawRows, options);
}

export function downloadStudentsImportTemplate() {
  const sampleRows = [
    {
      'الاسم بالكامل': 'أحمد محمد علي',
      'هاتف الطالب': '01012345678',
      'هاتف ولي الأمر': '01112345678',
      'المرحلة': 'المرحلة الثانوية',
      'الصف': 'الصف الأول الثانوي',
      'كود الطالب': '',
      'المدرسة': 'مدرسة النصر الثانوية',
      'البريد الإلكتروني': '',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'الطلاب');
  XLSX.writeFile(wb, 'yalla-center-students-template.xlsx');
}
