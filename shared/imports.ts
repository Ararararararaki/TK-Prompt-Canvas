import type { Asset } from "./model";

export type ImportSummary = {
  id: string;
  projectId: string;
  roots: string[];
  phase:
    "scanning" | "importing" | "paused" | "completed" | "cancelled" | "failed";
  found: number;
  processed: number;
  imported: number;
  errorCount: number;
  errors: string[];
  current: string;
  limited: boolean;
};
export type ImportPage = { assets: Asset[]; next: number; total: number };
