import { createClient } from '@/lib/supabase/server';
import { visibleMenu, type MenuItemRow, type Permissions } from '@/lib/permissions';

// Пункти головного меню, доступні користувачу (з бази menu_items)
export async function loadMenu(permissions: Permissions) {
  const supabase = await createClient();
  const { data } = await supabase
    .from('menu_items')
    .select('id, parent_id, name, icon, sort_order, target_type, target_ref, required_permission, admin_only, is_visible')
    .order('sort_order');
  return visibleMenu((data ?? []) as MenuItemRow[], permissions);
}
