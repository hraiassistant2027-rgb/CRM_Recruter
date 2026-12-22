'use client';
// Точкові правки бюджету: обкладинка івенту, погодження й «Факт» у кошторисі, транші, документи заходу
import { Fragment, useActionState, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import {
  DOC_TYPE_LABELS,
  DOC_TYPES,
  fileExt,
  fileSize,
  parseAmount,
  shortDate,
  uah,
  type Approval,
  type BudgetDocument,
  type FundingRow,
  type ItemApproval,
} from '@/lib/budget';
import type { FormState } from '@/lib/form-state';
import { deleteDocument, removeCover, saveDocument, setItemApproval, setItemFact, uploadCover, type FactExpense, type FactResult } from './actions';
import { btn, Dlg, Modal, Msg, OpenExpense, Submit, useCloseOnOk, useHub } from './kf';

type Opt = { id: string; name: string };

// ---------------------------------------------------------------------
// №01 Обкладинка: іконка камери в шапці картки → Завантажити / Замінити / Видалити
// ---------------------------------------------------------------------
const COVER_ACCEPT = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp';

export function CoverControl({ id, has }: { id: string; has: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('click', off);
    return () => document.removeEventListener('click', off);
  }, [open]);
  const stop = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };
  const pick = () => {
    setOpen(false);
    file.current?.click();
  };
  return (
    <div ref={box} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="cover-btn"
        title="Змінити обкладинку"
        aria-label="Змінити обкладинку"
        disabled={busy}
        onClick={(e) => {
          stop(e);
          setErr('');
          setOpen((v) => !v);
        }}
      >
        {busy ? '…' : '📷'}
      </button>
      {open && (
        <div className="cover-menu rounded-2xl bg-white shadow-card" role="menu">
          {!has && <button type="button" role="menuitem" onClick={(e) => (stop(e), pick())}>Завантажити</button>}
          {has && <button type="button" role="menuitem" onClick={(e) => (stop(e), pick())}>Замінити</button>}
          {has && (
            <button
              type="button"
              role="menuitem"
              onClick={(e) => {
                stop(e);
                setOpen(false);
                if (window.confirm('Видалити обкладинку? Повернеться кольоровий фон.')) start(async () => setErr((await removeCover(id)).error ?? ''));
              }}
            >
              Видалити
            </button>
          )}
          <small className="muted" style={{ padding: '4px 10px' }}>JPG, JPEG, PNG або WEBP</small>
        </div>
      )}
      <input
        ref={file}
        type="file"
        accept={COVER_ACCEPT}
        hidden
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          if (!/\.(jpe?g|png|webp)$/i.test(f.name)) return setErr('Обкладинка — фото JPG, JPEG, PNG або WEBP');
          const fd = new FormData();
          fd.set('id', id);
          fd.set('file', f);
          start(async () => setErr((await uploadCover(fd)).error ?? ''));
        }}
      />
      {err && <span className="cover-err" role="alert">{err}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------
// №02 Погодження статті: ✓ / ✕, повторне натискання — назад в «Очікує погодження»
// ---------------------------------------------------------------------
const APPROVAL_TEXT: Record<ItemApproval, string> = { pending: 'Очікує погодження', approved: 'Погоджено', rejected: 'Не погоджено' };

export function ApprovalButtons({ id, value, canApprove }: { id: string; value: ItemApproval; canApprove: boolean }) {
  const [state, setState] = useState(value);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => setState(value), [value]);
  // Збереження лише цього рядка: показуємо новий статус одразу, при помилці повертаємо попередній
  const toggle = async (v: 'approved' | 'rejected') => {
    if (saving) return;
    if (!canApprove) {
      setErr('Погоджувати статті кошторису може лише суперадміністратор');
      return;
    }
    const before = state;
    setState(state === v ? 'pending' : v);
    setErr('');
    setSaving(true);
    try {
      const r = await setItemApproval(id, v);
      if (r.error) {
        setState(before);
        setErr(r.error);
      }
    } catch {
      setState(before);
      setErr('Не вдалося зберегти статус. Спробуйте ще раз.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <span className={`appr${saving ? ' saving' : ''}`} title={APPROVAL_TEXT[state]} aria-busy={saving}>
      <button type="button" className={state === 'approved' ? 'on-yes' : ''} title={canApprove ? 'Погодити' : 'Погодити (лише суперадміністратор)'} aria-label="Погодити" aria-pressed={state === 'approved'} onClick={() => toggle('approved')}>✓</button>
      <button type="button" className={state === 'rejected' ? 'on-no' : ''} title={canApprove ? 'Не погодити' : 'Не погодити (лише суперадміністратор)'} aria-label="Не погодити" aria-pressed={state === 'rejected'} onClick={() => toggle('rejected')}>✕</button>
      {err && <small className="red" role="alert" style={{ display: 'block' }}>{err}</small>}
    </span>
  );
}

// Статус батьківської статті — рахується з підпунктів, вручну не змінюється
export function ApprovalSummary({ a, total }: { a: Approval; total?: boolean }) {
  if (total) return <span className={`appr-dot ${a.yes === a.total && a.total ? 'yes' : a.yes ? 'mixed' : 'pending'}`} title="Погоджено кінцевих статей">{a.yes} з {a.total}</span>;
  const cls = { pending: 'pending', approved: 'yes', rejected: 'no', mixed: 'mixed' }[a.state];
  const text = a.state === 'mixed' ? `Погоджено ${a.yes} з ${a.total} підпунктів` : a.state === 'approved' ? 'Погоджено' : a.state === 'rejected' ? 'Не погоджено' : 'Очікує погодження';
  return <span className={`appr-dot ${cls}`} title={a.state === 'mixed' ? `${text}${a.no ? `, не погоджено ${a.no}` : ''}` : text}>{a.state === 'mixed' ? `Погоджено ${a.yes} з ${a.total}` : a.state === 'approved' ? '✓' : a.state === 'rejected' ? '✕' : '…'}</span>;
}

// ---------------------------------------------------------------------
// №02 «Факт» прямо в таблиці. Enter — зберегти, Esc — скасувати, вихід з поля — підтвердити.
// ---------------------------------------------------------------------
export function FactCell({ itemId, fact, today, over }: { itemId: string; fact: number; today: string; over?: boolean }) {
  const hub = useHub();
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState('');
  const [err, setErr] = useState('');
  const [ask, setAsk] = useState<Exclude<FactResult, { ok: string } | { error: string }> | null>(null);
  const [busy, start] = useTransition();
  const value = useRef('');
  const done = useRef(false);

  const run = (input: Parameters<typeof setItemFact>[0]) =>
    start(async () => {
      const r = await setItemFact(input);
      if ('ok' in r) {
        setEdit(false);
        setAsk(null);
        setErr('');
      } else if ('error' in r) {
        setErr(r.error);
        done.current = false;
      } else setAsk(r);
    });
  const commit = () => {
    if (done.current) return;
    const v = val.trim();
    if (v === '' || parseAmount(v) === fact) {
      setEdit(false);
      return;
    }
    if (parseAmount(v) == null) {
      setErr('Лише цифри, кома або крапка, до 2 знаків після коми');
      return;
    }
    done.current = true;
    value.current = v;
    setErr('');
    run({ itemId, value: v });
  };
  const closeAsk = () => {
    setAsk(null);
    setEdit(false);
    setErr('');
  };

  return (
    <>
      {edit ? (
        <input
          className="fact-input"
          autoFocus
          inputMode="decimal"
          value={val}
          disabled={busy}
          aria-label="Фактична сума"
          onChange={(e) => {
            setVal(e.target.value.replace(/[^\d\s.,]/g, ''));
            setErr('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              done.current = true;
              setEdit(false);
              setErr('');
            }
          }}
          onBlur={() => !ask && commit()}
        />
      ) : (
        <button
          type="button"
          className={`fact-cell${over ? ' red' : ''}`}
          title="Внести фактичну суму"
          onClick={() => {
            done.current = false;
            setVal(fact ? String(Math.round(fact * 100) / 100).replace('.', ',') : '');
            setEdit(true);
          }}
        >
          {busy ? '…' : uah(fact)}
        </button>
      )}
      {err && <small className="red" role="alert" style={{ display: 'block' }}>{err}</small>}
      {ask && (
        <Modal title={ask.need === 'fields' ? 'Нова витрата для статті' : ask.need === 'choose' ? 'Яку витрату виправити?' : 'Факт 0 ₴'} onClose={closeAsk}>
          {ask.need === 'fields' && (
            <NewFactExpense
              amount={ask.amount}
              today={today}
              categories={hub?.options.categories ?? []}
              busy={busy}
              error={err}
              onSave={(fields) => run({ itemId, value: value.current, target: 'new', fields })}
              onCancel={closeAsk}
            />
          )}
          {ask.need === 'choose' && <ChooseExpense ask={ask} busy={busy} error={err} onPick={(target) => run({ itemId, value: value.current, target })} onCancel={closeAsk} />}
          {ask.need === 'zero' && (
            <>
              <p>Факт рахується з витрат статті, тож 0 нічого не видаляє автоматично. Щоб обнулити факт, відкрийте витрату й скасуйте її (кнопка «Видалити» з підтвердженням):</p>
              {ask.expenses.map((e) => (
                <div key={e.id} className="spread" style={{ padding: '6px 0', borderBottom: '1px solid var(--color-line)' }}>
                  <span>{shortDate(e.date)} · {e.title} · <b>{uah(e.amount)}</b></span>
                  <span onClick={closeAsk}><OpenExpense id={e.id} /></span>
                </div>
              ))}
              <p><button type="button" className={btn('secondary')} onClick={closeAsk}>Закрити</button></p>
            </>
          )}
        </Modal>
      )}
    </>
  );
}

function NewFactExpense({ amount, today, categories, busy, error, onSave, onCancel }: { amount: number; today: string; categories: Opt[]; busy: boolean; error: string; onSave: (f: { expense_date: string; funding_source: string; category_id: string; title: string }) => void; onCancel: () => void }) {
  const [f, setF] = useState({ expense_date: today, funding_source: 'direct', category_id: categories.length === 1 ? categories[0].id : '', title: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onSave(f);
      }}
    >
      <p>У статті ще немає витрат. Створимо оплачену витрату на <b>{uah(amount)}</b> у реєстрі — вкажіть лише те, чого бракує.</p>
      <div className="form-grid">
        <label className="f">
          Дата оплати
          <input type="date" required value={f.expense_date} onChange={set('expense_date')} />
        </label>
        <label className="f">
          Джерело оплати
          <select required value={f.funding_source} onChange={set('funding_source')}>
            <option value="direct">Пряма оплата</option>
            <option value="received">Отримані кошти</option>
            <option value="personal">Особисті кошти співробітника</option>
          </select>
        </label>
        <label className="f">
          Категорія бюджету
          <select required value={f.category_id} onChange={set('category_id')}>
            <option value="">— оберіть —</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Назва (необов’язково)
          <input maxLength={300} value={f.title} onChange={set('title')} placeholder="за замовчуванням — назва статті" />
        </label>
      </div>
      {f.funding_source === 'personal' && <p className="notice">Особисті кошти входять у факт і чекають компенсації співробітнику. У «Використано» потраплять після позначки «Компенсовано».</p>}
      {error && <p className="err-note" role="alert">{error}</p>}
      <p className="row">
        <button type="submit" className={btn('primary')} disabled={busy}>{busy ? 'Зачекайте…' : 'Створити витрату'}</button>
        <button type="button" className={btn('secondary')} onClick={onCancel}>Скасувати</button>
      </p>
    </form>
  );
}

function ChooseExpense({ ask, busy, error, onPick, onCancel }: { ask: { amount: number; fact: number; expenses: FactExpense[] }; busy: boolean; error: string; onPick: (target: string) => void; onCancel: () => void }) {
  const [pick, setPick] = useState(ask.expenses[ask.expenses.length - 1]?.id ?? 'new');
  const target = ask.expenses.find((e) => e.id === pick);
  const preview = target ? ask.amount - (ask.fact - target.amount) : ask.amount - ask.fact;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onPick(pick);
      }}
    >
      <p>Факт статті зараз <b>{uah(ask.fact)}</b>, новий — <b>{uah(ask.amount)}</b>. У статті кілька витрат: оберіть, яку виправити, або додайте нову.</p>
      {ask.expenses.map((e) => (
        <label key={e.id} className="row" style={{ padding: '6px 0', cursor: 'pointer' }}>
          <input type="radio" name="pick" checked={pick === e.id} onChange={() => setPick(e.id)} />
          {shortDate(e.date)} · {e.title} · <b>{uah(e.amount)}</b>
        </label>
      ))}
      <label className="row" style={{ padding: '6px 0', cursor: 'pointer' }}>
        <input type="radio" name="pick" checked={pick === 'new'} onChange={() => setPick('new')} />
        Додати нову витрату на різницю
      </label>
      <div className="info-box">{preview > 0 ? <>{target ? `Сума витрати «${target.title}» стане` : 'Нова витрата'}: <b>{uah(preview)}</b></> : <span className="red">Так не вийде: сума має бути більшою за нуль</span>}</div>
      {error && <p className="err-note" role="alert">{error}</p>}
      <p className="row">
        <button type="submit" className={btn('primary')} disabled={busy || preview <= 0}>{busy ? 'Зачекайте…' : 'Продовжити'}</button>
        <button type="button" className={btn('secondary')} onClick={onCancel}>Скасувати</button>
      </p>
    </form>
  );
}

// ---------------------------------------------------------------------
// №03 Фінансування по статтях: основний рядок + транші (згортаються)
// ---------------------------------------------------------------------
export function FundingTable({ rows, totals, open }: { rows: FundingRow[]; totals: { received: number; spent: number; left: number; short: number }; open?: string }) {
  const [shown, setShown] = useState<Set<string>>(() => new Set(open ? [open] : []));
  useEffect(() => {
    if (open) setShown((s) => new Set(s).add(open));
  }, [open]);
  const key = (r: FundingRow) => r.id ?? 'none';
  const toggle = (k: string) => setShown((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });
  const shortCell = (n: number, bold = false) => {
    const v = n < -0.005 ? <span className="red">−{uah(-n)}</span> : <span className="muted">{uah(0)}</span>;
    return bold ? <b>{v}</b> : v;
  };
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th>Напрям</th>
            <th>Отримано</th>
            <th>Використано</th>
            <th>Залишок</th>
            <th>Нестача фінансування</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const k = key(r);
            const has = r.tranches.length > 0;
            return (
              <Fragment key={k}>
                <tr className={r.level ? 'sub' : ''}>
                  <td>
                    {has ? (
                      <button type="button" className="link-btn" onClick={() => toggle(k)} aria-expanded={shown.has(k)} title={shown.has(k) ? 'Згорнути транші' : 'Показати транші'}>
                        {shown.has(k) ? '▾' : '▸'} {r.title}
                      </button>
                    ) : (
                      <span style={{ paddingLeft: 18 }}>{r.title}</span>
                    )}
                  </td>
                  <td className="num">{uah(r.received)}</td>
                  <td className="num">{uah(r.spent)}</td>
                  <td className="num">{uah(r.left)}</td>
                  <td className="num">{shortCell(r.short)}</td>
                </tr>
                {has && shown.has(k) && r.tranches.map((t, i) => (
                  <tr key={t.id ?? i} className="tranche">
                    <td>{t.label} · {shortDate(t.date)}</td>
                    <td className="num">+{uah(t.amount)}</td>
                    <td className="num">—</td>
                    <td className="num">—</td>
                    <td className="num">—</td>
                  </tr>
                ))}
              </Fragment>
            );
          })}
          <tr>
            <td><b>Разом</b></td>
            <td className="num"><b>{uah(totals.received)}</b></td>
            <td className="num"><b>{uah(totals.spent)}</b></td>
            <td className="num"><b>{uah(totals.left)}</b></td>
            <td className="num">{shortCell(totals.short, true)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------
// №04 Документи: завантаження (перетягнути або обрати), дані документа, дії
// ---------------------------------------------------------------------
const DOC_EXT = /\.(pdf|jpe?g|png|webp|docx?|xlsx?|txt|csv|zip)$/i;
const DOC_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.txt,.csv,.zip';
type ExpOpt = Opt & { item: string | null; project: string | null };

export function DocumentForm({ doc, projectId, projects, items, expenses, today }: { doc?: BudgetDocument; projectId?: string; projects?: Opt[]; items: (Opt & { project_id?: string })[]; expenses: ExpOpt[]; today: string }) {
  const [state, action] = useActionState<FormState, FormData>(saveDocument, {});
  useCloseOnOk(state);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [fileErr, setFileErr] = useState('');
  const [title, setTitle] = useState(doc?.title ?? '');
  const touched = useRef(!!doc);
  const [project, setProject] = useState(doc?.project_id ?? projectId ?? '');
  const [item, setItem] = useState(doc?.estimate_item_id ?? '');
  const [expense, setExpense] = useState(doc?.expense_id ?? '');
  const its = items.filter((i) => !i.project_id || i.project_id === project);
  const exps = expenses.filter((e) => !project || e.project === project);
  const chosen = expenses.find((e) => e.id === expense);
  const clash = chosen && item && chosen.item && chosen.item !== item;

  const take = (f: File | undefined | null) => {
    setFileErr('');
    if (!f) return;
    if (!DOC_EXT.test(f.name)) {
      setFileErr('Такий формат не підходить. Можна PDF, JPG, JPEG, PNG, WEBP, Word, Excel, TXT, CSV або ZIP.');
      return;
    }
    if (f.size > 20 * 1024 * 1024) {
      setFileErr('Файл більший за 20 МБ');
      return;
    }
    setFile(f);
    if (!touched.current) setTitle(f.name.replace(/\.[^.]+$/, '').slice(0, 300));
  };

  return (
    <form
      action={(fd) => {
        if (!doc) {
          if (!file) return setFileErr('Оберіть файл документа');
          fd.set('file', file);
        }
        return action(fd);
      }}
    >
      {doc && <input type="hidden" name="id" value={doc.id} />}
      {!doc && (
        <div
          className={`dropzone${over ? ' over' : ''}`}
          role="button"
          tabIndex={0}
          onClick={() => input.current?.click()}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            take(e.dataTransfer.files?.[0]);
          }}
        >
          {file ? (
            <>
              <b>{file.name}</b>
              <br />
              <small>{fileSize(file.size)} · натисніть, щоб обрати інший</small>
            </>
          ) : (
            <>
              <b>Перетягніть файл сюди</b> або натисніть, щоб обрати
              <br />
              <small>PDF, JPG, JPEG, PNG, WEBP, Word, Excel · до 20 МБ</small>
            </>
          )}
          <input ref={input} type="file" accept={DOC_ACCEPT} hidden onChange={(e) => take(e.target.files?.[0])} />
        </div>
      )}
      {fileErr && <p className="err-note" role="alert">{fileErr}</p>}
      <label className="f">
        Назва документа
        <input
          name="title"
          required
          maxLength={300}
          value={title}
          onChange={(e) => {
            touched.current = true;
            setTitle(e.target.value);
          }}
        />
      </label>
      <div className="form-grid">
        <label className="f">
          Тип
          <select name="doc_type" defaultValue={doc?.doc_type ?? 'receipt'}>
            {DOC_TYPES.map((t) => (
              <option key={t} value={t}>{DOC_TYPE_LABELS[t]}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Дата документа
          <input name="doc_date" type="date" defaultValue={doc?.doc_date ?? today} />
        </label>
        {projectId ? (
          <input type="hidden" name="project_id" value={projectId} />
        ) : (
          <label className="f">
            Івент / проєкт
            <select
              name="project_id"
              value={project}
              onChange={(e) => {
                setProject(e.target.value);
                setItem('');
                setExpense('');
              }}
            >
              <option value="">— без заходу —</option>
              {(projects ?? []).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
        )}
        <label className="f">
          Стаття кошторису
          <select name="estimate_item_id" value={item} onChange={(e) => setItem(e.target.value)} disabled={!project}>
            <option value="">Івент загалом</option>
            {its.map((i) => (
              <option key={i.id} value={i.id}>{i.name}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Витрата (необов’язково)
          <select
            name="expense_id"
            value={expense}
            onChange={(e) => {
              setExpense(e.target.value);
              const ex = expenses.find((x) => x.id === e.target.value);
              if (ex?.item && !item) setItem(ex.item);
              if (ex?.project && !project) setProject(ex.project);
            }}
          >
            <option value="">— не прив’язано —</option>
            {exps.map((e) => (
              <option key={e.id} value={e.id}>{e.name}</option>
            ))}
          </select>
        </label>
      </div>
      {clash && <p className="err-note" role="alert">Витрата належить до іншої статті кошторису. Оберіть ту саму статтю або іншу витрату.</p>}
      <label className="f">
        Коментар
        <input name="comment" maxLength={1000} defaultValue={doc?.comment ?? ''} />
      </label>
      {!doc && <p className="muted">Дата й час завантаження запишуться автоматично. Документ не змінює суми бюджету.</p>}
      <Msg state={state} />
      {!state.ok && (
        <p className="row">
          {clash ? <button type="button" className={btn('primary')} disabled>Зберегти документ</button> : <Submit>Зберегти документ</Submit>}
          <CancelBtn />
        </p>
      )}
    </form>
  );
}

function CancelBtn() {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <button ref={ref} type="button" className={btn('secondary')} onClick={() => ref.current?.closest('dialog')?.close()}>
      Скасувати
    </button>
  );
}

// Пунктирна картка «+ Додати документ» — остання в галереї
export function AddDocCard(props: { projectId: string; items: Opt[]; expenses: ExpOpt[]; today: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="add-doc" onClick={() => setOpen(true)}>
        <b>+</b>
        <span style={{ fontWeight: 700, color: 'var(--color-ink)' }}>Додати документ</span>
        <small>Чек, фото, рахунок, договір</small>
      </button>
      {open && (
        <Modal title="Додавання документа" onClose={() => setOpen(false)}>
          <DocumentForm {...props} />
        </Modal>
      )}
    </>
  );
}

// Дії з документом: перегляд, завантаження, друк, зміна даних, видалення
export function DocActions({ doc, items, expenses, projects, today, extra }: { doc: BudgetDocument; items: (Opt & { project_id?: string })[]; expenses: ExpOpt[]; projects?: Opt[]; today: string; extra?: ReactNode }) {
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  const viewable = /^(image\/(png|jpeg|webp)|application\/pdf)$/.test(doc.mime_type ?? '');
  const href = `/api/budget-doc/${doc.id}`;
  return (
    <>
      <p className="row">
        {viewable && <a className={btn('secondary small')} href={`${href}?inline=1`} target="_blank" rel="noopener">Переглянути</a>}
        <a className={btn('secondary small')} href={href}>Завантажити</a>
        {viewable && (
          <button
            type="button"
            className={btn('secondary small')}
            onClick={() => {
              const w = window.open(`${href}?inline=1`, '_blank');
              if (w) w.addEventListener('load', () => setTimeout(() => w.print(), 300));
            }}
          >
            Друк
          </button>
        )}
        <Dlg label="Змінити" title="Документ" cls="secondary small">
          <DocumentForm doc={doc} projectId={projects ? undefined : doc.project_id ?? undefined} projects={projects} items={items} expenses={expenses} today={today} />
        </Dlg>
        {extra}
        <button
          type="button"
          disabled={busy}
          className={btn('danger small')}
          onClick={() =>
            window.confirm(`Видалити документ «${doc.title}»?${doc.expense_id ? ' Він зникне і з картки витрати.' : ''}`) &&
            start(async () => setErr((await deleteDocument(doc.id)).error ?? ''))
          }
        >
          Видалити
        </button>
      </p>
      {err && <p className="err-note" role="alert">{err}</p>}
    </>
  );
}
