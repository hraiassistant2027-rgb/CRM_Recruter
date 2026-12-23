'use client';
import Link from '@/components/link';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { addFromBank, bankFileText, searchResumeBank, type BankResult } from '@/app/(app)/resume-bank/actions';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { highlightParts, highlightRegex, type BankFilters } from '@/lib/bank-search';

const EMPTY: BankFilters = { text: '', position: '', city: '', skills: '', name: '', type: '', since: '', until: '' };

const TYPE_LABEL = (m: string) =>
  m === 'application/pdf' ? 'PDF' : m.includes('word') || m.includes('google-apps.document') ? 'Word' : m.startsWith('image/') ? 'Скан' : m.includes('rtf') ? 'RTF' : 'Файл';

export function ResumeBank({ vacancies, canAdd }: { vacancies: { id: string; title: string }[]; canAdd: boolean }) {
  const [filters, setFilters] = useState<BankFilters>(EMPTY);
  const [results, setResults] = useState<BankResult[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<BankResult | null>(null);
  const [vacancyId, setVacancyId] = useState('');
  const [added, setAdded] = useState<Record<string, { ok: boolean; text: string; candidateId?: string }>>({});
  const [searched, setSearched] = useState<BankFilters>(EMPTY);
  const [busy, start] = useTransition();
  const [adding, startAdd] = useTransition();
  const set = (k: keyof BankFilters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setFilters({ ...filters, [k]: e.target.value });

  function run(more = false) {
    setError(null);
    start(async () => {
      const r = await searchResumeBank(filters, more ? next : null);
      if (r.error) {
        setError(r.error);
        return;
      }
      setResults(more ? [...(results ?? []), ...(r.files ?? [])] : r.files ?? []);
      if (!more) setSearched(filters);
      setNext(r.next ?? null);
      if (!more) setPreview(null);
    });
  }

  return (
    <div className="space-y-4">
      <form
        className="grid gap-3 rounded-3xl bg-white shadow-card p-4 md:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(false);
        }}
      >
        <div className="md:col-span-2">
          <Field label="Будь-які слова з резюме" htmlFor="b-text">
            <Input id="b-text" value={filters.text} onChange={set('text')} placeholder="Бойко Вячеслав, монолітні роботи…" />
          </Field>
        </div>
        <Field label="Посада" htmlFor="b-pos">
          <Input id="b-pos" value={filters.position} onChange={set('position')} placeholder="прораб" />
        </Field>
        <Field label="Місто" htmlFor="b-city">
          <Input id="b-city" value={filters.city} onChange={set('city')} placeholder="Київ" />
        </Field>
        <div className="md:col-span-2">
          <Field label="Навички (через кому)" htmlFor="b-skills">
            <Input id="b-skills" value={filters.skills} onChange={set('skills')} placeholder="AutoCAD, кошторис" />
          </Field>
        </div>
        <Field label="Назва файлу містить" htmlFor="b-name">
          <Input id="b-name" value={filters.name} onChange={set('name')} placeholder="Іваненко" />
        </Field>
        <Field label="Тип файлу" htmlFor="b-type">
          <Select id="b-type" value={filters.type} onChange={set('type')}>
            <option value="">Усі</option>
            <option value="pdf">PDF</option>
            <option value="word">Word / Google Документ</option>
            <option value="image">Скан / фото</option>
          </Select>
        </Field>
        <Field label="Змінено з" htmlFor="b-since">
          <Input id="b-since" type="date" value={filters.since} onChange={set('since')} />
        </Field>
        <Field label="по" htmlFor="b-until">
          <Input id="b-until" type="date" value={filters.until} onChange={set('until')} />
        </Field>
        <div className="flex items-end gap-2 md:col-span-2">
          <Button type="submit" disabled={busy}>
            {busy && !results ? 'Шукаємо…' : 'Знайти'}
          </Button>
          <Button type="button" variant="ghost" onClick={() => { setFilters(EMPTY); setResults(null); setNext(null); setPreview(null); }}>
            Очистити
          </Button>
        </div>
      </form>

      {error && <Alert>{error}</Alert>}

      {results && (
        <div className={preview ? 'grid gap-4 xl:grid-cols-2' : ''}>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-ink-soft">
                {results.length === 0 ? 'Нічого не знайдено. Спробуйте менше слів: шукаються резюме, де є всі введені слова.' : `Знайдено: ${results.length}${next ? '+' : ''}`}
              </span>
              {canAdd && results.length > 0 && (
                <label className="flex items-center gap-2 text-xs">
                  <span className="text-ink-soft">Додавати одразу у вакансію:</span>
                  <Select value={vacancyId} onChange={(e) => setVacancyId(e.target.value)} className="max-w-64 text-xs">
                    <option value="">— лише в базу —</option>
                    {vacancies.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.title}
                      </option>
                    ))}
                  </Select>
                </label>
              )}
            </div>
            <ul className="divide-y divide-line overflow-hidden rounded-3xl bg-white shadow-card">
              {results.map((f) => {
                const state = added[f.id];
                const candidateId = state?.candidateId ?? f.candidateId;
                return (
                  <li key={f.id} className={`flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm ${preview?.id === f.id ? 'bg-accent-soft/40' : ''}`}>
                    <span className="w-12 shrink-0 rounded bg-surface px-1.5 py-0.5 text-center text-[11px] text-ink-soft">{TYPE_LABEL(f.mimeType)}</span>
                    <button type="button" onClick={() => setPreview(f)} className="min-w-0 flex-1 truncate text-left font-medium hover:underline" title={f.name}>
                      {f.name}
                    </button>
                    {f.nameTotal > 0 && (
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] ${f.nameHits === f.nameTotal ? 'bg-ok-soft text-ok' : 'bg-surface text-ink-soft'}`}
                        title={f.nameHits === f.nameTotal ? 'Усі слова запиту є в назві файлу' : 'Слова запиту знайдено в тексті резюме, у назві файлу — не всі'}
                      >
                        {f.nameHits === f.nameTotal ? 'збіг у назві' : f.nameHits > 0 ? 'частково в назві' : 'лише в тексті'}
                      </span>
                    )}
                    <span className="text-xs text-ink-soft">{f.modifiedTime ? new Date(f.modifiedTime).toLocaleDateString('uk-UA') : ''}</span>
                    {candidateId ? (
                      <Link href={`/candidates/${candidateId}`} className="text-xs text-ok underline">
                        у базі → картка
                      </Link>
                    ) : canAdd ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={adding}
                        onClick={() =>
                          startAdd(async () => {
                            const r = await addFromBank(f.id, vacancyId || null);
                            setAdded((a) => ({ ...a, [f.id]: { ok: r.status !== 'error', text: r.message, candidateId: r.candidateId } }));
                          })
                        }
                      >
                        Додати в базу
                      </Button>
                    ) : null}
                    {state && !state.ok && <span className="w-full text-xs text-danger">{state.text}</span>}
                    {state?.ok && <span className="w-full text-xs text-ink-soft">{state.text}</span>}
                  </li>
                );
              })}
            </ul>
            {next && (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => run(true)}>
                {busy ? 'Завантажуємо…' : 'Показати ще'}
              </Button>
            )}
          </div>

          {preview && <Preview file={preview} filters={searched} onClose={() => setPreview(null)} />}
        </div>
      )}
    </div>
  );
}

// Перегляд резюме: текст із підсвіченими жовтим словами й номерами з пошуку або оригінал з Диска
function Preview({ file, filters, onClose }: { file: BankResult; filters: BankFilters; onClose: () => void }) {
  const [mode, setMode] = useState<'text' | 'original'>('text');
  const [state, setState] = useState<{ id: string; text?: string; error?: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const re = useMemo(() => highlightRegex(filters), [filters]);

  useEffect(() => {
    let alive = true;
    setState(null);
    bankFileText(file.id).then((r) => alive && setState({ id: file.id, ...r }));
    return () => {
      alive = false;
    };
  }, [file.id]);

  const parts = useMemo(() => (state?.text ? highlightParts(state.text, re) : []), [state, re]);
  const hits = parts.filter((p) => p.hit).length;

  // Прокрутка до першого збігу
  useEffect(() => {
    if (mode === 'text' && hits) box.current?.querySelector('mark')?.scrollIntoView({ block: 'center' });
  }, [mode, hits, parts]);

  return (
    <aside className="xl:sticky xl:top-4 xl:self-start">
      <div className="overflow-hidden rounded-3xl bg-white shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2 text-sm">
          <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
          <span className="flex shrink-0 items-center gap-3">
            <span className="flex overflow-hidden rounded-full border border-line text-xs">
              <button type="button" onClick={() => setMode('text')} className={`px-2.5 py-1 ${mode === 'text' ? 'bg-accent-soft font-medium' : ''}`}>
                Текст зі збігами{state?.text && re ? ` (${hits})` : ''}
              </button>
              <button type="button" onClick={() => setMode('original')} className={`px-2.5 py-1 ${mode === 'original' ? 'bg-accent-soft font-medium' : ''}`}>
                Оригінал
              </button>
            </span>
            {file.webViewLink && (
              <a href={file.webViewLink} target="_blank" rel="noopener noreferrer" className="underline">
                Відкрити в Диску
              </a>
            )}
            <button type="button" onClick={onClose} className="underline">
              Закрити
            </button>
          </span>
        </div>
        {mode === 'original' ? (
          <iframe src={`https://drive.google.com/file/d/${file.id}/preview`} title={file.name} className="h-[80vh] w-full" allow="autoplay" />
        ) : !state || state.id !== file.id ? (
          <p className="p-4 text-sm text-ink-soft">Читаємо текст резюме…</p>
        ) : state.error ? (
          <p className="p-4 text-sm text-ink-soft">{state.error}</p>
        ) : (
          <div ref={box} className="h-[80vh] overflow-auto whitespace-pre-wrap break-words p-4 text-sm leading-relaxed">
            {parts.map((p, i) =>
              p.hit ? (
                <mark key={i} className="rounded-sm bg-yellow-300 px-0.5 text-neutral-900">
                  {p.text}
                </mark>
              ) : (
                <span key={i}>{p.text}</span>
              ),
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
