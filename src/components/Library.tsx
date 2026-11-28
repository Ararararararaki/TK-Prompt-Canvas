import { useEffect, useState } from "react";
import {
  FolderInput,
  ImagePlus,
  Search,
  Images,
  TextCursorInput,
  Plus,
} from "lucide-react";
import { isLibraryAsset } from "../../shared/model";
import { useStore } from "../core/store";
import { importImages, placePromptText } from "../core/actions";
import AssetBrowser from "./AssetBrowser";
import { useFolderImport, FolderImportStatus } from "./FolderImport";
import ObjectBrowser from "./ObjectBrowser";
import CharacterBrowser from "./CharacterBrowser";
import GraphNodePresetLibrary from "./GraphNodePresetLibrary";
import ToolkitGallery from "./ToolkitGallery";
import TagSearchInput from "./TagSearchInput";
type LibraryTab =
  "assets" | "gallery" | "prompts" | "objects" | "characters" | "presets";
const libraryTabs: LibraryTab[] = [
  "assets",
  "gallery",
  "prompts",
  "objects",
  "characters",
  "presets",
];
const libraryTabKey = "tk-resource-tab";
function readLibraryTab() {
  try {
    const saved = localStorage.getItem(libraryTabKey);
    return libraryTabs.find((tab) => tab === saved) ?? "assets";
  } catch {
    return "assets";
  }
}
const promptTemplates = [
  "人物与外观",
  "服装与造型",
  "动作与姿态",
  "场景与光影",
  "全局描述",
];
export default function Library({
  selectedGraphId,
}: {
  selectedGraphId?: string;
}) {
  const p = useStore((s) => s.project),
    busy = useStore((s) => s.busy),
    [tab, setTab] = useState<LibraryTab>(readLibraryTab),
    [queries, setQueries] = useState<Record<LibraryTab, string>>({
      assets: "",
      gallery: "",
      prompts: "",
      objects: "",
      characters: "",
      presets: "",
    });
  function pickTab(tab: LibraryTab) {
    setTab(tab);
    try {
      localStorage.setItem(libraryTabKey, tab);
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
  const templates = promptTemplates.filter((name) =>
    name.includes(query.trim()),
  );
  const folderImport = useFolderImport();
  return (
    <aside className="library panel">
      <div className="panel-heading">
        <span>项目资源</span>
        <span className="muted">{libraryCount}</span>
      </div>
      <div className="panel-tabs resource-tabs">
        <button
          className={tab === "assets" ? "active" : ""}
          aria-pressed={tab === "assets"}
          onClick={() => pickTab("assets")}
        >
          <Images size={14} />
          素材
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
          className={tab === "prompts" ? "active" : ""}
          aria-pressed={tab === "prompts"}
          onClick={() => pickTab("prompts")}
        >
          <TextCursorInput size={14} />
          提示词
        </button>
        <button
          className={tab === "presets" ? "active" : ""}
          aria-pressed={tab === "presets"}
          onClick={() => pickTab("presets")}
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
          className={tab === "characters" ? "active" : ""}
          aria-pressed={tab === "characters"}
          onClick={() => pickTab("characters")}
          title="查找角色与身份资料"
        >
          人物
        </button>
        <div className="resource-actions">
          <button
            className="icon-button"
            aria-label="导入文件夹及子目录"
            title="导入文件夹及子目录 · 仅归档到素材"
            disabled={folderImport.active || folderImport.pending}
            onClick={() => void folderImport.start()}
          >
            <FolderInput size={15} />
          </button>
          <button
            className="icon-button"
            aria-label="导入本地图片"
            title="导入图片 · Ctrl I"
            disabled={busy}
            onClick={() => void importImages(undefined, undefined, true)}
          >
            <ImagePlus size={15} />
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
          <label className="search">
            <Search size={14} />
            <input
              aria-label="搜索资源"
              value={query}
              onChange={(e) => {
                const value = e.target.value;
                setQueries((current) => ({ ...current, [tab]: value }));
              }}
              placeholder={
                tab === "objects"
                  ? "搜索物件、标签…"
                  : tab === "prompts"
                    ? "搜索提示词卡片…"
                    : tab === "presets"
                      ? "搜索预设名称、用途、Skill 或正文…"
                      : "搜索当前项目…"
              }
            />
          </label>
        )
      )}
      <div className="library-content">
        {tab === "assets" ? (
          <AssetBrowser query={query} />
        ) : tab === "gallery" ? (
          <ToolkitGallery key={p.id} />
        ) : tab === "characters" ? (
          <CharacterBrowser query={query} />
        ) : tab === "objects" ? (
          <ObjectBrowser query={query} />
        ) : tab === "presets" ? (
          <GraphNodePresetLibrary query={query} selectedId={selectedGraphId} />
        ) : (
          <div className="prompt-library">
            {templates.map((name) => (
              <button
                className="prompt-template"
                key={name}
                onClick={() => placePromptText(name, name)}
              >
                <TextCursorInput size={17} />
                <span>{name}</span>
                <Plus size={14} />
              </button>
            ))}
            {!templates.length && <p className="hint">没有匹配的提示词卡片</p>}
          </div>
        )}
      </div>
    </aside>
  );
}
