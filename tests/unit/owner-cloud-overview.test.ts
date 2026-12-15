import { describe, it, expect } from 'vitest';
import { overviewCenters } from '@/lib/saas/overview';

describe('owner overview cloud centers', () => {
  it('distinguishes missing data from zero', () => {
    const [center] = overviewCenters([{id:'1',slug:'test',studentsCount:0}]);
    expect(center.studentsCount).toBe(0);
    expect(center.billingAmount).toBeNull();
    expect(center.aiBalance).toBeNull();
  });
  it('preserves suspension and normalizes legacy plans', () => {
    const [center] = overviewCenters([{id:'1',slug:'test',isActive:false,subscriptionPlan:'pro'}]);
    expect(center.status).toBe('suspended');
    expect(center.subscriptionPlanId).toBe('plan-pro');
  });
  it('does not display failures as empty lists', () => {
    expect(() => overviewCenters(null)).toThrow();
    expect(overviewCenters([])).toEqual([]);
  });
});
