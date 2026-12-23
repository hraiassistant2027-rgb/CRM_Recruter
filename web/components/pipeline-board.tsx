'use client';
import { CANDIDATE_MAIL_BLOCKED, CANDIDATE_MAIL_BLOCKED_MSG } from '@/lib/candidate-mail';
import Link from '@/components/link';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { FileText } from 'lucide-react';
import { CandidateQuickView } from '@/components/candidate-quick-view';
import { Avatar } from '@/components/avatar';
import { moveApplication, type ContactInput } from '@/app/(app)/vacancies/actions';
import { INVITE_BY_DEFAULT, KIND_LABELS } from '@/lib/interviews';
import { LocationPicker, type LocationValue, type Site } from '@/components/location-picker';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { daysOnStage, type BoardCard, type Stage } from '@/lib/vacancies';

export type Reason = { id: string; name: string; side: 'company' | 'candidate' };
type Pending = { card: BoardCard; stage: Stage; mode: 'reject' | 'contact' } | null;

const CLOSED = ['rejected', 'withdrawn'];

// Міні-прогрес у шапці колонки: скільки днів у середньому кандидати на етапі (відносно норми)
function StageProgress({ stage, days, closed }: { stage: Stage; days: number[]; closed: boolean }) {
  if (closed || days.length === 0) return <div className="mt-1.5 h-[22px] text-[10px] text-ink-soft">{days.length ? '' : 'порожньо'}</div>;
  const avg = days.reduce((a, b) => a + b, 0) / days.length;
  const max = Math.max(...days);
  const over = stage.sla_days != null ? days.filter((d) => d > stage.sla_days!).length : 0;
  const scale = stage.sla_days ?? Math.max(7, max);
  const ratio = Math.min(1, avg / scale);
  const tone = stage.sla_days == null ? 'var(--chart-1)' : avg > stage.sla_days ? 'var(--color-danger)' : avg > stage.sla_days * 0.7 ? '#f0b443' : 'var(--chart-pass)';
  return (
    <div
      className="mt-1.5 h-[22px]"
      title={`У середньому ${avg.toFixed(1)} дн. на етапі, найдовше — ${max} дн.${stage.sla_days != null ? ` · норма ${stage.sla_days} дн.${over ? ` · понад норму: ${over}` : ''}` : ' · норму не задано'}`}
    >
      <div className="h-1.5 overflow-hidden rounded-full bg-white">
        <div className="h-full rounded-full transition-[width]" style={{ width: `${Math.max(4, ratio * 100)}%`, background: tone }} />
      </div>
      <div className="mt-0.5 flex justify-between text-[10px] text-ink-soft">
        <span>сер. {avg < 1 ? '<1' : Math.round(avg)} дн.{stage.sla_days != null ? ` з ${stage.sla_days}` : ''}</span>
        {over > 0 && <span className="font-semibold text-danger">понад норму: {over}</span>}
      </div>
    </div>
  );
}
const NOTE_WHEN = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' });

export function PipelineBoard({
  stages,
  cards: initialCards,
  reasons,
  canMove,
  googleReady = false,
  sites = [],
  defaultSiteId = null,
}: {
  stages: Stage[];
  cards: BoardCard[];
  reasons: Reason[];
  canMove: boolean;
  googleReady?: boolean;
  sites?: Site[];
  defaultSiteId?: string | null;
}) {
  const [cards, setCards] = useState(initialCards);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [, startTransition] = useTransition();
  const [moving, setMoving] = useState<Set<string>>(new Set());
  const [quick, setQuick] = useState<{ candidateId: string; applicationId: string } | null>(null);
  const closeQuick = useCallback(() => setQuick(null), []);
  const boardRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const [scrollWidth, setScrollWidth] = useState(0);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);

  useEffect(() => setCards(initialCards), [initialCards]);

  // Верхня смуга прокрутки синхронізована з дошкою
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const update = () => {
      setScrollWidth(board.scrollWidth);
      setAtStart(board.scrollLeft <= 2);
      setAtEnd(board.scrollLeft + board.clientWidth >= board.scrollWidth - 2);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(board);
    if (board.firstElementChild) ro.observe(board.firstElementChild);
    return () => ro.disconnect();
  });

  const syncFrom = (from: 'top' | 'board') => {
    const board = boardRef.current;
    const top = topRef.current;
    if (!board || !top) return;
    if (from === 'top' && Math.abs(board.scrollLeft - top.scrollLeft) > 1) board.scrollLeft = top.scrollLeft;
    if (from === 'board' && Math.abs(top.scrollLeft - board.scrollLeft) > 1) top.scrollLeft = board.scrollLeft;
    setAtStart(board.scrollLeft <= 2);
    setAtEnd(board.scrollLeft + board.clientWidth >= board.scrollWidth - 2);
  };
  const scrollBy = (dx: number) => boardRef.current?.scrollBy({ left: dx, behavior: 'smooth' });
  // Телефон: перехід до етапу по дотику на його назву в рядку етапів
  const scrollToStage = (id: string) => {
    const board = boardRef.current;
    const col = board?.querySelector<HTMLElement>(`[data-stage="${id}"]`);
    if (!board || !col) return;
    board.scrollTo({ left: col.getBoundingClientRect().left - board.getBoundingClientRect().left + board.scrollLeft, behavior: 'smooth' });
  };
  const scrollToEdge = (end: boolean) =>
    boardRef.current?.scrollTo({ left: end ? boardRef.current.scrollWidth : 0, behavior: 'smooth' });

  const visibleStages = stages.filter((s) => showClosed || !CLOSED.includes(s.kind));
  const closedCount = cards.filter((c) => CLOSED.includes(stages.find((s) => s.id === c.stage_id)?.kind ?? '')).length;

  function requestMove(card: BoardCard, stage: Stage) {
    if (card.stage_id === stage.id) return;
    if (CLOSED.includes(stage.kind)) {
      setPending({ card, stage, mode: 'reject' });
      return;
    }
    if (stage.contact_kind) {
      setPending({ card, stage, mode: 'contact' });
      return;
    }
    doMove(card, stage, null, null);
  }

  function doMove(card: BoardCard, stage: Stage, reasonId: string | null, comment: string | null, contact: ContactInput | null = null) {
    setError(null);
    const before = cards;
    setCards((list) =>
      list.map((c) => (c.id === card.id ? { ...c, stage_id: stage.id, stage_changed_at: new Date().toISOString() } : c)),
    );
    setMoving((p) => new Set(p).add(card.id));
    startTransition(async () => {
      const result = await moveApplication({ applicationId: card.id, stageId: stage.id, reasonId, comment, contact });
      setMoving((p) => {
        const n = new Set(p);
        n.delete(card.id);
        return n;
      });
      if (result.error) {
        setCards(before);
        setError(`${card.full_name}: ${result.error}`);
      } else {
        if (result.ok && result.ok !== 'Етап змінено.') setError(null);
        // Свіжі дані сторінки сервер повертає разом із відповіддю дії (revalidatePath) — окреме оновлення не потрібне
        setNotice(result.ok && result.ok !== 'Етап змінено.' ? `${card.full_name}: ${result.ok}` : null);
      }
    });
  }

  return (
    <div className="space-y-3">
      {quick && (
        <CandidateQuickView
          candidateId={quick.candidateId}
          applicationId={quick.applicationId}
          onClose={closeQuick}
          onNote={(n) =>
            setCards((list) =>
              list.map((c) =>
                c.candidate_id === quick.candidateId ? { ...c, last_note: n.body, last_note_at: n.created_at, notes_count: c.notes_count + 1 } : c,
              ),
            )
          }
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="text-ink-soft">
          {canMove ? (
            <>
              <span className="max-md:hidden">Перетягніть картку на інший етап або скористайтеся списком «Етап» на картці.</span>
              <span className="md:hidden">Гортайте етапи вбік. Етап кандидата змінюється списком «Етап» на картці.</span>
            </>
          ) : (
            'Перегляд воронки (без права змінювати етапи).'
          )}
        </p>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} className="accent-[var(--color-accent-strong)]" />
          Показати відмови ({closedCount})
        </label>
      </div>
      {error && <Alert>{error}</Alert>}
      {notice && <Alert kind="info">{notice}</Alert>}

      {/* Телефон: усі етапи з кількістю кандидатів; дотик — перехід до етапу */}
      <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 md:hidden">
        {visibleStages.map((stage) => {
          const n = cards.filter((c) => c.stage_id === stage.id).length;
          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => scrollToStage(stage.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-medium ${n ? 'text-ink' : 'text-ink-soft'}`}
            >
              <span className="h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: stage.color }} aria-hidden />
              {stage.name}
              <span className={`rounded-full px-1.5 tabular-nums ${n ? 'bg-accent-soft font-bold text-accent-strong' : ''}`}>{n}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2 max-md:hidden">
        <button type="button" onClick={() => scrollToEdge(false)} disabled={atStart} className="rounded-lg border border-line bg-white px-2 py-1 text-sm hover:bg-surface disabled:opacity-30" aria-label="На початок воронки" title="На початок">
          ⇤
        </button>
        <button type="button" onClick={() => scrollBy(-500)} disabled={atStart} className="rounded-lg border border-line bg-white px-3 py-1 text-sm hover:bg-surface disabled:opacity-30" aria-label="Прокрутити ліворуч" title="Ліворуч">
          ←
        </button>
        <div ref={topRef} onScroll={() => syncFrom('top')} className="h-4 flex-1 overflow-x-auto overflow-y-hidden" aria-hidden="true">
          <div style={{ width: scrollWidth, height: 1 }} />
        </div>
        <button type="button" onClick={() => scrollBy(500)} disabled={atEnd} className="rounded-lg border border-line bg-white px-3 py-1 text-sm hover:bg-surface disabled:opacity-30" aria-label="Прокрутити праворуч" title="Праворуч">
          →
        </button>
        <button type="button" onClick={() => scrollToEdge(true)} disabled={atEnd} className="rounded-lg border border-line bg-white px-2 py-1 text-sm hover:bg-surface disabled:opacity-30" aria-label="До останнього етапу" title="До останнього етапу">
          ⇥
        </button>
      </div>

      <div ref={boardRef} onScroll={() => syncFrom('board')} className="relative overflow-x-auto pb-3 max-md:snap-x max-md:snap-mandatory">
        <div className="flex min-w-max gap-3">
          {visibleStages.map((stage) => {
            const list = cards.filter((c) => c.stage_id === stage.id);
            return (
              <section
                key={stage.id}
                data-stage={stage.id}
                aria-label={stage.name}
                onDragOver={(e) => {
                  if (!canMove || !dragId) return;
                  e.preventDefault();
                  setOverStage(stage.id);
                }}
                onDragLeave={() => setOverStage((s) => (s === stage.id ? null : s))}
                onDrop={(e) => {
                  e.preventDefault();
                  setOverStage(null);
                  const card = cards.find((c) => c.id === dragId);
                  setDragId(null);
                  if (card) requestMove(card, stage);
                }}
                className={`flex w-60 shrink-0 flex-col rounded-xl border max-md:w-[82vw] max-md:snap-start bg-surface/60 ${overStage === stage.id ? 'border-accent-strong ring-2 ring-accent/40' : 'border-line'}`}
              >
                <header className="border-b border-line px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 shrink-0 rounded-full border-2 bg-transparent" style={{ borderColor: stage.color }} aria-hidden />
                    <h3 className="truncate text-sm font-medium" title={stage.name}>
                      {stage.name}
                    </h3>
                    <span className="ml-auto rounded-full bg-white px-2 text-xs font-semibold text-ink" title="Кандидатів на етапі">
                      {list.length}
                    </span>
                  </div>
                  <StageProgress stage={stage} days={list.map((c) => daysOnStage(c.stage_changed_at))} closed={CLOSED.includes(stage.kind) || stage.kind === 'hired'} />
                </header>
                <ul className="flex min-h-24 flex-col gap-2 p-2">
                  {list.map((card) => {
                    const days = daysOnStage(card.stage_changed_at);
                    const overdue = stage.sla_days != null && days > stage.sla_days && !CLOSED.includes(stage.kind) && stage.kind !== 'hired';
                    return (
                      <li
                        key={card.id}
                        draggable={canMove && !moving.has(card.id)}
                        onDragStart={(e) => {
                          setDragId(card.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragEnd={() => setDragId(null)}
                        className={`rounded-lg border bg-white p-3 text-sm shadow-sm ${canMove ? 'cursor-grab active:cursor-grabbing' : ''} ${dragId === card.id ? 'opacity-50' : ''} ${overdue ? 'border-danger/40' : 'border-line'}`}
                      >
                        <div className="flex items-start gap-2">
                          <Avatar id={card.candidate_id} name={card.full_name} version={card.photo_version} size={34} kind="candidate" />
                          <div className="min-w-0">
                            <Link href={`/candidates/${card.candidate_id}`} className="font-medium hover:underline">
                              {card.full_name}
                            </Link>
                            {card.category === 'worker' && card.phone && <div className="text-xs font-medium text-ink-soft">{card.phone}</div>}
                            {(card.current_position || card.city) && (
                              <div className="mt-0.5 truncate text-xs text-ink-soft">{[card.current_position, card.city].filter(Boolean).join(' · ')}</div>
                            )}
                          </div>
                        </div>
                        {card.rejection_reason && <div className="mt-1 text-xs text-danger">{card.rejection_reason}</div>}
                        {card.referred_by_name && (
                          <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-strong" title="Кандидата передав колега-рекрутер">
                            ↪ від колеги: {card.referred_by_name}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setQuick({ candidateId: card.candidate_id, applicationId: card.id })}
                          className="mt-2 flex w-full items-center gap-1.5 rounded-md bg-accent-soft px-2 py-1 text-left text-xs font-medium text-accent-strong hover:bg-accent hover:text-on-accent"
                        >
                          <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden />
                          Резюме і нотатки{card.notes_count ? ` (${card.notes_count})` : ''}
                        </button>
                        {card.last_note && (
                          <div className="mt-1 rounded-md bg-panel px-2 py-1 text-xs" title={card.last_note}>
                            <span className="line-clamp-2 break-words">{card.last_note}</span>
                            <span className="text-[10px] text-ink-soft">{NOTE_WHEN.format(new Date(card.last_note_at!))}</span>
                          </div>
                        )}
                        <div className={`mt-2 text-xs ${overdue ? 'font-medium text-danger' : 'text-ink-soft'}`}>
                          {days === 0 ? 'сьогодні' : `${days} дн. на етапі`}
                          {overdue ? ` (норма ${stage.sla_days})` : ''}
                        </div>
                        {canMove && (
                          <label className="mt-2 block">
                            <span className="sr-only">Етап</span>
                            <select
                              value={card.stage_id}
                              disabled={moving.has(card.id)}
                              onChange={(e) => {
                                const target = stages.find((s) => s.id === e.target.value);
                                if (target) requestMove(card, target);
                              }}
                              className="w-full rounded-md border border-field-line bg-field px-2 py-1 text-xs focus:bg-white"
                            >
                              {stages.map((s) => (
                                <option key={s.id} value={s.id}>
                                  Етап: {s.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </div>

      {pending?.mode === 'contact' && (
        <ContactDialog
          pending={pending}
          googleReady={googleReady}
          sites={sites}
          defaultSiteId={defaultSiteId}
          onCancel={() => setPending(null)}
          onConfirm={(contact, comment) => {
            const p = pending;
            setPending(null);
            doMove(p.card, p.stage, null, comment, contact);
          }}
        />
      )}

      {pending?.mode === 'reject' && (
        <RejectDialog
          pending={pending}
          reasons={reasons.filter((r) => r.side === (pending.stage.kind === 'withdrawn' ? 'candidate' : 'company'))}
          onCancel={() => setPending(null)}
          onConfirm={(reasonId, comment) => {
            const p = pending;
            setPending(null);
            doMove(p.card, p.stage, reasonId, comment);
          }}
        />
      )}
    </div>
  );
}

export function RejectDialog({
  pending,
  reasons,
  onCancel,
  onConfirm,
}: {
  pending: { card: { full_name: string }; stage: Stage };
  reasons: Reason[];
  onCancel: () => void;
  onConfirm: (reasonId: string, comment: string) => void;
}) {
  const [reasonId, setReasonId] = useState(reasons[0]?.id ?? '');
  const [comment, setComment] = useState('');
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-labelledby="reject-title">
      <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
        <h2 id="reject-title" className="mb-1 text-lg font-semibold">
          {pending.stage.name}
        </h2>
        <p className="mb-4 text-sm text-ink-soft">{pending.card.full_name}</p>
        <div className="space-y-4">
          <Field label="Причина *" htmlFor="reason">
            <Select id="reason" value={reasonId} onChange={(e) => setReasonId(e.target.value)}>
              {reasons.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Коментар" htmlFor="reject-comment">
            <textarea
              id="reject-comment"
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              className="block w-full rounded-lg border border-line px-3 py-2 text-sm focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-accent/30"
            />
          </Field>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onCancel}>
            Скасувати
          </Button>
          <Button type="button" disabled={!reasonId} onClick={() => onConfirm(reasonId, comment)}>
            Підтвердити
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ContactDialog({
  pending,
  googleReady,
  sites,
  defaultSiteId,
  onCancel,
  onConfirm,
}: {
  pending: { card: { full_name: string }; stage: Stage };
  googleReady: boolean;
  sites: Site[];
  defaultSiteId?: string | null;
  onCancel: () => void;
  onConfirm: (contact: ContactInput, comment: string) => void;
}) {
  const kind = pending.stage.contact_kind ?? 'other';
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const [date, setDate] = useState(tomorrow);
  const [time, setTime] = useState('10:00');
  const [duration, setDuration] = useState(kind === 'call' ? 15 : kind === 'phone' ? 30 : 60);
  const defaultPlace = kind === 'call' || kind === 'phone' ? 'phone' : kind === 'start' && defaultSiteId ? 'site' : 'office';
  const [place, setPlace] = useState<LocationValue>({ mode: 'phone', location: 'Телефоном', meet: false });
  const [google, setGoogle] = useState(googleReady);
  const dateLabel = kind === 'offer' ? 'Дата запрошення на оформлення *' : kind === 'start' ? 'Дата виходу на роботу *' : 'Дата *';
  const [invite, setInvite] = useState(INVITE_BY_DEFAULT.includes(kind));
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  // Етап, на якому кандидату йде лист: перед збереженням — окреме «Підтвердити»
  const [confirming, setConfirming] = useState<ContactInput | null>(null);
  const online = place.mode === 'online';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-labelledby="contact-title">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
        <h2 id="contact-title" className="mb-1 text-lg font-semibold">
          {pending.stage.name}
        </h2>
        <p className="mb-4 text-sm text-ink-soft">
          {pending.card.full_name} · {KIND_LABELS[kind]}. Дата і час обов’язкові — подія з’явиться в календарі.
        </p>
        <div className="space-y-4">
          <div className="grid grid-cols-[1fr_100px_100px] gap-2">
            <Field label={dateLabel} htmlFor="c-date">
              <Input id="c-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Час *" htmlFor="c-time">
              <Input id="c-time" type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
            <Field label="Хвилин" htmlFor="c-dur">
              <Select id="c-dur" value={String(duration)} onChange={(e) => setDuration(Number(e.target.value))}>
                {[10, 15, 30, 45, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <LocationPicker
            sites={sites}
            defaultMode={defaultPlace}
            defaultSiteId={defaultSiteId}
            googleReady={googleReady}
            idPrefix="c-loc"
            onChange={(v) => {
              setPlace(v);
              if (v.mode === 'online') {
                setGoogle(true);
                setInvite(true);
              }
            }}
          />
          <Field label="Коментар" htmlFor="c-comment">
            <Input id="c-comment" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Про що домовились" />
          </Field>
          {googleReady ? (
            <div className="space-y-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={google || online} disabled={online} onChange={(e) => setGoogle(e.target.checked)} className="accent-[var(--color-accent-strong)]" />
                Додати в мій Google Календар
              </label>
              {(google || online) && (
                CANDIDATE_MAIL_BLOCKED ? (
                  <p className="text-xs text-warn">{CANDIDATE_MAIL_BLOCKED_MSG} — подія буде лише у вашому календарі.</p>
                ) : (
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={invite} onChange={(e) => setInvite(e.target.checked)} className="accent-[var(--color-accent-strong)]" />
                    Надіслати кандидату запрошення з календаря{online ? ' (з посиланням Google Meet)' : ''}
                  </label>
                )
              )}
            </div>
          ) : (
            <p className="text-xs text-ink-soft">Подія буде в календарі CRM. Щоб додавати її і в Google Календар, підключіть Google у профілі.</p>
          )}
          {problem && <Alert>{problem}</Alert>}
        </div>
        {confirming ? (
          <div className="mt-6 space-y-3 rounded-lg border border-line bg-panel p-3" role="alertdialog" aria-labelledby="contact-confirm">
            <p id="contact-confirm" className="text-sm">
              Дійсно перенести <b>{pending.card.full_name}</b> на етап «{pending.stage.name}» ({confirming.date.split('-').reverse().join('.')} о {confirming.time})?{' '}
              {confirming.inviteCandidate
                ? CANDIDATE_MAIL_BLOCKED
                  ? 'На цьому етапі кандидату надсилається лист, але зараз листи кандидатам вимкнено.'
                  : 'Кандидату буде надіслано лист-запрошення на email.'
                : 'На цьому етапі кандидату зазвичай надсилається лист; цього разу лист не піде.'}
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setConfirming(null)}>
                Назад
              </Button>
              <Button type="button" autoFocus onClick={() => onConfirm(confirming, comment)}>
                Підтвердити
              </Button>
            </div>
          </div>
        ) : (
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onCancel}>
            Скасувати
          </Button>
          <Button
            type="button"
            onClick={() => {
              if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,2}:\d{2}$/.test(time)) {
                setProblem('Вкажіть дату і час');
                return;
              }
              if (online && !googleReady) {
                setProblem('Для онлайн-зустрічі спершу підключіть Google у профілі');
                return;
              }
              const useGoogle = googleReady && (google || online);
              const contact = { date, time, duration, location: place.location, meet: online, google: useGoogle, inviteCandidate: useGoogle && invite };
              // Лист кандидату передбачений етапом або буде надісланий — спершу підтвердження
              if (INVITE_BY_DEFAULT.includes(kind) || contact.inviteCandidate) {
                setProblem(null);
                setConfirming(contact);
                return;
              }
              onConfirm(contact, comment);
            }}
          >
            Зберегти
          </Button>
        </div>
        )}
      </div>
    </div>
  );
}
