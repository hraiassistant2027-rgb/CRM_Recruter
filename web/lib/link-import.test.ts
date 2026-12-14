import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
const { cleanUniversity } = await import('@/lib/link-import');

describe('cleanUniversity', () => {
  it('keeps valid fields, drops bad emails/links and nameless contacts', () => {
    const d = cleanUniversity(
      {
        name: ' КНУБА — Київський національний університет будівництва і архітектури ',
        short_name: 'КНУБА',
        website: 'не сайт',
        photo_url: 'https://knuba.edu.ua/photo.jpg',
        contacts: [
          { full_name: 'Олена Петренко', position: 'Центр кар’єри', phone: '+380 44 123 45 67', email: 'olena@knuba' },
          { full_name: '' },
          'junk',
          { full_name: 'Іван Іванов', email: 'ivan@knuba.edu.ua' },
        ],
      },
      'https://www.knuba.edu.ua/contacts/',
    );
    expect(d).toMatchObject({ name: 'КНУБА — Київський національний університет будівництва і архітектури', website: 'https://www.knuba.edu.ua', photo_url: 'https://knuba.edu.ua/photo.jpg' });
    expect(d!.contacts).toEqual([
      { full_name: 'Олена Петренко', position: 'Центр кар’єри', phone: '+380 44 123 45 67', email: null, note: null },
      { full_name: 'Іван Іванов', position: null, phone: null, email: 'ivan@knuba.edu.ua', note: null },
    ]);
  });
  it('needs a name', () => {
    expect(cleanUniversity({ contacts: [] }, 'https://x.test')).toBeNull();
  });
});
