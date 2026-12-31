import { characterLabel, seriesLabel } from "../../shared/character-localization";
import { useEffect, useRef, useState } from "react";
import { UserRound } from "lucide-react";
import type { CharacterReference } from "../../shared/model";
import {
  characterSourceLabel,
  type CharacterPage,
} from "../../shared/characters";
import TagSearchInput from "./TagSearchInput";

export default function CharacterLookup({
  onChoose,
  disabled = false,
}: {
  onChoose: (character: CharacterReference) => void;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<CharacterPage["items"]>([]);
  const [searching, setSearching] = useState(false);
  const [status, setStatus] = useState("");
  const turn = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  async function search(online: boolean) {
    const text = query.trim();
    if (disabled || !text) return;
    window.clearTimeout(timer.current);
    const active = ++turn.current;
    setSearching(true);
    setStatus("");
    try {
      const page = await window.desktop.characterBrowse({
        query: text,
        online,
        auto: online,
        limit: 8,
      });
      if (turn.current !== active) return;
      setMatches(page.items);
      if (!page.items.length)
        setStatus(
          page.messages[0] ||
            (online
              ? "没找到角色，试试原文名或标准标签。"
              : "本地没有结果，按 Enter 联网查找。"),
        );
    } catch (error) {
      if (turn.current === active)
        setStatus(
          String(error).replace(
            /^Error invoking remote method '[^']+': (?:Error: )?/,
            "",
          ),
        );
    } finally {
      if (turn.current === active) setSearching(false);
    }
  }

  useEffect(() => {
    timer.current = window.setTimeout(() => void search(false), 280);
    return () => {
      window.clearTimeout(timer.current);
      turn.current++;
    };
  }, [query, disabled]);

  function clear(next: string) {
    turn.current++;
    setQuery(next);
    setMatches([]);
    setSearching(false);
    setStatus("");
  }

  return (
    <>
      <TagSearchInput
        label="搜索新角色"
        source="danbooru"
        value={query}
        whole
        charactersOnly
        setValue={clear}
        onSubmit={() => void search(true)}
      >
        <button
          type="button"
          className="graph-button"
          disabled={disabled || !query.trim()}
          onClick={() => void search(true)}
        >
          联网查找
        </button>
      </TagSearchInput>
      {(searching || status) && (
        <span className="hint" role="status">
          {searching ? "正在查找…" : status}
        </span>
      )}
      {!!matches.length && (
        <div className="quick-image-matches">
          {matches.map(({ key, character }) => {
            const alias = /\p{Script=Han}/u.test(query)
              ? character.aliases?.find((value) => value.includes(query.trim()))
              : undefined;
            return (
              <button
                key={key}
                type="button"
                className="graph-character-option character-lookup-option"
                disabled={disabled}
                onClick={() => {
                  clear("");
                  onChoose(character);
                }}
              >
                <span className="character-lookup-portrait">
                  <UserRound size={19} aria-hidden="true" />
                  {character.thumb && (
                    <img
                      src={"tkasset://character/" + key}
                      alt=""
                      loading="lazy"
                      onError={(event) => {
                        event.currentTarget.hidden = true;
                      }}
                    />
                  )}
                </span>
                <span>
                  <strong>{alias || characterLabel(character)}</strong>
                  <small>
                    {[
                      (alias || character.localizedName) && character.name,
                      seriesLabel(character.series) ||
                        characterSourceLabel[character.source],
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
