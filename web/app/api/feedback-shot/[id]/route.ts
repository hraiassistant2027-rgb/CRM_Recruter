import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

// Скрін доробки з приватного сховища: лише суперадміну або автору (перевірка через RLS)
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
  const supabase = await createClient();
  const { data } = await supabase.from('feedback_items').select('screenshot_path').eq('id', id).maybeSingle();
  const path = (data as { screenshot_path: string | null } | null)?.screenshot_path;
  if (!path) return new NextResponse(null, { status: 404 });
  const { data: blob } = await createAdminClient().storage.from('feedback').download(path);
  if (!blob) return new NextResponse(null, { status: 404 });
  const type = path.endsWith('.png') ? 'image/png' : path.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  return new NextResponse(blob, {
    headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' },
  });
}
