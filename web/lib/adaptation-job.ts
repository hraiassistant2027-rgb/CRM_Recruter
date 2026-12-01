import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { appUrl } from '@/lib/env';
import { sendSystemEmail } from '@/lib/system-mail';
import { CANDIDATE_MAIL_BLOCKED } from '@/lib/candidate-mail';
import { questionsFor, type AQuestion } from '@/lib/adaptation';

const REMIND_AFTER_DAYS = 5;

type Due = {
  id: string;
  workspace_id: string;
  round: 1 | 2;
  token: string;
  status: string;
  sent_at: string | null;
  hr_notified_at: string | null;
  questions: AQuestion[] | null;
  application_id: string;
  candidate_id: string;
};

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date());

// Фонова обробка анкет адаптації (запускається з дзвіночка не частіше ніж раз на 15 хв на користувача):
// настав день — лист працівнику з посиланням; не заповнив за 5 днів (або листи вимкнено) — сповіщення HR.
export async function processAdaptation(): Promise<void> {
  const admin = createAdminClient();
  const { data } = await admin
    .from('adaptation_surveys')
    .select('id, workspace_id, round, token, status, sent_at, hr_notified_at, questions, application_id, candidate_id')
    .in('status', ['pending', 'sent'])
    .lte('due_on', today())
    .limit(50);
  const due = (data ?? []) as Due[];
  if (!due.length) return;

  const appIds = [...new Set(due.map((d) => d.application_id))];
  const candIds = [...new Set(due.map((d) => d.candidate_id))];
  const [{ data: apps }, { data: cands }, { data: qs }] = await Promise.all([
    admin.from('applications').select('id, recruiter_id, vacancies(title, recruiter_id)').in('id', appIds),
    admin.from('candidates').select('id, full_name, email').in('id', candIds),
    admin.from('adaptation_questions').select('id, workspace_id, round, sort_order, text, kind, options').eq('is_active', true),
  ]);
  const appBy = new Map(((apps ?? []) as unknown as { id: string; recruiter_id: string | null; vacancies: { title: string; recruiter_id: string | null } | null }[]).map((a) => [a.id, a]));
  const candBy = new Map(((cands ?? []) as { id: string; full_name: string; email: string | null }[]).map((c) => [c.id, c]));
  const allQ = (qs ?? []) as (AQuestion & { workspace_id: string })[];

  for (const s of due) {
    const app = appBy.get(s.application_id);
    const cand = candBy.get(s.candidate_id);
    if (!app || !cand) continue;
    const hr = app.recruiter_id ?? app.vacancies?.recruiter_id ?? null;
    const title = app.vacancies?.title ?? '';
    const link = `${appUrl()}/survey/${s.token}`;
    const snapshot = s.questions ?? questionsFor(allQ.filter((q) => q.workspace_id === s.workspace_id), s.round);

    if (s.status === 'pending') {
      if (!CANDIDATE_MAIL_BLOCKED && cand.email) {
        const r = await sendSystemEmail({
          to: cand.email,
          subject: s.round === 1 ? 'Як минув ваш перший місяць у компанії?' : 'Два місяці з нами — поділіться враженнями',
          paragraphs: [
            `Вітаємо, ${cand.full_name.split(/\s+/)[1] ?? cand.full_name}!`,
            s.round === 1
              ? 'Минув місяць відтоді, як ви приєдналися до команди. Нам важливо знати, як проходить ваша адаптація.'
              : 'Минуло два місяці роботи в команді. Розкажіть, будь ласка, як вам у нас — що добре, а що варто покращити.',
            'Анкета займе 3–5 хвилин. Відповіді бачить лише HR-служба.',
          ],
          link: { url: link, label: 'Заповнити анкету' },
          preferredSenderId: hr ?? undefined,
        });
        await admin
          .from('adaptation_surveys')
          .update(r.sent ? { status: 'sent', sent_at: new Date().toISOString(), sent_to: cand.email, questions: snapshot } : { questions: snapshot })
          .eq('id', s.id);
        if (r.sent) continue;
      } else if (!s.questions) {
        await admin.from('adaptation_surveys').update({ questions: snapshot }).eq('id', s.id);
      }
    }

    // Нагадування HR: листи вимкнено / немає email / не заповнив за 5 днів після листа
    const waitedEnough = s.sent_at ? Date.now() - new Date(s.sent_at).getTime() > REMIND_AFTER_DAYS * 864e5 : true;
    if (hr && !s.hr_notified_at && waitedEnough) {
      const why = s.sent_at
        ? `Працівник не заповнив анкету за ${REMIND_AFTER_DAYS} днів — зателефонуйте і заповніть разом`
        : CANDIDATE_MAIL_BLOCKED
          ? 'Листи працівникам вимкнено на час тестування — заповніть анкету під час розмови з працівником'
          : 'У картці немає email — заповніть анкету під час розмови з працівником';
      await admin.from('notifications').insert({
        user_id: hr,
        workspace_id: s.workspace_id,
        kind: 'adaptation',
        title: `Анкета адаптації (${s.round === 1 ? '1-й' : '2-й'} місяць): ${cand.full_name}`,
        body: `${title ? `«${title}». ` : ''}${why}.`,
        link: `/adaptation/fill/${s.id}`,
        dedupe_key: `adaptation:${s.id}`,
      });
      await admin.from('adaptation_surveys').update({ hr_notified_at: new Date().toISOString(), reminded_at: new Date().toISOString() }).eq('id', s.id);
    }
  }
}
