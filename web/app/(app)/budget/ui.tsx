import { Badge } from '@/components/ui';
import { STATUS_LABELS, STATUS_TONES, type BudgetStatus } from '@/lib/budget';

export function StatusBadge({ status }: { status: BudgetStatus }) {
  return (
    <span className="whitespace-nowrap">
      <Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>
    </span>
  );
}
