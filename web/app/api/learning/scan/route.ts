import { NextResponse, after, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { runLearningScan } from '@/lib/learning-scan';

export const dynamic = 'force-dynamic';
export const maxDuration = 900;

// Автопошук заходів «Розвиток і комунікації». Викликає база (pg_cron пн і чт) з секретним токеном.
// Відповідаємо одразу, а сам пошук (кілька хвилин) іде у фоні.
export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!token) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const { data, error } = await createAdminClient().rpc('learning_scan_begin', { p_token: token, p_min_minutes: 60 });
  if (error) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  if (!data) return NextResponse.json({ started: false });
  after(() => runLearningScan());
  return NextResponse.json({ started: true }, { status: 202 });
}
