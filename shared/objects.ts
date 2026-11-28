import { z } from "zod";
import { assetMetadataSchema } from "./model";

const localPath = z
  .string()
  .min(1)
  .max(1000)
  .refine(
    (value) =>
      !/[:\x00-\x1f]/.test(value) &&
      !/^[\\/]/.test(value) &&
      !value.split(/[\\/]/).some((part) => part === ".." || !part),
    "必须是库内相对路径",
  );
export const objectCatalogIndexSchema = z.object({
  format: z.literal("tk-object-catalog/1"),
  manifests: z.array(localPath).min(1).max(32),
});

/** Portable, local-only resource pack. Image paths are relative to this manifest. */
export const objectManifestSchema = z
  .object({
    format: z.literal("tk-object-library/1"),
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    name: z.string().trim().min(1).max(200),
    items: z
      .array(
        z.object({
          id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
          file: localPath,
          name: z.string().trim().min(1).max(500),
          metadata: assetMetadataSchema.extend({
            description: z.string().trim().min(1).max(10000),
          }),
        }),
      )
      .min(1)
      .max(20000),
  })
  .superRefine((manifest, ctx) => {
    if (
      new Set(manifest.items.map((item) => item.id)).size !==
      manifest.items.length
    )
      ctx.addIssue({ code: "custom", message: "物件 ID 重复" });
  });
export type ObjectItem = {
  key: string;
  libraryId: string;
  name: string;
  metadata: z.infer<typeof assetMetadataSchema>;
};
export type ObjectCatalog = {
  libraries: {
    id: string;
    name: string;
    count: number;
    source: string;
    builtin: boolean;
  }[];
  items: ObjectItem[];
  errors: string[];
};
