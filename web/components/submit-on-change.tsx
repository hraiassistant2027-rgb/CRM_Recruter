'use client';
import type { InputHTMLAttributes } from 'react';

// Прапорець фільтра, який одразу застосовує фільтр (відправляє форму) — без натискання «Знайти»
export function SubmitOnChangeCheckbox(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'>) {
  return <input {...props} type="checkbox" onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}
