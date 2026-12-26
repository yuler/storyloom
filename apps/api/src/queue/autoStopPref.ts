import { eq } from "drizzle-orm";
import type { AppDb } from "../db";
import { appSettings } from "../db/schema";

export const AUTO_STOP_WHEN_DONE_KEY = "autoStopWhenDone";
/** Unset preference defaults to on so overnight queues release the GPU. */
export const DEFAULT_AUTO_STOP_WHEN_DONE = true;

export async function loadAutoStopWhenDone(db: AppDb): Promise<boolean> {
  const row = await db.query.appSettings.findFirst({
    where: eq(appSettings.key, AUTO_STOP_WHEN_DONE_KEY),
  });
  if (!row) return DEFAULT_AUTO_STOP_WHEN_DONE;
  return row.value === "1" || row.value === "true";
}

export async function saveAutoStopWhenDone(
  db: AppDb,
  enabled: boolean
): Promise<boolean> {
  const value = enabled ? "1" : "0";
  const existing = await db.query.appSettings.findFirst({
    where: eq(appSettings.key, AUTO_STOP_WHEN_DONE_KEY),
  });
  if (existing) {
    await db
      .update(appSettings)
      .set({ value })
      .where(eq(appSettings.key, AUTO_STOP_WHEN_DONE_KEY));
  } else {
    await db.insert(appSettings).values({
      key: AUTO_STOP_WHEN_DONE_KEY,
      value,
    });
  }
  return enabled;
}
