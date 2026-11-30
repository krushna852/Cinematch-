import "server-only";
import { getAdminRepo } from "@/lib/store/backend";

/** Every flag listed here is read by real code (see `where`). A flag nothing reads must not be added. */
export const FLAG_DEFS = [
  { key: "feed_mmr", default: true, description: "Re-rank the For You feed with MMR so results are diverse.", where: "services/feed.ts buildFeed" },
  { key: "feed_exploration", default: true, description: "Reserve about 10% of For You slots for titles outside the user's usual taste.", where: "services/feed.ts buildFeed" },
] as const;
export type FlagKey = (typeof FLAG_DEFS)[number]["key"];
export const FLAG_KEYS = FLAG_DEFS.map((f) => f.key) as [FlagKey, ...FlagKey[]];

export async function flagState(): Promise<{ key: FlagKey; enabled: boolean; default: boolean; description: string; where: string; overridden: boolean }[]> {
  const o = await getAdminRepo().flagOverrides();
  return FLAG_DEFS.map((f) => ({ key: f.key, default: f.default, description: f.description, where: f.where, overridden: f.key in o, enabled: o[f.key] ?? f.default }));
}

export async function isEnabled(key: FlagKey): Promise<boolean> {
  const def = FLAG_DEFS.find((f) => f.key === key)!;
  return (await getAdminRepo().flagOverrides())[key] ?? def.default;
}

/** App settings an admin may change. Each is validated and rendered as plain text (never HTML). */
export const SETTING_KEYS = ["announcement"] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
export const ANNOUNCEMENT_MAX = 200;
