import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePermission } from '@/lib/auth';
import { getWorkspaces } from '@/lib/workspace-server';
import { kyivToday } from '@/lib/vacancy-report';
import { EVENT_STATUS_LABELS, eventSummary, shortDate, uah } from '@/lib/budget';
import { loadEvents } from '../load';
import { Bar, Cover, defaultLabel, Tag, Top } from '../kfui';
import { Dlg, EventForm } from '../kf';

export const metadata: Metadata = { title: 'Івенти та проєкти' };

const TONE = { done: 'green', planned: '', pending: 'amber' } as const;

export default async function EventsPage() {
  await requirePermission('budget.manage');
  const today = kyivToday();
  const [events, { current }] = await Promise.all([loadEvents(), getWorkspaces()]);
  const ws = current?.code === 'homehub' ? 'HT' : 'KAN';
  const list = events.map((e) => ({ e, s: eventSummary(e, today) }));

  return (
    <>
      <Top title="Івенти та проєкти" sub="Фінансові кабінети заходів та проєктів">
        <Dlg label="+ Івент" title="Новий івент" cls="secondary">
          <EventForm today={today} />
        </Dlg>
      </Top>
      {!list.length && <div className="card">Заходів ще немає. Створіть перший кнопкою «+ Івент» або в «Розвиток і комунікації → Проєкти участі».</div>}
      <div className="grid">
        {list.map(({ e, s }, i) => (
          <div key={e.id} className="card event-card">
            <Cover label={e.finance_label || defaultLabel(e.title, ws)} index={i} />
            <h2>{e.title}</h2>
            <Tag tone={TONE[s.status]}>{EVENT_STATUS_LABELS[s.status]}</Tag>
            <p>{e.starts_on ? shortDate(e.starts_on) : 'дата не вказана'}{e.ends_on && e.ends_on !== e.starts_on ? ` — ${shortDate(e.ends_on)}` : ''}{s.closed ? ' · фінансово закрито' : ''}</p>
            <small>План / погоджено</small>
            <div className="metric">{uah(s.plan)}</div>
            <div className="spread">
              <small>Факт</small>
              <b>{uah(s.fact)}</b>
            </div>
            <Bar value={s.fact} of={s.plan} />
            <p>
              <Link className="kf-btn primary" href={`/budget/events/${e.id}`}>Відкрити фінансовий кабінет</Link>
            </p>
          </div>
        ))}
      </div>
    </>
  );
}
