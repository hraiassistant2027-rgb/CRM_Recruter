'use client';

// Анімований персонаж KIRA. У спокої — статичний кадр (10 КБ); коли слухає, думає чи говорить —
// анімація (WebP ~80 КБ, вантажиться лише коли відкрита панель).
export type KiraMood = 'idle' | 'listening' | 'thinking' | 'speaking';

export const KIRA_STILL = '/kira/kira-still.webp';
export const KIRA_ANIMATED = '/kira/kira.webp';

export function KiraFace({ mood, size = 112, animate = true }: { mood: KiraMood; size?: number; animate?: boolean }) {
  return (
    <div className={`kira-avatar kira-${mood}`} style={{ width: size, height: size }} aria-hidden>
      <span className="kira-ring" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {animate && <img src={KIRA_ANIMATED} alt="" className="kira-avatar-img kira-avatar-anim" width={size} height={size} decoding="async" />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={KIRA_STILL} alt="" className="kira-avatar-img kira-avatar-still" width={size} height={size} />
    </div>
  );
}
