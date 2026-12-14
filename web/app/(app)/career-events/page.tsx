import type { Metadata } from 'next';
import { EventsPage, type SP } from '../learning/events-page';

export const metadata: Metadata = { title: 'Кар’єрні заходи / Ярмарки вакансій' };

export default function CareerEventsPage({ searchParams }: { searchParams: Promise<SP> }) {
  return <EventsPage kind="career" searchParams={searchParams} />;
}
