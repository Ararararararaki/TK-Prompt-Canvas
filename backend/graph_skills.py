"""Read selected SKILL.md instructions without running any skill scripts."""

from hashlib import sha256
import os
from pathlib import Path
import re

import yaml


LAYOUT_SKILL = 'moss-image-prompt-enhancer'
MAX_BYTES = 131072


def _read(file):
    with file.open('rb') as stream:
        content = stream.read(MAX_BYTES + 1)
    if len(content) > MAX_BYTES:
        raise ValueError('Skill 文档超过 128 KiB，请在原文件中缩短后重试。')
    return content.decode('utf-8-sig')


def _paths(directories):
    roots = [
        ('dsh', 'DSH', Path(os.environ.get('DSH_HOME', Path.home() / '.dsh')) / 'skills'),
        ('codex', 'Codex', Path(os.environ.get('CODEX_HOME', Path.home() / '.codex')) / 'skills'),
    ]
    for value in directories:
        try:
            folder = Path(value).resolve()
        except OSError:
            continue
        key = sha256(str(folder).encode()).hexdigest()[:16]
        roots.append(('local:' + key, '本地目录', folder))
    for prefix, origin, root in roots:
        try:
            folders = [root] if (root / 'SKILL.md').is_file() else sorted(root.iterdir())
        except OSError:
            continue
        for folder in folders:
            if folder.name.startswith('.') or len(folder.name) > 200:
                continue
            skill = folder / 'SKILL.md'
            if skill.is_file():
                yield prefix + ':' + folder.name, origin, skill


def _metadata(skill):
    document = _read(skill)
    header = re.match(r'^---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|$)', document, re.S)
    meta = yaml.safe_load(header[1]) if header else {}
    meta = meta if isinstance(meta, dict) else {}
    body = document[header.end():].strip() if header else document.strip()
    if not body:
        raise ValueError('Skill 正文为空。')
    name = str(meta.get('label') or meta.get('name') or skill.parent.name).strip()[:100]
    description = ' '.join(str(meta.get('description') or '').split())[:320]
    style = str(meta.get('output') or meta.get('style') or '').strip().lower()
    if style in ('layout', 'moss-layout') or skill.parent.name == LAYOUT_SKILL:
        format = 'layout'
    elif style in ('tags', 'danbooru') or skill.parent.name == 'anima-tagger':
        format = 'tags'
    else:
        format = 'caption'
    return name or skill.parent.name[:100], description, format, body


def catalog(directories):
    entries = []
    for ident, origin, skill in _paths(directories):
        try:
            name, description, format, _ = _metadata(skill)
        except (OSError, ValueError, yaml.YAMLError):
            continue
        entries.append({'source': 'file', 'id': ident, 'origin': origin,
                        'name': name, 'description': description, 'format': format})
    return entries


def instructions(directories, ident, format):
    for found, _, skill in _paths(directories):
        if found != ident:
            continue
        try:
            _, _, _, body = _metadata(skill)
            reference = skill.parent / 'references' / 'layout.md'
            if format == 'layout' and reference.is_file():
                body += '\n\nSkill Layout 参考\n' + _read(reference)
            return body
        except (OSError, UnicodeError, yaml.YAMLError):
            raise ValueError('无法读取所选 Skill 的 SKILL.md，请检查原文件或重新选择。') from None
    raise ValueError('找不到所选 Skill，请恢复 Skill 目录或重新选择。')
