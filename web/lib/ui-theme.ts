// Теми оформлення CRM (зберігаються в cookie браузера)
export const UI_COOKIE = 'kt_ui';
export const UI_THEMES = [
  { code: 'classic', name: 'Класична', note: 'кольори просторів KAN і Home Talent', swatch: ['#f2f3f6', '#344a73', '#a59266'] },
  { code: 'neo', name: 'Неоморфізм', note: 'сіро-блакитна, об’ємні модулі, помаранчевий акцент', swatch: ['#e8edf4', '#f4f7fb', '#f6a03a'] },
  { code: 'carbon', name: 'Графіт', note: 'темна неоморфна: графіт, опуклі кнопки, червоно-помаранчевий', swatch: ['#232528', '#2d3035', '#f0531c'] },
  { code: 'carbonblue', name: 'Графіт блу', note: 'темна неоморфна: графіт і темно-синій акцент шапки KAN', swatch: ['#232528', '#2d3035', '#134a6d'] },
  { code: 'gold', name: 'Чорне золото', note: 'темна, чорний і жовтий', swatch: ['#0d0d0f', '#17171a', '#f5c518'] },
  { code: 'night', name: 'Нічне сяйво', note: 'темна, синій і фіолетовий неон', swatch: ['#0a0f2e', '#151b48', '#7c5cff'] },
  { code: 'sun', name: 'Сонячна', note: 'світла, білий і жовтий', swatch: ['#f4f4f2', '#ffffff', '#f6c400'] },
  { code: 'sand', name: 'Пісочна', note: 'світла: беж і золото; KAN — темно-синій, Home Talent — зелений', swatch: ['#f3ece1', '#23402f', '#e8b84a'] },
  { code: 'faina', name: 'KAN Преміум', note: 'крем, темно-синє меню, золото; Home Talent — смарагд', swatch: ['#f9f4ec', '#1c2840', '#e0bc7c'] },
  { code: 'emerald', name: 'Смарагд', note: 'темна, бірюзовий', swatch: ['#05191c', '#0b2427', '#14c2ad'] },
] as const;
export type UiTheme = (typeof UI_THEMES)[number]['code'];
export const uiThemeOf = (v: string | undefined): UiTheme | null =>
  v && v !== 'classic' && UI_THEMES.some((t) => t.code === v) ? (v as UiTheme) : null;
