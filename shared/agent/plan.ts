import { z } from "zod";
import { commandSchema, type Command } from "../scene/commands";
import type { AgentPolicy } from "./contract";
export const planRequestSchema = z.object({
  revision: z.string().max(200),
  summary: z.string().min(1).max(4000),
  commands: z.array(commandSchema).min(1).max(100),
});
export type AgentPlan = {
  id: string;
  revision: string;
  summary: string;
  commands: Command[];
  created: string;
  status: "pending" | "applied" | "rejected";
  diff: {
    added: { id: string; name: string }[];
    removed: { id: string; name: string }[];
    changed: {
      id: string;
      name: string;
      fields: string[];
      before: Record<string, unknown>;
      after: Record<string, unknown>;
    }[];
    project: string[];
  };
  focus?: import("./stage").Focus;
  appliedRevision?: string;
  error?: string;
};
export type AgentStatus = {
  running: boolean;
  url: string | null;
  revision: string | null;
  selection: string[];
  policy: AgentPolicy & { bridge: boolean };
};
