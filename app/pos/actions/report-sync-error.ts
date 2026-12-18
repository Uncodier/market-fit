"use server";

import { submitPosSyncReport } from "../support-report-boundary";

export async function reportPosSyncError(input: unknown): Promise<{ ok: true } | { error: string }> {
  return (await submitPosSyncReport(input)).body;
}