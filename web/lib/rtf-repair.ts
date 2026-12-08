import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { extractResumeText, looksLikeFontTable } from '@/lib/resume-text';
import { parseResumeText } from '@/lib/resume-parse';
import { enrichCandidate } from '@/lib/resume-enrich';

import { isFontName, isPlaceholderName, proposeName } from '@/lib/candidate-name';
export { isFontName };

// Резюме RTF, завантажені до виправлення розбору, мають у «тексті» перелік шрифтів, а картка —
// ПІБ на кшталт «Times New Roman». Під час відкриття такого резюме текст читається заново,
// а ПІБ (і порожні поля картки) виправляються. Викликати лише після того, як доступ
// до документа перевірено звичайним клієнтом (RLS).
export async function repairRtfResume(doc: { id: string; storage_bucket: string; storage_path: string; original_name: string; extracted_text?: string | null }): Promise<string | null> {
  const ext = doc.original_name.split('.').pop()?.toLowerCase() ?? '';
  if (ext !== 'rtf' || !looksLikeFontTable(doc.extracted_text)) return null;
  const admin = createAdminClient();
  const { data: blob } = await admin.storage.from(doc.storage_bucket).download(doc.storage_path);
  if (!blob) return null;
  const text = await extractResumeText(new Uint8Array(await blob.arrayBuffer()), 'rtf');
  if (!text || looksLikeFontTable(text)) return null;
  const { data: row } = await admin.from('documents').update({ extracted_text: text }).eq('id', doc.id).select('candidate_id').maybeSingle();
  const candidateId = (row as { candidate_id: string | null } | null)?.candidate_id;
  if (candidateId) {
    const { data: c } = await admin.from('candidates').select('full_name').eq('id', candidateId).maybeSingle();
    if (c && isFontName((c as { full_name: string }).full_name)) {
      const name = parseResumeText(text, doc.original_name).full_name;
      if (name) await admin.from('candidates').update({ full_name: name }).eq('id', candidateId);
    }
    // Досвід, освіта, навички — лише в порожні місця картки (від імені користувача, з його правами)
    await enrichCandidate(await createClient(), candidateId, text, doc.original_name).catch(() => null);
  }
  return text;
}

// Картки, створені з архіву як «Без імені (назва файлу)»: під час відкриття беремо ПІБ із
// резюме чи назви файлу (зокрема robota.ua) і одразу виправляємо назву. Записує від імені
// користувача — без права редагувати картку нічого не змінюється.
export async function fixPlaceholderName(candidateId: string, currentName: string): Promise<string | null> {
  if (!isPlaceholderName(currentName)) return null;
  const supabase = await createClient();
  const { data: doc } = await supabase
    .from('documents')
    .select('original_name, extracted_text')
    .eq('candidate_id', candidateId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  const d = doc as { original_name: string; extracted_text: string | null } | null;
  const fileFromName = currentName.match(/^Без імені \((.+)\)$/)?.[1] ?? null;
  const p = proposeName(currentName, looksLikeFontTable(d?.extracted_text) ? null : d?.extracted_text ?? null, d?.original_name ?? fileFromName);
  if (!p || isPlaceholderName(p.name)) return null;
  const { data } = await supabase.from('candidates').update({ full_name: p.name }).eq('id', candidateId).select('id');
  return data?.length ? p.name : null;
}
