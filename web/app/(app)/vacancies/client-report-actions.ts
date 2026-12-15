'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation';
import { translateError } from '@/lib/errors';
import { CANDIDATE_MAIL_BLOCKED, CANDIDATE_MAIL_BLOCKED_MSG } from '@/lib/candidate-mail';
import { GoogleNotConnected, googleFetch, googleSession, type GoogleSession } from '@/lib/google';
import { buildMimeEmail, parseAddressList, textToHtml, type EmailAttachment } from '@/lib/email';
import { loadResumeFile, RESUME_DOC_COLUMNS, type ResumeDoc } from '@/lib/resume-file';
import type { FormState } from '@/lib/form-state';

const UPLOAD_SEND = 'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media';
// Gmail приймає лист до 25 МБ разом з кодуванням вкладень (+33 %), тож файлів — не більше ~18 МБ
const MAX_ATTACH_BYTES = 18 * 1024 * 1024;
const MAX_FILES = 30;

function googleError(e: unknown): string {
  if (e instanceof GoogleNotConnected) return e.message;
  return e instanceof Error ? e.message : 'Помилка Google';
}

export async function sendClientReport(input: {
  vacancyId: string;
  to: string;
  subject: string;
  body: string;
  // Кандидати (відгуки у вакансії), чиї резюме додаються вкладенням
  applicationIds: string[];
  withNotes: boolean;
  saveAddress: boolean;
}): Promise<FormState> {
  if (!uuidSchema.safeParse(input.vacancyId).success) return { error: 'Невірна вакансія' };
  const { list: to, bad } = parseAddressList(input.to ?? '');
  if (bad.length) return { error: `Невірна адреса: ${bad.slice(0, 3).join(', ')}` };
  if (!to.length) return { error: 'Вкажіть email замовника' };
  if (to.length > 10) return { error: 'Не більше 10 адрес в одному звіті' };
  const subject = (input.subject ?? '').trim().slice(0, 300);
  const text = (input.body ?? '').replace(/\r/g, '').trim().slice(0, 50_000);
  if (!subject) return { error: 'Вкажіть тему листа' };
  if (!text) return { error: 'Лист порожній' };
  const appIds = [...new Set((input.applicationIds ?? []).filter((id) => uuidSchema.safeParse(id).success))];
  if (appIds.length > MAX_FILES) return { error: `Не більше ${MAX_FILES} резюме в одному листі` };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: 'Сесія завершилася' };
  const { data: vacancy } = await supabase.from('vacancies').select('id, title, client_emails').eq('id', input.vacancyId).maybeSingle();
  if (!vacancy) return { error: 'Вакансію не знайдено або немає доступу' };

  // Звіт іде замовнику, а не кандидату: адреса кандидата з бази тут — найімовірніше помилка
  const admin = createAdminClient();
  const { data: known } = await admin.from('candidates').select('email_norm').in('email_norm', to).is('deleted_at', null);
  const candidateAddr = ((known ?? []) as { email_norm: string }[])[0]?.email_norm;
  if (candidateAddr) {
    return { error: CANDIDATE_MAIL_BLOCKED ? `${CANDIDATE_MAIL_BLOCKED_MSG}. Адреса ${candidateAddr} належить кандидату з бази.` : `Адреса ${candidateAddr} належить кандидату з бази — звіт надсилається замовнику.` };
  }

  // Резюме: лише кандидати цієї вакансії, останній файл кожного
  const attachments: EmailAttachment[] = [];
  const attachInfo: { name: string; size: number; candidate_id: string; document_id: string }[] = [];
  if (appIds.length) {
    const { data: apps } = await supabase.from('applications').select('id, candidate_id').eq('vacancy_id', vacancy.id).in('id', appIds);
    const candIds = [...new Set(((apps ?? []) as { candidate_id: string }[]).map((a) => a.candidate_id))];
    if (candIds.length !== appIds.length) return { error: 'Частину кандидатів не знайдено у вакансії — оновіть сторінку' };
    const { data: docs } = await supabase
      .from('documents')
      .select(RESUME_DOC_COLUMNS)
      .in('candidate_id', candIds)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });
    const latest = new Map<string, ResumeDoc>();
    for (const d of (docs ?? []) as ResumeDoc[]) if (d.candidate_id && !latest.has(d.candidate_id)) latest.set(d.candidate_id, d);
    let total = 0;
    const usedNames = new Set<string>();
    for (const candidateId of candIds) {
      const doc = latest.get(candidateId);
      if (!doc) continue;
      const file = await loadResumeFile(supabase, doc, input.withNotes ? 'notes' : 'original');
      if (!file) return { error: `Не вдалося відкрити резюме «${doc.original_name}»` };
      total += file.size;
      if (total > MAX_ATTACH_BYTES) return { error: 'Резюме разом важать понад 18 МБ — Gmail такий лист не прийме. Зніміть кілька галочок і надішліть двома листами.' };
      const data = file.body instanceof Uint8Array ? file.body : new Uint8Array(await file.body.arrayBuffer());
      // Однакові назви файлів у вкладенні Gmail показує як один — додаємо номер
      let name = file.name;
      for (let n = 2; usedNames.has(name.toLowerCase()); n++) name = file.name.replace(/(\.[a-z0-9]+)?$/i, ` (${n})$1`);
      usedNames.add(name.toLowerCase());
      attachments.push({ name, type: file.type, data });
      attachInfo.push({ name, size: file.size, candidate_id: candidateId, document_id: doc.id });
    }
  }

  let session: GoogleSession;
  try {
    session = await googleSession(auth.user.id);
  } catch (e) {
    return { error: googleError(e) };
  }
  const { data: me } = await supabase.from('profiles').select('full_name').eq('id', auth.user.id).maybeSingle();
  const html = textToHtml(text);

  const messageId = crypto.randomUUID();
  const { error: insertError } = await supabase.from('email_messages').insert({
    id: messageId,
    candidate_id: null,
    vacancy_id: vacancy.id,
    client_report: true,
    attachments: attachInfo,
    account_id: session.accountId,
    direction: 'out',
    from_email: session.email,
    to_emails: to,
    subject,
    body_html: html,
    body_text: text,
    snippet: text.slice(0, 200),
    status: 'queued',
  });
  if (insertError) return { error: translateError(insertError) };

  try {
    const mime = buildMimeEmail({ fromEmail: session.email, fromName: me?.full_name, to: to.join(', '), subject, text, html, attachments });
    const sent = await googleFetch<{ id: string; threadId: string }>(session, UPLOAD_SEND, {
      method: 'POST',
      headers: { 'Content-Type': 'message/rfc822' },
      body: mime,
    });
    await admin
      .from('email_messages')
      .update({ status: 'sent', gmail_message_id: sent.id, gmail_thread_id: sent.threadId, sent_at: new Date().toISOString() })
      .eq('id', messageId);
  } catch (e) {
    await admin.from('email_messages').update({ status: 'failed', error: googleError(e).slice(0, 500) }).eq('id', messageId);
    revalidatePath(`/vacancies/${vacancy.id}`);
    return { error: `Звіт не надіслано: ${googleError(e)}` };
  }
  await supabase.rpc('log_event', {
    p_action: 'email_sent',
    p_entity: 'email_messages',
    p_entity_id: messageId,
    p_details: { client_report: true, vacancy_id: vacancy.id, documents: attachInfo.map((a) => a.document_id), with_notes: input.withNotes },
  });

  // Запам'ятати адресу замовника в картці вакансії (якщо є право її редагувати)
  let saveNote = '';
  const joined = to.join(', ');
  if (input.saveAddress && joined !== (vacancy.client_emails ?? '').trim()) {
    const { data: upd } = await supabase.from('vacancies').update({ client_emails: joined }).eq('id', vacancy.id).select('id');
    saveNote = upd?.length ? ' Адресу замовника збережено у вакансії.' : '';
  }
  revalidatePath(`/vacancies/${vacancy.id}`);
  revalidatePath('/inbox');
  const files = attachInfo.length ? `, резюме у вкладенні: ${attachInfo.length}` : '';
  return { ok: `Звіт надіслано на ${joined}${files}.${saveNote}` };
}
