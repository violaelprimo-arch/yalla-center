import { describe, expect, it } from 'vitest';
import {
  generateStudentMonthlyReportPdf,
  generateTeacherMonthlyStatementPdf,
} from '@/lib/reports/monthly-pdfs';

describe('Feature 5: Teacher Monthly Statement & Student Performance PDFs', () => {
  it('generates a valid teacher monthly statement PDF', () => {
    const doc = generateTeacherMonthlyStatementPdf({
      teacherName: 'Ahmed Abdelaziz',
      centerName: 'Elmaher Center',
      month: '2026-12',
      gross: 8500,
      advances: 1000,
      net: 7500,
      groups: [
        { name: 'Group 1 Sec', due: 5000 },
        { name: 'Group 2 Sec', due: 3500 },
      ],
    });
    expect(doc.output('arraybuffer').byteLength).toBeGreaterThan(500);
  });

  it('generates a valid student monthly performance PDF', () => {
    const doc = generateStudentMonthlyReportPdf({
      studentName: 'Sara Ahmed',
      studentCode: 'STD-101',
      centerName: 'Elmaher Center',
      month: '2026-12',
      attendancePresent: 7,
      attendanceTotal: 8,
      attendanceRate: 88,
      balanceDue: 0,
      enrollmentsCount: 2,
    });
    expect(doc.output('arraybuffer').byteLength).toBeGreaterThan(500);
  });
});
