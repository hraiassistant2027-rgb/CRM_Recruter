-- Очищення тестової бази. Одна транзакція: якщо будь-яка перевірка не пройде — нічого не зміниться.
-- Змінна del_projects: on | off (чи видаляти довідник «Проекти»).
\set ON_ERROR_STOP on
begin;
create temp table _keep as select
  (select count(*) from public.students) students,
  (select count(*) from public.universities) unis,
  (select count(*) from public.university_contacts) uni_contacts,
  (select count(*) from public.learning_events) events,
  (select count(*) from public.learning_marks) marks,
  (select count(*) from public.learning_materials) materials,
  (select count(*) from public.growth_projects) gprojects,
  (select count(*) from public.profiles) profiles,
  (select count(*) from public.feedback_items) feedback;

update public.students set candidate_id = null where candidate_id is not null;
delete from public.job_board_applies;
delete from public.job_board_vacancies;
delete from public.email_messages;
delete from public.hr_handoffs;
delete from public.it_requests;
delete from public.adaptation_surveys;
delete from public.tasks;
delete from public.notes;
delete from public.interviews;            -- учасники й нагадування каскадом
delete from public.application_stage_history;
delete from public.talent_pool;
delete from public.applications;
delete from public.ad_publications;
delete from public.vacancy_hidden_stages;
delete from public.vacancies;
delete from public.records where candidate_id is not null;
delete from public.parse_results;
delete from public.documents;
delete from public.import_batches;
delete from public.candidates;           -- досвід, освіта, згоди, фото каскадом
update public.ad_invoices set legal_entity_id = null where legal_entity_id is not null;
delete from public.legal_entities;
\if :del_projects
delete from public.projects;
\endif
delete from public.notifications;
delete from public.recruiter_tasks t where not exists (select 1 from public.learning_marks m where m.task_id = t.id);
delete from public.onboarding_form_responses;
delete from public.events where entity in ('candidates','applications','vacancies','documents','email_messages','interviews','notes','records');
delete from app.push_sent;
set local app.allow_audit_purge = 'on';
delete from public.audit_log where entity in ('candidates','applications','vacancies','documents','email_messages','interviews',
  'notes','candidate_education','candidate_experience','consents','candidate_photos','hr_handoffs','it_requests','talent_pool',
  'adaptation_surveys','legal_entities','projects','records','tasks','interview_participants','job_board_applies','parse_results');

do $$
declare k record;
begin
  select * into k from _keep;
  if (select count(*) from public.students) <> k.students
     or (select count(*) from public.universities) <> k.unis
     or (select count(*) from public.university_contacts) <> k.uni_contacts
     or (select count(*) from public.learning_events) <> k.events
     or (select count(*) from public.learning_marks) <> k.marks
     or (select count(*) from public.learning_materials) <> k.materials
     or (select count(*) from public.growth_projects) <> k.gprojects
     or (select count(*) from public.profiles) <> k.profiles
     or (select count(*) from public.feedback_items) <> k.feedback then
    raise exception 'KEEP_CHECK_FAILED: щось із того, що треба залишити, змінилось';
  end if;
  if exists (select 1 from public.candidates) or exists (select 1 from public.vacancies)
     or exists (select 1 from public.applications) or exists (select 1 from public.legal_entities) then
    raise exception 'WIPE_CHECK_FAILED';
  end if;
  raise notice 'WIPE_OK students=% unis=% learning_events=%', k.students, k.unis, k.events;
end $$;
commit;
