import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

// Фото або логотип вузу — лише для тих, хто увійшов у CRM
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
  const supabase = await createClient();
  // ?logo=1 — логотип замість фото
  const col = req.nextUrl.searchParams.get('logo') === '1' ? 'logo_path' : 'photo_path';
  const { data: u } = await supabase.from('universities').select(col).eq('id', id).maybeSingle();
  const path = (u as Record<string, string | null> | null)?.[col];
  if (!path) return new NextResponse(null, { status: 404 });
  const { data: blob } = await createAdminClient().storage.from('avatars').download(path);
  if (!blob) return new NextResponse(null, { status: 404 });
  const ext = path.split('.').pop();
  return new NextResponse(blob, {
    headers: {
      'Content-Type': ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg',
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
