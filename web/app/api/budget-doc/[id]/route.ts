import { NextResponse, type NextRequest } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

// Документ бюджету (чек, рахунок, договір…). ?inline=1 — переглянути / надрукувати фото чи PDF у вкладці браузера.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
  await requirePermission('budget.manage');
  const supabase = await createClient();
  const { data } = await supabase.from('budget_documents').select('file_path, file_name, mime_type').eq('id', id).maybeSingle();
  const m = data as { file_path: string; file_name: string; mime_type: string | null } | null;
  if (!m?.file_path) return new NextResponse(null, { status: 404 });
  const { data: blob } = await createAdminClient().storage.from('budget').download(m.file_path);
  if (!blob) return new NextResponse(null, { status: 404 });
  const name = m.file_name || 'file';
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const inline = req.nextUrl.searchParams.get('inline') === '1' && /^(image\/(png|jpeg|webp)|application\/pdf)$/.test(m.mime_type ?? '');
  return new NextResponse(blob, {
    headers: {
      'Content-Type': m.mime_type ?? 'application/octet-stream',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
