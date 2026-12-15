import { appUrl } from '@/lib/env';
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { loadResumeFile, RESUME_DOC_COLUMNS, type ResumeDoc } from '@/lib/resume-file';

// Видача файлу резюме через наш сайт: права перевіряє база (RLS documents),
// файл не має публічного посилання, кожне відкриття фіксується в журналі дій.
// Назва файлу — за ПІБ кандидата з картки.
// При завантаженні (?download=1) у кінець файлу дописується свіжа історія кандидата:
// нотатки та зміни статусів. Файл у сховищі лишається без змін.
// ?download=1&history=0 — «Оригінал резюме»: файл як є, без історії.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return new NextResponse('Not found', { status: 404 });

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return NextResponse.redirect(new URL('/login', appUrl()));

  const { data: doc } = await supabase.from('documents').select(RESUME_DOC_COLUMNS).eq('id', id).maybeSingle<ResumeDoc>();
  if (!doc || doc.deleted_at) return new NextResponse('Файл не знайдено або немає доступу', { status: 404 });

  const download = request.nextUrl.searchParams.get('download') === '1';
  const mode = download
    ? request.nextUrl.searchParams.get('history') !== '0'
      ? 'notes'
      : 'original'
    : request.nextUrl.searchParams.get('preview') === '1'
      ? 'preview'
      : 'view';
  const file = await loadResumeFile(supabase, doc, mode);
  if (!file) return new NextResponse('Не вдалося відкрити файл', { status: 502 });

  await supabase.rpc('log_event', {
    p_action: download ? 'download_file' : 'view_file',
    p_entity: 'documents',
    p_entity_id: doc.id,
    p_details: null,
  });

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const asciiName = `resume.${ext || 'bin'}`;
  return new NextResponse(file.body instanceof Uint8Array ? (file.body as BodyInit) : file.body.stream(), {
    headers: {
      'Content-Type': file.type === 'text/plain' ? 'text/plain; charset=utf-8' : file.type,
      'Content-Length': String(file.size),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    },
  });
}
