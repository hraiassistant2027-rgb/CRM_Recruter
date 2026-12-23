'use client';
import Link from '@/components/link';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Bug, CheckCircle2, ExternalLink, Flame, Lightbulb, RotateCcw, Trash2, X, Clock3 } from 'lucide-react';
import { Badge } from '@/components/ui';
import { FEEDBACK_KINDS, FEEDBACK_STATUSES, type FeedbackKind, type FeedbackStatus } from '@/lib/feedback';
import { deleteFeedback, updateFeedback } from './actions';

export type FeedbackRow = {
  id: string;
  kind: FeedbackKind;
  status: FeedbackStatus;
  comment: string;
  page_path: string | null;
  page_title: string | null;
  admin_note: string | null;
  created_by: string | null;
  created_at: string;
  done_at: string | null;
  author: string;
  has_shot: boolean;
};

type Filter = FeedbackStatus | 'all' | 'open';
const TABS: { key: Filter; label: string }[] = [
  { key: 'open', label: 'В роботі' },
  { key: 'new', label: 'Нові' },
  { key: 'urgent', label: 'Термінові' },
  { key: 'normal', label: 'Не термінові' },
  { key: 'done', label: 'Виконані' },
  { key: 'all', label: 'Усі' },
];
const RANK: Record<FeedbackStatus, number> = { urgent: 0, new: 1, normal: 2, done: 3 };
const WHEN = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' });
const TONE: Record<FeedbackStatus, 'neutral' | 'ok' | 'warn' | 'danger'> = { new: 'warn', urgent: 'danger', normal: 'neutral', done: 'ok' };

const matches = (r: FeedbackRow, f: Filter) => (f === 'all' ? true : f === 'open' ? r.status !== 'done' : r.status === f);

export function FeedbackList({ rows, filter, openId }: { rows: FeedbackRow[]; filter: Filter; openId: string | null }) {
  const [zoom, setZoom] = useState<string | null>(null);
  const list = rows.filter((r) => matches(r, filter)).sort((a, b) => RANK[a.status] - RANK[b.status] || b.created_at.localeCompare(a.created_at));

  useEffect(() => {
    if (openId) document.getElementById(`fb-${openId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [openId]);

  useEffect(() => {
    if (!zoom) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setZoom(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [zoom]);

  return (
    <>
      <nav className="flex flex-wrap gap-2" aria-label="Фільтр за статусом">
        {TABS.map((t) => {
          const n = rows.filter((r) => matches(r, t.key)).length;
          const active = t.key === filter;
          return (
            <Link
              key={t.key}
              href={t.key === 'open' ? '/feedback' : `/feedback?status=${t.key}`}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium shadow-card ${active ? 'bg-accent text-on-accent' : 'bg-white text-ink hover:bg-panel'}`}
            >
              {t.label} <span className={active ? 'opacity-80' : 'text-ink-soft'}>{n}</span>
            </Link>
          );
        })}
      </nav>

      {list.length === 0 ? (
        <div className="rounded-3xl bg-white p-8 text-center text-sm text-ink-soft shadow-card">
          {rows.length === 0
            ? 'Доробок ще немає. Щойно хтось із команди натисне кнопку в шапці і надішле помилку чи пропозицію, вона з’явиться тут, а вам прийде сповіщення в дзвіночок.'
            : 'У цьому списку порожньо.'}
        </div>
      ) : (
        <ul className="space-y-3">
          {list.map((r) => (
            <FeedbackCard key={r.id} row={r} highlight={r.id === openId} onZoom={() => setZoom(r.id)} />
          ))}
        </ul>
      )}

      {zoom && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-[rgba(10,15,40,0.8)] p-4" onClick={() => setZoom(null)}>
          <button type="button" className="absolute right-4 top-4 rounded-full bg-white p-2 text-ink" aria-label="Закрити">
            <X className="h-5 w-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/feedback-shot/${zoom}`} alt="Скрін доробки" className="max-h-full max-w-full rounded-xl bg-white shadow-2xl" />
        </div>
      )}
    </>
  );
}

function FeedbackCard({ row, highlight, onZoom }: { row: FeedbackRow; highlight: boolean; onZoom: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState(row.admin_note ?? '');
  const [confirmDel, setConfirmDel] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = (fn: () => Promise<{ error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r.error) setError(r.error);
      else router.refresh();
    });
  const setStatus = (status: FeedbackStatus) => run(() => updateFeedback({ id: row.id, status }));
  const KindIcon = row.kind === 'idea' ? Lightbulb : Bug;
  const btn = 'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-medium disabled:opacity-50';

  return (
    <li
      id={`fb-${row.id}`}
      className={`flex flex-col gap-4 rounded-3xl bg-white p-4 shadow-card md:flex-row md:p-5 ${highlight ? 'ring-2 ring-accent' : ''} ${row.status === 'done' ? 'opacity-75' : ''}`}
    >
      {row.has_shot && (
        <button type="button" onClick={onZoom} className="shrink-0 self-start overflow-hidden rounded-2xl border border-line bg-panel md:w-64" title="Відкрити скрін">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/feedback-shot/${row.id}`} alt="Скрін доробки" loading="lazy" className="max-h-48 w-full object-contain" />
        </button>
      )}
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1 text-sm font-semibold ${row.kind === 'idea' ? 'text-accent-strong' : 'text-danger'}`}>
            <KindIcon className="h-4 w-4" aria-hidden />
            {FEEDBACK_KINDS[row.kind]}
          </span>
          <Badge tone={TONE[row.status]}>{FEEDBACK_STATUSES[row.status]}</Badge>
        </div>
        <p className="whitespace-pre-wrap text-[15px] text-ink">{row.comment}</p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
          <span className="font-medium text-ink">{row.author}</span>
          <span>{WHEN.format(new Date(row.created_at))}</span>
          {row.page_path && (
            <Link href={row.page_path} className="inline-flex items-center gap-1 text-accent-strong underline">
              {row.page_title?.replace(/\s*[|·—-]\s*KAN.*$/i, '') || row.page_path}
              <ExternalLink className="h-3 w-3" aria-hidden />
            </Link>
          )}
          {row.done_at && <span className="text-ok">виконано {WHEN.format(new Date(row.done_at))}</span>}
        </p>

        <div className="flex flex-wrap gap-2 pt-1">
          {row.status !== 'done' ? (
            <>
              <button type="button" disabled={pending} onClick={() => setStatus('done')} className={`${btn} border-ok bg-ok-soft text-ok`}>
                <CheckCircle2 className="h-4 w-4" /> Виконано
              </button>
              {row.status !== 'urgent' && (
                <button type="button" disabled={pending} onClick={() => setStatus('urgent')} className={`${btn} border-danger/40 text-danger hover:bg-danger-soft`}>
                  <Flame className="h-4 w-4" /> Термінова
                </button>
              )}
              {row.status !== 'normal' && (
                <button type="button" disabled={pending} onClick={() => setStatus('normal')} className={`${btn} border-line text-ink hover:bg-panel`}>
                  <Clock3 className="h-4 w-4" /> Не термінова
                </button>
              )}
            </>
          ) : (
            <button type="button" disabled={pending} onClick={() => setStatus('normal')} className={`${btn} border-line text-ink hover:bg-panel`}>
              <RotateCcw className="h-4 w-4" /> Повернути в роботу
            </button>
          )}
          {confirmDel ? (
            <span className="inline-flex items-center gap-2 text-sm">
              Видалити назавжди?
              <button type="button" disabled={pending} onClick={() => run(() => deleteFeedback(row.id))} className={`${btn} border-danger bg-danger text-[#fff]`}>
                Так
              </button>
              <button type="button" onClick={() => setConfirmDel(false)} className={`${btn} border-line`}>
                Ні
              </button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirmDel(true)} className={`${btn} ml-auto border-transparent text-ink-soft hover:bg-panel`} aria-label="Видалити">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>

        <label className="block pt-1">
          <span className="sr-only">Нотатка</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => note !== (row.admin_note ?? '') && run(() => updateFeedback({ id: row.id, admin_note: note }))}
            rows={1}
            maxLength={4000}
            placeholder="Ваша нотатка (наприклад, що домовились зробити)"
            className="w-full resize-y rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-accent-strong"
          />
        </label>
        {error && <p className="text-sm text-danger">{error}</p>}
      </div>
    </li>
  );
}
