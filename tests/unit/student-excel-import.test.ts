import { describe, expect, it } from 'vitest';
import { validateStudentImportRecords, type EducationalStage } from '@/lib/students/excel-import';

const SAMPLE_STAGES: EducationalStage[] = [
  {
    id: 'secondary',
    tenantId: 'tenant-1',
    nameAr: 'المرحلة الثانوية',
    order: 1,
    accountingModel: 'independent',
    grades: [
      { id: '1_sec', tenantId: 'tenant-1', stageId: 'secondary', nameAr: 'الصف الأول الثانوي', order: 1 },
      { id: '2_sec', tenantId: 'tenant-1', stageId: 'secondary', nameAr: 'الصف الثاني الثانوي', order: 2 },
    ],
  },
];

describe('Feature 1: Excel/CSV Student Import Preview & Validation', () => {
  it('resolves Arabic headers, stages, grades, and Egyptian phones accurately', () => {
    const preview = validateStudentImportRecords(
      [
        {
          'الاسم بالكامل': 'سارة أحمد محمود',
          'هاتف الطالب': '٠١٠١٢٣٤٥٦٧٨',
          'هاتف ولي الأمر': '01123456789',
          'المرحلة': 'المرحلة الثانوية',
          'الصف': 'الصف الأول الثانوي',
          'كود الطالب': 'STD-901',
        },
        {
          'الاسم بالكامل': 'م',
          'هاتف الطالب': '01912345678',
          'المرحلة': 'مرحلة غير موجودة',
        },
        {
          'الاسم بالكامل': 'طالب مكرر',
          'هاتف الطالب': '01099998888',
          'كود الطالب': 'STD-EXISTING',
        },
      ],
      {
        stages: SAMPLE_STAGES,
        existingStudents: [
          {
            id: 'std-1',
            fullName: 'طالب حالي',
            studentCode: 'STD-EXISTING',
            phone: '01200001111',
          },
        ],
      }
    );

    expect(preview.validCount).toBe(1);
    expect(preview.errorCount).toBe(1);
    expect(preview.duplicateCount).toBe(1);

    expect(preview.rows[0].status).toBe('valid');
    expect(preview.rows[0].phone).toBe('01012345678');
    expect(preview.rows[0].resolvedStageId).toBe('secondary');
    expect(preview.rows[0].resolvedGradeId).toBe('1_sec');

    expect(preview.rows[1].status).toBe('error');
    expect(preview.rows[1].errors.length).toBeGreaterThanOrEqual(2);

    expect(preview.rows[2].status).toBe('duplicate');
  });
});
