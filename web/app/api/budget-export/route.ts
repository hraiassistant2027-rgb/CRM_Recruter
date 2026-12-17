import { NextResponse, type NextRequest } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { buildXlsx } from '@/lib/xlsx';
import { kyivToday } from '@/lib/vacancy-report';
import { isOpen, isStatus, STATUS_LABELS } from '@/lib/budget';
import { loadBudget, loadExpenseOptions } from '@/app/(app)/budget/load';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Реєстр витрат бюджету в Excel (.xlsx) — ті самі фільтри, що й на сторінці
export async function GET(request: NextRequest) {
  await requirePermission('budget.manage');
  const sp = request.nextUrl.searchParams;
  const today = kyivToday();
  const from = DATE.test(sp.get('from') ?? '') ? sp.get('from')! : `${today.slice(0, 4)}-01-01`;
  const to = DATE.test(sp.get('to') ?? '') ? sp.get('to')! : `${today.slice(0, 4)}-12-31`;
  const category = sp.get('category') ?? '';
  const status = sp.get('status') ?? '';
  const project = sp.get('project') ?? '';
  const vacancy = sp.get('vacancy') ?? '';
  const q = (sp.get('q') ?? '').trim().toLowerCase().slice(0, 100);
  const [data, opts] = await Promise.all([loadBudget(from, to), loadExpenseOptions()]);
  const cat = new Map(data.categories.map((c) => [c.id, c]));
  const ent = new Map(data.entities.map((e) => [e.id, e.name]));
  const vac = new Map(opts.vacancies.map((v) => [v.id, v.name]));
  const proj = new Map(opts.projects.map((v) => [v.id, v.name]));
  const rows = data.expenses
    .filter(
      (e) =>
        (!category || e.category_id === category) &&
        (!status || (status === 'open' ? isOpen(e) : isStatus(status) && e.status === status)) &&
        (!project || e.project_id === project) &&
        (!vacancy || e.vacancy_id === vacancy) &&
        (!q || [e.title, e.vendor, e.number, e.comment].some((x) => x?.toLowerCase().includes(q))),
    )
    .map((e) => [
      `${e.expense_date.slice(8, 10)}.${e.expense_date.slice(5, 7)}.${e.expense_date.slice(0, 4)}`,
      e.title,
      cat.get(e.category_id)?.name ?? '',
      e.amount,
      STATUS_LABELS[e.status],
      e.vendor ?? '',
      e.number ?? '',
      e.legal_entity_id ? (ent.get(e.legal_entity_id) ?? '') : '',
      e.vacancy_id ? (vac.get(e.vacancy_id) ?? '') : '',
      e.project_id ? (proj.get(e.project_id) ?? '') : '',
      e.fromAds ? 'з «Витрат на пошук»' : e.file_name ? 'так' : 'ні',
      [e.comment, e.approval_note ? `Керівник: ${e.approval_note}` : null].filter(Boolean).join(' · '),
    ]);
  const header = ['Дата', 'Витрата', 'Стаття', 'Сума, грн', 'Статус', 'Кому платили', '№ документа', 'Платник', 'Вакансія', 'Захід', 'Документ', 'Коментар'];
  const file = buildXlsx('Витрати', header, rows, [11, 36, 22, 12, 16, 22, 14, 20, 26, 26, 14, 40]);
  const name = `Бюджет на підбір ${from} — ${to}.xlsx`;
  return new NextResponse(new Uint8Array(file), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="budget-${from}-${to}.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'no-store',
    },
  });
}
