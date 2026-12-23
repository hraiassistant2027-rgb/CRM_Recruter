'use client';
import Link from '@/components/link';
import { useActionState, useState, useTransition } from 'react';
import { saveVacancy, type VacancyFormState } from './actions';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { EntityColorPicker } from '@/components/entity-color-picker';
import { CustomFieldInputs } from '@/components/custom-field-inputs';
import { fieldsForCategory, type FieldDef } from '@/lib/custom-fields';
import { CATEGORY_LABELS, CLASS_INFO, PRIORITY_LABELS, REQUEST_TYPE_LABELS, VACANCY_STATUS_LABELS, WORK_PLACE_LABELS, VACANCY_EDIT_KEYS, type VacancyRow } from '@/lib/vacancies';
import { EDIT_SNAPSHOT_FIELD, editSnapshot } from '@/lib/edit-conflict';

type Option = { id: string; name: string };

const textareaClass =
  'block w-full rounded-xl border border-field-line bg-field px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-soft/60 focus:border-accent-strong focus:outline-none focus:bg-white focus:ring-4 focus:ring-accent/15';

export function VacancyForm({
  vacancy,
  sites,
  departments,
  users,
  legalEntities,
  projects,
  currentUserId,
  customFields = [],
}: {
  customFields?: FieldDef[];
  vacancy?: VacancyRow;
  legalEntities: { id: string; color: string }[];
  projects: Option[];
  sites: Option[];
  departments: Option[];
  users: Option[];
  currentUserId: string;
}) {
  const [state, action] = useActionState<VacancyFormState, FormData>(saveVacancy, {});
  const [pending, startTransition] = useTransition();
  const fe = state.fieldErrors ?? {};
  const v = vacancy;
  const [category, setCategory] = useState<string>(v?.category ?? '');
  const [plannedDays, setPlannedDays] = useState(v?.planned_close_days != null ? String(v.planned_close_days) : '');

  return (
    <form
      className="space-y-6"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
    >
      {v && <input type="hidden" name="id" value={v.id} />}
      {v && <input type="hidden" name={EDIT_SNAPSHOT_FIELD} value={editSnapshot(v, VACANCY_EDIT_KEYS)} />}
      {state.error && <Alert>{state.error}</Alert>}

      {/* Основні дані і «Для звіту по вакансіях» — поруч на широкому екрані */}
      <div className="grid items-start gap-6 xl:grid-cols-2">
      <section className="grid content-start gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <Field label="Назва вакансії *" htmlFor="title" error={fe.title}>
            <Input id="title" name="title" defaultValue={v?.title} placeholder="Прораб на монолітні роботи" />
          </Field>
        </div>
        <fieldset className="md:col-span-2">
          <legend className="mb-1.5 block text-sm font-medium">Категорія *</legend>
          <div className="flex flex-wrap gap-2">
            {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
              <label
                key={value}
                className={`flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2.5 text-sm ${category === value ? 'border-accent-strong bg-accent/10 font-semibold' : 'border-field-line bg-field'}`}
              >
                <input
                  type="radio"
                  name="category"
                  value={value}
                  checked={category === value}
                  onChange={() => setCategory(value)}
                  className="h-4 w-4 accent-[var(--color-accent-strong)]"
                />
                {label}
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-ink-soft">
            Від категорії залежать етапи воронки (у нової вакансії — за шаблоном категорії) і окрема аналітика.
          </p>
          {fe.category && <p className="mt-1 text-xs text-danger">{fe.category}</p>}
        </fieldset>
        <Field label="Об'єкт" htmlFor="site_id" error={fe.site_id} hint={sites.length ? undefined : 'Список об\'єктів ведеться в Налаштування → Довідники'}>
          <Select id="site_id" name="site_id" defaultValue={v?.site_id ?? ''}>
            <option value="">— не вказано —</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Підрозділ" htmlFor="department_id" error={fe.department_id}>
          <Select id="department_id" name="department_id" defaultValue={v?.department_id ?? ''}>
            <option value="">— не вказано —</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Рекрутер" htmlFor="recruiter_id" error={fe.recruiter_id}>
          <Select id="recruiter_id" name="recruiter_id" defaultValue={v?.recruiter_id ?? currentUserId}>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Керівник-замовник (користувач CRM)" htmlFor="hiring_manager_id" error={fe.hiring_manager_id} hint="Бачитиме кандидатів цієї вакансії">
          <Select id="hiring_manager_id" name="hiring_manager_id" defaultValue={v?.hiring_manager_id ?? ''}>
            <option value="">— немає —</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Керівник-замовник (якщо не користувач CRM)" htmlFor="hiring_manager_name" error={fe.hiring_manager_name}>
          <Input id="hiring_manager_name" name="hiring_manager_name" defaultValue={v?.hiring_manager_name ?? ''} placeholder="ПІБ, посада" />
        </Field>
        <Field label="Email замовника" htmlFor="client_emails" error={fe.client_emails} hint="Для «Звіту замовнику». Кілька адрес — через кому">
          <Input id="client_emails" name="client_emails" type="text" inputMode="email" defaultValue={v?.client_emails ?? ''} placeholder="zamovnyk@example.com" />
        </Field>
        <Field label="Кількість місць" htmlFor="headcount" error={fe.headcount}>
          <Input id="headcount" name="headcount" inputMode="numeric" defaultValue={String(v?.headcount ?? 1)} />
        </Field>
        <div className="grid grid-cols-[1fr_1fr_100px] gap-2 md:col-span-2">
          <Field label="Зарплата від" htmlFor="salary_min" error={fe.salary_min}>
            <Input id="salary_min" name="salary_min" inputMode="numeric" defaultValue={v?.salary_min ?? ''} />
          </Field>
          <Field label="Зарплата до" htmlFor="salary_max" error={fe.salary_max}>
            <Input id="salary_max" name="salary_max" inputMode="numeric" defaultValue={v?.salary_max ?? ''} />
          </Field>
          <Field label="Валюта" htmlFor="salary_currency">
            <Select id="salary_currency" name="salary_currency" defaultValue={v?.salary_currency ?? 'UAH'}>
              <option value="UAH">UAH</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </Select>
          </Field>
        </div>
        <Field label="Пріоритет" htmlFor="priority" error={fe.priority}>
          <Select id="priority" name="priority" defaultValue={v?.priority ?? 'normal'}>
            {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Статус" htmlFor="status" error={fe.status}>
          <Select id="status" name="status" defaultValue={v?.status ?? 'open'}>
            {Object.entries(VACANCY_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Дата відкриття" htmlFor="opened_at" error={fe.opened_at}>
          <Input id="opened_at" name="opened_at" type="date" defaultValue={v?.opened_at ?? new Date().toISOString().slice(0, 10)} />
        </Field>
        <div className="md:col-span-2">
          <Field label="Вимоги та умови" htmlFor="requirements" error={fe.requirements}>
            <textarea id="requirements" name="requirements" rows={6} defaultValue={v?.requirements ?? ''} className={textareaClass} />
          </Field>
        </div>
      </section>

      <section className="space-y-4 rounded-3xl bg-panel p-5">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Для звіту по вакансіях</h2>
          <p className="text-sm text-ink-soft">Ці поля потрапляють у розділ «Звіти та аналітика».</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <span className="mb-1.5 block text-sm font-medium">Юридична особа (колір)</span>
            {legalEntities.length ? (
              <EntityColorPicker name="legal_entity_id" entities={legalEntities} defaultValue={v?.legal_entity_id ?? ''} emptyLabel="Не вказано" />
            ) : (
              <p className="text-xs text-ink-soft">Додайте юрособи з кольорами в Налаштування → Довідники</p>
            )}
            {fe.legal_entity_id && <p className="mt-1 text-xs text-danger">{fe.legal_entity_id}</p>}
          </div>
          <Field label="Проект" htmlFor="project_id" error={fe.project_id}>
            <Select id="project_id" name="project_id" defaultValue={v?.project_id ?? ''}>
              <option value="">— не вказано —</option>
              {projects.map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Місце роботи" htmlFor="work_place" error={fe.work_place}>
            <Select id="work_place" name="work_place" defaultValue={v?.work_place ?? ''}>
              <option value="">— не вказано —</option>
              {Object.entries(WORK_PLACE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </Select>
          </Field>
          <Field label="Нова / заміна" htmlFor="request_type" error={fe.request_type}>
            <Select id="request_type" name="request_type" defaultValue={v?.request_type ?? ''}>
              <option value="">— не вказано —</option>
              {Object.entries(REQUEST_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </Select>
          </Field>
          <Field label="Клас вакансії" htmlFor="difficulty_class" error={fe.difficulty_class}>
            <Select
              id="difficulty_class"
              name="difficulty_class"
              defaultValue={v?.difficulty_class ?? ''}
              onChange={(e) => {
                const info = CLASS_INFO[e.target.value];
                if (info) setPlannedDays(String(info.days));
              }}
            >
              <option value="">— не вказано —</option>
              {Object.entries(CLASS_INFO).map(([value, info]) => (
                <option key={value} value={value}>{value} — {info.label} ({info.days} дн.)</option>
              ))}
            </Select>
          </Field>
          <Field label="Планова тривалість закриття, днів" htmlFor="planned_close_days" error={fe.planned_close_days} hint="Підставляється за класом, можна змінити">
            <Input id="planned_close_days" name="planned_close_days" inputMode="numeric" value={plannedDays} onChange={(e) => setPlannedDays(e.target.value)} />
          </Field>
          <Field label="Дата коригування заявки" htmlFor="request_adjusted_at" error={fe.request_adjusted_at}>
            <Input id="request_adjusted_at" name="request_adjusted_at" type="date" defaultValue={v?.request_adjusted_at ?? ''} />
          </Field>
          <div className="md:col-span-2">
            <Field label="Коментар у звіт" htmlFor="report_note" error={fe.report_note} hint="Напр.: «Передано 5 кандидатів», «Чекаємо погодження». Якщо порожньо — звіт порахує сам.">
              <Input id="report_note" name="report_note" defaultValue={v?.report_note ?? ''} />
            </Field>
          </div>
        </div>
      </section>
      </div>

      <CustomFieldInputs fields={fieldsForCategory(customFields, category)} values={v?.custom} errors={fe} />

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? 'Зберігаємо…' : v ? 'Зберегти зміни' : 'Створити вакансію'}
        </Button>
        <Link href={v ? `/vacancies/${v.id}` : '/vacancies'} className="inline-flex items-center px-3 text-sm text-ink-soft underline">
          Скасувати
        </Link>
      </div>
    </form>
  );
}
