import { z } from "zod";
import type { Asset, Project, CharacterReference } from "../shared/model";
import type { CharacterSearch } from "../shared/characters";
import type { GalleryPage } from "../shared/gallery";
import type { ObjectCatalog } from "../shared/objects";
import { graphTask, type GraphInferenceReply } from "../shared/prompt-graph";
import {
  nodeCards,
  cardSlot,
  newMaterial,
  projectPuzzleWorkspace,
  type Card,
} from "../shared/agent/projection";
import {
  stageOp,
  slot,
  target,
  compileStage,
  locate,
  stageState,
  type Focus,
} from "../shared/agent/stage";
import {
  executeRequestSchema,
  type AgentPolicy,
  type ExecuteResult,
} from "../shared/agent/contract";
import { revision, type Command } from "../shared/scene/commands";

type Rows = Promise<{ card: Card; assets: Asset[] }[]>;
export type Services = {
  personal(): Rows;
  illustrations(): Rows;
  objects(): Promise<ObjectCatalog>;
  object(key: string): Promise<Asset>;
  characters(query: string, online: boolean): Promise<CharacterSearch>;
  gallery(input: unknown): Promise<GalleryPage>;
  importImage(key: string, sample: boolean): Promise<Asset>;
  run(project: Project, id: string): Promise<GraphInferenceReply>;
};
const request = executeRequestSchema.extend({
  ops: z.array(stageOp).min(1).max(100),
});
export type StageInput = z.infer<typeof request>;
export type Compiled = {
  commands: Command[];
  notes: string[];
  focus?: Focus;
  removed?: number;
};
const query = z.string().trim().min(1).max(160);
export class StageService {
  private cards = new Map<string, Card>();
  private verified = new Map<string, CharacterReference>();
  private epoch = 0;
  private assertSession(epoch: number) {
    if (epoch !== this.epoch) throw Error("项目或会话已切换");
  }
  private running = new Set<string>();
  active: Focus = {};
  constructor(
    private scene: () => Project,
    private services: () => Services,
    private policy: () => AgentPolicy,
    private commit: (
      p: Project,
      input: StageInput,
      c: Compiled,
    ) => Promise<ExecuteResult>,
  ) {}
  reset() {
    this.epoch++;
    this.cards.clear();
    this.verified.clear();
    this.active = {};
  }
  state() {
    return stageState(this.scene(), this.active);
  }
  private remember(c: CharacterReference) {
    for (const key of [c.id, c.trigger]) if (key) this.verified.set(key, c);
  }
  async characters(raw: unknown) {
    const epoch = this.epoch;
    const { query: q, online } = z
      .object({ query, online: z.boolean().default(true) })
      .parse(raw);
    const { results, status, messages } = await this.services().characters(
      q,
      online,
    );
    this.assertSession(epoch);
    results.forEach((c) => this.remember(c));
    return { results, status, messages };
  }
  async search(raw: unknown) {
    const epoch = this.epoch;
    const {
      query: q,
      slot: filter,
      limit,
      sourceKind,
      type,
    } = z
      .object({
        query: z.string().default(""),
        slot: slot.optional(),
        limit: z.number().int().min(1).max(100).default(20),
        sourceKind: z.string().optional(),
        type: z.string().optional(),
      })
      .parse(raw);
    const p = this.scene(),
      s = this.services();
    const [personal, pack, objects] = await Promise.all([
      s.personal(),
      s.illustrations(),
      s.objects(),
    ]);
    this.assertSession(epoch);
    if (p.id !== this.scene().id) throw Error("项目已切换");
    const rows = (items: Awaited<Rows>) =>
      items.map(({ card, assets }) => ({ ...card, assets }));
    const sources: Record<string, Card[]> = {
      node: nodeCards(p, true),
      material: p.materials,
      personal: rows(personal),
      safebooru: rows(pack),
      object: objects.items.map((o) => ({
        ...newMaterial(),
        imageInput: true,
        id: o.key,
        name: o.name,
        text: o.metadata.description,
        categories: [o.metadata.category],
        note: o.metadata.tags.join(" "),
      })),
    };
    const results = [];
    for (const [kind, list] of Object.entries(sources)) {
      if (sourceKind && sourceKind !== kind) continue;
      let count = 0;
      for (const c of list) {
        const n = c.live,
          ref = n?.kind === "reference" ? n.source : null;
        const char = ref?.kind === "character" ? ref.character : undefined;
        const tags =
          c.assets?.[0]?.metadata?.tags ??
          (c.assetId
            ? p.assets.find((a) => a.id === c.assetId)?.metadata?.tags
            : undefined) ??
          (kind === "object" ? c.note.split(" ") : c.categories);
        const lane =
          ref?.kind === "text" && cardSlot(c) === "free" ? "text" : cardSlot(c);
        const category =
          ref?.kind ??
          n?.kind ??
          (c.recipe
            ? "recipe"
            : c.assetId || kind === "object"
              ? "image"
              : "text");
        if (
          (filter && filter !== lane) ||
          (type && category !== type) ||
          ![
            c.name,
            c.text,
            c.note,
            ...tags,
            ...c.categories,
            char?.trigger,
            ...(char?.features ?? []),
          ]
            .join(" ")
            .toLowerCase()
            .includes(q.toLowerCase())
        )
          continue;
        const cardId = kind + ":" + c.id;
        this.cards.set(cardId, c);
        if (char) this.remember(char);
        results.push({
          cardId,
          sourceKind: kind,
          name: c.name,
          type: category,
          slot: lane,
          tags,
          tag: char?.trigger,
          features: char?.features,
          text: c.text.slice(0, 240),
        });
        if (++count >= limit) break;
      }
    }
    return { results, revision: revision(p) };
  }
  async gallery(raw: unknown) {
    const input = z
      .object({ source: query.default("danbooru") })
      .passthrough()
      .parse(raw);
    const { source } = input;
    const { items, next, warning } = await this.services().gallery(input);
    return {
      next,
      warning,
      items: items.map(({ key, name, width, height, tags }) => ({
        id: key,
        source,
        name,
        width,
        height,
        tags,
        thumbnail: "tkasset://gallery/" + key,
      })),
    };
  }
  private check(v: string) {
    const p = this.scene();
    if (v !== revision(p)) throw Error("画布版本已变化，请重新读取舞台");
    if (!this.policy().allowPromptWrite) throw Error("策略禁止舞台写入");
    return p;
  }
  async importImage(raw: unknown) {
    const epoch = this.epoch;
    const i = target
      .extend({
        revision: query,
        id: query,
        sample: z.boolean().default(false),
        mount: z.enum(["board", "reference"]).optional(),
        slot: slot.optional(),
        dryRun: z.boolean().default(false),
      })
      .parse(raw);
    const p = this.check(i.revision);
    const asset = await this.services().importImage(i.id, i.sample);
    this.assertSession(epoch);
    this.check(i.revision);
    const ops: StageInput["ops"] = i.mount
      ? [
          {
            op: i.mount === "board" ? "board" : "attach",
            boardId: i.boardId,
            groupId: i.groupId,
            slot: i.slot,
            assetId: asset.id,
          },
        ]
      : [];
    const compiled = compileStage(
      p,
      ops,
      this.active,
      this.cards,
      this.verified,
      [asset],
    );
    if (!i.mount && compiled.commands.length === 0) {
      return {
        ok: true,
        applied: false,
        pending: false,
        revision: i.revision,
        commands: 0,
        notes: ["图片已在项目资产中"],
        assetId: asset.id,
      };
    }
    const result = await this.commit(
      p,
      {
        revision: i.revision,
        summary: "画廊导入 " + asset.name,
        ops,
        dryRun: i.dryRun,
        snapshot: false,
      },
      compiled,
    );
    return { ...result, assetId: asset.id };
  }
  async execute(raw: unknown) {
    const epoch = this.epoch;
    const input = request.parse(raw),
      p = this.check(input.revision);
    const cards = new Map(this.cards);
    for (const o of input.ops) {
      const key = o.cardId;
      if (key?.startsWith("object:") && cards.has(key)) {
        const asset = await this.services().object(key.slice(7));
        cards.set(key, {
          ...cards.get(key)!,
          assets: [asset],
          assetId: asset.id,
        });
      }
    }
    this.assertSession(epoch);
    this.check(input.revision);
    const c = compileStage(p, input.ops, this.active, cards, this.verified);
    if (c.removed && !this.policy().allowDelete)
      throw Error("策略禁止移除舞台输入");
    return { ...(await this.commit(p, input, c)), focus: c.focus };
  }
  async run(raw: unknown) {
    const epoch = this.epoch;
    const i = target
      .extend({ revision: query, nodeId: query.optional() })
      .parse(raw);
    const p = this.check(i.revision);
    const allowed = () => {
      const policy = this.policy();
      if (!policy.direct || !policy.allowStageRun)
        throw Error("请先允许直接执行和舞台调用模型出词");
    };
    allowed();
    const id =
      i.nodeId ??
      locate(projectPuzzleWorkspace(p).boards, i, this.active).group?.id;
    const graph = structuredClone(p.promptGraph),
      node = graph.nodes.find((n) => n.id === id);
    if (
      !id ||
      !node ||
      node.kind === "reference" ||
      node.kind === "output" ||
      node.manual?.trim()
    )
      throw Error("请选择没有手写覆盖的出词节点");
    const task = graphTask(p, id);
    if (!task)
      throw Error(
        "舞台输入未就绪，请检查角色和参考卡，先对缺少结果的提取节点调用 stage/run",
      );
    if (this.running.has(id)) throw Error("该节点正在出词");
    this.running.add(id);
    try {
      const reply = await this.services().run(p, id);
      this.assertSession(epoch);
      this.check(i.revision);
      allowed();
      if ("failure" in reply) throw Error(reply.failure.message);
      node.result = { ...reply, signature: task.signature };
      node.lastFailure = undefined;
      const result = await this.commit(
        p,
        {
          revision: i.revision,
          summary: "舞台出词",
          ops: [],
          dryRun: false,
          snapshot: false,
        },
        { commands: [{ kind: "prompt-graph", graph }], notes: [] },
      );
      return { ...result, nodeId: id, text: reply.text, model: reply.model };
    } finally {
      this.running.delete(id);
    }
  }
}
