'use client';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { BellOff, BellRing, Send } from 'lucide-react';
import { removePushSubscription, savePushSubscription, sendTestPush } from '@/app/(app)/push-actions';

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const k = sub.options?.applicationServerKey;
  if (!k) return true; // браузер не повідомляє ключ — вважаємо, що збігається
  const a = new Uint8Array(k);
  return a.length === key.length && a.every((v, i) => v === key[i]);
}

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIos = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = () =>
  typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);

async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  return navigator.serviceWorker.ready;
}

async function subscribe(vapidKey: string): Promise<PushSubscription> {
  const reg = await registration();
  const key = keyBytes(vapidKey);
  const old = await reg.pushManager.getSubscription();
  if (old && sameKey(old, key)) return old;
  if (old) await old.unsubscribe();
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

// На кожній сторінці CRM: реєструє service worker і тихо оновлює підписку, якщо сповіщення вже дозволені
export function PushSync({ vapidKey }: { vapidKey: string | null }) {
  useEffect(() => {
    if (!supported()) return;
    const run = async () => {
      if (!vapidKey || Notification.permission !== 'granted') {
        await registration();
        return;
      }
      const reg = await registration();
      const existing = await reg.pushManager.getSubscription();
      if (!existing) return; // користувач вимкнув сповіщення на цьому пристрої
      const sub = await subscribe(vapidKey);
      if (sessionStorage.getItem('kt-push-synced') === sub.endpoint) return;
      const r = await savePushSubscription(sub.toJSON(), navigator.userAgent);
      if (!r.error) sessionStorage.setItem('kt-push-synced', sub.endpoint);
    };
    const t = setTimeout(() => void run().catch(() => undefined), 2000);
    return () => clearTimeout(t);
  }, [vapidKey]);
  return null;
}

type State = 'loading' | 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on';

// Профіль: «Дозволити сповіщення» на цьому пристрої
export function PushSettings({ vapidKey }: { vapidKey: string | null }) {
  const [state, setState] = useState<State>('loading');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const refresh = useCallback(async () => {
    if (!supported()) return setState(isIos() && !standalone() ? 'ios-install' : 'unsupported');
    if (Notification.permission === 'denied') return setState('denied');
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    setState(sub && Notification.permission === 'granted' ? 'on' : 'off');
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const enable = () =>
    start(async () => {
      setMsg(null);
      if (!vapidKey) return setMsg({ ok: false, text: 'Сповіщення ще не налаштовані на сервері.' });
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        await refresh();
        return setMsg({ ok: false, text: 'Дозвіл не надано.' });
      }
      try {
        const sub = await subscribe(vapidKey);
        const r = await savePushSubscription(sub.toJSON(), navigator.userAgent);
        if (r.error) return setMsg({ ok: false, text: r.error });
        sessionStorage.setItem('kt-push-synced', sub.endpoint);
        setMsg({ ok: true, text: 'Готово! Нагадування приходитимуть на цей пристрій, навіть коли CRM закрита.' });
      } catch {
        setMsg({ ok: false, text: 'Браузер не дозволив підписку. Спробуйте ще раз.' });
      }
      await refresh();
    });

  const disable = () =>
    start(async () => {
      setMsg(null);
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removePushSubscription(sub.endpoint);
        await sub.unsubscribe();
      }
      sessionStorage.removeItem('kt-push-synced');
      await refresh();
      setMsg({ ok: true, text: 'Сповіщення на цьому пристрої вимкнено.' });
    });

  const test = () =>
    start(async () => {
      setMsg(null);
      const r = await sendTestPush();
      setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: `Надіслано на пристроїв: ${r.sent}. Сповіщення має з'явитися за кілька секунд.` });
    });

  const btn = 'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium disabled:opacity-50';
  return (
    <div className="space-y-3 text-sm">
      {state === 'loading' && <p className="text-ink-soft">Перевіряємо…</p>}
      {state === 'unsupported' && <p className="text-ink-soft">Цей браузер не підтримує сповіщення. Відкрийте CRM у Chrome, Edge або Safari.</p>}
      {state === 'ios-install' && (
        <p className="text-ink-soft">
          На iPhone сповіщення працюють лише у встановленій CRM (iOS 16.4 і новіші). Натисніть «Поділитися» → «На початковий екран», відкрийте CRM з іконки і поверніться сюди.
        </p>
      )}
      {state === 'denied' && (
        <p className="text-ink-soft">
          Сповіщення заблоковані в налаштуваннях браузера. Дозвольте їх для цього сайту (значок замка біля адреси або Налаштування телефона → Сповіщення) і оновіть сторінку.
        </p>
      )}
      {state === 'off' && (
        <button type="button" onClick={enable} disabled={pending} className={`${btn} bg-accent text-on-accent hover:bg-accent-strong`}>
          <BellRing className="h-4 w-4" aria-hidden /> Дозволити сповіщення
        </button>
      )}
      {state === 'on' && (
        <>
          <p className="font-medium text-ok">Сповіщення на цьому пристрої увімкнено.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={test} disabled={pending} className={`${btn} border border-line bg-white hover:bg-panel`}>
              <Send className="h-4 w-4" aria-hidden /> Надіслати перевірку
            </button>
            <button type="button" onClick={disable} disabled={pending} className={`${btn} text-ink-soft hover:bg-panel`}>
              <BellOff className="h-4 w-4" aria-hidden /> Вимкнути
            </button>
          </div>
        </>
      )}
      {msg && <p className={msg.ok ? 'text-ok' : 'text-danger'}>{msg.text}</p>}
    </div>
  );
}
