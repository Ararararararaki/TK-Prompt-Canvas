import { expect, it } from "vitest";
import { emptyProject } from "../shared/model";
import {
  initialStage,
  stageGraph,
  stageRequest,
  stageWorkflowId,
} from "../shared/stage-generation";
import { prepareWorkflow } from "../shared/workflows";

for (const second of [false, true])
  for (const upscale of [false, true]) {
    it(
      "workbench active path: second=" + second + ", upscale=" + upscale,
      () => {
        const p = emptyProject();
        const cfg = {
          ...initialStage,
          second,
          upscale,
          random: false,
          values: {
            ...(second ? { "49:filename_prefix": "%date:yyyy-MM-dd%/moss" } : {}),
            "130:width": 896,
            "1:unet_name": "heal",
            "106:steps": 5,
            "91:upscale_by": 3,
            "3:seed": 123,
            "68:text": "blur",
          },
        };
        const request = stageRequest(p, cfg, "cup");
        const source = stageGraph();
        const info = Object.fromEntries(
          Object.values(source).map((n) => [n.class_type, {}]),
        );
        const { graph, errors } = prepareWorkflow(
          request,
          {
            id: stageWorkflowId,
            name: "test",
            created: "",
            graph: source,
            fields: [],
            defaults: {},
          },
          [],
          info,
        );
        expect(errors).toEqual([]);
        expect(graph["49"].inputs.filename_prefix).toMatch(/^\d{4}-\d{2}-\d{2}\/moss$/);
        expect(graph["8"].inputs.text).toBe("cup");
        expect(graph["68"].inputs.text).toBe("blur");
        expect(graph["3"].inputs.seed).toBe(123);
        expect(graph["1"].inputs.unet_name).toBe("heal");
        expect(graph["130"].inputs.width).toBe(896);
        expect(graph["85"].inputs.samples).toEqual([second ? "106" : "3", 0]);
        expect(graph["49"].inputs.images).toEqual([upscale ? "91" : "85", 0]);
        expect(graph["106"]?.inputs.steps).toBe(second ? 5 : undefined);
        expect(graph["91"]?.inputs.upscale_by).toBe(upscale ? 3 : undefined);
        expect(!!graph["86"]).toBe(upscale);
        for (const id of ["113", "114", "122", "153", "154"])
          expect(graph[id]).toBeUndefined();
        expect(p.generation.workflowId).toBeNull();
      },
    );
  }
