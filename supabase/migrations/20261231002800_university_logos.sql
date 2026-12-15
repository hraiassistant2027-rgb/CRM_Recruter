-- «Вузи на контакті»: логотип навчального закладу (показується маленьким значком поруч із назвою)
alter table public.universities
  add column logo_path text check (logo_path is null or char_length(logo_path) <= 500),
  add column logo_updated_at timestamptz;
