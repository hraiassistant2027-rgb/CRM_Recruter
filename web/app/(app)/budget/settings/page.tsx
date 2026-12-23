import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { kyivToday } from '@/lib/vacancy-report';
import { Top } from '../kfui';

export const metadata: Metadata = { title: 'Налаштування бюджету' };

// Налаштування розділу: лише те, що справді працює в CRM (без резервних копій і шифрування з макета —
// цим займається сама база даних)
export default async function BudgetSettingsPage() {
  const session = await requirePermission('budget.manage');
  const year = kyivToday().slice(0, 4);
  const tiles: [string, string, string, string][] = [
    ['₴', 'План бюджету', `Скільки заплановано на кожну статтю по місяцях ${year} року — з нього рахуються «Бюджет» і «Залишок бюджету».`, `/budget/plan?year=${year}`],
    ['☷', 'Категорії та довідники', 'Статті бюджету на підбір: назви, кольори, порядок. «Реклама вакансій» рахується сама.', '/settings/dictionaries#budget'],
    ['♧', 'Центр нагадувань', 'Нагадування про регулярні платежі приходять у «Мої задачі» о 9:00 за обрану кількість днів.', '/budget/recurring'],
    ['⇅', 'Імпорт та експорт', 'Реєстр витрат за рік у Excel — для бухгалтерії чи власних розрахунків.', `/api/budget-export?from=${year}-01-01&to=${year}-12-31`],
    ['◇', 'Витрати на пошук', 'Рахунки за рекламу вакансій (robota.ua, Work.ua, OLX) — потрапляють у бюджет автоматично.', '/ad-costs'],
  ];
  if (can(session.permissions, 'settings.manage')) {
    tiles.push(['⛨', 'Права доступу', 'Хто бачить бюджет (budget.manage) і хто погоджує витрати (budget.approve).', '/settings/roles']);
  }
  return (
    <>
      <Top title="Налаштування" sub="Параметри бюджету на підбір" />
      <div className="grid">
        {tiles.map(([icon, name, text, href]) => (
          <div key={name} className="card rounded-3xl bg-white shadow-card">
            <div className="mark">{icon}</div>
            <h3 style={{ marginTop: 14 }}>{name}</h3>
            <p className="muted">{text}</p>
            <p>{href.startsWith('/api/') ? <a className="kf-btn secondary" href={href}>Відкрити</a> : <Link className="kf-btn secondary" href={href}>Відкрити</Link>}</p>
          </div>
        ))}
      </div>
    </>
  );
}
