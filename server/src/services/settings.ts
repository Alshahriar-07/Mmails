import type { RowDataPacket } from 'mysql2';
import { execute, parseJsonColumn, queryOne } from '../db/pool';
import { config } from '../config/env';
import { DEFAULT_CATEGORY_ORDER, CATEGORIES, type Category } from '../lib/types';

export const ACCENTS = ['blue', 'indigo', 'violet', 'teal', 'green', 'rose'] as const;
export type Accent = (typeof ACCENTS)[number];

export interface UserSettings {
  theme: 'light' | 'dark' | 'system';
  accent: Accent;
  textSize: 'small' | 'default' | 'large';
  density: 'comfortable' | 'compact';
  pageSize: number;
  defaultCategory: Category;
  categoryOrder: Category[];
  categoryVisibility: Record<Category, boolean>;
  senderGrouping: boolean;
  showUnreadCounts: boolean;
  otpPopupEnabled: boolean;
  otpWindowMinutes: number;
  otpCopyConfirmation: boolean;
  otpSuppressMinutes: number;
  remoteImages: 'block' | 'ask' | 'allow';
  notificationsInApp: boolean;
  notificationsBrowser: boolean;
  notificationsCategories: Category[];
  analyticsEnabled: boolean;
  syncPollEnabled: boolean;
  reducedMotion: boolean;
}

interface SettingsRow extends RowDataPacket {
  user_id: string;
  theme: UserSettings['theme'];
  accent: string;
  text_size: UserSettings['textSize'];
  density: UserSettings['density'];
  page_size: number;
  default_category: Category;
  category_order: unknown;
  category_visibility: unknown;
  sender_grouping: number;
  show_unread_counts: number;
  otp_popup_enabled: number;
  otp_window_minutes: number;
  otp_copy_confirmation: number;
  otp_suppress_minutes: number;
  remote_images: UserSettings['remoteImages'];
  notifications_in_app: number;
  notifications_browser: number;
  notifications_categories: unknown;
  analytics_enabled: number;
  sync_poll_enabled: number;
  reduced_motion: number;
}

const DEFAULT_VISIBILITY: Record<Category, boolean> = {
  inbox: true,
  auth: true,
  channels: true,
  github: true,
  others: true,
};

export function defaultSettings(): UserSettings {
  return {
    theme: 'system',
    accent: 'blue',
    textSize: 'default',
    density: 'comfortable',
    pageSize: 25,
    defaultCategory: 'inbox',
    categoryOrder: [...DEFAULT_CATEGORY_ORDER],
    categoryVisibility: { ...DEFAULT_VISIBILITY },
    senderGrouping: true,
    showUnreadCounts: true,
    otpPopupEnabled: true,
    otpWindowMinutes: config.otp.recentWindowMinutes,
    otpCopyConfirmation: true,
    otpSuppressMinutes: 30,
    remoteImages: 'block',
    notificationsInApp: true,
    notificationsBrowser: false,
    notificationsCategories: ['auth'],
    analyticsEnabled: false,
    syncPollEnabled: true,
    reducedMotion: false,
  };
}

function normalizeCategoryList(value: unknown): Category[] {
  const list = parseJsonColumn<unknown>(value, []);
  const items = Array.isArray(list) ? list.filter((item): item is Category => CATEGORIES.includes(item as Category)) : [];
  for (const category of DEFAULT_CATEGORY_ORDER) {
    if (!items.includes(category)) items.push(category);
  }
  return items;
}

function normalizeVisibility(value: unknown): Record<Category, boolean> {
  const parsed = parseJsonColumn<Record<string, unknown>>(value, {});
  const result: Record<Category, boolean> = { ...DEFAULT_VISIBILITY };
  for (const category of CATEGORIES) {
    if (typeof parsed[category] === 'boolean') result[category] = parsed[category] as boolean;
  }
  return result;
}

export function rowToSettings(row: SettingsRow): UserSettings {
  return {
    theme: row.theme,
    accent: (ACCENTS as readonly string[]).includes(row.accent) ? (row.accent as Accent) : 'blue',
    textSize: row.text_size,
    density: row.density,
    pageSize: Number(row.page_size),
    defaultCategory: row.default_category,
    categoryOrder: normalizeCategoryList(row.category_order),
    categoryVisibility: normalizeVisibility(row.category_visibility),
    senderGrouping: Boolean(row.sender_grouping),
    showUnreadCounts: Boolean(row.show_unread_counts),
    otpPopupEnabled: Boolean(row.otp_popup_enabled),
    otpWindowMinutes: Number(row.otp_window_minutes),
    otpCopyConfirmation: Boolean(row.otp_copy_confirmation),
    otpSuppressMinutes: Number(row.otp_suppress_minutes),
    remoteImages: row.remote_images,
    notificationsInApp: Boolean(row.notifications_in_app),
    notificationsBrowser: Boolean(row.notifications_browser),
    notificationsCategories: normalizeCategoryList(row.notifications_categories),
    analyticsEnabled: Boolean(row.analytics_enabled),
    syncPollEnabled: Boolean(row.sync_poll_enabled),
    reducedMotion: Boolean(row.reduced_motion),
  };
}

export async function ensureSettings(userId: string): Promise<UserSettings> {
  const defaults = defaultSettings();
  await execute(
    `INSERT IGNORE INTO user_settings
      (user_id, theme, accent, text_size, density, page_size, default_category, category_order,
       category_visibility, otp_window_minutes, notifications_categories, sync_poll_enabled)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      defaults.theme,
      defaults.accent,
      defaults.textSize,
      defaults.density,
      defaults.pageSize,
      defaults.defaultCategory,
      JSON.stringify(defaults.categoryOrder),
      JSON.stringify(defaults.categoryVisibility),
      defaults.otpWindowMinutes,
      JSON.stringify(defaults.notificationsCategories),
      1,
    ],
  );
  return getSettings(userId);
}

export async function getSettings(userId: string): Promise<UserSettings> {
  const row = await queryOne<SettingsRow>('SELECT * FROM user_settings WHERE user_id = ?', [userId]);
  if (!row) {
    const defaults = defaultSettings();
    await ensureSettings(userId);
    return defaults;
  }
  return rowToSettings(row);
}

const COLUMN_MAP: Record<keyof UserSettings, string> = {
  theme: 'theme',
  accent: 'accent',
  textSize: 'text_size',
  density: 'density',
  pageSize: 'page_size',
  defaultCategory: 'default_category',
  categoryOrder: 'category_order',
  categoryVisibility: 'category_visibility',
  senderGrouping: 'sender_grouping',
  showUnreadCounts: 'show_unread_counts',
  otpPopupEnabled: 'otp_popup_enabled',
  otpWindowMinutes: 'otp_window_minutes',
  otpCopyConfirmation: 'otp_copy_confirmation',
  otpSuppressMinutes: 'otp_suppress_minutes',
  remoteImages: 'remote_images',
  notificationsInApp: 'notifications_in_app',
  notificationsBrowser: 'notifications_browser',
  notificationsCategories: 'notifications_categories',
  analyticsEnabled: 'analytics_enabled',
  syncPollEnabled: 'sync_poll_enabled',
  reducedMotion: 'reduced_motion',
};

export async function updateSettings(userId: string, patch: Partial<UserSettings>): Promise<UserSettings> {
  await ensureSettings(userId);
  const assignments: string[] = [];
  const values: unknown[] = [];

  for (const [key, value] of Object.entries(patch) as Array<[keyof UserSettings, unknown]>) {
    const column = COLUMN_MAP[key];
    if (!column || value === undefined) continue;
    assignments.push(`\`${column}\` = ?`);
    if (typeof value === 'boolean') {
      values.push(value ? 1 : 0);
    } else if (key === 'categoryOrder' || key === 'categoryVisibility' || key === 'notificationsCategories') {
      values.push(JSON.stringify(value));
    } else {
      values.push(value);
    }
  }

  if (assignments.length > 0) {
    values.push(userId);
    await execute(`UPDATE user_settings SET ${assignments.join(', ')} WHERE user_id = ?`, values);
  }
  return getSettings(userId);
}

export async function resetSettings(userId: string): Promise<UserSettings> {
  const defaults = defaultSettings();
  await updateSettings(userId, defaults);
  return defaults;
}
