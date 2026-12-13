// App settings — backed by the Prisma API.
import { fetchSettings, putSetting } from './client';

export interface AppSettings {
  /** Due-card ratings allowed per day. */
  dailyReviewLimit: number;
  /** Never-seen cards allowed to start per day (any activity). */
  dailyNewLimit: number;
}

export const DEFAULT_SETTINGS: AppSettings = { dailyReviewLimit: 20, dailyNewLimit: 10 };

const KEY = 'app-settings';

export async function getSettings(): Promise<AppSettings> {
  const rows = await fetchSettings();
  const row = rows.find((r) => r.key === KEY);
  const value = (row?.value ?? {}) as Partial<AppSettings>;
  const limit =
    typeof value.dailyReviewLimit === 'number' && value.dailyReviewLimit >= 1
      ? Math.floor(value.dailyReviewLimit)
      : DEFAULT_SETTINGS.dailyReviewLimit;
  const newLimit =
    typeof value.dailyNewLimit === 'number' && value.dailyNewLimit >= 0
      ? Math.floor(value.dailyNewLimit)
      : DEFAULT_SETTINGS.dailyNewLimit;
  return { dailyReviewLimit: limit, dailyNewLimit: newLimit };
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getSettings();
  const next: AppSettings = { ...current, ...patch };
  next.dailyReviewLimit = Math.max(1, Math.floor(next.dailyReviewLimit));
  next.dailyNewLimit = Math.max(0, Math.floor(next.dailyNewLimit));
  await putSetting(KEY, next);
  return next;
}