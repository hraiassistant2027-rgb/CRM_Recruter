'use client';
import { useRouter } from 'next/navigation';

// Вибір, для чого налаштовуються етапи: загальний набір чи конкретна вакансія
export function VacancyPicker({ value, vacancies }: { value: string; vacancies: { id: string; title: string; status: string }[] }) {
  const router = useRouter();
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-semibold">Для якої вакансії налаштовуємо етапи?</span>
      <select
        value={value}
        onChange={(e) => router.push(e.target.value ? `/settings/pipeline?vacancy=${e.target.value}` : '/settings/pipeline')}
        className="w-full max-w-xl rounded-xl border border-field-line bg-field px-3 py-2.5 text-sm"
      >
        <option value="">Усі вакансії — загальний набір етапів</option>
        {vacancies.map((v) => (
          <option key={v.id} value={v.id}>
            {v.title}
            {v.status === 'on_hold' ? ' (призупинена)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}
