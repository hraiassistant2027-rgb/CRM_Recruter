import 'server-only';
import { googleFetch, type GoogleSession } from '@/lib/google';
import { norm, phoneTailVariants, phoneVariants, splitPhones, variants, words, type BankFilters } from '@/lib/bank-search';
export { norm, variants, words, splitPhones, phoneVariants, type BankFilters } from '@/lib/bank-search';

// Банк резюме: пошук по папці архіву на Google Диску. Google сам індексує текст PDF, Word
// і розпізнає текст у сканах, тому архів не потрібно копіювати в CRM.

const API = 'https://www.googleapis.com/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';
export const MAX_FOLDERS = 5000;

export type BankConfig = {
  folderId: string;
  folderName: string;
  driveId: string | null; // якщо архів — спільний диск
  folders: string[]; // папка архіву і всі її підпапки
  truncated: boolean;
  updatedAt: string;
};

export type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  createdTime?: string;
  size?: string;
  parents?: string[];
  webViewLink?: string;
};

export function folderIdFromLink(link: string): string | null {
  const s = link.trim();
  const m = s.match(/\/folders\/([A-Za-z0-9_-]{10,})/) ?? s.match(/[?&]id=([A-Za-z0-9_-]{10,})/) ?? s.match(/^([A-Za-z0-9_-]{10,})$/);
  return m ? m[1] : null;
}

// Екранування значень у запиті пошуку Google Диска
export function q(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

export async function resolveFolder(session: GoogleSession, folderId: string): Promise<{ id: string; name: string; driveId: string | null }> {
  const f = await googleFetch<{ id: string; name: string; mimeType: string; driveId?: string }>(
    session,
    `${API}/files/${encodeURIComponent(folderId)}?fields=id,name,mimeType,driveId&supportsAllDrives=true`,
  );
  if (f.mimeType !== FOLDER) throw new Error('Посилання веде не на папку');
  return { id: f.id, name: f.name, driveId: f.driveId && f.driveId === f.id ? f.driveId : null };
}

// Усі підпапки архіву (обхід у ширину, батчами по 30 батьківських папок)
export async function collectFolders(session: GoogleSession, rootId: string): Promise<{ folders: string[]; truncated: boolean }> {
  const all = [rootId];
  let frontier = [rootId];
  while (frontier.length && all.length < MAX_FOLDERS) {
    const next: string[] = [];
    for (let i = 0; i < frontier.length; i += 30) {
      const parents = frontier.slice(i, i + 30).map((id) => `${q(id)} in parents`).join(' or ');
      let pageToken: string | undefined;
      do {
        const params = new URLSearchParams({
          q: `mimeType = '${FOLDER}' and trashed = false and (${parents})`,
          fields: 'nextPageToken, files(id)',
          pageSize: '1000',
          supportsAllDrives: 'true',
          includeItemsFromAllDrives: 'true',
        });
        if (pageToken) params.set('pageToken', pageToken);
        const res = await googleFetch<{ files: { id: string }[]; nextPageToken?: string }>(session, `${API}/files?${params}`);
        next.push(...res.files.map((f) => f.id));
        pageToken = res.nextPageToken;
      } while (pageToken && all.length + next.length < MAX_FOLDERS);
    }
    all.push(...next);
    frontier = next;
  }
  return { folders: all.slice(0, MAX_FOLDERS), truncated: all.length >= MAX_FOLDERS };
}


const TYPES: Record<string, string> = {
  pdf: "mimeType = 'application/pdf'",
  word:
    "(mimeType = 'application/msword' or mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' or mimeType = 'application/vnd.google-apps.document' or mimeType = 'application/rtf')",
  image: "(mimeType contains 'image/')",
};

// ---------------------------------------------------------------------
// Слова запиту і варіанти написання
// ---------------------------------------------------------------------
export function buildQuery(f: BankFilters): string {
  const parts = ['trashed = false', `mimeType != '${FOLDER}'`];
  const fields = [f.text, f.position, f.city, ...f.skills.split(',')].map(splitPhones);
  // Номер телефону — у будь-якому записі: 066-942-43-47, 0669424347, +38 066 942 43 47
  for (const phone of [...new Set(fields.flatMap((x) => x.phones))].slice(0, 3)) {
    const any = (vs: string[]) => vs.map((v) => `fullText contains ${q(v)}`).join(' or ');
    const { tail, code } = phoneTailVariants(phone);
    parts.push(`(${any(phoneVariants(phone))} or ((${any(tail)}) and (${any(code)})))`);
  }
  const all = fields.flatMap((x) => words(x.rest));
  // Кожне слово має бути в резюме (у тексті або в назві файлу), у будь-якому порядку
  for (const w of [...new Set(all)].slice(0, 12)) {
    const vs = variants(w.slice(0, 60)).map((v) => `fullText contains ${q(v)}`);
    parts.push(vs.length > 1 ? `(${vs.join(' or ')})` : vs[0]);
  }
  for (const w of words(f.name).slice(0, 5)) {
    const vs = variants(w.slice(0, 60)).map((v) => `name contains ${q(v)}`);
    parts.push(vs.length > 1 ? `(${vs.join(' or ')})` : vs[0]);
  }
  if (f.type && TYPES[f.type]) parts.push(TYPES[f.type]);
  if (/^\d{4}-\d{2}-\d{2}$/.test(f.since)) parts.push(`modifiedTime >= '${f.since}T00:00:00'`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(f.until)) parts.push(`modifiedTime <= '${f.until}T23:59:59'`);
  return parts.join(' and ');
}

/** Службові файли, які не є резюме: тимчасові файли Word (~$…), LibreOffice (.~lock…), системні файли */
export function isJunk(name: string, size?: string): boolean {
  return /^~\$/.test(name) || /^\.~lock\./.test(name) || /^(thumbs\.db|desktop\.ini|\.ds_store)$/i.test(name) || (size !== undefined && Number(size) === 0);
}

/** Скільки слів запиту (ПІБ, «Будь-які слова», назва файлу) є в назві файлу — для сортування: спершу точні збіги */
export function nameScore(fileName: string, f: BankFilters): { hits: number; total: number } {
  const ws = [...new Set([...words(splitPhones(f.text).rest), ...words(f.name)])];
  const name = norm(fileName);
  const hits = ws.filter((w) => variants(w).some((v) => name.includes(norm(v)))).length;
  return { hits, total: ws.length };
}

const FIELDS = 'nextPageToken, files(id, name, mimeType, modifiedTime, createdTime, size, parents, webViewLink)';

// Папки поза архівом, які вже перевірено (на годину), — щоб не питати Диск щоразу
const outside = new Map<string, number>();
const OUTSIDE_TTL = 60 * 60 * 1000;

/**
 * Перевірка «файл лежить в архіві». Список папок архіву зберігається при підключенні, але нові
 * підпапки (наприклад, щойно завантажені) у ньому відсутні. Тому для невідомої папки піднімаємося
 * по батьківських папках до відомої папки архіву і запам'ятовуємо нові.
 */
function archiveChecker(session: GoogleSession, cfg: BankConfig) {
  const known = new Set(cfg.folders);
  const added: string[] = [];
  let lookups = 0;
  async function inArchive(id: string, depth = 0): Promise<boolean> {
    if (known.has(id)) return true;
    const until = outside.get(id);
    if ((until && until > Date.now()) || depth > 20 || lookups >= 80) return false;
    lookups++;
    let parents: string[] = [];
    try {
      const f = await googleFetch<{ id: string; parents?: string[] }>(session, `${API}/files/${encodeURIComponent(id)}?fields=id,parents&supportsAllDrives=true`);
      parents = f.parents ?? [];
    } catch {
      parents = [];
    }
    for (const p of parents) {
      if (await inArchive(p, depth + 1)) {
        known.add(id);
        added.push(id);
        return true;
      }
    }
    if (lookups < 80) outside.set(id, Date.now() + OUTSIDE_TTL);
    return false;
  }
  return { inArchive, added };
}

// Пошук у межах архіву. Для звичайної папки шукаємо по Диску і відбираємо файли з папок архіву;
// для спільного диска Google обмежує пошук самим диском.
export async function searchBank(
  session: GoogleSession,
  cfg: BankConfig,
  filters: BankFilters,
  pageToken?: string,
): Promise<{ files: (DriveFile & { nameHits: number; nameTotal: number })[]; nextPageToken: string | null; newFolders: string[] }> {
  const check = archiveChecker(session, cfg);
  const query = buildQuery(filters);
  const found: DriveFile[] = [];
  let token = pageToken;
  for (let round = 0; round < 6; round++) {
    const params = new URLSearchParams({ q: query, fields: FIELDS, pageSize: '100', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
    if (cfg.driveId) {
      params.set('corpora', 'drive');
      params.set('driveId', cfg.driveId);
    }
    if (!query.includes('fullText')) params.set('orderBy', 'modifiedTime desc');
    if (token) params.set('pageToken', token);
    const res = await googleFetch<{ files: DriveFile[]; nextPageToken?: string }>(session, `${API}/files?${params}`);
    for (const file of res.files) {
      if (isJunk(file.name, file.size)) continue;
      if (cfg.driveId || cfg.truncated) {
        found.push(file);
        continue;
      }
      for (const p of file.parents ?? []) {
        if (await check.inArchive(p)) {
          found.push(file);
          break;
        }
      }
    }
    token = res.nextPageToken;
    if (!token || found.length >= 40) break;
  }
  // Спершу файли, у назві яких є всі слова запиту, далі — часткові збіги, потім — збіги лише в тексті
  const files = found
    .map((f, i) => {
      const s = nameScore(f.name, filters);
      return { ...f, nameHits: s.hits, nameTotal: s.total, i };
    })
    .sort((a, b) => b.nameHits - a.nameHits || a.i - b.i)
    .map(({ i: _i, ...f }) => f);
  return { files, nextPageToken: token ?? null, newFolders: check.added };
}

// Завантаження файлу з Диска (Google Документи експортуються в PDF)
export async function downloadDriveFile(session: GoogleSession, fileId: string): Promise<{ name: string; bytes: Buffer; mimeType: string }> {
  const meta = await googleFetch<{ name: string; mimeType: string; size?: string }>(
    session,
    `${API}/files/${encodeURIComponent(fileId)}?fields=name,mimeType,size&supportsAllDrives=true`,
  );
  if (meta.size && Number(meta.size) > 20 * 1024 * 1024) throw new Error('Файл більший за 20 МБ');
  const isGoogleDoc = meta.mimeType === 'application/vnd.google-apps.document';
  const url = isGoogleDoc
    ? `${API}/files/${encodeURIComponent(fileId)}/export?mimeType=application/pdf`
    : `${API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${session.accessToken}` } });
  if (!res.ok) throw new Error(`Google Диск: HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const name = isGoogleDoc ? `${meta.name}.pdf` : meta.name;
  return { name, bytes, mimeType: isGoogleDoc ? 'application/pdf' : meta.mimeType };
}
