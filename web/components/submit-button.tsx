'use client';
import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui';

// onClick — щоб кілька кнопок однієї форми передавали різну дію (напр. «Погодити» / «Відхилити»)
export function SubmitButton({ children, pendingText, variant, className, onClick }: {
  children: React.ReactNode;
  pendingText?: string;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  className?: string;
  onClick?: () => void;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} variant={variant} className={className} onClick={onClick}>
      {pending ? (pendingText ?? 'Зачекайте…') : children}
    </Button>
  );
}
