import { jsPDF } from 'jspdf';
import type { CashierShift } from '@/lib/dal/types';

export interface ShiftClosingReconciliation {
  shiftId: string;
  centerName: string;
  cashierName: string;
  openedAt: string;
  closedAt: string;
  openingCash: number;
  cashCollected: number;
  cashExpenses: number;
  expectedCash: number;
  actualCash: number;
  variance: number;
  reconciliationStatus: 'matched' | 'surplus' | 'deficit';
  reconciliationLabelAr: string;
  notes?: string;
}

export function buildShiftClosingReconciliation(
  shift: CashierShift,
  options: { centerName: string; actualCashOverride?: number; notesOverride?: string }
): ShiftClosingReconciliation {
  const expectedCash = Math.round((shift.expectedCash ?? 0) * 100) / 100;
  const actualCash =
    Math.round(
      ((options.actualCashOverride ?? shift.actualCash ?? shift.expectedCash) || 0) * 100
    ) / 100;
  const variance = Math.round((actualCash - expectedCash) * 100) / 100;
  const reconciliationStatus: ShiftClosingReconciliation['reconciliationStatus'] =
    variance === 0 ? 'matched' : variance > 0 ? 'surplus' : 'deficit';
  const reconciliationLabelAr =
    reconciliationStatus === 'matched'
      ? 'مطابقة تامة (Matched)'
      : reconciliationStatus === 'surplus'
        ? `فائض نقدي (+${variance.toFixed(2)} EGP)`
        : `عجز نقدي (${variance.toFixed(2)} EGP)`;

  return {
    shiftId: shift.id,
    centerName: options.centerName,
    cashierName: shift.cashierUserId,
    openedAt: shift.openedAt,
    closedAt: shift.closedAt || new Date().toISOString(),
    openingCash: shift.openingCash || 0,
    cashCollected: shift.cashCollected || 0,
    cashExpenses: shift.cashDisbursed || 0,
    expectedCash,
    actualCash,
    variance,
    reconciliationStatus,
    reconciliationLabelAr,
    notes: options.notesOverride ?? shift.notes,
  };
}

export function generateShiftClosingPdf(summary: ShiftClosingReconciliation): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFillColor(11, 19, 43);
  doc.rect(0, 0, 210, 32, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('Yalla Center — Cashier Shift Closing Report', 14, 15);
  doc.setFontSize(10);
  doc.setTextColor(56, 189, 248);
  doc.text(`Shift ID: ${summary.shiftId}  |  Closed: ${summary.closedAt.slice(0, 16).replace('T', ' ')}`, 14, 24);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  let y = 44;
  const rows: Array<[string, string]> = [
    ['Center', summary.centerName],
    ['Cashier', summary.cashierName],
    ['Opened At', summary.openedAt.slice(0, 16).replace('T', ' ')],
    ['Closed At', summary.closedAt.slice(0, 16).replace('T', ' ')],
    ['Opening Cash', `${summary.openingCash.toFixed(2)} EGP`],
    ['(+) Cash Collected', `+${summary.cashCollected.toFixed(2)} EGP`],
    ['(-) Cash Expenses', `-${summary.cashExpenses.toFixed(2)} EGP`],
    ['Expected Cash (System)', `${summary.expectedCash.toFixed(2)} EGP`],
    ['Actual Cash (Counted)', `${summary.actualCash.toFixed(2)} EGP`],
    ['Variance (Actual - Expected)', `${summary.variance >= 0 ? '+' : ''}${summary.variance.toFixed(2)} EGP`],
    ['Reconciliation Status', summary.reconciliationStatus.toUpperCase()],
  ];

  for (const [label, value] of rows) {
    doc.setFont('helvetica', 'bold');
    doc.text(`${label}:`, 14, y);
    doc.setFont('helvetica', 'normal');
    doc.text(String(value), 90, y);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, y + 3, 196, y + 3);
    y += 10;
  }

  if (summary.notes) {
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.text('Notes:', 14, y);
    doc.setFont('helvetica', 'normal');
    doc.text(summary.notes.slice(0, 180), 14, y + 7, { maxWidth: 180 });
  }

  return doc;
}

export function downloadShiftClosingPdf(summary: ShiftClosingReconciliation): void {
  const doc = generateShiftClosingPdf(summary);
  doc.save(`shift-closing-${summary.shiftId}.pdf`);
}
