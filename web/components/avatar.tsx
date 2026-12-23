// Кружечок користувача: фото або ініціали
const COLORS = ['#4f5bd5', '#8b5cf6', '#38a3f1', '#6d28d9', '#e879a6', '#3fbfb0', '#f27b4f', '#86c06c'];

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

export function Avatar({ id, name, version, size = 32, className = '', kind = 'user' }: { id: string; name: string; version?: string | null; size?: number; className?: string; kind?: 'user' | 'candidate' }) {
  const style = { width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.38)) };
  if (version) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/${kind === 'candidate' ? 'candidate-photo' : 'avatar'}/${id}?v=${encodeURIComponent(version)}`}
        loading="lazy"
        decoding="async"
        alt={name}
        title={name}
        style={style}
        className={`shrink-0 rounded-full object-cover ring-2 ring-white ${className}`}
      />
    );
  }
  const color = COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
  return (
    <span
      title={name}
      aria-hidden
      style={{ ...style, backgroundColor: color }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-[#fff] ring-2 ring-white ${className}`}
    >
      {initials(name)}
    </span>
  );
}
