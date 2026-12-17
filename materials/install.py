"""Opt-in personal installation. Do not overwrite an existing library or image."""
import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import ssl
import time
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
PACK = "safebooru-v1"


def download(row):
    url = urlsplit(row["url"])
    if (url.scheme != "https" or url.netloc != "safebooru.org"
            or not re.fullmatch(r"/(images|samples)/[0-9]+/[a-z0-9_]+\.[a-z]+", url.path)):
        raise ValueError("Invalid source")
    conn = http.client.HTTPSConnection("127.0.0.1", 7890, timeout=20, context=ssl.create_default_context())
    try:
        conn.set_tunnel("safebooru.org", 443)
        conn.request("GET", url.path, headers={"User-Agent": "TK-Prompt-Canvas/0.16.5 (personal reference pack)"})
        response = conn.getresponse()
        if response.status in (429, 403):
            raise SystemExit("图源暂停访问，请稍后继续。")
        if response.status != 200:
            raise ValueError("HTTP " + str(response.status))
        data = response.read(6000001)
        if len(data) > 6000000 or hashlib.sha256(data).hexdigest() != row["sha256"]:
            raise ValueError("内容已变动，跳过")
        return data
    finally:
        conn.close()


def install(root, category):
    catalog = json.loads((HERE / PACK / "catalog.json").read_text(encoding="utf8"))
    folder = root / "library" / PACK
    rows = [row for row in catalog if not category or row["category"] == category]
    if not rows:
        raise SystemExit("没有这个分类")
    print(f"按原图源获取 {len(rows)} 张参考图，已存在的文件不会覆盖。保存至 {folder}")
    print("仅限个人使用。请先阅读 https://safebooru.org/index.php?page=tos")
    print("仅使用本机 HTTP 代理 127.0.0.1:7890。可按 Ctrl+C 中断，重新运行可续传。")
    if input("确认下载请输入 Y：").strip().upper() != "Y":
        return
    folder.mkdir(parents=True, exist_ok=True)
    index = folder / "catalog.json"
    if index.exists():
        if json.loads(index.read_text(encoding="utf8")) != catalog:
            raise SystemExit("已有不同版本的素材库，未覆盖。")
    else:
        with index.open("x", encoding="utf8") as f:
            json.dump(catalog, f, ensure_ascii=False)
    ok = 0
    for i, row in enumerate(rows, 1):
        if not isinstance(row["id"], int) or row["ext"] not in ("jpeg", "png", "webp"):
            raise ValueError("Invalid image record")
        path = folder / (str(row["id"]) + "." + row["ext"])
        try:
            if not path.exists():
                time.sleep(1)
                data = download(row)
                with path.open("xb") as f:
                    f.write(data)
            if hashlib.sha256(path.read_bytes()).hexdigest() != row["sha256"]:
                raise ValueError("已有文件校验失败，未覆盖")
            ok += 1
        except (ConnectionRefusedError, ssl.SSLError) as e:
            raise SystemExit("代理连接失败，请检查本机 HTTP 代理和证书。") from e
        except (ValueError, OSError, http.client.HTTPException) as e:
            print(path.name, e)
        if i % 10 == 0:
            print(f"{i}/{len(rows)}，校验通过 {ok}", flush=True)
    print(f"可用 {ok}/{len(rows)}。重启 Canvas，在底部素材库打开「分类素材」。")
    if ok != len(rows):
        raise SystemExit(1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, default=Path(os.getenv("TK_CANVAS_DATA") or (Path(HERE.anchor) / "TK_Prompt_Canvas_Data")))
    parser.add_argument("--category", choices=["服装", "表情", "背景", "动作", "光影", "构图"])
    args = parser.parse_args()
    install(args.data.resolve(), args.category)
