import {tagKey} from "../../shared/wd14-result";
import {mainTagSource,type GraphEdge} from "../../shared/prompt-graph";
import { useStore } from "../core/store";
import { updatePromptGraph } from "../core/prompt-graph";
import "./stage-tag-filter.css";
type Row = { tag: string; category: string; selectedByDefault: boolean; exclusiveSlot?:string; exclusiveValue?:string };
type TagFilter = NonNullable<GraphEdge["tagFilter"]>;
const setOfTags = (tags?: string[]) => new Set((tags ?? []).map(tagKey));

export function isCardTagSelected(row: Row, filter?: TagFilter) {
  const key = tagKey(row.tag);
  if (filter?.excludeTags?.some(tag => tagKey(tag) === key)) return false;
  if (filter?.includeTags?.some(tag => tagKey(tag) === key)) return true;
  return filter?.categories ? filter.categories.includes(row.category) : row.selectedByDefault;
}

function writeFilter(categories: string[] | undefined, include: Set<string>, exclude: Set<string>): TagFilter | undefined {
  return categories !== undefined || include.size || exclude.size
    ? { categories, includeTags: include.size ? [...include] : undefined, excludeTags: exclude.size ? [...exclude] : undefined }
    : undefined;
}

/** An explicit per-tag choice wins over category/default choices during OC merge. */
export function toggleCardTag(row: Row, filter?: TagFilter): TagFilter | undefined {
  const key = tagKey(row.tag);
  const include = setOfTags(filter?.includeTags);
  const exclude = setOfTags(filter?.excludeTags);
  const selected = isCardTagSelected(row, filter);
  include.delete(key);
  exclude.delete(key);
  if (selected) exclude.add(key);
  else include.add(key);
  return writeFilter(filter?.categories, include, exclude);
}

/** Category choices continue to apply on future WD14 runs, not only to the tags shown today. */
export function setCardTagCategories(ids: string[], enabled: boolean, rows: Row[], filter?: TagFilter): TagFilter {
  const categories = new Set(filter?.categories ?? rows.filter(r => r.selectedByDefault).map(r => r.category));
  const include = setOfTags(filter?.includeTags);
  const exclude = setOfTags(filter?.excludeTags);
  const byTag = new Map(rows.map(r => [tagKey(r.tag),r.category]));
  if (!filter?.categories) {
    // Some default role selections can mix included and excluded tags within a category.
    // Keep that distinction when materializing the default as explicit category choices.
    for (const row of rows) {
      const key = tagKey(row.tag);
      if (include.has(key) || exclude.has(key)) continue;
      if (!row.selectedByDefault && categories.has(row.category)) exclude.add(key);
    }
  }
  const changed = new Set(ids);
  for (const id of ids) {
    if (enabled) categories.add(id);
    else categories.delete(id);
  }
  for (const tag of [...include, ...exclude]) {
    if (changed.has(byTag.get(tag) ?? "")) {
      include.delete(tag);
      exclude.delete(tag);
    }
  }
  return writeFilter([...categories], include, exclude)!;
}

/** Default for all image cards and the anchor/main image. Card-level override remains independent. */
export function ImageTagSourceControl({groupId,compact=false}:{groupId:string;compact?:boolean}) {
  const value=useStore(s=>{
    const n=s.project.promptGraph.nodes.find(n=>n.id===groupId);
    if(!n||(n.kind!=="combine"&&n.kind!=="transform"))return "wd14";
    return mainTagSource(s.project.promptGraph,n);
  });
  return <label className={"image-tag-source"+(compact?" compact":"")} title="当前组主图和图片素材默认标签来源。使用导入标签时不调用 WD14。">
    <span>图片标签</span>
    <select aria-label="组合图片标签来源" value={value} onChange={e=>{
      const imageTagSource=e.currentTarget.value as "wd14"|"imported";
      updatePromptGraph(g=>({...g,nodes:g.nodes.map(n=>n.id===groupId&&(n.kind==="combine"||n.kind==="transform")?{...n,imageTagSource}:n)}));
    }}><option value="wd14">WD14 反推</option><option value="imported">使用导入标签</option></select>
  </label>;
}
