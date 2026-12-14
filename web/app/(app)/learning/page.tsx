import type { Metadata } from 'next';
import { EventsPage, type SP } from './events-page';

export const metadata: Metadata = { title: 'Навчання HR/Рекрутмент' };

export default function LearningPage({ searchParams }: { searchParams: Promise<SP> }) {
  return <EventsPage kind="training" searchParams={searchParams} />;
}
