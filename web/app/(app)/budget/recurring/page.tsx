import type { Metadata } from 'next';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { addDays, kyivToday } from '@/lib/vacancy-report';
import { PERIOD_LABELS, uah, yearlyCost, type BudgetCategory, type BudgetRecurring } from '@/lib/budget';
import { RECURRING_COLUMNS } from '../load';
import { Metric, Table, Tag, Top } from '../kfui';
import { DeleteRecurringBtn, Dlg, PayForm, RecurringForm } from '../kf';

export const metadata: Metadata = { title: 'Регулярні платежі' };

// Літера-позначка сервісу на плитці (W, R, AI, C…)
function mark(name: string) {
  if (/\b(ai|gpt|chatgpt|claude|gemini)\b/i.test(name) && !/^claude/i.test(name)) return 'AI';
  return (name.trim()[0] ?? '?').toUpperCase();
}

export default async function RecurringPage() {
  await requirePermission('budget.manage');
  const today = kyivToday();
  const supabase = await createClient();
  const [rec, cats, ent, paid] = await Promise.all([
    supabase.from('budget_recurring').select(RECURRING_COLUMNS).order('next_date'),
    supabase.from('budget_categories').select('id, name, code, color, sort_order, is_active').order('sort_order'),
    supabase.from('legal_entities').select('id, name, is_active').order('sort_order').order('name'),
    supabase.from('budget_expenses').select('recurring_id, amount, expense_date').not('recurring_id', 'is', null).eq('status', 'paid').order('expense_date', { ascending: false }).limit(2000),
  ]);
  const items = ((rec.data ?? []) as BudgetRecurring[]).map((r) => ({ ...r, amount: Number(r.amount) }));
  const categories = (cats.data ?? []) as BudgetCategory[];
  const catOpts = categories.filter((c) => c.is_active && c.code !== 'ads').map((c) => ({ id: c.id, name: c.name }));
  const entities = ((ent.data ?? []) as { id: string; name: string; is_active: boolean }[]).filter((e) => e.is_active).map((e) => ({ id: e.id, name: e.name }));
  const history = (paid.data ?? []) as { recurring_id: string; amount: number; expense_date: string }[];
  const active = items.filter((i) => i.is_active);
  const monthly = active.reduce((a, r) => a + yearlyCost(r) / 12, 0);
  const soon = active.filter((r) => r.next_date <= addDays(today, 7));
  const groups = categories.map((c) => ({ c, list: items.filter((i) => i.category_id === c.id) })).filter((g) => g.list.length);

  return (
    <>
      <Top title="Регулярні платежі" sub="Сервіси, тарифи та наступні оплати">
        <Dlg label="+ Сервіс" title="Новий сервіс" cls="primary">
          <RecurringForm categories={catOpts} entities={entities} today={today} />
        </Dlg>
      </Top>
      {rec.error && <p className="err-note">Не вдалося завантажити платежі. Оновіть сторінку.</p>}
      <div className="grid">
        <Metric label="Активних сервісів" value={active.length} />
        <Metric label="На місяць у середньому" value={uah(monthly)} />
        <Metric label="Річний прогноз" value={uah(monthly * 12)} />
        <Metric label="Оплатити за 7 днів" value={soon.length} tone={soon.some((r) => r.next_date < today) ? 'red' : soon.length ? 'amber' : undefined} note={soon.map((r) => r.name).join(', ')} />
      </div>
      {!items.length && <div className="card rounded-3xl bg-white shadow-card">Регулярних платежів ще немає. Додайте першу підписку кнопкою «+ Сервіс».</div>}
      {groups.map(({ c, list }) => (
        <section key={c.id}>
          <h2>{c.name}</h2>
          <div className="grid">
            {list.map((r) => {
              const late = r.is_active && r.next_date < today;
              const hist = history.filter((h) => h.recurring_id === r.id);
              return (
                <div key={r.id} className="card rounded-3xl bg-white shadow-card tile">
                  <div className="row">
                    <div className="mark">{mark(r.name)}</div>
                    <div>
                      <h3>{r.name}</h3>
                      {r.is_active ? <Tag tone={late ? 'red' : 'green'}>{late ? 'Прострочено' : 'Активний'}</Tag> : <Tag>Призупинено</Tag>}
                    </div>
                  </div>
                  <div className="metric">{uah(r.amount)}</div>
                  <small>{PERIOD_LABELS[r.period]}{r.vendor ? ` · ${r.vendor}` : ''}</small>
                  <p>Наступна оплата <b className={late ? 'red' : ''}>{r.next_date}</b></p>
                  <p style={{ marginTop: 0 }}>Річний прогноз <b>{uah(yearlyCost(r))}</b></p>
                  <div className="row" style={{ marginTop: 'auto' }}>
                    <Dlg label="Картка сервісу" title={r.name}>
                      <div className="grid">
                        <Metric label="Тариф" value={uah(r.amount)} />
                        <Metric label="Річний прогноз" value={uah(yearlyCost(r))} />
                      </div>
                      <p>Наступна оплата: {r.next_date} · {PERIOD_LABELS[r.period]} · нагадування {r.remind_days ? `за ${r.remind_days} дн.` : 'у день оплати'} у «Моїх задачах»</p>
                      {r.comment && <p className="muted">{r.comment}</p>}
                      <h3>Історія тарифів та оплат</h3>
                      <Table head={['Дата', 'Сума']} empty="Оплат ще не було">
                        {hist.map((h, i) => (
                          <tr key={i}>
                            <td>{h.expense_date}</td>
                            <td className="num">{uah(Number(h.amount))}</td>
                          </tr>
                        ))}
                      </Table>
                      <h3 style={{ marginTop: 18 }}>Параметри</h3>
                      <RecurringForm item={r} categories={catOpts} entities={entities} today={today} />
                      <DeleteRecurringBtn item={r} />
                    </Dlg>
                    {r.is_active && (
                      <Dlg label="Оплата" title={`Оплата · ${r.name}`}>
                        <PayForm item={r} today={today} />
                      </Dlg>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
