-- Студенти з ярмарок вакансій і заходів у навчальних закладах:
-- подія/джерело, дата анкети, месенджер, резюме, згода, курс «як вказано», зауваження
alter table public.students
  add column event         text check (event is null or length(event) <= 200),
  add column submitted_at  timestamptz,
  add column messenger     text check (messenger is null or length(messenger) <= 40),
  add column resume_url    text check (resume_url is null or (length(resume_url) <= 1000 and resume_url ~* '^https?://')),
  add column consent_given boolean not null default false,
  add column course_raw    text check (course_raw is null or length(course_raw) <= 100),
  add column remarks       text check (remarks is null or length(remarks) <= 2000);

comment on column public.students.event is 'Звідки контакт: ярмарок вакансій / захід у навчальному закладі (напр. «КНУБА, березень 2025»).';
comment on column public.students.course_raw is 'Курс так, як написав студент (якщо не число).';
comment on column public.students.remarks is 'Службові зауваження: можливий дубль, нестандартний телефон тощо.';

create index ix_students_event on public.students (workspace_id, event) where deleted_at is null;
