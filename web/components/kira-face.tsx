'use client';
// Обличчя KIRA: «оживає» під час розмови — слухає (хвилі), думає (очі бігають), говорить (рот рухається)
export type KiraMood = 'idle' | 'listening' | 'thinking' | 'speaking';

export function KiraFace({ mood, size = 88 }: { mood: KiraMood; size?: number }) {
  return (
    <div className={`kira-face kira-${mood}`} style={{ width: size, height: size }} aria-hidden>
      <span className="kira-wave" />
      <span className="kira-wave kira-wave-2" />
      <svg viewBox="0 0 100 100" className="kira-orb">
        <defs>
          <radialGradient id="kira-g" cx="35%" cy="30%" r="75%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
            <stop offset="35%" stopColor="var(--kira-c1, #8fb3ff)" />
            <stop offset="100%" stopColor="var(--kira-c2, #5b4bd6)" />
          </radialGradient>
        </defs>
        <circle cx="50" cy="50" r="46" fill="url(#kira-g)" />
        <ellipse cx="30" cy="62" rx="7" ry="4" fill="#ff8fb1" opacity="0.45" />
        <ellipse cx="70" cy="62" rx="7" ry="4" fill="#ff8fb1" opacity="0.45" />
        <g className="kira-eyes">
          <ellipse className="kira-eye" cx="37" cy="46" rx="5" ry="7" fill="#1d1b3a" />
          <ellipse className="kira-eye" cx="63" cy="46" rx="5" ry="7" fill="#1d1b3a" />
          <circle cx="39" cy="43" r="1.8" fill="#fff" />
          <circle cx="65" cy="43" r="1.8" fill="#fff" />
        </g>
        <path className="kira-smile" d="M40 63 Q50 71 60 63" stroke="#1d1b3a" strokeWidth="3" fill="none" strokeLinecap="round" />
        <ellipse className="kira-mouth" cx="50" cy="66" rx="6" ry="4.5" fill="#1d1b3a" />
      </svg>
    </div>
  );
}
