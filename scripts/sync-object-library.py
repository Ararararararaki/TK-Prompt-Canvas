"""Reproduce reviewed object packs. Default is a dry run; all WAN uses Clash.

No source image is repainted or upscaled. Downloads are hash-verified, and
installation is additive: an existing differing byte stream is an error.
"""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor, as_completed
import argparse
import hashlib
import json
import time
import zipfile

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / '.cache' / 'object-expansion'
PROXY = 'http://127.0.0.1:7890'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def emit(value):
    print(json.dumps(value, ensure_ascii=True), flush=True)


def checked_write(target, data):
    if target.exists():
        if target.read_bytes() != data:
            raise ValueError('Refusing to overwrite different file: ' + str(target))
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open('xb') as output:
        output.write(data)
    if target.read_bytes() != data:
        raise ValueError('Write verification failed: ' + str(target))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--download', action='store_true')
    parser.add_argument('--install', action='store_true')
    args = parser.parse_args()
    lock = json.loads((ROOT / 'scripts/object-library-sources.json').read_text(encoding='utf-8'))
    records = lock['items']
    emit({'plan': 'add-only', 'objects': len(records), 'packs': lock['packs'],
          'target': str(ROOT / 'objects'), 'proxy': PROXY,
          'user_data_changes': [], 'download': args.download, 'install': args.install})
    if not (args.download or args.install):
        return
    import httpx
    from PIL import Image
    from io import BytesIO
    CACHE.mkdir(parents=True, exist_ok=True)
    with httpx.Client(proxy=PROXY, trust_env=False, timeout=90, follow_redirects=True) as client:
        def fetch(record):
            target = CACHE / 'fluent-png' / Path(record['origin']).name
            def verify(data):
                git_hash = hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()
                if git_hash != record['gitBlob']:
                    raise ValueError('Upstream blob mismatch: ' + record['origin'])
                if len(data) > 2 * 1024 * 1024 or not data.startswith(b'\x89PNG\r\n\x1a\n'):
                    raise ValueError('Not a bounded PNG')
            if target.exists():
                verify(target.read_bytes())
                return
            if not args.download:
                raise FileNotFoundError('Run --download first: ' + str(target))
            for attempt in range(3):
                try:
                    response = client.get(record['url'])
                    response.raise_for_status()
                    data = response.content
                    verify(data)
                    checked_write(target, data)
                    return
                except (httpx.HTTPError, OSError):
                    if attempt == 2:
                        raise
                    time.sleep(0.5 * (attempt + 1))
        fluent = [r for r in records if r['pack'] == 'fluent']
        with ThreadPoolExecutor(max_workers=6) as pool:
            completed = 0
            for result in as_completed([pool.submit(fetch, r) for r in fluent]):
                result.result()
                completed += 1
                if completed % 100 == 0 or completed == len(fluent):
                    emit({'downloaded_and_verified': completed, 'total': len(fluent)})
    if not args.install:
        return
    archives = {}
    for pack, source in lock['archives'].items():
        archive = CACHE / source['file']
        if sha(archive.read_bytes()) != source['sha256']:
            raise ValueError('Archive hash mismatch: ' + str(archive))
        archives[pack] = zipfile.ZipFile(archive)
    grouped = {key: [] for key in lock['packs']}
    receipts = []
    seen = set()
    for source in ROOT.glob('objects/starter/images/*.png'):
        seen.add(sha(source.read_bytes()))
    for record in records:
        pack, origin = record['pack'], record['origin']
        data = ((CACHE / 'fluent-png' / Path(origin).name).read_bytes() if pack == 'fluent'
                else archives[pack].read(origin))
        digest = sha(data)
        if digest in seen:
            continue
        seen.add(digest)
        image = Image.open(BytesIO(data))
        image.load()
        # The creator's small renders are indexed PNGs with a tRNS alpha table.
        # Decode for measurement only; install the untouched original PNG bytes.
        image = image.convert('RGBA')
        alpha = image.getchannel('A')
        bbox = alpha.getbbox()
        if not bbox or alpha.getextrema()[0] != 0:
            raise ValueError('Empty image or no transparency: ' + origin)
        left, top, right, bottom = bbox
        width, height = image.size
        if min(right - left, bottom - top) < 12:
            raise ValueError('Object too small: ' + origin)
        crop = [left / width, top / height, (right - left) / width, (bottom - top) / height]
        target = ROOT / 'objects' / pack / 'images' / (record['id'] + '.png')
        checked_write(target, data)
        metadata = record['metadata'] | {'crop': crop}
        grouped[pack].append({'id': record['id'], 'file': 'images/' + target.name,
                              'name': record['name'], 'metadata': metadata})
        receipts.append({'pack': pack, 'id': record['id'], 'origin': origin,
                         'sha256': digest, 'bytes': len(data), 'size': [width, height],
                         'visibleSize': [right - left, bottom - top]})
    for pack, items in grouped.items():
        folder = ROOT / 'objects' / pack
        manifest = {'format': 'tk-object-library/1', 'id': pack,
                    'name': lock['packs'][pack], 'items': items}
        checked_write(folder / 'library.tkassets.json',
                      (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
        notices = ['LICENSE.txt']
        if pack == 'fluent':
            checked_write(folder / 'LICENSE.txt', (ROOT / 'objects/starter/Microsoft-LICENSE.txt').read_bytes())
            checked_write(folder / 'Unicode-LICENSE.txt', (CACHE / 'Unicode-LICENSE.txt').read_bytes())
            notices.append('Unicode-LICENSE.txt')
        else:
            checked_write(folder / 'LICENSE.txt', archives[pack].read('License.txt'))
        emit({'installed_pack': pack, 'count': len(items), 'notices': notices})
    checked_write(ROOT / 'objects/catalog.json',
                  (json.dumps({'format': 'tk-object-catalog/1', 'manifests':
                               ['starter/library.tkassets.json'] +
                               [p + '/library.tkassets.json' for p in grouped]}, indent=2) + '\n').encode())
    checked_write(ROOT / 'objects/sources.lock.json',
                  (json.dumps({'version': 1, 'sources': lock['sources'], 'files': receipts},
                              ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
    for archive in archives.values():
        archive.close()
    emit({'installed_unique_new_pngs': len(receipts), 'original_starter_unchanged': True})


if __name__ == '__main__':
    main()
