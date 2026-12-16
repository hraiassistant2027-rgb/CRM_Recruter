import { FileText, Link2 } from 'lucide-react';
import { Card } from '@/components/ui';
import { fileSizeLabel, type LearningMaterial } from '@/lib/learning';
import { DeleteMaterialButton, MaterialForm } from '@/app/(app)/learning/client';

const ADDED = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Kyiv' });

// Матеріали заходу чи проєкту: список файлів і посилань + форма додавання
export function MaterialsCard({
  materials,
  who,
  userId,
  eventId,
  projectId,
  hint = 'Презентації, записи, конспекти, сертифікати — бачить уся команда',
}: {
  materials: LearningMaterial[];
  who: Map<string, string>;
  userId: string;
  eventId?: string;
  projectId?: string;
  hint?: string;
}) {
  return (
    <Card className="space-y-4 md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-ink">Матеріали</h2>
        <span className="text-sm text-ink-soft">{hint}</span>
      </div>
      {materials.length === 0 ? (
        <p className="text-sm text-ink-soft">Ще немає матеріалів. Додайте файл або посилання нижче.</p>
      ) : (
        <ul className="divide-y divide-line">
          {materials.map((m) => {
            const Icon = m.file_path ? FileText : Link2;
            const href = m.file_path ? `/api/learning-material/${m.id}` : m.url!;
            return (
              <li key={m.id} className="flex items-start gap-3 py-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-panel text-accent-strong">
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <a
                    href={href}
                    {...(m.file_path ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
                    className="font-semibold text-ink hover:text-accent-strong hover:underline"
                  >
                    {m.title}
                  </a>
                  <p className="text-xs text-ink-soft">
                    {m.file_path ? `${m.file_name} · ${fileSizeLabel(m.file_size)}` : m.url?.replace(/^https?:\/\/(www\.)?/, '').slice(0, 80)}
                    {' · '}
                    {m.created_by && who.get(m.created_by) ? `${who.get(m.created_by)}, ` : ''}
                    {ADDED.format(new Date(m.created_at))}
                  </p>
                  {m.note && <p className="mt-1 text-sm text-ink">{m.note}</p>}
                </div>
                {m.created_by === userId && <DeleteMaterialButton id={m.id} />}
              </li>
            );
          })}
        </ul>
      )}
      <details className="rounded-2xl bg-surface/60 p-4" open={materials.length === 0}>
        <summary className="cursor-pointer select-none text-sm font-semibold text-ink">Додати матеріал</summary>
        <div className="mt-3">
          <MaterialForm eventId={eventId} projectId={projectId} />
        </div>
      </details>
    </Card>
  );
}
