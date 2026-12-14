import { redirect } from 'next/navigation';

// /sections без назви групи — на головну, щоб не було сторінки 404
export default function SectionsIndex() {
  redirect('/');
}
