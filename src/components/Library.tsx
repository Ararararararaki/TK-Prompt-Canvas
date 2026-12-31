import { Cards } from "./Fusion";
import { useEffect, useState } from "react";
import { FolderInput, ImagePlus, Search, Images } from "lucide-react";
import { isLibraryAsset } from "../../shared/model";
import { useStore } from "../core/store";
import { importImages } from "../core/actions";
import AssetBrowser from "./AssetBrowser";
import { useFolderImport, FolderImportStatus } from "./FolderImport";
import ObjectBrowser from "./ObjectBrowser";
import CharacterBrowser from "./CharacterBrowser";
import GraphNodePresetLibrary from "./GraphNodePresetLibrary";
import ToolkitGallery from "./ToolkitGallery";
import TagSearchInput from "./TagSearchInput";

type LibraryTab =
  "cards" | "assets" | "gallery" | "characters" | "presets" | "objects";
const libraryTabs: LibraryTab[] = [
  "cards",
  "assets",
  "gallery",
  "characters",
  "presets",
  "objects",
];
const libraryTabKey = "tk-resource-tab";

function readLibraryTab(): LibraryTab {
  try {
    const saved = localStorage.getItem(libraryTabKey);
    if (saved === "prompts") return "presets";
    return libraryTabs.find((tab) => tab === saved) ?? "assets";
  } catch {
    return "assets";
  }
}

export default function Library({
  selectedGraphId,
}: {
  selectedGraphId?: string;
}) {
  const p = useStore((s) => s.project),
    busy = useStore((s) => s.busy),
    [tab, setTab] = useState<LibraryTab>(readLibraryTab),
    [queries, setQueries] = useState<Record<LibraryTab, string>>({
      cards: "",
      assets: "",
      gallery: "",
      characters: "",
      presets: "",
      objects: "",
    });

  function pickTab(next: LibraryTab) {
    setTab(next);
    try {
      localStorage.setItem(libraryTabKey, next);
    } catch {}
  }

  useEffect(() => {
    const locate = () => {
      pickTab("assets");
      setQueries((current) =>
        current.assets ? { ...current, assets: "" } : current,
      );
    };
    window.addEventListener("assets:locate", locate);
    return () => window.removeEventListener("assets:locate", locate);
  }, []);

  const libraryCount = p.assets.filter(isLibraryAsset).length;
  const query = queries[tab];
  const folderImport = useFolderImport();

  return (
    <aside className="library panel library-renovated" aria-label="项目资源">
      <div className="panel-tabs resource-tabs">
        <button
          className={tab === "assets" ? "active" : ""}
          aria-pressed={tab === "assets"}
          onClick={() => pickTab("assets")}
          title={`项目素材（${libraryCount} 张）`}
        >
          <Images size={13} />
          素材
          {libraryCount > 0 && <small>{libraryCount}</small>}
        </button>
        <button
          className={tab === "gallery" ? "active" : ""}
          aria-pressed={tab === "gallery"}
          onClick={() => pickTab("gallery")}
          title="浏览 TK 多重画廊"
        >
          画廊
        </button>
        <button
          className={tab === "characters" ? "active" : ""}
          aria-pressed={tab === "characters"}
          onClick={() => pickTab("characters")}
          title="角色标签卡、星标常用与人物组合"
        >
          人物
        </button>
        <button
          className={tab === "presets" ? "active" : ""}
          aria-pressed={tab === "presets"}
          onClick={() => pickTab("presets")}
          title="节点预设、人物组合、额外修改与文字模板"
        >
          预设
        </button>
        <button
          className={tab === "objects" ? "active" : ""}
          aria-pressed={tab === "objects"}
          onClick={() => pickTab("objects")}
          title="物件库 · 拖入即带 MOSS 描述"
        >
          物件
        </button>
        <button
          aria-pressed={tab === "cards"}
          className={tab === "cards" ? "active" : ""}
          onClick={() => pickTab("cards")}
        >
          卡片
        </button>
        <div className="resource-actions">
          <button
            className="icon-button"
            aria-label="导入文件夹及子目录"
            title="导入文件夹及子目录 · 仅归档到素材"
            disabled={folderImport.active || folderImport.pending}
            onClick={() => void folderImport.start()}
          >
            <FolderInput size={14} />
          </button>
          <button
            className="icon-button"
            aria-label="导入本地图片"
            title="导入图片 · Ctrl I"
            disabled={busy}
            onClick={() => void importImages(undefined, undefined, true)}
          >
            <ImagePlus size={14} />
          </button>
        </div>
      </div>
      <FolderImportStatus control={folderImport} />
      {tab === "characters" ? (
        <TagSearchInput
          label="搜索资源"
          source="danbooru"
          value={query}
          setValue={(value) =>
            setQueries((current) => ({ ...current, characters: value }))
          }
          whole
          charactersOnly
        />
      ) : (
        tab !== "gallery" && (
          <div className={"resource-query resource-query-" + tab}>
            <label className="search library-search-compact">
              <Search size={13} />
              <input
                aria-label="搜索资源"
                value={query}
                onChange={(e) => {
                  const value = e.target.value;
                  setQueries((current) => ({ ...current, [tab]: value }));
                }}
                placeholder={
                  tab === "cards"
                    ? "搜索卡片、文字、备注…"
                    : tab === "objects"
                      ? "搜索物件、标签…"
                      : tab === "presets"
                        ? "搜索节点预设、人物组、额外修改或模板…"
                        : "搜索项目素材…"
                }
              />
            </label>
            {tab === "assets" && <div id="asset-filter-anchor" />}
          </div>
        )
      )}
      <div className="library-content">
        {tab === "cards" ? (
          <Cards query={query} />
        ) : tab === "assets" ? (
          <AssetBrowser
            query={query}
            clearQuery={() => setQueries((prev) => ({ ...prev, assets: "" }))}
          />
        ) : tab === "gallery" ? (
          <ToolkitGallery key={p.id} />
        ) : tab === "characters" ? (
          <CharacterBrowser query={query} />
        ) : tab === "objects" ? (
          <ObjectBrowser query={query} />
        ) : (
          <GraphNodePresetLibrary query={query} selectedId={selectedGraphId} />
        )}
      </div>
    </aside>
  );
}
