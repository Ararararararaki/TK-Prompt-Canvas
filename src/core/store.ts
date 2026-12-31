import { create } from "zustand";
import { emptyProject, type Project, type Viewport } from "../../shared/model";
import {
  execute,
  executeBatch,
  type Command,
} from "../../shared/scene/commands";
import { selectable } from "../../shared/scene/geometry";
import { regionVisible } from "../../shared/scene/regions";
type Store = {
  project: Project;
  selection: string[];
  past: Project[];
  future: Project[];
  editing: string | null;
  tool: "select" | "hand" | "region" | "create";
  regionView: boolean;
  file: string | null;
  ready: boolean;
  loadFailed: boolean;
  toast: string;
  toastUndoProject: Project | null;
  busy: boolean;
  saveState: "saved" | "pending" | "saving" | "error";
  command: (c: Command) => boolean;
  batch: (c: Command[], actor?: "user" | "agent" | "system") => boolean;
  select: (ids: string[]) => void;
  undo: () => void;
  redo: () => void;
  load: (p: Project, file: string | null) => void;
  workspace: (patch: Partial<Project["workspace"]>) => void;
  viewport: (v: Viewport) => void;
  notify: (text: string, options?: { undo?: boolean }) => void;
};
export const useStore = create<Store>((set, get) => ({
  project: emptyProject(),
  selection: [],
  past: [],
  future: [],
  editing: null,
  tool: "select",
  regionView: true,
  file: null,
  ready: false,
  loadFailed: false,
  toast: "",
  toastUndoProject: null,
  busy: false,
  saveState: "saved",
  batch: (commands, actor = "user") => {
    try {
      const old = get(),
        r = executeBatch(old.project, commands, actor);
      set({
        project: r.project,
        toastUndoProject: null,
        selection: r.selection,
        past: [...old.past, old.project].slice(-80),
        future: [],
        saveState: "pending",
      });
      return true;
    } catch (e) {
      get().notify(e instanceof Error ? e.message : String(e));
      return false;
    }
  },
  command: (c) => {
    try {
      const old = get(),
        r = execute(old.project, c);
      set({
        project: r.project,
        toastUndoProject: null,
        selection: r.selection.length
          ? r.selection.filter(
              (id) =>
                r.project.nodes.some((n) => n.id === id) ||
                r.project.regions.some((r) => r.id === id),
            )
          : old.selection.filter(
              (id) =>
                r.project.nodes.some((n) => n.id === id) ||
                r.project.regions.some((r) => r.id === id),
            ),
        past: [...old.past, old.project].slice(-80),
        future: [],
        saveState: "pending",
      });
      return true;
    } catch (e) {
      get().notify(e instanceof Error ? e.message : String(e));
      return false;
    }
  },
  select: (ids) =>
    set({
      selection: [...new Set(ids)].filter((id) => {
        const n = get().project.nodes.find((n) => n.id === id);
        const r = get().project.regions.find((r) => r.id === id);
        return n
          ? selectable(get().project, n)
          : !!r && regionVisible(get().project, r, true);
      }),
    }),
  undo: () => {
    const s = get(),
      p = s.past.at(-1);
    if (p)
      set({
        project: { ...p, workspace: s.project.workspace },
        toastUndoProject: null,
        selection: [],
        editing: null,
        past: s.past.slice(0, -1),
        future: [s.project, ...s.future].slice(0, 80),
        saveState: "pending",
      });
  },
  redo: () => {
    const s = get(),
      p = s.future[0];
    if (p)
      set({
        project: { ...p, workspace: s.project.workspace },
        selection: [],
        editing: null,
        past: [...s.past, s.project].slice(-80),
        future: s.future.slice(1),
        saveState: "pending",
      });
  },
  load: (project, file) =>
    set({
      project,
      file,
      selection: [],
      past: [],
      future: [],
      editing: null,
      saveState: "saved",
      ready: true,
      loadFailed: false,
    }),
  workspace: (patch) =>
    set((s) => {
      const project = {
        ...s.project,
        workspace: { ...s.project.workspace, ...patch },
      };
      return {
        project,
        toastUndoProject: s.toastUndoProject === s.project ? project : null,
        saveState: "pending",
      };
    }),
  viewport: (v) => get().workspace({ viewport: v }),
  notify: (toast, { undo } = {}) =>
    set({ toast, toastUndoProject: undo ? get().project : null }),
}));
