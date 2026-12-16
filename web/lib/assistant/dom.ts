'use client';
// KIRA «бачить» сторінку: збирає кнопки, посилання, поля і текст, а потім натискає і заповнює їх, як людина
import { similarity, type PageContext, type PageElement } from '@/lib/assistant/plan';

const REF = 'data-kira-ref';
const SELECTOR = [
  'a[href]',
  'button',
  'input:not([type=hidden])',
  'select',
  'textarea',
  '[role=button]',
  '[role=tab]',
  '[role=menuitem]',
  '[role=option]',
  '[role=checkbox]',
  '[role=switch]',
  'summary',
  '[contenteditable=true]',
].join(',');

function visible(el: HTMLElement): boolean {
  if (el.closest('[data-kira]')) return false;
  if (el.closest('[aria-hidden=true]')) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.05;
}

function clean(s: string | null | undefined, max = 90): string {
  return (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function labelOf(el: HTMLElement): string {
  const aria = el.getAttribute('aria-label');
  if (aria) return clean(aria);
  const labelledby = el.getAttribute('aria-labelledby');
  if (labelledby) {
    const t = labelledby.split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    if (clean(t)) return clean(t);
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    const own = el.labels?.[0]?.textContent;
    if (clean(own)) return clean(own);
    const wrap = el.closest('label')?.textContent;
    if (clean(wrap)) return clean(wrap);
    if ('placeholder' in el && el.placeholder) return clean(el.placeholder);
    return clean(el.title || el.name);
  }
  return clean(el.innerText || el.textContent || el.title || el.querySelector('img')?.alt || '');
}

function kindOf(el: HTMLElement): PageElement['kind'] {
  if (el instanceof HTMLSelectElement) return 'select';
  if (el instanceof HTMLTextAreaElement || el.isContentEditable) return 'textarea';
  if (el instanceof HTMLInputElement) return el.type === 'checkbox' || el.type === 'radio' ? 'checkbox' : el.type === 'submit' || el.type === 'button' ? 'button' : 'input';
  const role = el.getAttribute('role');
  if (role === 'tab') return 'tab';
  if (role === 'option') return 'option';
  if (role === 'checkbox' || role === 'switch') return 'checkbox';
  if (el instanceof HTMLAnchorElement) return 'link';
  return 'button';
}

export function collectPage(menu: { label: string; href: string }[]): PageContext {
  document.querySelectorAll(`[${REF}]`).forEach((n) => n.removeAttribute(REF));
  const all = Array.from(document.querySelectorAll<HTMLElement>(SELECTOR)).filter(visible);
  const vh = window.innerHeight;
  // Спершу те, що видно на екрані, потім решта сторінки
  const inView = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < vh;
  };
  const ordered = [...all.filter(inView), ...all.filter((e) => !inView(e))].slice(0, 180);
  const seen = new Set<string>();
  const elements: PageElement[] = [];
  ordered.forEach((el, i) => {
    const ref = `e${i + 1}`;
    el.setAttribute(REF, ref);
    const label = labelOf(el);
    const kind = kindOf(el);
    const href = el instanceof HTMLAnchorElement ? el.getAttribute('href') ?? undefined : undefined;
    if (!label && kind !== 'input' && kind !== 'textarea' && kind !== 'select') return;
    // Однакові посилання (картка кандидата двічі) — лише раз
    const key = `${kind}|${label}|${href ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    const e: PageElement = { ref, kind, label: label || '(без назви)' };
    if (href && href.startsWith('/')) e.href = href;
    if (el instanceof HTMLInputElement && el.type !== 'password') {
      if (el.type === 'checkbox' || el.type === 'radio') e.value = el.checked ? 'увімкнено' : 'вимкнено';
      else if (el.value) e.value = clean(el.value, 60);
    }
    if (el instanceof HTMLTextAreaElement && el.value) e.value = clean(el.value, 60);
    if (el instanceof HTMLSelectElement) {
      e.value = clean(el.selectedOptions[0]?.text, 60);
      e.options = Array.from(el.options).slice(0, 25).map((o) => clean(o.text, 50));
    }
    if (el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current')) e.value = 'активне';
    if ((el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) && el.required) {
      e.required = true;
      if (isEmpty(el)) e.value = '(порожнє)';
    }
    if (!inView(el)) e.inView = false;
    elements.push(e);
  });

  const main = document.querySelector('main') ?? document.body;
  const headings = Array.from(main.querySelectorAll<HTMLElement>('h1, h2, h3'))
    .filter(visible)
    .map((h) => clean(h.innerText, 120))
    .filter(Boolean)
    .slice(0, 15);
  return {
    path: `${location.pathname}${location.search}`,
    title: document.title,
    headings,
    elements,
    menu,
    text: clean((main as HTMLElement).innerText, 3000),
    active: activeContext(),
  };
}

export function findElement(ref: string | null | undefined, label: string | null | undefined): HTMLElement | null {
  if (ref) {
    const el = document.querySelector<HTMLElement>(`[${REF}="${CSS.escape(ref)}"]`);
    if (el && el.isConnected && (!label || similarity(label, labelOf(el)) >= 0.5 || !labelOf(el))) return el;
  }
  if (!label) return null;
  // За назвою: найкращий збіг серед видимих елементів
  let best: HTMLElement | null = null;
  let score = 0;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(SELECTOR)).filter(visible)) {
    const l = labelOf(el);
    const s = l.toLowerCase() === label.toLowerCase() ? 2 : similarity(label, l);
    if (s > score) {
      score = s;
      best = el;
    }
  }
  return score >= 0.6 ? best : null;
}

export function elementLabel(el: HTMLElement): string {
  return labelOf(el);
}

export function clickElement(el: HTMLElement) {
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  // Розкривний блок («Написати лист») уже відкритий — повторне натискання закрило б його. Команда «відкрий/напиши» його не закриває
  const summary = el.closest('summary');
  const details = summary?.parentElement;
  if (summary && details instanceof HTMLDetailsElement && details.open && !/закри|згорн|сховай/i.test(summary.textContent ?? '')) return;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.focus();
  el.click();
}

// Значення в поле так, щоб React «побачив» зміну
function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

export function fillElement(el: HTMLElement, text: string, submit: boolean): string | null {
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  if (el instanceof HTMLSelectElement) {
    const opts = Array.from(el.options);
    const best = opts
      .map((o) => ({ o, s: o.text.trim().toLowerCase() === text.trim().toLowerCase() ? 2 : similarity(text, o.text) }))
      .sort((a, b) => b.s - a.s)[0];
    if (!best || best.s < 0.5) return `Немає варіанта «${text}»`;
    el.value = best.o.value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  } else if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
    el.click();
  } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.focus();
    setNativeValue(el, text);
  } else if (el.isContentEditable) {
    el.focus();
    el.textContent = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    return 'Це не поле для введення';
  }
  if (submit) {
    const form = (el as HTMLInputElement).form ?? el.closest('form');
    if (form) form.requestSubmit();
    else {
      for (const type of ['keydown', 'keyup'] as const) el.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true }));
    }
  }
  return null;
}

// Відкрити форму листа на картці кандидата (не закриваючи, якщо вже відкрита) і вписати тему й текст
export function fillEmailDraft(subject: string, body: string): string | null {
  let bodyEl = document.getElementById('mail-body') as HTMLTextAreaElement | null;
  if (!bodyEl) {
    const details = Array.from(document.querySelectorAll('details')).find((d) => /написати лист/i.test(d.querySelector('summary')?.textContent ?? ''));
    if (details) details.open = true;
    bodyEl = document.getElementById('mail-body') as HTMLTextAreaElement | null;
  }
  if (!bodyEl) {
    const hint = Array.from(document.querySelectorAll('p')).find((p) => /додайте email|підключіть google/i.test(p.textContent ?? ''));
    return hint ? `Не можу написати лист: ${hint.textContent!.trim().replace(/\.$/, '').toLowerCase()}.` : 'Не знайшла форму листа на картці кандидата.';
  }
  // Форма є в сторінці й тоді, коли згорнута, — розгортаємо її (лише відкриваємо, ніколи не закриваємо)
  const holder = bodyEl.closest('details');
  if (holder && !holder.open) holder.open = true;
  const subjectEl = document.getElementById('mail-subject') as HTMLInputElement | null;
  if (subjectEl && subject) setNativeValue(subjectEl, subject);
  setNativeValue(bodyEl, body);
  bodyEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
  return null;
}

export function scrollPage(dir: 'up' | 'down' | 'top' | 'bottom') {
  const by = Math.round(window.innerHeight * 0.75);
  if (dir === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
  else if (dir === 'bottom') window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
  else window.scrollBy({ top: dir === 'down' ? by : -by, behavior: 'smooth' });
}

// ---------- Синхронізація з мишкою: з чим людина зараз працює ----------

let lastForm: HTMLFormElement | null = null;
let lastField = '';
let lastClick = '';
let lastSubmitAt = 0;

function outsideKira(t: EventTarget | null): t is HTMLElement {
  return t instanceof HTMLElement && !t.closest('[data-kira]');
}

// Назва форми: заголовок поруч (картка, діалог) або назва кнопки «Зберегти …»
function formTitle(form: HTMLFormElement): string {
  const own = form.getAttribute('aria-label') || form.querySelector('legend, h1, h2, h3')?.textContent;
  if (clean(own)) return clean(own, 80);
  let p: HTMLElement | null = form.parentElement;
  for (let i = 0; p && i < 5; i++, p = p.parentElement) {
    const h = p.querySelector('h1, h2, h3, [role=dialog] [id$=title]');
    if (h && clean(h.textContent)) return clean(h.textContent, 80);
  }
  const btn = form.querySelector<HTMLElement>('button[type=submit], button:not([type])');
  return btn ? clean(btn.innerText, 80) : 'форма';
}

// Назва поля для озвучення: «Джерело *» → «Джерело»
export function fieldName(el: HTMLElement): string {
  return labelOf(el).replace(/\s*\*\s*$/, '').replace(/[:*]+$/, '').trim() || 'без назви';
}

function isEmpty(el: Element): boolean {
  if (el instanceof HTMLInputElement) {
    if (el.type === 'checkbox' || el.type === 'radio') {
      if (el.type === 'radio' && el.name && el.form) return !Array.from(el.form.querySelectorAll<HTMLInputElement>(`input[type=radio][name="${CSS.escape(el.name)}"]`)).some((r) => r.checked);
      return !el.checked;
    }
    if (el.type === 'file') return !el.files?.length;
    return !el.value.trim();
  }
  if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return !el.value.trim();
  return false;
}

// Незаповнені обов'язкові поля форми (лише ті, що видно)
export function missingRequired(form: HTMLFormElement): string[] {
  const names: string[] = [];
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) continue;
    if (!el.required || el.disabled || !visible(el)) continue;
    if (!isEmpty(el)) continue;
    const n = fieldName(el);
    if (!names.includes(n)) names.push(n);
  }
  return names;
}

export function missingText(names: string[]): string {
  return names.length === 1 ? `Не заповнене поле «${names[0]}».` : `Не заповнені поля: ${names.map((n) => `«${n}»`).join(', ')}.`;
}

// Форма, з якою людина працює: остання, де вона щось вводила, інакше єдина видима форма зі «Зберегти»
function activeForm(hint?: string | null): HTMLFormElement | null {
  const forms = Array.from(document.querySelectorAll<HTMLFormElement>('form')).filter((f) => !f.closest('[data-kira]') && visible(f) && f.method !== 'get');
  if (hint) {
    let best: HTMLFormElement | null = null;
    let score = 0;
    for (const f of forms) {
      const s = similarity(hint, formTitle(f));
      if (s > score) {
        score = s;
        best = f;
      }
    }
    if (best && score >= 0.5) return best;
  }
  if (lastForm && lastForm.isConnected && visible(lastForm)) return lastForm;
  const withSave = forms.filter((f) => Array.from(f.querySelectorAll<HTMLElement>('button')).some((b) => /зберег|створ|додати|надісл|застосув|готово/i.test(b.innerText)));
  return withSave.length === 1 ? withSave[0] : forms.length === 1 ? forms[0] : null;
}

export function activeContext(): { form?: string; field?: string; lastClick?: string } | undefined {
  const ctx: { form?: string; field?: string; lastClick?: string } = {};
  // Поле й форма — лише якщо людина ще на тій самій сторінці
  if (lastForm?.isConnected) {
    ctx.form = formTitle(lastForm);
    if (lastField) ctx.field = lastField;
  }
  if (lastClick) ctx.lastClick = lastClick;
  return Object.keys(ctx).length ? ctx : undefined;
}

// «Збережи / збережи зміни»: перевіряємо обов'язкові поля і натискаємо кнопку збереження форми
export function submitActiveForm(hint?: string | null): { error?: string; missing?: string[]; saved?: string } {
  const form = activeForm(hint);
  if (!form) {
    // Кнопка «Зберегти» без форми (діалоги, налаштування)
    const btn = Array.from(document.querySelectorAll<HTMLElement>('button')).filter((b) => outsideKira(b) && visible(b)).find((b) => /^зберегти/i.test(clean(b.innerText)));
    if (btn) {
      clickElement(btn);
      return { saved: clean(btn.innerText) };
    }
    return { error: 'Не бачу на цій сторінці форми, яку можна зберегти.' };
  }
  const missing = missingRequired(form);
  if (missing.length) {
    const first = Array.from(form.elements).find((el) => el instanceof HTMLElement && (el as HTMLInputElement).required && isEmpty(el)) as HTMLElement | undefined;
    if (first) {
      first.scrollIntoView({ block: 'center', behavior: 'smooth' });
      first.focus({ preventScroll: true });
      highlightElement(first);
    }
    return { missing };
  }
  const submit = form.querySelector<HTMLElement>('button[type=submit], button:not([type]), input[type=submit]');
  if (submit && visible(submit)) submit.click();
  else form.requestSubmit();
  return { saved: formTitle(form) };
}

// Підсвітити елемент (гід по сайту: «ось кнопка “Додати кандидата”»)
export function highlightElement(el: HTMLElement, ms = 5000) {
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.remove('kira-highlight');
  void el.offsetWidth; // перезапуск анімації
  el.classList.add('kira-highlight');
  window.setTimeout(() => el.classList.remove('kira-highlight'), ms);
}

// Стежимо за мишкою/клавіатурою (без KIRA) і за незаповненими полями при збереженні.
// onMissing — коли браузер не дав зберегти форму через порожні обов'язкові поля;
// onError — коли після збереження з'явилось повідомлення про помилку.
export function watchUser(onMissing: (names: string[]) => void, onError: (text: string) => void): () => void {
  const onFocus = (e: Event) => {
    if (!outsideKira(e.target)) return;
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement) {
      if (t.form) lastForm = t.form;
      lastField = fieldName(t);
    }
  };
  const onClick = (e: Event) => {
    if (!outsideKira(e.target)) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>(SELECTOR);
    if (el) {
      lastClick = labelOf(el);
      const f = el.closest('form');
      if (f) lastForm = f;
    }
  };
  let pend: string[] = [];
  let timer = 0;
  const onInvalid = (e: Event) => {
    if (!outsideKira(e.target)) return;
    const n = fieldName(e.target as HTMLElement);
    if (!pend.includes(n)) pend.push(n);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const names = pend;
      pend = [];
      if (names.length) onMissing(names);
    }, 150);
  };
  // Форми з noValidate браузер не перевіряє — самі дивимось, які обов'язкові поля порожні,
  // і називаємо всі одразу (сервер показав би лише першу помилку)
  const onSubmit = (e: Event) => {
    if (!outsideKira(e.target) || !(e.target instanceof HTMLFormElement)) return;
    lastForm = e.target;
    const missing = e.target.noValidate ? missingRequired(e.target) : [];
    if (missing.length) {
      lastSubmitAt = 0;
      onMissing(missing);
    } else lastSubmitAt = Date.now();
  };
  // Помилка після збереження (сервер не прийняв: «Вкажіть джерело», «Такий кандидат уже є»)
  const mo = new MutationObserver((records) => {
    if (Date.now() - lastSubmitAt > 8000) return;
    for (const r of records) {
      for (const n of Array.from(r.addedNodes)) {
        if (!(n instanceof HTMLElement) || n.closest('[data-kira]')) continue;
        const alert = n.matches('[role=alert]') ? n : n.querySelector<HTMLElement>('[role=alert]');
        const txt = clean(alert?.innerText, 200);
        if (txt) {
          lastSubmitAt = 0;
          onError(txt);
          return;
        }
      }
    }
  });
  document.addEventListener('focusin', onFocus, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('invalid', onInvalid, true);
  document.addEventListener('submit', onSubmit, true);
  mo.observe(document.body, { childList: true, subtree: true });
  return () => {
    document.removeEventListener('focusin', onFocus, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('invalid', onInvalid, true);
    document.removeEventListener('submit', onSubmit, true);
    mo.disconnect();
    window.clearTimeout(timer);
  };
}
