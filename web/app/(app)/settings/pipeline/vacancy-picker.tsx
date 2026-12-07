'use client';
import { useRouter } from 'next/navigation';
import { CATEGORY_LABELS } from '@/lib/vacancies';

// Вибір, для чого налаштовуються етапи: загальний набір чи конкретна вакансія
export function VacancyPicker({ value, vacancies }: { value: string; vacancies: { id: string; title: string; status: string }[] }) {
  const router = useRouter();
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-semibold">Для якої вакансії налаштовуємо етапи?</span>
      <select
        value={value}
        onChange={(e) => {
          const val = e.target.value;
          if (!val) router.push('/settings/pipeline');
          else if (val.startsWith('cat:')) router.push(`/settings/pipeline?category=${val.slice(4)}`);
          else router.push(`/settings/pipeline?vacancy=${val}`);
        }}
        className="w-full max-w-xl rounded-xl border border-field-line bg-field px-3 py-2.5 text-sm"
      >
        <option value="">Усі вакансії — загальний набір етапів</option>
        <optgroup label="Шаблони категорій (для нових вакансій)">
          {Object.entries(CATEGORY_LABELS).map(([code, label]) => (
            <option key={code} value={`cat:${code}`}>
              Шаблон: {label}
            </option>
          ))}
        </optgroup>
        <optgroup label="Конкретна вакансія">
        {vacancies.map((v) => (
          <option key={v.id} value={v.id}>
            {v.title}
            {v.status === 'on_hold' ? ' (призупинена)' : ''}
          </option>
        ))}
        </optgroup>
      </select>
    </label>
  );
}
