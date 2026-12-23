import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

// Фото користувача CRM — лише для тих, хто увійшов у CRM
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims?.sub) return new NextResponse(null, { status: 401 });
  const { data: p } = await supabase.from('profiles').select('avatar_path').eq('id', id).maybeSingle();
  const path = (p as { avatar_path: string | null } | null)?.avatar_path;
  if (!path) return new NextResponse(null, { status: 404 });
  const { data: blob } = await createAdminClient().storage.from('avatars').download(path);
  if (!blob) return new NextResponse(null, { status: 404 });
  const ext = path.split('.').pop();
  return new NextResponse(blob, {
    headers: {
      // Адреса містить ?v=дата зміни, тож нове фото має нову адресу
      'Content-Type': ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg',
      'Cache-Control': 'private, max-age=604800, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
