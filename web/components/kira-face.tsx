'use client';

// Персонаж KIRA. Статичний кадр (11 КБ), а коли KIRA прийняла команду — один раз повертає голову
// й підморгує (WebP 50 КБ, програється один раз і зупиняється на спокійному кадрі).
export type KiraMood = 'idle' | 'listening' | 'thinking' | 'speaking' | 'sleeping';

export const KIRA_STILL = '/kira/kira-still.webp';
export const KIRA_WINK = '/kira/kira-wink.webp';
// Заплющені очі — KIRA «спить», коли не працює
export const KIRA_SLEEP = '/kira/kira-sleep.webp';

// play — лічильник прийнятих команд: кожне нове значення програє підморгування ще раз
export function KiraFace({ mood, play = 0, size = 112 }: { mood: KiraMood; play?: number; size?: number }) {
  return (
    <div className={`kira-avatar kira-${mood}`} style={{ width: size, height: size }} aria-hidden>
      <span className="kira-ring" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={mood === 'sleeping' ? KIRA_SLEEP : KIRA_STILL} alt="" className="kira-avatar-img kira-avatar-still" width={size} height={size} />
      {play > 0 && (
        // Новий src для кожної команди — інакше браузер не почне анімацію спочатку
        // eslint-disable-next-line @next/next/no-img-element
        <img key={play} src={`${KIRA_WINK}?n=${play}`} alt="" className="kira-avatar-img kira-avatar-anim" width={size} height={size} decoding="async" />
      )}
    </div>
  );
}
