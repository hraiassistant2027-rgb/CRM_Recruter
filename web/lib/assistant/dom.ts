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
