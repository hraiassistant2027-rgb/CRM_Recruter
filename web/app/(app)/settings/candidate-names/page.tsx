import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { Card, PageHeader } from '@/components/ui';
import { proposeName } from '@/lib/candidate-name';
import { extractResumeText, looksLikeFontTable } from '@/lib/resume-text';
import { NameFixList, type NameRow } from './list';

export const metadata: Metadata = { title: 'Назви карток кандидатів' };

const BATCH = 300;

// Перевірка назв карток: ПІБ у порядку «Прізвище Ім'я По батькові», ПІБ з резюме замість
// заглушок і назв шрифтів. Нічого не змінюється, доки адміністратор не підтвердить список.
export default async function CandidateNamesPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  await requirePermission('settings.manage');
  const from = Math.max(0, Number((await searchParams).from) || 0);
  const supabase = await createClient();
  const { data: cands, count } = await supabase
    .from('candidates')
    .select('id, full_name, phone, category', { count: 'exact' })
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .range(from, from + BATCH - 1);
  const list = (cands ?? []) as { id: string; full_name: string; phone: string | null; category: string | null }[];

  // Останнє резюме кожного кандидата — для ПІБ з верху резюме, контактів і назви файлу
  const { data: docs } = list.length
    ? await supabase
        .from('documents')
        .select('candidate_id, original_name, extracted_text, storage_bucket, storage_path, created_at')
        .in('candidate_id', list.map((c) => c.id))
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
    : { data: [] };
  type Doc = { candidate_id: string; original_name: string; extracted_text: string | null; storage_bucket: string; storage_path: string };
  const latest = new Map<string, Doc>();
  for (const d of (docs ?? []) as Doc[]) if (!latest.has(d.candidate_id)) latest.set(d.candidate_id, d);

  const rows: NameRow[] = [];
  const admin = createAdminClient();
  for (const c of list) {
    const d = latest.get(c.id);
    let text = d?.extracted_text ?? null;
    // Старі RTF, де замість тексту збережено таблицю шрифтів — читаємо файл заново (лише для перевірки)
    if (d && looksLikeFontTable(text) && d.original_name.toLowerCase().endsWith('.rtf')) {
      const { data: blob } = await admin.storage.from(d.storage_bucket).download(d.storage_path);
      text = blob ? await extractResumeText(new Uint8Array(await blob.arrayBuffer()), 'rtf') : null;
    }
    const p = proposeName(c.full_name, text, d?.original_name ?? null);
    if (p && p.name !== c.full_name) rows.push({ id: c.id, current: c.full_name, proposed: p.name, reason: p.reason, phone: c.phone, worker: c.category === 'worker' });
  }

  const total = count ?? 0;
  const to = Math.min(from + BATCH, total);
  return (
    <>
      <PageHeader
        title="Назви карток кандидатів"
        description="ПІБ у порядку «Прізвище Ім'я По батькові», взяте з резюме, назви файлу чи поточної назви. Для робітничих спеціальностей у назві картки показується ще й телефон (його в ПІБ не дописуємо)."
        actions={<Link href="/settings" className="text-sm text-ink-soft underline">← Налаштування</Link>}
      />
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>
            Перевірено кандидатів {total ? from + 1 : 0}–{to} з {total}. Пропозицій змін: <strong>{rows.length}</strong>.
          </span>
          <span className="flex gap-3">
            {from > 0 && <Link className="underline" href={`?from=${Math.max(0, from - BATCH)}`}>← Попередні</Link>}
            {to < total && <Link className="underline" href={`?from=${to}`}>Наступні {Math.min(BATCH, total - to)} →</Link>}
          </span>
        </div>
        <NameFixList key={rows.map((r) => r.id).join()} rows={rows} />
      </Card>
    </>
  );
}
