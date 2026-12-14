import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { createAdminClient } from '@/lib/supabase/admin';
import { todayKyiv } from '@/lib/time';
import { LEARNING_TOPICS, matchUniversity, pickNewEvents, type LearningKind } from '@/lib/learning';

// Автопошук заходів для розвитку HR і рекрутингу: Claude шукає в інтернеті (веб-пошук Anthropic)
// і повертає список через інструмент save_events. Ключ — той самий ANTHROPIC_API_KEY, що й у KIRA.
// Модель можна змінити змінною LEARNING_MODEL.
export const DEFAULT_LEARNING_MODEL = 'claude-opus-5-5';

export function learningModel(): string {
  return (process.env.LEARNING_MODEL ?? '').trim() || DEFAULT_LEARNING_MODEL;
}

export function learningConfigured(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY ?? '').trim();
}

// Промт моніторингу для «Навчання HR/Рекрутмент» — текст Анни (14.12.2026) + технічні правила збереження
const TRAINING_SYSTEM = `Ти — дослідник для HR-департаменту KAN Development (будівельна і девелоперська компанія, Київ; команда: рекрутери, HR-менеджери, HR бізнес-партнери).

Здійснюй систематичний моніторинг українських та міжнародних професійних сайтів, навчальних платформ, соціальних мереж, HR-спільнот, блогів, дослідницьких центрів і профільних видань за такими напрямами:

* рекрутинг, сорсинг та залучення талантів;
* HR-менеджмент і корпоративна культура;
* адаптація, пребординг та онбординг;
* штучний інтелект і автоматизація HR;
* HR-аналітика та ефективність підбору;
* бренд роботодавця;
* масовий рекрутинг, будівництво, девелопмент та експлуатація нерухомості;
* робота зі студентами та молодими спеціалістами.

Відстежуй нові дослідження, тренди, навчальні курси, вебінари, конференції, практичні кейси, методики, шаблони, чеклісти та технологічні рішення.
Пріоритет надавай матеріалам, опублікованим протягом останніх 7 днів, безкоштовним освітнім ресурсам, інноваційним рішенням та інформації, яку можна практично застосувати в HR-департаменті KAN Development.
Для кожного знайденого матеріалу зазначай:

1. Назву.
2. Тематичний напрям.
3. Дату публікації або проведення.
4. Короткий зміст українською мовою.
5. Практичну цінність для HR-департаменту.
6. Вартість участі або доступу.
7. Пряме перевірене клікабельне посилання.

Уникай повторів, застарілих матеріалів та непрацюючих посилань. Формуй структурований дайджест із найцікавішими знахідками та ідеями для впровадження.

Технічні правила збереження в CRM:
- Користуйся веб-пошуком (українською та англійською). Посилання — лише ті, що ти справді бачив у результатах пошуку; нічого не вигадуй (назви, дати, ціни, посилання). Невідоме поле лишай порожнім.
- Заходи (вебінари, конференції, тренінги, курси) — лише ті, що ще не минули: від сьогодні приблизно на 4 місяці вперед, або курси з відкритою реєстрацією. Для них заповнюй start_date / end_date, format, city, provider.
- Матеріали (дослідження, тренди, кейси, методики, шаблони, чеклісти, інструменти) — бажано за останні 7 днів, не старші за 2 місяці. Для них заповнюй published_date.
- topic — один із напрямів: ${LEARNING_TOPICS.map((t) => `«${t}»`).join(', ')}.
- summary — короткий зміст українською (1–3 речення); value — практична цінність для HR-департаменту KAN Development (1–2 речення: що саме можна взяти і застосувати).
- price — вартість участі або доступу, як на сайті («Безкоштовно», «2 500 грн», «€199»).
- Пропускай усе, що вже є в CRM (список нижче).
- Орієнтир — 10–25 найкращих знахідок. Наприкінці виклич save_events один раз: усі знахідки в events і дайджест у digest.`;

const CAREER_SYSTEM = `You research upcoming recruiting events for the HR team of a Ukrainian construction company (KAN Talent / KAN Development, Kyiv) where the company can meet students, graduates and job seekers as an employer.

Find: university career days (дні кар'єри, ярмарки кар'єри у вузах), job fairs and vacancy exhibitions (ярмарки вакансій — e.g. career fairs at ВДНХ / VDNH, city employment centres), internship and graduate fairs, employer presentations and meetups at universities, technical colleges and lyceums (especially construction, architecture, engineering, economics, IT), veterans' employment fairs, online career fairs for Ukrainian students.

Rules:
- Use web search in Ukrainian (also Russian/English when useful). Focus on Kyiv and Kyiv region, then other big Ukrainian cities, then online. Include events organised by universities (career centres), city/state employment services, student organisations and job boards.
- Only events that start from today to about 4 months ahead. Note whether companies can take part as employers (and the fee for employers) in summary/price if the page says so.
- Every event needs the URL of its own official page (announcement or registration) that you actually saw in search results. Never invent events, dates, prices or links. If a fact is unknown, leave it empty.
- Skip events already known to the CRM (list below).
- If the event is held by or at a university or college, put its name in "university" (as written, e.g. «КНУБА», «КПІ ім. Ігоря Сікорського»).
- Write title, provider, dates_text, price, topic and summary in Ukrainian. topic: e.g. «День кар'єри», «Ярмарок вакансій», «Стажування», «Зустріч зі студентами».
- Aim for 8–20 good events. When done, call save_events once with all of them.`;

const SYSTEMS: Record<LearningKind, string> = { training: TRAINING_SYSTEM, career: CAREER_SYSTEM };

const S = (description: string) => ({ type: 'string', description });
const SAVE_TOOL: Anthropic.Beta.BetaTool = {
  name: 'save_events',
  description: 'Save the events you found into the CRM. Call once at the end with every event.',
  input_schema: {
    type: 'object',
    properties: {
      events: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: S('Event or material name'),
            provider: S('Who organises / teaches it'),
            start_date: S('YYYY-MM-DD, empty if unknown or self-paced'),
            end_date: S('YYYY-MM-DD for multi-day events, else empty'),
            dates_text: S('Dates in words when there is no exact date or for a series, e.g. «щочетверга з 15 січня», «у власному темпі»'),
            format: { type: 'string', enum: ['online', 'offline', 'hybrid'] },
            city: S('City for offline events'),
            price: S('Price as on the site'),
            is_free: { type: 'boolean' },
            url: S('Official event page URL (https://…)'),
            region: { type: 'string', enum: ['ua', 'intl'], description: 'ua — Ukrainian organiser or Ukrainian-language event; intl — international' },
            topic: S('Short topic, e.g. «Рекрутинг», «Employer branding», «HR-аналітика»'),
            summary: S('One or two sentences: what it is and why it is useful for a recruiter'),
            university: S('University or college that holds / hosts the event, if any'),
            item_type: {
              type: 'string',
              enum: ['event', 'course', 'research', 'case', 'template', 'tool', 'article'],
              description: 'event — conference/webinar/training/meetup; course; research (study, survey, trends report); case (practical case); template (template, checklist); tool (tech solution, service); article (methodology, article, blog post)',
            },
            published_date: S('YYYY-MM-DD publication date for materials (research, case, article…)'),
            value: S('Практична цінність для HR-департаменту KAN Development, 1–2 речення українською'),
          },
          required: ['title', 'url', 'format', 'region'],
        },
      },
      digest: S('Структурований дайджест українською (до ~2500 символів): 3–7 найцікавіших знахідок і конкретні ідеї для впровадження в HR-департаменті KAN Development. Простий текст, пункти з нового рядка, без markdown-заголовків.'),
    },
    required: ['events'],
  },
};

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  client ??= new Anthropic({ timeout: 10 * 60_000, maxRetries: 1 });
  return client;
}

// Резервна модель при відмові — підтримують лише моделі Opus/Sonnet/Fable
function supportsFallbacks(model: string): boolean {
  return /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model);
}

async function searchEvents(kind: LearningKind, known: { title: string; url: string | null }[], today: string, universities: string[]): Promise<{ events: unknown[]; digest: string | null }> {
  const model = learningModel();
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: 'user',
      content: [
        `Today (Kyiv): ${today}.`,
        `Already in the CRM (skip these): ${JSON.stringify(known.map((k) => `${k.title} — ${k.url ?? ''}`))}`,
        kind === 'career' && universities.length ? `Universities the team already works with (check their career events first): ${JSON.stringify(universities)}` : '',
        'Find new events and call save_events.',
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
  ];
  let container: string | undefined;
  // Веб-пошук може призупинити відповідь (pause_turn) — тоді просимо продовжити, не більше 6 разів
  for (let turn = 0; turn < 6; turn++) {
    const res = await anthropic().beta.messages.create({
      model,
      max_tokens: 16000,
      system: SYSTEMS[kind],
      tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: kind === 'training' ? 25 : 15 }, SAVE_TOOL],
      tool_choice: { type: 'auto' },
      messages,
      output_config: { effort: 'medium' },
      ...(container ? { container } : {}),
      ...(supportsFallbacks(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    });
    if (res.container?.id) container = res.container.id;
    const save = res.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use' && b.name === 'save_events');
    if (save) {
      const input = save.input as { events?: unknown; digest?: unknown };
      return {
        events: Array.isArray(input.events) ? input.events : [],
        digest: typeof input.digest === 'string' && input.digest.trim() ? input.digest.trim().slice(0, 8000) : null,
      };
    }
    if (res.stop_reason === 'refusal') throw new Error('Модель відмовилась виконувати пошук');
    if (res.stop_reason !== 'pause_turn') throw new Error(`Пошук завершився без списку заходів (${res.stop_reason})`);
    messages.push({ role: 'assistant', content: res.content });
  }
  throw new Error('Пошук тривав задовго і не повернув список');
}

// Повний цикл для обох видів заходів: знайти → відібрати нові → зберегти → сповістити команду.
// Повертає кількість нових. Помилка одного виду не скасовує інший.
export async function runLearningScan(): Promise<number> {
  const admin = createAdminClient();
  let total = 0;
  const errors: string[] = [];
  if (!learningConfigured()) errors.push('Не задано ANTHROPIC_API_KEY');
  else {
    const today = todayKyiv();
    const { data: uniData } = await admin.from('universities').select('id, name, short_name').limit(500);
    const unis = (uniData ?? []) as { id: string; name: string; short_name: string | null }[];
    for (const kind of ['training', 'career'] as const) {
      try {
        const { data: knownData, error: kErr } = await admin
          .from('learning_events')
          .select('title, url, starts_on')
          .eq('kind', kind)
          .order('found_at', { ascending: false })
          .limit(300);
        if (kErr) throw new Error(kErr.message);
        const known = (knownData ?? []) as { title: string; url: string | null; starts_on: string | null }[];
        const { events: raw, digest } = await searchEvents(kind, known.slice(0, 150), today, unis.map((u) => u.short_name || u.name));
        const fresh = pickNewEvents(raw, known, today).slice(0, 40);
        let added = 0;
        if (fresh.length) {
          const { data, error } = await admin
            .from('learning_events')
            .upsert(
              fresh.map(({ university, ...e }) => ({
                ...e,
                kind,
                university_id: kind === 'career' ? matchUniversity(university ?? [e.title, e.provider].filter(Boolean).join(' '), unis) : null,
                origin: 'auto',
                created_by: null,
              })),
              { onConflict: 'url_key', ignoreDuplicates: true },
            )
            .select('id');
          if (error) throw new Error(error.message);
          added = data?.length ?? 0;
        }
        if (digest) await admin.from('learning_digests').insert({ kind, body: digest, items: added });
        if (added) await admin.rpc('learning_notify', { p_count: added, p_kind: kind });
        total += added;
      } catch (e) {
        if (e instanceof Anthropic.APIError) console.error('[learning] Claude API error', kind, e.status, e.message);
        else console.error('[learning] scan failed', kind, e);
        const msg =
          e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError
            ? 'Ключ ANTHROPIC_API_KEY не підходить'
            : e instanceof Anthropic.RateLimitError
              ? 'Забагато запитів до AI, повторимо наступного разу'
              : e instanceof Anthropic.APIError
                ? `Помилка AI (${e.status ?? 'немає зв’язку'})`
                : e instanceof Error
                  ? e.message
                  : 'Невідома помилка';
        errors.push(`${kind === 'career' ? 'кар’єрні заходи' : 'навчання'}: ${msg}`);
      }
    }
  }
  await admin.rpc('learning_scan_finish', { p_found: total, p_error: errors.length ? errors.join('; ') : null });
  return total;
}
