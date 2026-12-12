"""Check Pandoc EPUB3 output without extracting it. Run EPUBCheck separately."""

import argparse
import posixpath
import sys
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile


def validate(book, toc_title):
    files = set(book.namelist())
    ids = {}
    links = []
    toc_count = 0
    for path in sorted(files):
        if not path.endswith(('.xhtml', '.opf', '.ncx', '.svg', '.xml')):
            continue
        try:
            root = ET.fromstring(book.read(path))
        except ET.ParseError as error:
            yield f'{path}: {error}'
            continue
        if '\ufffd' in ET.tostring(root, encoding='unicode'):
            yield f'{path}: U+FFFD 발견'
        if not path.endswith('.xhtml'):
            continue
        ids[path] = set()
        for node in root.iter():
            anchor = node.get('id')
            if anchor:
                if anchor in ids[path]:
                    yield f'{path}: 중복 ID #{anchor}'
                ids[path].add(anchor)
            for attr in ('href', 'src'):
                if node.get(attr):
                    links.append((path, node.get(attr)))
        for nav in root.iter('{http://www.w3.org/1999/xhtml}nav'):
            if 'toc' not in nav.get('{http://www.idpf.org/2007/ops}type', '').split():
                continue
            toc_count += 1
            heading = nav.find('{*}h1')
            title = ''.join(heading.itertext()).strip() if heading is not None else ''
            if not title or (toc_title is not None and title != toc_title):
                yield f'{path}: 목차 제목 확인 필요: {title!r}'
            if not nav.findall('.//{*}a[@href]'):
                yield f'{path}: 빈 목차'
    if toc_count != 1:
        yield f'목차 수: {toc_count} (기대: 1)'
    for source, href in links:
        url = urlsplit(href)
        if url.scheme or url.netloc:
            continue
        target = source
        if url.path:
            target = posixpath.normpath(posixpath.join(posixpath.dirname(source), unquote(url.path)))
        if target not in files:
            yield f'{source}: 없는 파일 → {href}'
        elif url.fragment and target in ids and unquote(url.fragment) not in ids[target]:
            yield f'{source}: 없는 앵커 → {href}'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('epub')
    parser.add_argument('--toc-title')
    args = parser.parse_args()
    try:
        with ZipFile(args.epub) as book:
            errors = list(validate(book, args.toc_title))
    except (OSError, BadZipFile, ValueError) as error:
        sys.exit(str(error))
    if errors:
        sys.exit('\n'.join(errors))
    print('OK: XML, U+FFFD, 목차, XHTML 내부 링크')


if __name__ == '__main__':
    main()
