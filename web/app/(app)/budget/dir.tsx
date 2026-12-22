'use client';
// Правки №07 і №08: вибір напряму фінансування (пошук, групи, залишки), перерозподіл, новий напрям, компенсація співробітнику
import { useActionState, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { COMP_SOURCE_LABELS, compStatus, EMPTY_BALANCE, NOT_DONE, parseAmount, shortDate, uah, type DirBalance } from '@/lib/budget';
import type { FormState } from '@/lib/form-state';
import { createDirection, saveCompensation, saveFunding } from './actions';
import type { DebtExpense, DirOption } from './load';
import { btn, Msg, Submit, useCloseOnOk } from './kf';

const r2 = (n: number) => Math.round(n * 100) / 100;
const amountText = (n: number) => String(r2(n)).replace('.', ',');

// ---------------------------------------------------------------------
// Вибір напряму: поле з пошуком і згрупованим списком (Заходи → статті, регулярні платежі, статті бюджету, витрати)
// ---------------------------------------------------------------------
export function DirectionPicker({
  options,
  name,
  value,
  onChange,
  label,
  action,
  placeholder = 'Оберіть напрям',
  disabled,
  showAvailable,
}: {
  showAvailable?: boolean;
  options: DirOption[];
  name: string;
  value: string;
  onChange: (key: string) => void;
  label: ReactNode;
  action?: ReactNode;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const cur = options.find((o) => o.key === value);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? options.filter((o) => words.every((w) => o.search.includes(w))) : options;
  }, [options, q]);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', off);
    search.current?.focus();
    return () => document.removeEventListener('mousedown', off);
  }, [open]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${hi}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [hi]);
  const pick = (key: string) => {
    onChange(key);
    setOpen(false);
    setQ('');
  };
  let lastGroup = '';
  return (
    <div className="f dirpick" ref={box}>
      <div className="spread" style={{ gap: 8 }}>
        <span id={`${id}-l`}>{label}</span>
        {action}
      </div>
      <input type="hidden" name={name} value={value} />
      <button
        type="button"
        className="dirpick-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${id}-l`}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        {cur ? (
          <>
            <b>{cur.label}</b>
            <small>{[cur.hint, cur.group].filter(Boolean).join(' · ')}</small>
          </>
        ) : (
          <span className="muted">{placeholder}</span>
        )}
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="dirpick-pop bg-white">
          <input
            ref={search}
            value={q}
            placeholder="Пошук: івент, стаття, сервіс, витрата…"
            aria-label="Пошук напряму"
            onChange={(e) => {
              setQ(e.target.value);
              setHi(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setHi((h) => Math.min(h + 1, shown.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHi((h) => Math.max(h - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (shown[hi]) pick(shown[hi].key);
              } else if (e.key === 'Escape') {
                e.preventDefault(); // не закривати діалог
                setOpen(false);
              }
            }}
          />
          <ul ref={list} role="listbox" aria-labelledby={`${id}-l`}>
            {!shown.length && <li className="muted dirpick-empty">Нічого не знайдено</li>}
            {shown.map((o, i) => {
              const head = o.group !== lastGroup ? o.group : '';
              lastGroup = o.group;
              return (
                <li key={o.key} role="presentation">
                  {head && <div className="dirpick-group">{head}</div>}
                  <div
                    role="option"
                    aria-selected={o.key === value}
                    data-i={i}
                    className={`dirpick-opt${i === hi ? ' hi' : ''}${o.key === value ? ' on' : ''}`}
                    style={{ paddingLeft: 10 + o.level * 18 }}
                    onMouseEnter={() => setHi(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(o.key)}
                  >
                    <span>
                      {o.level > 0 && <span className="muted">└ </span>}
                      {o.label}
                      {o.hint && <small> · {o.hint}</small>}
                    </span>
                    {showAvailable ? (
                      <small className={o.available > 0 ? 'green' : ''}>{o.available > 0 ? `доступно ${uah(o.available)}` : o.lock && o.key.startsWith('item:') && o.lock === NOT_DONE ? 'без ✓' : ''}</small>
                    ) : (
                      <small className={o.balance.balance < 0 ? 'red' : ''}>{o.balance.received || o.balance.spent ? uah(o.balance.balance) : ''}</small>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

// Стан напряму: отримано, використано, повернення, перерозподіли, доступний залишок
export function BalanceBox({ title, b, children }: { title: ReactNode; b: DirBalance; children?: ReactNode }) {
  return (
    <div className="info-box" style={{ marginBottom: 12 }}>
      <b>{title}</b>
      <br />Отримано: {uah(b.income)} · Повернення: {uah(b.refund)} · Перерозподіл: +{uah(b.tin)} / −{uah(b.tout)}
      <br />Використано: {uah(b.spent)} ·{' '}
      {b.balance < 0 ? <b className="red">Нестача: {uah(-b.balance)}</b> : <b>Залишок отриманих коштів: {uah(b.balance)}</b>}
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------
// Новий напрям: стаття / підстаття в довіднику «Статті бюджету на підбір». Форма всередині вікна, вікно не закривається.
// ---------------------------------------------------------------------
function NewDirection({ categories, onDone, onCancel }: { categories: { id: string; name: string }[]; onDone: (o: { key: string; label: string; hint?: string }) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [dup, setDup] = useState<{ key: string; label: string } | null>(null);
  const parentName = categories.find((c) => c.id === parent)?.name;
  const add = async () => {
    if (busy) return;
    if (name.trim().length < 2) return setErr('Вкажіть назву напряму');
    setBusy(true);
    setErr('');
    setDup(null);
    try {
      const res = await createDirection({ name, parent_id: parent, comment });
      if (res.error) setErr(res.error);
      else if (res.duplicate) setDup(res.duplicate);
      else if (res.key) onDone({ key: res.key, label: res.label ?? name.trim(), hint: parentName });
    } catch {
      setErr('Не вдалося зберегти. Спробуйте ще раз.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card rounded-3xl bg-white shadow-card newdir" role="group" aria-label="Новий напрям">
      <h3>Новий напрям</h3>
      <label className="f">
        Назва *
        <input
          value={name}
          maxLength={100}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          placeholder="напр. «Work.ua» або «Ярмарок вакансій 2027»"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
      </label>
      <div className="form-grid">
        <label className="f">
          Категорія
          <select value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">— окрема стаття бюджету —</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Підкатегорія (необов’язково)
          <input value={parentName ? `${parentName} → ${name.trim() || '…'}` : ''} readOnly placeholder="оберіть категорію — напрям стане її підкатегорією" />
        </label>
      </div>
      <label className="f">
        Опис
        <input value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} placeholder="для чого цей напрям" />
      </label>
      <p className="muted">Напрям додається в довідник «Статті бюджету на підбір». Витрата чи інший фінансовий запис при цьому не створюється.</p>
      {err && <p className="err-note" role="alert">{err}</p>}
      {dup && (
        <p className="err-note" role="alert">
          Напрям «{dup.label}» уже існує.{' '}
          <button type="button" className={btn('secondary small')} onClick={() => onDone(dup)}>Обрати його</button>
        </p>
      )}
      <p className="row">
        <button type="button" className={btn('secondary')} onClick={onCancel}>Скасувати</button>
        <button type="button" className={btn('primary')} disabled={busy} onClick={add}>{busy ? 'Зачекайте…' : 'Додати напрям'}</button>
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------
// №07 Перерозподіл: одна операція, з напряму → на напрям, у межах доступного залишку
// ---------------------------------------------------------------------
export function TransferForm({ dirs, categories, today }: { dirs: DirOption[]; categories: { id: string; name: string }[]; today: string }) {
  const [state, action] = useActionState<FormState, FormData>(saveFunding, {});
  useCloseOnOk(state);
  const [extra, setExtra] = useState<DirOption[]>([]);
  const all = useMemo(() => [...dirs, ...extra], [dirs, extra]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sum, setSum] = useState('');
  const [adding, setAdding] = useState(false);
  const [tried, setTried] = useState(false);
  const sending = useRef(false);
  useEffect(() => {
    if (state.error || state.ok) sending.current = false;
  }, [state]);
  const src = all.find((o) => o.key === from);
  const dst = all.find((o) => o.key === to);
  const avail = src?.available ?? 0;
  const amount = parseAmount(sum) ?? 0;
  const problem = !from
    ? 'Оберіть напрям, з якого перерозподілити'
    : !to
      ? 'Оберіть напрям, на який перерозподілити'
      : from === to
        ? 'Не можна перерозподілити кошти на той самий напрям'
        : src?.lock && src.available <= 0
          ? src.lock
          : avail <= 0
          ? 'На цьому напрямі немає невикористаних отриманих коштів'
          : !sum
            ? ''
            : amount <= 0
              ? 'Сума має бути більше нуля'
              : amount > avail
                ? `Сума більша за доступний залишок (${uah(avail)})`
                : '';
  const ready = !problem && amount > 0;
  // Підказки «оберіть напрям» — лише після спроби зберегти; помилки суми й напрямів — одразу
  const shownProblem = !from || !to ? (tried ? problem : '') : problem;
  return (
    <form
      action={action}
      onSubmit={(e) => {
        setTried(true);
        if (!ready || sending.current) return e.preventDefault();
        sending.current = true;
      }}
    >
      <input type="hidden" name="kind" value="transfer" />
      <DirectionPicker options={all} name="dir" value={from} onChange={setFrom} label="З напряму" showAvailable />
      {src && /^(item|event):/.test(src.key) && (
        <div className="info-box" style={{ marginBottom: 12 }}>
          <b>{src.key.startsWith('item:') ? `Економія статті «${src.label}»` : `Вільні кошти заходу «${src.label}»`}</b>
          <br />
          <small>{src.key.startsWith('item:') ? 'План − факт статті з ✓, мінус уже перерозподілене; не більше за вільні отримані кошти заходу (кошти статей без ✓ не чіпаємо).' : 'Отримане на захід і його статті мінус використане з отриманих коштів і кошти, закріплені за статтями без ✓.'}</small>
          <br />
          {src.lock && src.available <= 0 ? <span className="amber">{src.lock}</span> : <b className="green">Доступно для перерозподілу: {uah(src.available)}</b>}
        </div>
      )}
      {src && !/^(item|event):/.test(src.key) && (
        <BalanceBox title={`Залишок напряму «${src.label}»`} b={src.balance}>
          <br />
          {src.lock && src.available <= 0 ? <span className="amber">{src.lock}</span> : <b className="green">Доступно для перерозподілу: {uah(src.available)}</b>}
        </BalanceBox>
      )}
      <DirectionPicker
        options={all}
        name="to_dir"
        value={to}
        onChange={setTo}
        label="На напрям"
        action={
          <button type="button" className={btn('secondary small')} title="Створити новий напрям" aria-label="Створити новий напрям" onClick={() => setAdding(true)} disabled={adding}>
            +
          </button>
        }
      />
      {adding && (
        <NewDirection
          categories={categories}
          onCancel={() => setAdding(false)}
          onDone={(o) => {
            if (!all.some((d) => d.key === o.key)) {
              const label = o.label;
              setExtra((x) => [...x, { key: o.key, label, hint: o.hint, group: 'Статті бюджету', level: o.hint ? 1 : 0, search: `${label} ${o.hint ?? ''}`.toLowerCase(), balance: EMPTY_BALANCE, available: 0 }]);
            }
            setTo(o.key);
            setAdding(false);
          }}
        />
      )}
      <div className="form-grid">
        <label className="f">
          Сума
          <span className="row" style={{ flexWrap: 'nowrap', marginTop: 6 }}>
            <input name="amount" inputMode="decimal" required placeholder="0" value={sum} onChange={(e) => setSum(e.target.value)} style={{ marginTop: 0 }} />
            <button type="button" className={btn('secondary small')} disabled={!src || avail <= 0} onClick={() => setSum(amountText(avail))}>Весь залишок</button>
          </span>
        </label>
        <label className="f">
          Дата
          <input name="received_on" type="date" required defaultValue={today} />
        </label>
      </div>
      <label className="f">
        Підстава / коментар
        <input name="comment" maxLength={1000} placeholder="чому перерозподіляємо" />
      </label>
      {src && (
        <div className="info-box" style={{ marginBottom: 12 }}>
          Доступно для перерозподілу: <b>{uah(avail)}</b> · Сума: <b>{uah(amount)}</b> · Залишок після: <b className={avail - amount < 0 ? 'red' : ''}>{uah(r2(avail - amount))}</b>
        </div>
      )}
      {!state.ok && ready && src && dst && (
        <div className="info-box kf-result" style={{ marginBottom: 12 }}>
          <b>Результат</b>
          <br />З «{src.label}»: {uah(avail)} → {uah(r2(avail - amount))}
          <br />На «{dst.label}»: {uah(dst.balance.balance)} → {uah(r2(dst.balance.balance + amount))}
          <br /><small>Загальна сума отриманих коштів не змінюється. Витрати, надходження, факт і оплати не створюються.</small>
        </div>
      )}
      {shownProblem && !state.ok && <p className="err-note" role="alert">{shownProblem}</p>}
      <Msg state={state} />
      {!state.ok && <p><Submit>Перерозподілити</Submit></p>}
    </form>
  );
}

// ---------------------------------------------------------------------
// Надходження / повернення з вибором напряму (огляд фінансів)
// ---------------------------------------------------------------------
export function DirFundingForm({ kind, dirs, today }: { kind: 'income' | 'refund'; dirs: DirOption[]; today: string }) {
  const [state, action] = useActionState<FormState, FormData>(saveFunding, {});
  useCloseOnOk(state);
  const [dir, setDir] = useState('general');
  const [sum, setSum] = useState('');
  const cur = dirs.find((o) => o.key === dir);
  const amount = parseAmount(sum) ?? 0;
  const sign = kind === 'refund' ? -1 : 1;
  return (
    <form action={action}>
      <input type="hidden" name="kind" value={kind} />
      <DirectionPicker options={dirs.filter((o) => !o.key.startsWith('expense:') || kind === 'income')} name="dir" value={dir} onChange={setDir} label="Напрям" />
      <div className="form-grid">
        <label className="f">
          Сума
          <input name="amount" inputMode="decimal" required placeholder="0" value={sum} onChange={(e) => setSum(e.target.value)} />
        </label>
        <label className="f">
          Дата
          <input name="received_on" type="date" required defaultValue={today} />
        </label>
      </div>
      <label className="f">
        {kind === 'refund' ? 'Кому повернули' : 'Від кого'}
        <input name="source" maxLength={200} placeholder="партнер, фінвідділ, вуз" />
      </label>
      <label className="f">
        Коментар
        <input name="comment" maxLength={1000} />
      </label>
      {cur && (
        <BalanceBox title={`Поточний стан: «${cur.label}»`} b={cur.balance}>
          {amount > 0 && (
            <>
              <br />
              <b>Після запису:</b> залишок {uah(r2(cur.balance.balance + sign * amount))}
            </>
          )}
        </BalanceBox>
      )}
      <Msg state={state} />
      {!state.ok && <p><Submit>Записати</Submit></p>}
    </form>
  );
}

// ---------------------------------------------------------------------
// №08 Компенсація співробітнику особистих витрат
// ---------------------------------------------------------------------
export function CompensationForm({
  dirs,
  debts,
  people,
  today,
  presetDir = '',
  presetExpense,
}: {
  dirs: DirOption[];
  debts: DebtExpense[];
  people: string[];
  today: string;
  presetDir?: string;
  presetExpense?: string;
}) {
  const [state, action] = useActionState<FormState, FormData>(saveCompensation, {});
  useCloseOnOk(state, true);
  const pre = debts.find((d) => d.id === presetExpense);
  const [who, setWho] = useState(pre?.paid_by ?? '');
  const [dir, setDir] = useState(presetDir || (pre?.project_id ? `event:${pre.project_id}` : ''));
  const [exp, setExp] = useState(pre?.id ?? '');
  const [sum, setSum] = useState('');
  const [src, setSrc] = useState<'direct' | 'received' | ''>('');
  const sending = useRef(false);
  const listId = useId();
  useEffect(() => {
    if (state.error || state.ok) sending.current = false;
  }, [state]);
  const norm = (s: string | null) => (s ?? '').trim().toLowerCase();
  // Витрати цієї людини з боргом; старі витрати без платника — окремо (платника можна вказати тут)
  const mine = debts.filter((d) => who.trim() && norm(d.paid_by) === norm(who));
  const nopayer = debts.filter((d) => !d.paid_by);
  const e = debts.find((d) => d.id === exp);
  const amount = parseAmount(sum) ?? 0;
  const d = dirs.find((o) => o.key === dir);
  const tooMuch = !!e && amount > e.debt;
  const noMoney = src === 'received' && !!d && amount > d.balance.balance;
  const after = e ? r2(e.debt - amount) : 0;
  const ready = !!who.trim() && !!dir && !!e && amount > 0 && !tooMuch && !!src && !noMoney;
  const label = (x: DebtExpense) => `${x.title} · ${shortDate(x.date)} · ${uah(x.amount)} · борг ${uah(x.debt)}`;
  return (
    <form
      action={action}
      onSubmit={(ev) => {
        if (!ready || sending.current) return ev.preventDefault();
        sending.current = true;
      }}
    >
      <label className="f">
        Кому компенсовано *
        <input name="recipient" required maxLength={200} list={listId} value={who} onChange={(ev) => setWho(ev.target.value)} placeholder="ПІБ співробітника" autoComplete="off" />
        <datalist id={listId}>
          {people.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
      </label>
      <DirectionPicker options={dirs.filter((o) => !o.key.startsWith('expense:'))} name="dir" value={dir} onChange={setDir} label="Напрям *" />
      <label className="f">
        Витрата, за яку здійснюється компенсація *
        <select name="expense_id" required value={exp} onChange={(ev) => setExp(ev.target.value)}>
          <option value="">{who.trim() ? (mine.length || nopayer.length ? '— оберіть витрату —' : 'Немає витрат з боргом') : '— спершу вкажіть, кому —'}</option>
          {mine.length > 0 && (
            <optgroup label={`Особисті витрати: ${who.trim()}`}>
              {mine.map((x) => (
                <option key={x.id} value={x.id}>{label(x)}</option>
              ))}
            </optgroup>
          )}
          {nopayer.length > 0 && (
            <optgroup label="Без вказаного платника (старі записи)">
              {nopayer.map((x) => (
                <option key={x.id} value={x.id}>{label(x)}</option>
              ))}
            </optgroup>
          )}
          {e && !mine.includes(e) && !nopayer.includes(e) && <option value={e.id}>{label(e)}</option>}
        </select>
      </label>
      {e && (
        <div className="info-box" style={{ marginBottom: 12 }}>
          <b>{e.title}</b> · {shortDate(e.date)}
          <br />Сума витрати: {uah(e.amount)} · Вже компенсовано: {uah(e.compensated)} · <b>Залишок боргу: {uah(e.debt)}</b>
          {!e.paid_by && (
            <>
              <br />
              <label className="chk" style={{ margin: '4px 0 0' }}>
                <input type="checkbox" name="set_payer" value="1" defaultChecked />
                Записати «{who.trim() || '…'}» як платника цієї витрати
              </label>
            </>
          )}
        </div>
      )}
      <div className="form-grid">
        <label className="f">
          Сума *
          <span className="row" style={{ flexWrap: 'nowrap', marginTop: 6 }}>
            <input name="amount" inputMode="decimal" required placeholder="0" value={sum} onChange={(ev) => setSum(ev.target.value)} style={{ marginTop: 0 }} />
            <button type="button" className={btn('secondary small')} disabled={!e} onClick={() => e && setSum(amountText(e.debt))}>Компенсувати всю суму</button>
          </span>
        </label>
        <label className="f">
          Дата *
          <input name="received_on" type="date" required defaultValue={today} />
        </label>
      </div>
      <label className="f">
        Від кого надійшла компенсація
        <input name="source" maxLength={200} placeholder="бухгалтерія, фінвідділ, партнер" />
      </label>
      <fieldset className="f comp-src">
        <legend>Джерело коштів для компенсації *</legend>
        {(['direct', 'received'] as const).map((k) => (
          <label key={k} className="chk">
            <input type="radio" name="comp_source" value={k} checked={src === k} onChange={() => setSrc(k)} />
            <span>
              <b>{COMP_SOURCE_LABELS[k]}</b>
              <br />
              <small>{k === 'direct' ? 'зменшує лише борг перед співробітником; залишок фінансування не змінюється' : 'зменшує борг і залишок отриманих коштів напряму, сума йде у «Використано»'}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="f">
        Коментар
        <input name="comment" maxLength={1000} />
      </label>
      {!state.ok && e && amount > 0 && (
        <div className="info-box kf-result" style={{ marginBottom: 12 }}>
          <b>Після запису</b>
          <br />Борг: {uah(e.debt)} → <b className={after < 0 ? 'red' : ''}>{uah(Math.max(0, after))}</b> · {after < 0 ? 'сума більша за борг' : compStatus({ amount: e.amount, compensated: r2(e.compensated + amount) })}
          {src === 'received' && d && (
            <>
              <br />Залишок напряму «{d.label}»: {uah(d.balance.balance)} → <span className={d.balance.balance - amount < 0 ? 'red' : ''}>{uah(r2(d.balance.balance - amount))}</span>
            </>
          )}
          <br /><small>Сума витрати ({uah(e.amount)}) не змінюється.</small>
        </div>
      )}
      {!state.ok && tooMuch && <p className="err-note" role="alert">Сума більша за залишок боргу ({uah(e!.debt)})</p>}
      {!state.ok && noMoney && <p className="err-note" role="alert">На напрямі лише {uah(Math.max(0, d!.balance.balance))} отриманих коштів. Оберіть інший напрям або джерело «Компанія напряму».</p>}
      <Msg state={state} />
      {!state.ok && <p><Submit>Записати</Submit></p>}
    </form>
  );
}
