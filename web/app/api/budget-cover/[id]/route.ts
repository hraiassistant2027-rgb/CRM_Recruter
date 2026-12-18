import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requirePermission } from '@/lib/auth';

// Фото-обкладинка картки івенту в «Бюджеті на підбір» — для тих, хто веде бюджет
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
  await requirePermission('budget.manage');
  const supabase = await createClient();
  const { data } = await supabase.from('growth_projects').select('cover_path, cover_mime').eq('id', id).maybeSingle<{ cover_path: string | null; cover_mime: string | null }>();
  if (!data?.cover_path || !/^image\/(png|jpeg|webp)$/.test(data.cover_mime ?? '')) return new NextResponse(null, { status: 404 });
  const { data: blob } = await createAdminClient().storage.from('budget').download(data.cover_path);
  if (!blob) return new NextResponse(null, { status: 404 });
  return new NextResponse(blob, {
    headers: {
      'Content-Type': data.cover_mime!,
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
