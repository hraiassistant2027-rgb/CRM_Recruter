import { appUrl } from '@/lib/env';
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { RESUME_TYPES, uuidSchema } from '@/lib/validation';
import { resumeDisplayName } from '@/lib/resume-parse';
import { withHistory } from '@/lib/resume-history';
import { loadCandidateHistory } from '@/lib/resume-history-load';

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

  const { data: doc } = await supabase
    .from('documents')
    .select('id, candidate_id, storage_bucket, storage_path, original_name, mime_type, created_at, deleted_at, preview_path')
    .eq('id', id)
    .maybeSingle();
  if (!doc || doc.deleted_at) return new NextResponse('Файл не знайдено або немає доступу', { status: 404 });

  let fileName = doc.original_name as string;
  let candidateName: string | null = null;
  if (doc.candidate_id) {
    const [{ data: candidate }, { data: siblings }] = await Promise.all([
      supabase.from('candidates').select('full_name').eq('id', doc.candidate_id).maybeSingle(),
      supabase.from('documents').select('id, created_at').eq('candidate_id', doc.candidate_id).is('deleted_at', null).order('created_at'),
    ]);
    // Номер (2), (3) — лише для кількох файлів, завантажених того самого дня
    const day = (v: string) => String(v).slice(0, 10);
    const sameDay = (siblings ?? []).filter((s: { id: string; created_at: string }) => day(s.created_at) === day(doc.created_at));
    const index = Math.max(1, sameDay.findIndex((s: { id: string }) => s.id === doc.id) + 1);
    if (candidate) candidateName = candidate.full_name;
    if (candidate) fileName = resumeDisplayName(candidate.full_name, doc.original_name, index, doc.created_at);
  }

  const download = request.nextUrl.searchParams.get('download') === '1';
  const withNotes = download && request.nextUrl.searchParams.get('history') !== '0';
  // PDF-копія Word-документа для перегляду в оригінальному вигляді
  const preview = !download && request.nextUrl.searchParams.get('preview') === '1' && doc.preview_path;
  // Старий .doc змінити не можна — для завантаження з історією беремо його PDF-копію, якщо вона є
  const origExt = String(doc.original_name).split('.').pop()?.toLowerCase() ?? '';
  const docAsPdf = withNotes && candidateName !== null && origExt === 'doc' && !!doc.preview_path;
  const admin = createAdminClient();
  const { data: blob, error } = await admin.storage.from(doc.storage_bucket).download(preview || docAsPdf ? doc.preview_path! : doc.storage_path);
  if (error || !blob) return new NextResponse('Не вдалося відкрити файл', { status: 502 });
  if (preview) fileName = fileName.replace(/\.[a-z0-9]+$/i, '.pdf');

  let file: Blob = blob;
  let edited: Uint8Array | null = null;
  if (withNotes && candidateName !== null && doc.candidate_id) {
    const history = await loadCandidateHistory(supabase, doc.candidate_id);
    const srcExt = docAsPdf ? 'pdf' : origExt;
    const out = history.length ? await withHistory(new Uint8Array(await blob.arrayBuffer()), srcExt, candidateName, history) : null;
    if (out) {
      edited = out.bytes;
      fileName = fileName.replace(/\.[a-z0-9]+$/i, `.${out.ext}`);
    } else if (docAsPdf) {
      // не вдалося дописати — віддаємо оригінальний .doc
      const { data: orig } = await admin.storage.from(doc.storage_bucket).download(doc.storage_path);
      if (!orig) return new NextResponse('Не вдалося відкрити файл', { status: 502 });
      file = orig;
    }
  }
  await supabase.rpc('log_event', {
    p_action: download ? 'download_file' : 'view_file',
    p_entity: 'documents',
    p_entity_id: doc.id,
    p_details: null,
  });

  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  const type = RESUME_TYPES[ext] ?? 'application/octet-stream';
  const asciiName = `resume.${ext || 'bin'}`;
  return new NextResponse(edited ? (edited as BodyInit) : file.stream(), {
    headers: {
      'Content-Type': type === 'text/plain' ? 'text/plain; charset=utf-8' : type,
      'Content-Length': String(edited ? edited.byteLength : file.size),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    },
  });
}
