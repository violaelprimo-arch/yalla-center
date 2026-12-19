export interface OverviewCenter {
  id: string;
  slug: string;
  nameAr: string;
  status: 'trial' | 'active' | 'suspended';
  subscriptionPlanId: string;
  planNameAr: string;
  billingFrequency: string;
  billingAmount: number | null;
  studentsCount: number | null;
  branchesCount: number | null;
  aiBalance: number | null;
  aiUsageTotal: number | null;
}

function metric(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function overviewCenters(rows: unknown): OverviewCenter[] {
  if (!Array.isArray(rows)) throw new Error('Invalid center list');
  return rows.map((row): OverviewCenter => {
    if (!row || typeof row.id !== 'string' || typeof row.slug !== 'string') throw new Error('Invalid center');
    const plan = String(row.subscriptionPlanId || row.subscriptionPlan || '').replace(/^plan-/, '');
    const labels: Record<string,string> = { enterprise: 'المؤسسات', starter: 'البداية', pro: 'المحترفين' };
    return {
      id: row.id, slug: row.slug, nameAr: String(row.nameAr || row.slug),
      status: row.isActive === false || row.status === 'suspended' ? 'suspended' :
        row.status === 'trial' || row.subscriptionStatus === 'trial' ? 'trial' : 'active',
      subscriptionPlanId: plan ? 'plan-' + plan : '',
      planNameAr: String(row.planNameAr || (Object.prototype.hasOwnProperty.call(labels, plan) ? labels[plan] : plan) || 'غير محددة'),
      billingFrequency: row.billingFrequency,
      billingAmount: metric(row.billingAmount), studentsCount: metric(row.studentsCount),
      branchesCount: metric(row.branchesCount), aiBalance: metric(row.aiBalance), aiUsageTotal: metric(row.aiUsageTotal),
    };
  });
}
