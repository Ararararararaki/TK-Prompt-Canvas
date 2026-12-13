import { beforeEach, describe, expect, it } from "vitest";
import {
  emptyProject,
  type Asset,
  type CharacterReference,
} from "../shared/model";
import {
  graphCharacterGroupsSchema,
  pinnedCharactersSchema,
  saveGraphPreset,
  togglePinnedCharacter,
  type GraphCharacterGroup,
} from "../shared/graph-presets";
import { aiConfigSchema, aiPresetCollectionSchema } from "../shared/ai";
import { useStore } from "../src/core/store";
import {
  addPuzzleParallelGroup,
  attachCharacterGroupAsParallel,
  attachCharacterGroupToPuzzleGroup,
  attachCharacterToPuzzleGroup,
  attachExistingNodeToPuzzleGroup,
  attachReferenceImageToPuzzleGroup,
  batchApplyNodeToGroups,
  batchCloneGroupToAllBoards,
  batchSwapSourceAcrossGraph,
  batchSyncGroupSetupToBoard,
  clonePuzzleGroupToImage,
  collectReusableGraphNodes,
  detachSourceFromPuzzleGroup,
  ensurePuzzleImageBoard,
  moveOrCopyCharacterBetweenGroups,
  projectPuzzleWorkspace,
  removePuzzleBoard,
  setPuzzleEdgeTarget,
  setPuzzleReferenceRole,
  swapPuzzleBoardImage,
} from "../src/core/graph-puzzle";
import { createGraphNode } from "../shared/prompt-graph";
import {
  setGraphInputMuted,
  updatePromptGraph,
} from "../src/core/prompt-graph";
import { usePuzzleBus } from "../src/core/workbench-drop";
import {
  FILMSTRIP_RANGES,
  puzzleStagePreferences,
  usePuzzleStagePreferences,
} from "../src/core/puzzle-stage-prefs";

const makeAsset = (id: string, name: string): Asset => ({
  id,
  name,
  path: `D:/fixtures/${name}`,
  width: 1024,
  height: 1024,
  hash: id.padEnd(64, "a").slice(0, 64),
  bytes: 12345,
  modified: 1000,
  managed: false,
});

const makeChar = (id: string, name: string): CharacterReference => ({
  id,
  name,
  series: "Wuthering Waves",
  trigger: id,
  features: [],
  outfit: [],
  source: "local",
  sourceUrl: "",
  fetchedAt: "",
  thumb: "",
});

describe("graph character groups & pinned characters presets", () => {
  it("validates character group presets, rejects duplicates, and exposes AiConfig collections", () => {
    const denia = makeChar("denia_(wuthering_waves)", "达妮娅");
    const rover = makeChar("rover_(wuthering_waves)", "漂泊者");
    const group: GraphCharacterGroup = {
      id: "grp-1",
      name: "鸣潮双人组",
      members: [
        { character: denia, replaceTarget: "左侧" },
        { character: rover, replaceTarget: "右侧" },
      ],
    };
    const list = saveGraphPreset(graphCharacterGroupsSchema, [], group);
    expect(list).toHaveLength(1);
    expect(() =>
      saveGraphPreset(graphCharacterGroupsSchema, list, {
        ...group,
        id: "grp-2",
      }),
    ).toThrow("已有同名预设");

    const pinned1 = togglePinnedCharacter([], denia);
    expect(pinned1.map((c) => c.id)).toEqual([denia.id]);
    const pinned2 = togglePinnedCharacter(pinned1, rover);
    expect(pinned2.map((c) => c.id)).toEqual([rover.id, denia.id]);
    const pinned3 = togglePinnedCharacter(pinned2, denia);
    expect(pinned3.map((c) => c.id)).toEqual([rover.id]);
    expect(pinnedCharactersSchema.parse(pinned3)).toHaveLength(1);

    const parsedConfig = aiConfigSchema.parse({});
    expect(parsedConfig.graphCharacterGroups).toEqual([]);
    expect(parsedConfig.pinnedCharacters).toEqual([]);
    expect(aiPresetCollectionSchema.parse("graphCharacterGroups")).toBe(
      "graphCharacterGroups",
    );
    expect(aiPresetCollectionSchema.parse("pinnedCharacters")).toBe(
      "pinnedCharacters",
    );
  });
});

describe("graph-puzzle bidirectional projection and atomic mutations", () => {
  beforeEach(() => {
    const project = emptyProject();
    useStore.getState().load(project, null);
  });

  it("keeps a hidden character hidden when adding it again from the library, a pack or another group", () => {
    const { groupId, imageNodeId } = ensurePuzzleImageBoard(
      makeAsset("1234", "test.png"),
    )!;
    const other = addPuzzleParallelGroup(imageNodeId)!;
    const character = makeChar("rover_(wuthering_waves)", "漂泊者");
    attachCharacterToPuzzleGroup(groupId, character);
    attachCharacterToPuzzleGroup(other, character);
    const groups = () =>
      projectPuzzleWorkspace(useStore.getState().project).boards[0].groups;
    const source = groups()[0].characters[0].edgeFrom;
    setGraphInputMuted(source, groupId, true);
    attachCharacterToPuzzleGroup(groupId, character, { replaceTarget: "右侧" });
    expect(groups()[0].characters[0].disabled).toBe(true);
    attachCharacterGroupToPuzzleGroup(groupId, [
      { character, replaceTarget: "左侧" },
    ]);
    expect(groups()[0].characters[0]).toMatchObject({
      disabled: true,
      replaceTarget: "左侧",
    });
    moveOrCopyCharacterBetweenGroups(other, source, groupId, { copy: true });
    expect(groups()[0].characters).toHaveLength(1);
    expect(groups()[0].characters[0].disabled).toBe(true);
    expect(groups()[1].characters[0].disabled).toBe(false);
  });

  it("supports multi-character slots, parallel groups, image swap preserving groups, character group packs, cross-group move/copy, reference image role cycling, and cross-image clone with full undo", () => {
    const imgA = makeAsset("1111", "corridor.png");
    const imgB = makeAsset("2222", "rooftop.png");
    const refClothes = makeAsset("3333", "uniform.png");
    const denia = makeChar("denia_(wuthering_waves)", "达妮娅");
    const rover = makeChar("rover_(wuthering_waves)", "漂泊者");
    const jinhsi = makeChar("jinhsi_(wuthering_waves)", "今汐");

    // 1. Add first image board
    const boardA = ensurePuzzleImageBoard(imgA);
    expect(boardA).not.toBeNull();
    const { imageNodeId, groupId: group1 } = boardA!;

    // 2. Attach multiple characters with zone targets
    expect(
      attachCharacterToPuzzleGroup(group1, denia, { replaceTarget: "左侧" }),
    ).toBe(true);
    expect(
      attachCharacterToPuzzleGroup(group1, rover, { replaceTarget: "右侧" }),
    ).toBe(true);

    // 3. Attach reference image as clothes extractor and cycle its role
    expect(
      attachReferenceImageToPuzzleGroup(group1, refClothes, "clothes"),
    ).toBe(true);
    let projected = projectPuzzleWorkspace(useStore.getState().project);
    expect(projected.boards).toHaveLength(1);
    expect(projected.boards[0].groups).toHaveLength(1);
    expect(
      projected.boards[0].groups[0].characters.map((c) => [
        c.label,
        c.replaceTarget,
      ]),
    ).toEqual([
      ["达妮娅", "左侧"],
      ["漂泊者", "右侧"],
    ]);
    expect(projected.boards[0].groups[0].references).toHaveLength(1);
    expect(projected.boards[0].groups[0].references[0].role).toBe("clothes");

    const refNodeId = projected.boards[0].groups[0].references[0].edgeFrom;
    expect(setPuzzleReferenceRole(refNodeId, "expression")).toBe(true);
    expect(
      projectPuzzleWorkspace(useStore.getState().project).boards[0].groups[0]
        .references[0].role,
    ).toBe("expression");

    // 4. Add parallel group B and attach a saved character group pack into it
    const group2 = addPuzzleParallelGroup(imageNodeId, "replacement", "方案 B");
    expect(group2).toBeTruthy();
    expect(
      attachCharacterGroupToPuzzleGroup(group2!, [
        { character: jinhsi, replaceTarget: "居中" },
        { character: denia, replaceTarget: "左侧" },
      ]),
    ).toBe(true);

    // 5. Add a 3rd parallel group directly from a character group pack
    const group3 = attachCharacterGroupAsParallel(imageNodeId, {
      id: "pack-1",
      name: "三人主力组",
      members: [
        { character: denia, replaceTarget: "左侧" },
        { character: rover, replaceTarget: "居中" },
        { character: jinhsi, replaceTarget: "右侧" },
      ],
    });
    expect(group3).toBeTruthy();

    projected = projectPuzzleWorkspace(useStore.getState().project);
    expect(projected.boards[0].groups).toHaveLength(3);
    expect(projected.boards[0].groups[2].characters).toHaveLength(3);

    // 6. Swap base image while preserving ALL 3 parallel groups and every character!
    expect(swapPuzzleBoardImage(imageNodeId, imgB)).toBe(true);
    projected = projectPuzzleWorkspace(useStore.getState().project);
    expect(projected.boards).toHaveLength(1);
    expect(projected.boards[0].asset?.id).toBe(imgB.id);
    expect(projected.boards[0].groups).toHaveLength(3);
    expect(projected.boards[0].groups[0].characters).toHaveLength(2);
    expect(projected.boards[0].groups[2].characters).toHaveLength(3);

    // 7. Undo image swap restores imgA cleanly
    useStore.getState().undo();
    expect(
      projectPuzzleWorkspace(useStore.getState().project).boards[0].asset?.id,
    ).toBe(imgA.id);

    // 8. Reorder & Alt-copy character between groups
    const deniaNodeId = projected.boards[0].groups[0].characters[0].edgeFrom;
    expect(
      moveOrCopyCharacterBetweenGroups(group1, deniaNodeId, group1, {
        insertIndex: 2,
      }),
    ).toBe(true);
    expect(
      projectPuzzleWorkspace(
        useStore.getState().project,
      ).boards[0].groups[0].characters.map((c) => c.label),
    ).toEqual(["漂泊者", "达妮娅"]);

    expect(setPuzzleEdgeTarget(group1, deniaNodeId, "居中")).toBe(true);
    expect(
      projectPuzzleWorkspace(useStore.getState().project).boards[0].groups[0]
        .characters[1].replaceTarget,
    ).toBe("居中");

    // 9. Clone entire group1 onto a second image board
    // 传入 null：本用例要一张空白主图，再显式 clone，避免自动继承干扰节点计数
    const boardB = ensurePuzzleImageBoard(imgB, "replacement", false, null);
    expect(boardB).not.toBeNull();
    const clonedId = clonePuzzleGroupToImage(group1, boardB!.imageNodeId);
    expect(clonedId).toBeTruthy();
    projected = projectPuzzleWorkspace(useStore.getState().project);
    expect(projected.boards).toHaveLength(2);
    const cloned = projected.boards[1].groups.find((g) => g.id === clonedId);
    expect(cloned?.characters).toHaveLength(2);
    expect(cloned?.references).toHaveLength(1);

    // 10. Detach reference cleans up orphan helper nodes
    const beforeCount = useStore.getState().project.promptGraph.nodes.length;
    expect(detachSourceFromPuzzleGroup(group1, refNodeId, true)).toBe(true);
    // Note: cloned group still references refNodeId so it stays alive until cloned group also detaches!
    expect(useStore.getState().project.promptGraph.nodes.length).toBe(
      beforeCount,
    );
    expect(detachSourceFromPuzzleGroup(clonedId!, refNodeId, true)).toBe(true);
    expect(useStore.getState().project.promptGraph.nodes.length).toBe(
      beforeCount - 2,
    );
  });

  it("reads live workflow nodes as reusable cards, wires them without duplicating, preserves generated nodes on detach, and executes atomic undoable batch swaps/syncs/clones", () => {
    const imgA = makeAsset("a111", "scene-a.png");
    const imgB = makeAsset("b222", "scene-b.png");
    const charA = makeChar("miku", "初音未来");
    const charB = makeChar("luka", "巡音流歌");

    // Seed pre-existing workflow nodes directly on promptGraph (as if built in Node View!)
    const boardA = ensurePuzzleImageBoard(imgA)!;
    const boardB = ensurePuzzleImageBoard(imgB)!;
    const groupA1 = boardA.groupId;
    const groupA2 = addPuzzleParallelGroup(
      boardA.imageNodeId,
      "replacement",
      "方案 B",
    )!;
    const groupB1 = boardB.groupId;

    const charNodeA = {
      ...createGraphNode("reference", 0, 0),
      label: "初音未来",
      source: { kind: "character" as const, character: charA },
    };
    const charNodeB = {
      ...createGraphNode("reference", 0, 120),
      label: "巡音流歌",
      source: { kind: "character" as const, character: charB },
    };
    const clothesExtractor = {
      ...createGraphNode("transform", 0, 240),
      label: "哥特洋装提取",
      role: "clothes" as const,
      result: {
        text: "black gothic lolita dress with lace trim",
        signature: "sig-1",
        updatedAt: "2026-12-05T00:00:00Z",
      },
    };
    const textPromptNode = {
      ...createGraphNode("reference", 0, 360),
      label: "赛博霓虹光影",
      source: {
        kind: "text" as const,
        text: "neon cyberpunk rain reflections",
      },
    };
    updatePromptGraph((g) => ({
      ...g,
      nodes: [
        ...g.nodes,
        charNodeA,
        charNodeB,
        clothesExtractor,
        textPromptNode,
      ],
    }));

    // 1. collectReusableGraphNodes surfaces all workflow nodes immediately with categories & text
    const reusable = collectReusableGraphNodes(useStore.getState().project);
    expect(reusable.find((r) => r.nodeId === charNodeA.id)?.category).toBe(
      "character",
    );
    expect(
      reusable.find((r) => r.nodeId === clothesExtractor.id)?.category,
    ).toBe("reference");
    expect(
      reusable.find((r) => r.nodeId === clothesExtractor.id)?.textPreview,
    ).toContain("gothic lolita");
    expect(reusable.find((r) => r.nodeId === textPromptNode.id)?.category).toBe(
      "text",
    );
    expect(
      reusable.find((r) => r.nodeId === boardA.imageNodeId)?.category,
    ).toBe("image");

    // 2. Wire existing workflow nodes directly without creating duplicate nodes!
    const countBefore = useStore.getState().project.promptGraph.nodes.length;
    expect(
      attachExistingNodeToPuzzleGroup(groupA1, charNodeA.id, {
        replaceTarget: "左侧",
      }),
    ).toBe(true);
    expect(attachExistingNodeToPuzzleGroup(groupA1, clothesExtractor.id)).toBe(
      true,
    );
    expect(attachExistingNodeToPuzzleGroup(groupA1, textPromptNode.id)).toBe(
      true,
    );
    // Zero new nodes created!
    expect(useStore.getState().project.promptGraph.nodes.length).toBe(
      countBefore,
    );
    // Cycle guard refuses self-loop
    expect(attachExistingNodeToPuzzleGroup(groupA1, groupA1)).toBe(false);

    // 3. Batch-apply charNodeA to ALL 3 groups in ONE atomic step
    expect(
      batchApplyNodeToGroups([groupA1, groupA2, groupB1], charNodeA.id, {
        replaceTarget: "左侧",
      }),
    ).toBe(2); // groupA2 and groupB1 added (groupA1 already had it with 左侧)
    let proj = projectPuzzleWorkspace(useStore.getState().project);
    expect(proj.boards[0].groups[1].characters[0].edgeFrom).toBe(charNodeA.id);
    expect(proj.boards[1].groups[0].characters[0].edgeFrom).toBe(charNodeA.id);

    // 4. Batch-swap charNodeA -> charNodeB across ALL groups in the project preserving replaceTarget!
    expect(batchSwapSourceAcrossGraph(charNodeA.id, charNodeB.id)).toBe(3);
    proj = projectPuzzleWorkspace(useStore.getState().project);
    expect(proj.boards[0].groups[0].characters[0].edgeFrom).toBe(charNodeB.id);
    expect(proj.boards[0].groups[0].characters[0].replaceTarget).toBe("左侧");
    expect(proj.boards[0].groups[1].characters[0].edgeFrom).toBe(charNodeB.id);
    expect(proj.boards[1].groups[0].characters[0].edgeFrom).toBe(charNodeB.id);

    // Single undo reverts ALL 3 swaps back to charNodeA!
    useStore.getState().undo();
    proj = projectPuzzleWorkspace(useStore.getState().project);
    expect(proj.boards[0].groups[0].characters[0].edgeFrom).toBe(charNodeA.id);
    expect(proj.boards[1].groups[0].characters[0].edgeFrom).toBe(charNodeA.id);

    // 5. Batch-sync groupA1's references & instruction to sibling groupA2 on boardA
    expect(
      batchSyncGroupSetupToBoard(
        groupA1,
        boardA.imageNodeId,
        "refs-and-instruction",
      ),
    ).toBe(1);
    proj = projectPuzzleWorkspace(useStore.getState().project);
    expect(proj.boards[0].groups[1].references.map((r) => r.edgeFrom)).toEqual(
      expect.arrayContaining([clothesExtractor.id, textPromptNode.id]),
    );

    // 6. Batch-clone groupA1 to all other boards (boardB) in 1 step
    expect(batchCloneGroupToAllBoards(groupA1)).toBe(1);
    proj = projectPuzzleWorkspace(useStore.getState().project);
    expect(proj.boards[1].groups).toHaveLength(2);
    expect(proj.boards[1].groups[1].references.map((r) => r.edgeFrom)).toEqual(
      expect.arrayContaining([clothesExtractor.id, textPromptNode.id]),
    );

    // 7. Detaching a workflow extractor that already has a generated result NEVER deletes it!
    const nodesBeforeDetach =
      useStore.getState().project.promptGraph.nodes.length;
    expect(
      detachSourceFromPuzzleGroup(groupA1, clothesExtractor.id, true),
    ).toBe(true);
    expect(
      detachSourceFromPuzzleGroup(groupA2, clothesExtractor.id, true),
    ).toBe(true);
    expect(
      detachSourceFromPuzzleGroup(
        proj.boards[1].groups[1].id,
        clothesExtractor.id,
        true,
      ),
    ).toBe(true);
    expect(
      useStore
        .getState()
        .project.promptGraph.nodes.some((n) => n.id === clothesExtractor.id),
    ).toBe(true);
    expect(useStore.getState().project.promptGraph.nodes.length).toBe(
      nodesBeforeDetach,
    );
  });
});

describe("0.13 board inheritance, board removal and stage preference memory", () => {
  beforeEach(() => {
    useStore.getState().load(emptyProject(), null);
    usePuzzleBus.getState().setActive(null, null);
    usePuzzleStagePreferences.getState().update({
      inheritNewBoard: true,
      filmstripCollapsed: false,
      filmstripRange: 0,
      filmstripDensity: "cozy",
    });
  });

  it("carries characters, reference roles, extra instruction and prompt options into a newly staged image in one undoable step", () => {
    const imgA = makeAsset("a100", "corridor.png");
    const imgB = makeAsset("b100", "rooftop.png");
    const refClothes = makeAsset("c100", "uniform.png");
    const denia = makeChar("denia_(wuthering_waves)", "达妮娅");

    const first = ensurePuzzleImageBoard(imgA, "replacement", false, null)!;
    expect(first.inherited).toBe(false);
    expect(
      attachCharacterToPuzzleGroup(first.groupId, denia, {
        replaceTarget: "左侧",
      }),
    ).toBe(true);
    expect(
      attachReferenceImageToPuzzleGroup(first.groupId, refClothes, "clothes"),
    ).toBe(true);
    expect(
      updatePromptGraph((graph) => ({
        ...graph,
        nodes: graph.nodes.map((node) =>
          node.id === first.groupId
            ? {
                ...node,
                instruction: "把外套换成校服",
                promptOptions: {
                  skill: "caption" as const,
                  layoutSize: { width: 1024, height: 1024 },
                },
              }
            : node,
        ),
      })),
    ).toBe(true);

    // 显式指定继承源：新主图必须复制整套设置
    const second = ensurePuzzleImageBoard(
      imgB,
      "replacement",
      false,
      first.groupId,
    )!;
    expect(second.inherited).toBe(true);
    expect(second.imageNodeId).not.toBe(first.imageNodeId);

    const projected = projectPuzzleWorkspace(useStore.getState().project);
    expect(projected.boards).toHaveLength(2);
    const inheritedGroup = projected.boards[1].groups[0];
    expect(inheritedGroup.id).not.toBe(first.groupId);
    expect(
      inheritedGroup.characters.map((slot) => [slot.label, slot.replaceTarget]),
    ).toEqual([["达妮娅", "左侧"]]);
    expect(inheritedGroup.references).toHaveLength(1);
    expect(inheritedGroup.references[0].role).toBe("clothes");
    expect(inheritedGroup.node.instruction).toBe("把外套换成校服");
    expect(inheritedGroup.node.promptOptions).toEqual({
      skill: "caption",
      layoutSize: { width: 1024, height: 1024 },
    });
    // 继承来的组挂在新的主图上，而不是原来那张
    expect(inheritedGroup.node.kind).toBe("transform");
    if (inheritedGroup.node.kind === "transform")
      expect(inheritedGroup.node.anchorId).toBe(second.imageNodeId);
    expect(inheritedGroup.imageNodeId).toBe(second.imageNodeId);
    // 旧主图不受影响
    expect(projected.boards[0].groups[0].node.instruction).toBe(
      "把外套换成校服",
    );

    // 一次撤销即可整块退回（新主图 + 继承组一起消失）
    useStore.getState().undo();
    const reverted = projectPuzzleWorkspace(useStore.getState().project);
    expect(reverted.boards).toHaveLength(1);
    expect(reverted.boards[0].imageNode.id).toBe(first.imageNodeId);
  });

  it("honours an explicit null (blank board) and the persisted inherit switch for callers that pass no source", () => {
    const imgA = makeAsset("a200", "corridor.png");
    const imgB = makeAsset("b200", "rooftop.png");
    const imgC = makeAsset("c200", "alley.png");
    const denia = makeChar("denia_(wuthering_waves)", "达妮娅");

    const first = ensurePuzzleImageBoard(imgA, "replacement", false, null)!;
    attachCharacterToPuzzleGroup(first.groupId, denia, {
      replaceTarget: "居中",
    });

    // 显式 null：粘贴流程要求“不要继承”时必须给出空白组
    const blank = ensurePuzzleImageBoard(imgB, "replacement", false, null)!;
    expect(blank.inherited).toBe(false);
    expect(
      projectPuzzleWorkspace(useStore.getState().project).boards[1].groups[0]
        .characters,
    ).toHaveLength(0);

    // 省略参数 + 关掉记忆：同样不继承
    usePuzzleStagePreferences.getState().update({ inheritNewBoard: false });
    usePuzzleBus.getState().setActive(first.imageNodeId, first.groupId);
    const off = ensurePuzzleImageBoard(imgC, "replacement", false)!;
    expect(off.inherited).toBe(false);

    // 省略参数 + 打开记忆：跟随“当前正在用的方案”
    usePuzzleStagePreferences.getState().update({ inheritNewBoard: true });
    usePuzzleBus.getState().setActive(first.imageNodeId, first.groupId);
    const on = ensurePuzzleImageBoard(
      makeAsset("d200", "stairs.png"),
      "replacement",
      false,
    )!;
    expect(on.inherited).toBe(true);
    const projected = projectPuzzleWorkspace(useStore.getState().project);
    expect(
      projected.boards.at(-1)!.groups[0].characters.map((slot) => slot.label),
    ).toEqual(["达妮娅"]);
  });

  it("removes a board with all of its groups while keeping nodes shared with other boards, and restores it with one undo", () => {
    const imgA = makeAsset("a300", "corridor.png");
    const imgB = makeAsset("b300", "rooftop.png");
    const denia = makeChar("denia_(wuthering_waves)", "达妮娅");

    const boardA = ensurePuzzleImageBoard(imgA, "replacement", false, null)!;
    const boardB = ensurePuzzleImageBoard(imgB, "replacement", false, null)!;
    attachCharacterToPuzzleGroup(boardA.groupId, denia, {
      replaceTarget: "左侧",
    });
    // 同一张角色卡被两组共用（findOrMakeCharacterNode 复用同一节点）
    attachCharacterToPuzzleGroup(boardB.groupId, denia, {
      replaceTarget: "右侧",
    });
    const sharedCharId = projectPuzzleWorkspace(useStore.getState().project)
      .boards[0].groups[0].characters[0].edgeFrom;

    const nodesBefore = useStore.getState().project.promptGraph.nodes.length;
    const removed = removePuzzleBoard(boardA.imageNodeId);
    // 主图 + 方案组（共享的角色卡不在此列）
    expect(removed).toBe(2);
    expect(
      nodesBefore - useStore.getState().project.promptGraph.nodes.length,
    ).toBe(2);

    let projected = projectPuzzleWorkspace(useStore.getState().project);
    expect(projected.boards).toHaveLength(1);
    expect(projected.boards[0].imageNode.id).toBe(boardB.imageNodeId);
    expect(projected.boards[0].groups).toHaveLength(1);
    expect(projected.boards[0].groups[0].characters[0].edgeFrom).toBe(
      sharedCharId,
    );
    // 共用角色卡仍然存在，而且只剩指向 boardB 的那条边
    const graph = useStore.getState().project.promptGraph;
    expect(graph.nodes.some((node) => node.id === sharedCharId)).toBe(true);
    expect(
      graph.edges.filter((edge) => edge.from === sharedCharId),
    ).toHaveLength(1);

    // 一次撤销完整还原主图、方案组与角色绑定
    useStore.getState().undo();
    projected = projectPuzzleWorkspace(useStore.getState().project);
    expect(projected.boards).toHaveLength(2);
    expect(projected.boards[0].groups[0].characters[0].edgeFrom).toBe(
      sharedCharId,
    );
    expect(useStore.getState().project.promptGraph.nodes).toHaveLength(
      nodesBefore,
    );

    // 不存在的 id 返回 0，不改画布
    expect(removePuzzleBoard("no-such-board")).toBe(0);
  });

  it("persists the stage preferences and validates them on read", () => {
    usePuzzleStagePreferences.getState().update({
      inheritNewBoard: false,
      filmstripCollapsed: true,
      filmstripRange: 12,
      filmstripDensity: "compact",
    });
    expect(puzzleStagePreferences()).toMatchObject({
      inheritNewBoard: false,
      filmstripCollapsed: true,
      filmstripRange: 12,
      filmstripDensity: "compact",
    });
    expect(FILMSTRIP_RANGES).toContain(12);
  });
});
