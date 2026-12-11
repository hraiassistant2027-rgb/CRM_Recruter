'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireSession } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { translateError } from '@/lib/errors';
import { firstIssue, uuidSchema } from '@/lib/validation';
import type { FormState } from '@/lib/form-state';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Вкажіть дату');
const blank = (v: unknown) => (v == null ? '' : v);
const optDate = z.preprocess(blank, z.union([date, z.literal('')])).transform((v) => v || null);
const optText = (max: number) => z.preprocess(blank, z.string().trim().max(max)).transform((v) => v || null);

const invoiceSchema = z
  .object({
    id: z.union([uuidSchema, z.literal('')]).optional(),
    source_id: uuidSchema,
    legal_entity_id: z.preprocess(blank, z.union([uuidSchema, z.literal('')])).transform((v) => v || null),
    number: optText(100),
    amount: z.coerce.number({ message: 'Вкажіть суму' }).positive('Сума має бути більше нуля').max(100_000_000),
    paid_on: date,
    kind: z.enum(['package', 'subscription']),
    publications: z.preprocess(blank, z.union([z.literal(''), z.coerce.number().int('Кількість публікацій — ціле число').min(1, 'Щонайменше 1 публікація').max(100000)])),
    valid_until: optDate,
    period_from: optDate,
    period_to: optDate,
    comment: optText(1000),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'package' && v.publications === '') ctx.addIssue({ code: 'custom', message: 'Вкажіть, скільки публікацій у пакеті' });
    if (v.kind === 'package' && v.valid_until && v.valid_until < v.paid_on) ctx.addIssue({ code: 'custom', message: 'Пакет не може закінчитись раніше дати оплати' });
    if (v.kind === 'subscription' && (!v.period_from || !v.period_to)) ctx.addIssue({ code: 'custom', message: 'Вкажіть період підписки: з якої і по яку дату' });
    if (v.kind === 'subscription' && v.period_from && v.period_to && v.period_to < v.period_from) ctx.addIssue({ code: 'custom', message: 'Кінець періоду раніше за початок' });
  });

export async function saveInvoice(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!can(session.permissions, 'ad_costs.manage')) return { error: 'Недостатньо прав для цієї дії' };
  if (!form.get('source_id')) return { error: 'Оберіть сайт або джерело' };
  const parsed = invoiceSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  const row = {
    source_id: v.source_id,
    legal_entity_id: v.legal_entity_id,
    number: v.number,
    amount: Math.round(v.amount * 100) / 100,
    paid_on: v.paid_on,
    kind: v.kind,
    publications: v.kind === 'package' ? Number(v.publications) : null,
    valid_until: v.kind === 'package' ? v.valid_until : null,
    period_from: v.kind === 'subscription' ? v.period_from : null,
    period_to: v.kind === 'subscription' ? v.period_to : null,
    comment: v.comment,
  };
  const supabase = await createClient();
  const { error } = v.id ? await supabase.from('ad_invoices').update(row).eq('id', v.id) : await supabase.from('ad_invoices').insert(row);
  if (error) return { error: translateError(error) };
  revalidatePath('/ad-costs');
  return { ok: v.id ? 'Рахунок збережено' : 'Рахунок додано' };
}

export async function deleteInvoice(id: string): Promise<FormState> {
  await requireSession();
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { count } = await supabase.from('ad_publications').select('id', { count: 'exact', head: true }).eq('invoice_id', id);
  if (count) return { error: `За цим рахунком уже записано публікації (${count}). Спершу видаліть їх у вкладці «Публікації».` };
  const { data, error } = await supabase.from('ad_invoices').delete().eq('id', id).select('id');
  if (error) return { error: translateError(error) };
  if (!data?.length) return { error: 'Недостатньо прав для цієї дії' };
  revalidatePath('/ad-costs');
  return { ok: 'Рахунок видалено' };
}

const publicationSchema = z.object({
  invoice_id: uuidSchema,
  vacancy_id: uuidSchema,
  published_on: date,
  quantity: z.coerce.number().int('Кількість — ціле число').min(1, 'Щонайменше 1').max(1000),
  note: optText(500),
});

export async function addPublication(_prev: FormState, form: FormData): Promise<FormState> {
  await requireSession();
  const raw = Object.fromEntries(form);
  if (!raw.vacancy_id) return { error: 'Оберіть вакансію' };
  if (!raw.invoice_id) return { error: 'Оберіть рахунок (пакет або підписку)' };
  const parsed = publicationSchema.safeParse(raw);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.from('ad_publications').insert(parsed.data);
  if (error) {
    if (error.code === '42501' || /row-level security/i.test(error.message)) return { error: 'Публікацію можна записати лише на свою вакансію' };
    return { error: translateError(error) };
  }
  revalidatePath('/ad-costs');
  revalidatePath(`/vacancies/${parsed.data.vacancy_id}`);
  return { ok: 'Публікацію записано' };
}

export async function deletePublication(id: string): Promise<FormState> {
  await requireSession();
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('ad_publications').delete().eq('id', id).select('vacancy_id');
  if (error) return { error: translateError(error) };
  if (!data?.length) return { error: 'Видаляти можна лише публікації своїх вакансій' };
  revalidatePath('/ad-costs');
  revalidatePath(`/vacancies/${data[0].vacancy_id}`);
  return { ok: 'Публікацію видалено' };
}
