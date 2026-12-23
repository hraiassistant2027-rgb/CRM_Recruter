import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { Badge, Card, PageHeader } from '@/components/ui';
import { AddItemForm, HrContactForm, SourceColor, ToggleItem } from './forms';

export const metadata: Metadata = { title: 'Довідники' };

type Item = { id: string; name: string; is_active: boolean; address?: string | null; side?: string; email?: string; color?: string };

function Section({ title, hint, kind, items, extraLabel }: { title: string; hint: string; kind: string; items: Item[]; extraLabel?: string }) {
  return (
    <Card className={kind === 'budget_categories' ? 'scroll-mt-20' : undefined}>
      {kind === 'budget_categories' && <span id="budget" />}
      <h2 className="text-lg font-bold tracking-tight">{title}</h2>
      <p className="mb-3 text-xs text-ink-soft">{hint}</p>
      <ul className="mb-4 divide-y divide-line">
        {items.map((i) => (
          <li key={i.id} className={`flex items-center justify-between gap-2 py-1.5 text-sm ${i.is_active ? '' : 'opacity-60'}`}>
            {kind === 'hr_contacts' || kind === 'it_contacts' ? (
              <div className="min-w-0 flex-1">
                <HrContactForm id={i.id} name={i.name} email={i.email ?? ''} kind={kind} />
              </div>
            ) : (
            <span className="min-w-0">
              <span className="block truncate">{i.name}</span>
              {(i.address || i.email) && <span className="block truncate text-xs text-ink-soft">{i.address ?? i.email}</span>}
            </span>
            )}
            <span className="flex shrink-0 items-center gap-2">
              {(kind === 'sources' || kind === 'legal_entities' || kind === 'budget_categories') && i.color && <SourceColor id={i.id} color={i.color} kind={kind} />}
              {!i.is_active && <Badge>вимкнено</Badge>}
              <ToggleItem kind={kind} id={i.id} active={i.is_active} />
            </span>
          </li>
        ))}
        {items.length === 0 && <li className="py-1.5 text-sm text-ink-soft">Поки порожньо</li>}
      </ul>
      <AddItemForm kind={kind} extraLabel={extraLabel} />
    </Card>
  );
}

export default async function DictionariesPage() {
  await requirePermission('settings.manage');
  const supabase = await createClient();
  const [sites, departments, sources, reasons, hr, entities, projects, it, budgetCats] = await Promise.all([
    supabase.from('sites').select('id, name, address, is_active').order('name'),
    supabase.from('departments').select('id, name, is_active').order('name'),
    supabase.from('sources').select('id, name, is_active, color').order('sort_order'),
    supabase.from('rejection_reasons').select('id, name, side, is_active').order('sort_order'),
    supabase.from('hr_contacts').select('id, name, email, is_active').order('name'),
    supabase.from('legal_entities').select('id, name, color, is_active').order('sort_order').order('name'),
    supabase.from('projects').select('id, name, is_active').order('sort_order').order('name'),
    supabase.from('it_contacts').select('id, name, email, is_active').order('name'),
    supabase.from('budget_categories').select('id, name, color, is_active, parent_id').order('sort_order').order('name'),
  ]);
  const r = (reasons.data ?? []) as Item[];
  // Статті бюджету: підстатті (нові напрями з бюджету) — одразу під своєю статтею
  const bc = (budgetCats.data ?? []) as (Item & { parent_id: string | null })[];
  const budgetItems = bc.filter((c) => !c.parent_id || !bc.some((p) => p.id === c.parent_id)).flatMap((c) => [c, ...bc.filter((k) => k.parent_id === c.id).map((k) => ({ ...k, name: `└ ${k.name}` }))]);
  return (
    <>
      <PageHeader
        title="Довідники"
        description="Вимкнений запис зникає зі списків вибору, але залишається в старих картках"
        actions={<Link href="/settings" className="text-sm text-ink-soft underline">← Налаштування</Link>}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Системні адміністратори (IT)" hint="На ці адреси автоматично надсилається лист «Підготовка робочого місця» з дашборда. Можна вказати кілька — лист отримають усі активні" kind="it_contacts" items={(it.data ?? []) as Item[]} extraLabel="Email системного адміністратора" />
        <Section title="Кадровики" hint="Кому передавати кандидатів на оформлення (етап «Офер»). Ім'я і email можна змінити й натиснути «Зберегти»; одна скринька може бути в кількох кадровиків" kind="hr_contacts" items={(hr.data ?? []) as Item[]} extraLabel="Email кадровика" />
        <Section title="Юридичні особи" hint="Колір — смуга на початку рядка у звіті по вакансіях. Натисніть на кружечок, щоб змінити колір" kind="legal_entities" items={(entities.data ?? []) as Item[]} />
        <Section title="Проекти" hint="Колонка «Проект» у звіті по вакансіях" kind="projects" items={(projects.data ?? []) as Item[]} />
        <Section title="Об'єкти" hint="Будівельні об'єкти для вакансій" kind="sites" items={(sites.data ?? []) as Item[]} extraLabel="Адреса (необов'язково)" />
        <Section title="Підрозділи" hint="Відділи та служби компанії" kind="departments" items={(departments.data ?? []) as Item[]} />
        <Section title="Джерела кандидатів" hint="Звідки прийшов кандидат. Кольорова позначка — колір джерела у статистиці на головній" kind="sources" items={(sources.data ?? []) as Item[]} />
        <Section title="Статті бюджету на підбір" hint="Розділ «Бюджет на підбір». «Реклама вакансій» рахується сама з «Витрат на пошук», її не вимкнути. Підстатті (└) з’являються, коли в бюджеті створюють новий напрям" kind="budget_categories" items={budgetItems} />
        <Section title="Причини відмови компанії" hint="Етап «Відмова»" kind="company_reasons" items={r.filter((i) => i.side === 'company')} />
        <Section title="Причини відмови кандидата" hint="Етап «Кандидат відмовився»" kind="candidate_reasons" items={r.filter((i) => i.side === 'candidate')} />
      </div>
    </>
  );
}
