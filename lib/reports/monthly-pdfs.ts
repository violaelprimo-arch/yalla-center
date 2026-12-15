import { jsPDF } from 'jspdf';

export interface TeacherMonthlyStatementPdfInput {
  teacherName: string;
  centerName: string;
  month: string; // YYYY-MM
  gross: number;
  advances: number;
  net: number;
  groups: Array<{ name: string; due: number }>;
}

export interface StudentMonthlyReportPdfInput {
  studentName: string;
  studentCode: string;
  centerName: string;
  month: string; // YYYY-MM
  attendancePresent: number;
  attendanceTotal: number;
  attendanceRate: number;
  balanceDue: number;
  enrollmentsCount: number;
}

export function generateTeacherMonthlyStatementPdf(input: TeacherMonthlyStatementPdfInput): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFillColor(11, 19, 43);
  doc.rect(0, 0, 210, 32, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('Yalla Center — Teacher Monthly Statement', 14, 15);
  doc.setFontSize(10);
  doc.setTextColor(56, 189, 248);
  doc.text(`Month: ${input.month}  |  Center: ${input.centerName}`, 14, 24);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  let y = 44;

  const summaryRows: Array<[string, string]> = [
    ['Teacher', input.teacherName],
    ['Statement Month', input.month],
    ['Gross Compensation', `${input.gross.toFixed(2)} EGP`],
    ['Advances Deducted', `-${input.advances.toFixed(2)} EGP`],
    ['Net Payable', `${input.net.toFixed(2)} EGP`],
  ];

  for (const [label, value] of summaryRows) {
    doc.setFont('helvetica', 'bold');
    doc.text(`${label}:`, 14, y);
    doc.setFont('helvetica', 'normal');
    doc.text(value, 85, y);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, y + 3, 196, y + 3);
    y += 10;
  }

  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text('Group Breakdown:', 14, y);
  y += 8;
  doc.setFont('helvetica', 'normal');

  if (input.groups.length === 0) {
    doc.text('No group settlements recorded for this month.', 14, y);
  } else {
    for (const g of input.groups) {
      if (y > 275) {
        doc.addPage();
        y = 20;
      }
      doc.text(g.name.slice(0, 60), 14, y);
      doc.text(`${g.due.toFixed(2)} EGP`, 160, y);
      y += 8;
    }
  }

  return doc;
}

export function downloadTeacherMonthlyStatementPdf(input: TeacherMonthlyStatementPdfInput): void {
  const doc = generateTeacherMonthlyStatementPdf(input);
  doc.save(`teacher-statement-${input.month}.pdf`);
}

export function generateStudentMonthlyReportPdf(input: StudentMonthlyReportPdfInput): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFillColor(11, 19, 43);
  doc.rect(0, 0, 210, 32, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('Yalla Center — Student Monthly Performance Report', 14, 15);
  doc.setFontSize(10);
  doc.setTextColor(56, 189, 248);
  doc.text(`Month: ${input.month}  |  Center: ${input.centerName}`, 14, 24);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  let y = 44;

  const rows: Array<[string, string]> = [
    ['Student Name', input.studentName],
    ['Student Code', input.studentCode || 'N/A'],
    ['Active Groups', String(input.enrollmentsCount)],
    ['Sessions Attended', `${input.attendancePresent} / ${input.attendanceTotal}`],
    ['Attendance Rate', `${input.attendanceRate}%`],
    ['Current Balance Due', `${input.balanceDue.toFixed(2)} EGP`],
  ];

  for (const [label, value] of rows) {
    doc.setFont('helvetica', 'bold');
    doc.text(`${label}:`, 14, y);
    doc.setFont('helvetica', 'normal');
    doc.text(value, 85, y);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, y + 3, 196, y + 3);
    y += 10;
  }

  return doc;
}

export function downloadStudentMonthlyReportPdf(input: StudentMonthlyReportPdfInput): void {
  const doc = generateStudentMonthlyReportPdf(input);
  doc.save(`student-report-${input.studentCode || 'student'}-${input.month}.pdf`);
}
