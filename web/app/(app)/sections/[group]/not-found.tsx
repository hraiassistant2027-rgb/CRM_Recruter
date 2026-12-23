import Link from '@/components/link';
import { Card, PageHeader } from '@/components/ui';

// Немає такої групи або в ній немає доступних підрозділів
export default function GroupNotFound() {
  return (
    <>
      <PageHeader title="Розділ не знайдено" />
      <Card>
        <p className="text-sm text-ink-soft">Такого розділу немає або у вас немає до нього доступу.</p>
        <Link href="/" className="mt-3 inline-block text-sm font-semibold text-accent-strong">На головну</Link>
      </Card>
    </>
  );
}
