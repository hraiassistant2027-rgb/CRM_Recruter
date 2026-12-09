-- Меню: «Дашборд» українською і сталий порядок пунктів (раніше «Мої задачі» і «Календар» мали однаковий номер)
update public.menu_items set name = 'Дашборд' where target_type = 'system' and target_ref = 'dashboard' and name = 'Dashboard';
update public.menu_items m set sort_order = x.ord
from (values ('dashboard', 1), ('candidates', 2), ('resume_bank', 3), ('talent_pool', 4), ('cold_base', 5), ('students', 6),
             ('vacancies', 7), ('pipeline', 8), ('tasks', 9), ('calendar', 10), ('adaptation', 11), ('inbox', 12),
             ('recruiters', 13), ('reports', 14), ('templates', 15), ('settings', 16), ('builder', 17)) as x(ref, ord)
where m.target_type = 'system' and m.target_ref = x.ref;
