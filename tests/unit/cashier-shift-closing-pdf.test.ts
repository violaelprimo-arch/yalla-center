import { describe, expect, it } from 'vitest';
import {
  buildShiftClosingReconciliation,
  generateShiftClosingPdf,
} from '@/lib/finance/shift-closing-pdf';
import type { CashierShift } from '@/lib/dal/types';

const SAMPLE_SHIFT: CashierShift = {
  id: 'shift-101',
  tenantId: 'tenant-1',
  branchId: 'branch-1',
  cashierUserId: 'uid-1',
  openedAt: '2026-12-16T08:00:00.000Z',
  openingCash: 500,
  cashCollected: 2500,
  digitalCollected: 0,
  cashDisbursed: 300,
  expectedCash: 2700,
  status: 'open',
};

describe('Feature 4: Cashier Shift Closing Reconciliation & PDF Report', () => {
  it('computes matched, surplus, and deficit cash variances accurately', () => {
    const matched = buildShiftClosingReconciliation(SAMPLE_SHIFT, {
      centerName: 'سنتر الماهر',
      actualCashOverride: 2700,
    });
    expect(matched.variance).toBe(0);
    expect(matched.reconciliationStatus).toBe('matched');

    const deficit = buildShiftClosingReconciliation(SAMPLE_SHIFT, {
      centerName: 'سنتر الماهر',
      actualCashOverride: 2650,
      notesOverride: 'فرق فكة',
    });
    expect(deficit.variance).toBe(-50);
    expect(deficit.reconciliationStatus).toBe('deficit');

    const surplus = buildShiftClosingReconciliation(SAMPLE_SHIFT, {
      centerName: 'سنتر الماهر',
      actualCashOverride: 2750,
    });
    expect(surplus.variance).toBe(50);
    expect(surplus.reconciliationStatus).toBe('surplus');
  });

  it('generates a valid PDF document via jsPDF', () => {
    const summary = buildShiftClosingReconciliation(SAMPLE_SHIFT, {
      centerName: 'Yalla Center',
      actualCashOverride: 2700,
    });
    const doc = generateShiftClosingPdf(summary);
    const bytes = doc.output('arraybuffer');
    expect(bytes.byteLength).toBeGreaterThan(500);
  });
});
