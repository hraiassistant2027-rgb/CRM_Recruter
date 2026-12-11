// Витрати на пошук: ціна публікації, собівартість вакансії, ціна найму, порівняння джерел.
//
// Ціна однієї публікації:
//   • пакет — сума рахунку ÷ кількість публікацій у пакеті (100 000 ÷ 60 = 1 666,67 грн);
//   • підписка — сума рахунку ÷ скільки публікацій зроблено за підпискою
//     (підписка ділиться між вакансіями, які нею скористались).
// Собівартість вакансії = сума цін її публікацій (з усіх сайтів).
// Ціна найму = собівартість ÷ кількість найнятих на вакансію.

export type InvoiceKind = 'package' | 'subscription';

export type AdInvoice = {
  id: string;
  source_id: string;
  legal_entity_id?: string | null;
  number?: string | null;
  amount: number;
  paid_on: string;
  kind: InvoiceKind;
  publications: number | null;
  valid_until: string | null;
  period_from: string | null;
  period_to: string | null;
  comment?: string | null;
};

export type AdPublication = {
  id: string;
  invoice_id: string;
  vacancy_id: string;
  published_on: string;
  quantity: number;
  note?: string | null;
};

export type AdVacancy = {
  id: string;
  title: string;
  category: string | null;
  status: string;
  recruiter_id: string | null;
  opened_at: string | null;
  closed_at: string | null;
};

export type AdHire = { vacancy_id: string; source_id: string | null; hired_at: string };

export type InvoiceStat = {
  invoice: AdInvoice;
  used: number; // скільки публікацій списано
  remaining: number | null; // для пакета — скільки лишилось
  unitPrice: number | null; // ціна однієї публікації
  expired: boolean; // термін пакета минув
  burned: number; // невикористані публікації після закінчення терміну
  burnedAmount: number; // скільки грошей «згоріло»
  realUnitPrice: number | null; // реальна ціна з урахуванням згорілих (сума ÷ використані)
  status: 'active' | 'used_up' | 'expired' | 'unused_subscription';
};

export function invoiceStats(invoice: AdInvoice, pubs: AdPublication[], today: string): InvoiceStat {
  const used = pubs.filter((p) => p.invoice_id === invoice.id).reduce((a, p) => a + p.quantity, 0);
  if (invoice.kind === 'subscription') {
    const unit = used > 0 ? invoice.amount / used : null;
    const over = !!invoice.period_to && invoice.period_to < today;
    return {
      invoice,
      used,
      remaining: null,
      unitPrice: unit,
      expired: over,
      burned: 0,
      burnedAmount: over && used === 0 ? invoice.amount : 0,
      realUnitPrice: unit,
      status: used === 0 ? 'unused_subscription' : over ? 'expired' : 'active',
    };
  }
  const total = invoice.publications ?? 0;
  const unit = total > 0 ? invoice.amount / total : null;
  const remaining = Math.max(total - used, 0);
  const expired = !!invoice.valid_until && invoice.valid_until < today;
  const burned = expired ? remaining : 0;
  return {
    invoice,
    used,
    remaining,
    unitPrice: unit,
    expired,
    burned,
    burnedAmount: unit ? burned * unit : 0,
    realUnitPrice: expired && used > 0 ? invoice.amount / used : unit,
    status: remaining === 0 ? 'used_up' : expired ? 'expired' : 'active',
  };
}

// Вартість кожної публікації (ціна одиниці × кількість)
export function publicationCost(pub: AdPublication, stats: Map<string, InvoiceStat>): number {
  const unit = stats.get(pub.invoice_id)?.unitPrice ?? 0;
  return unit * pub.quantity;
}

export type VacancyCost = {
  vacancy: AdVacancy;
  publications: number;
  cost: number;
  hires: number;
  costPerHire: number | null;
  bySource: Map<string, { publications: number; cost: number }>;
  firstPublished: string | null;
  lastPublished: string | null;
};

export function vacancyCosts(
  vacancies: AdVacancy[],
  pubs: AdPublication[],
  hires: AdHire[],
  stats: Map<string, InvoiceStat>,
): VacancyCost[] {
  const byId = new Map(vacancies.map((v) => [v.id, v]));
  const rows = new Map<string, VacancyCost>();
  for (const p of pubs) {
    const v = byId.get(p.vacancy_id);
    const st = stats.get(p.invoice_id);
    if (!v || !st) continue;
    const row = rows.get(v.id) ?? { vacancy: v, publications: 0, cost: 0, hires: 0, costPerHire: null, bySource: new Map(), firstPublished: null, lastPublished: null };
    const cost = publicationCost(p, stats);
    row.publications += p.quantity;
    row.cost += cost;
    const src = row.bySource.get(st.invoice.source_id) ?? { publications: 0, cost: 0 };
    src.publications += p.quantity;
    src.cost += cost;
    row.bySource.set(st.invoice.source_id, src);
    if (!row.firstPublished || p.published_on < row.firstPublished) row.firstPublished = p.published_on;
    if (!row.lastPublished || p.published_on > row.lastPublished) row.lastPublished = p.published_on;
    rows.set(v.id, row);
  }
  for (const h of hires) {
    const row = rows.get(h.vacancy_id);
    if (row) row.hires += 1;
  }
  for (const row of rows.values()) row.costPerHire = row.hires > 0 ? row.cost / row.hires : null;
  return [...rows.values()].sort((a, b) => b.cost - a.cost);
}

export type SourceRow = {
  source_id: string;
  paid: number; // оплачено рахунків за період
  publications: number; // публікацій за період
  cost: number; // вартість публікацій за період
  hires: number; // найнято кандидатів, що прийшли з цього джерела
  costPerHire: number | null;
  burnedAmount: number;
};

const inPeriod = (d: string, from: string, to: string) => d.slice(0, 10) >= from && d.slice(0, 10) <= to;

// Порівняння джерел за період: скільки витрачено і скільки людей звідти найнято
export function sourceComparison(
  invoices: AdInvoice[],
  pubs: AdPublication[],
  hires: AdHire[],
  stats: Map<string, InvoiceStat>,
  from: string,
  to: string,
): SourceRow[] {
  const rows = new Map<string, SourceRow>();
  const row = (id: string) => {
    const r = rows.get(id) ?? { source_id: id, paid: 0, publications: 0, cost: 0, hires: 0, costPerHire: null, burnedAmount: 0 };
    rows.set(id, r);
    return r;
  };
  for (const inv of invoices) {
    if (inPeriod(inv.paid_on, from, to)) row(inv.source_id).paid += inv.amount;
    const st = stats.get(inv.id);
    const burnDate = inv.kind === 'package' ? inv.valid_until : inv.period_to;
    if (st?.burnedAmount && burnDate && inPeriod(burnDate, from, to)) row(inv.source_id).burnedAmount += st.burnedAmount;
  }
  for (const p of pubs) {
    const st = stats.get(p.invoice_id);
    if (!st || !inPeriod(p.published_on, from, to)) continue;
    const r = row(st.invoice.source_id);
    r.publications += p.quantity;
    r.cost += publicationCost(p, stats);
  }
  for (const h of hires) {
    if (h.source_id && rows.has(h.source_id) && inPeriod(h.hired_at, from, to)) rows.get(h.source_id)!.hires += 1;
  }
  for (const r of rows.values()) r.costPerHire = r.hires > 0 ? r.cost / r.hires : null;
  return [...rows.values()].sort((a, b) => b.cost - a.cost || b.paid - a.paid);
}

export function statsMap(invoices: AdInvoice[], pubs: AdPublication[], today: string): Map<string, InvoiceStat> {
  return new Map(invoices.map((i) => [i.id, invoiceStats(i, pubs, today)]));
}

// 6666.67 → «6 667 грн»
export function money(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return `${Math.round(n).toLocaleString('uk-UA').replace(/ /g, ' ')} грн`;
}

export const KIND_LABELS: Record<InvoiceKind, string> = { package: 'Пакет публікацій', subscription: 'Підписка за період' };
