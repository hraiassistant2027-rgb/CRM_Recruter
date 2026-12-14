import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

// Файл матеріалу курсу — лише для активних користувачів CRM (перевірка через RLS)
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
  const supabase = await createClient();
  const { data } = await supabase.from('learning_materials').select('file_path, file_name, mime_type').eq('id', id).maybeSingle();
  const m = data as { file_path: string | null; file_name: string | null; mime_type: string | null } | null;
  if (!m?.file_path) return new NextResponse(null, { status: 404 });
  const { data: blob } = await createAdminClient().storage.from('learning').download(m.file_path);
  if (!blob) return new NextResponse(null, { status: 404 });
  const name = m.file_name ?? 'file';
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return new NextResponse(blob, {
    headers: {
      'Content-Type': m.mime_type ?? 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
