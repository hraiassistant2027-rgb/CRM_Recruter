'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AlignLeft, ArrowDown, ArrowUp, Copy, Eye, ListChecks, Pencil, Plus, Star, ToggleRight, Trash2, X, type LucideIcon } from 'lucide-react';
import { Alert, Button, Card, Input } from '@/components/ui';
import { SurveyForm } from '@/components/survey-form';
import type { AQuestion } from '@/lib/adaptation';
import { MAX_QUESTIONS, newQuestionId, type FormQuestion, type FormStatus } from '@/lib/onboarding-forms';
import { saveForm } from './actions';

const KINDS: { kind: AQuestion['kind']; label: string; hint: string; icon: LucideIcon }[] = [
  { kind: 'scale', label: 'Оцінка 1–5', hint: 'бали від 1 до 5', icon: Star },
  { kind: 'choice', label: 'Варіанти', hint: 'один із кількох варіантів', icon: ListChecks },
  { kind: 'yesno', label: 'Так / ні', hint: 'коротка відповідь', icon: ToggleRight },
  { kind: 'text', label: 'Текст', hint: 'відповідь своїми словами', icon: AlignLeft },
];

const blank = (kind: AQuestion['kind']): FormQuestion => ({
  id: newQuestionId(),
  round: 0,
  sort_order: 0,
  text: '',
  kind,
  options: kind === 'choice' ? ['', ''] : [],
  required: kind !== 'text',
});

const area =
  'block w-full rounded-xl border border-field-line bg-field px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-soft/70 hover:border-ink-soft/40 focus:border-accent-strong focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15';

export function FormBuilder({
  initial,
}: {
  initial: { id?: string; title: string; description: string; anonymous: boolean; status: FormStatus; questions: FormQuestion[]; responses?: number };
}) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [anonymous, setAnonymous] = useState(initial.anonymous);
  const [questions, setQuestions] = useState<FormQuestion[]>(initial.questions.length ? initial.questions : [blank('scale')]);
  const [preview, setPreview] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [busy, start] = useTransition();

  const update = (i: number, patch: Partial<FormQuestion>) => setQuestions((qs) => qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const move = (i: number, d: -1 | 1) =>
    setQuestions((qs) => {
      const j = i + d;
      if (j < 0 || j >= qs.length) return qs;
      const next = [...qs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const add = (kind: AQuestion['kind']) => setQuestions((qs) => (qs.length >= MAX_QUESTIONS ? qs : [...qs, blank(kind)]));

  const save = (status: FormStatus) =>
    start(async () => {
      setMsg(null);
      const r = await saveForm({
        id: initial.id,
        title,
        description,
        anonymous,
        status,
        questions: questions.map((q) => ({ ...q, options: q.options.filter((o) => o.trim()) })),
      });
      setMsg(r);
      if (!r.error && r.id) {
        router.push(`/adaptation?tab=f-${r.id}`);
        router.refresh();
      }
    });

  const filled = questions.filter((q) => q.text.trim());

  return (
    <div className="space-y-5">
      <nav className="inline-flex rounded-2xl bg-white p-1 shadow-card">
        {[
          [false, 'Конструктор', Pencil],
          [true, 'Як побачить колега', Eye],
        ].map(([v, l, Icon]) => {
          const I = Icon as LucideIcon;
          return (
            <button
              key={String(v)}
              type="button"
              onClick={() => setPreview(v as boolean)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ${preview === v ? 'bg-accent text-on-accent' : 'text-ink-soft hover:bg-panel'}`}
            >
              <I className="h-4 w-4" aria-hidden />
              {l as string}
            </button>
          );
        })}
      </nav>

      {preview ? (
        <div className="mx-auto max-w-2xl space-y-5">
          <header className="rounded-3xl bg-soft p-6 shadow-card">
            <h2 className="text-2xl font-bold tracking-tight">{title || 'Назва опитувальника'}</h2>
            {description && <p className="mt-2 whitespace-pre-wrap text-sm text-ink-soft">{description}</p>}
          </header>
          {filled.length ? (
            <SurveyForm
              key={JSON.stringify(filled)}
              questions={filled.map((q) => ({ ...q, options: q.options.filter((o) => o.trim()) }))}
              askName={!anonymous}
              submit={async () => ({ error: 'Це попередній перегляд — відповіді тут не зберігаються.' })}
              doneText=""
            />
          ) : (
            <Card>
              <p className="text-sm text-ink-soft">Додайте хоча б одне питання, щоб побачити опитувальник.</p>
            </Card>
          )}
        </div>
      ) : (
        <>
          <Card className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="f-title" className="block text-sm font-medium">Назва опитувальника</label>
              <Input id="f-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Наприклад: Перший тиждень у компанії" className="text-base font-semibold" />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="f-desc" className="block text-sm font-medium">Короткий опис для колег (необов’язково)</label>
              <textarea id="f-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={2000} className={area} placeholder="Навіщо це опитування і скільки часу займе" />
            </div>
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-panel px-4 py-3 text-sm">
              <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-accent-strong)]" />
              <span>
                <b>Анонімне опитування</b>
                <span className="block text-xs text-ink-soft">Ім’я колеги не запитується. Без галочки — колега вказує ім’я, і ви бачите, хто що відповів.</span>
              </span>
            </label>
            {!!initial.responses && (
              <p className="text-xs text-ink-soft">
                Уже є відповідей: <b>{initial.responses}</b>. Зібрані відповіді не зміняться — зміни діють для нових відповідей.
              </p>
            )}
          </Card>

          <ol className="space-y-3">
            {questions.map((q, i) => {
              const meta = KINDS.find((k) => k.kind === q.kind)!;
              const Icon = meta.icon;
              return (
                <li key={q.id} className="glass rounded-3xl bg-white p-5 shadow-card">
                  <div className="flex flex-wrap items-start gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent-soft text-sm font-bold text-accent-strong">{i + 1}</span>
                    <div className="min-w-0 flex-1 space-y-3">
                      <Input value={q.text} onChange={(e) => update(i, { text: e.target.value })} maxLength={500} placeholder="Текст питання" aria-label={`Питання ${i + 1}`} />
                      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Тип відповіді">
                        {KINDS.map((k) => {
                          const KI = k.icon;
                          const on = q.kind === k.kind;
                          return (
                            <button
                              key={k.kind}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              title={k.hint}
                              onClick={() =>
                                update(i, {
                                  kind: k.kind,
                                  options: k.kind === 'choice' ? (q.options.length >= 2 ? q.options : ['', '']) : q.options,
                                  required: k.kind === 'text' ? false : q.kind === 'text' ? true : q.required,
                                })
                              }
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${on ? 'border-accent-strong bg-accent text-on-accent' : 'border-field-line bg-field text-ink-soft hover:bg-accent-soft hover:text-ink'}`}
                            >
                              <KI className="h-3.5 w-3.5" aria-hidden />
                              {k.label}
                            </button>
                          );
                        })}
                      </div>

                      {q.kind === 'choice' && (
                        <div className="space-y-2">
                          {q.options.map((o, oi) => (
                            <div key={oi} className="flex items-center gap-2">
                              <span className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-field-line" aria-hidden />
                              <Input
                                value={o}
                                onChange={(e) => update(i, { options: q.options.map((x, xi) => (xi === oi ? e.target.value : x)) })}
                                maxLength={100}
                                placeholder={`Варіант ${oi + 1}`}
                                aria-label={`Варіант ${oi + 1}`}
                                className="py-2"
                              />
                              <button
                                type="button"
                                onClick={() => update(i, { options: q.options.filter((_, xi) => xi !== oi) })}
                                className="rounded-lg p-1.5 text-ink-soft hover:bg-danger-soft hover:text-danger"
                                aria-label={`Прибрати варіант ${oi + 1}`}
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          ))}
                          {q.options.length < 12 && (
                            <button type="button" onClick={() => update(i, { options: [...q.options, ''] })} className="inline-flex items-center gap-1 text-xs font-semibold text-accent-strong hover:underline">
                              <Plus className="h-3.5 w-3.5" /> варіант
                            </button>
                          )}
                        </div>
                      )}
                      {q.kind === 'scale' && (
                        <div className="flex items-center gap-1.5 text-xs text-ink-soft" aria-hidden>
                          <span>зовсім ні</span>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <span key={n} className="grid h-7 w-7 place-items-center rounded-lg border border-field-line bg-field font-semibold">{n}</span>
                          ))}
                          <span>повністю так</span>
                        </div>
                      )}
                      {q.kind === 'yesno' && (
                        <div className="flex gap-1.5 text-xs" aria-hidden>
                          <span className="rounded-lg border border-field-line bg-field px-3 py-1">Так</span>
                          <span className="rounded-lg border border-field-line bg-field px-3 py-1">Ні</span>
                        </div>
                      )}
                      {q.kind === 'text' && <div className="h-10 rounded-xl border border-dashed border-field-line bg-field/50" aria-hidden />}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
                          <input type="checkbox" checked={q.required} onChange={(e) => update(i, { required: e.target.checked })} className="h-4 w-4 accent-[var(--color-accent-strong)]" />
                          Обов’язкове питання
                        </label>
                        <div className="flex items-center gap-0.5 text-ink-soft">
                          <span className="mr-2 hidden items-center gap-1 text-[11px] sm:inline-flex">
                            <Icon className="h-3.5 w-3.5" aria-hidden />
                            {meta.hint}
                          </span>
                          <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="rounded-lg p-1.5 hover:bg-panel disabled:opacity-30" aria-label="Вище">
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button type="button" onClick={() => move(i, 1)} disabled={i === questions.length - 1} className="rounded-lg p-1.5 hover:bg-panel disabled:opacity-30" aria-label="Нижче">
                            <ArrowDown className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setQuestions((qs) => (qs.length >= MAX_QUESTIONS ? qs : [...qs.slice(0, i + 1), { ...q, id: newQuestionId() }, ...qs.slice(i + 1)]))}
                            className="rounded-lg p-1.5 hover:bg-panel"
                            aria-label="Копіювати питання"
                            title="Копіювати питання"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                          <button type="button" onClick={() => setQuestions((qs) => qs.filter((_, j) => j !== i))} className="rounded-lg p-1.5 hover:bg-danger-soft hover:text-danger" aria-label="Видалити питання" title="Видалити питання">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="rounded-3xl border-2 border-dashed border-line p-4">
            <p className="mb-2 text-sm font-semibold">Додати питання</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {KINDS.map((k) => {
                const KI = k.icon;
                return (
                  <button
                    key={k.kind}
                    type="button"
                    onClick={() => add(k.kind)}
                    disabled={questions.length >= MAX_QUESTIONS}
                    className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left shadow-card transition hover:-translate-y-0.5 disabled:opacity-50"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-strong">
                      <KI className="h-4 w-4" aria-hidden />
                    </span>
                    <span>
                      <span className="block text-sm font-semibold">{k.label}</span>
                      <span className="block text-[11px] text-ink-soft">{k.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {msg?.error && <Alert>{msg.error}</Alert>}
      {msg?.ok && <Alert kind="success">{msg.ok}</Alert>}
      <div className="sticky bottom-3 z-30 flex flex-wrap items-center gap-2 rounded-2xl bg-white/90 p-3 pr-24 shadow-card backdrop-blur">
        <Button type="button" disabled={busy} onClick={() => save(initial.status === 'closed' ? 'closed' : 'active')}>
          {busy ? 'Зберігаємо…' : initial.status === 'active' || initial.status === 'closed' ? 'Зберегти' : 'Зберегти і запустити'}
        </Button>
        {initial.status === 'draft' && (
          <Button type="button" variant="secondary" disabled={busy} onClick={() => save('draft')}>
            Зберегти як чернетку
          </Button>
        )}
        <Button type="button" variant="ghost" disabled={busy} onClick={() => router.back()}>
          Скасувати
        </Button>
        <span className="ml-auto text-xs text-ink-soft">
          Питань: {filled.length} з {MAX_QUESTIONS}
        </span>
      </div>
    </div>
  );
}
