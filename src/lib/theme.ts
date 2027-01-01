export const THEME_COOKIE = 'gbc_theme';
export type Theme = 'auto' | 'light' | 'dark';
export const themeFrom = (value: string | undefined): Theme => (value === 'light' || value === 'dark' ? value : 'auto');
