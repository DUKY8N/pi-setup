"""Protect fenced code in Markdown before translation and verify restored files."""

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

FENCE = re.compile(r'([ \t]*(?:>[ \t]*)*)(`{3,}|~{3,})(.*)')
TOKEN = re.compile(r'⟦CODE-\d+⟧')
# Consume escapes and unmatched runs whole; closing runs must match in length.
INLINE = re.compile(r'\\[\\`]|(`+)(?!`)(.*?)(?<!`)\1(?!`)|`+', re.DOTALL)


def inline_codes(masked):
    codes = Counter()
    text = TOKEN.sub('\n\n', masked).replace('\r\n', '\n')
    for paragraph in re.split(r'\n[ \t]*\n', text):
        for span in INLINE.finditer(paragraph):
            if span[2] is not None:
                value = span[2].replace('\n', ' ')
                if value.startswith(' ') and value.endswith(' ') and value.strip(' '):
                    value = value[1:-1]
                codes[value] += 1
    return codes


def read(path):
    return path.read_bytes().decode('utf-8')


def documents(folder):
    paths = sorted(p.relative_to(folder) for p in folder.rglob('*')
                   if p.is_file() and p.suffix.lower() in {'.md', '.mdx', '.markdown'})
    if not paths:
        raise ValueError(f'{folder}: Markdown 파일 없음')
    return paths


def protect(text, path):
    if '⟦CODE-' in text:
        raise ValueError(f'{path}: 예약된 자리표시 문자열 발견')
    output, blocks = [], []
    lines = iter(text.splitlines(keepends=True))
    for line in lines:
        opening = FENCE.fullmatch(line.rstrip('\r\n'))
        if not opening or (opening[2][0] == '`' and '`' in opening[3]):
            output.append(line)
            continue
        prefix, fence, _ = opening.groups()
        closing = re.compile(r'([ \t]*(?:>[ \t]*)*)' + fence + fence[0] + r'*[ \t]*')
        block = [line]
        for line in lines:
            block.append(line)
            end = closing.fullmatch(line.rstrip('\r\n'))
            if end and end[1].count('>') == prefix.count('>'):
                break
        else:
            raise ValueError(f'{path}: 닫히지 않은 펜스 {fence}')
        token = f'⟦CODE-{len(blocks) + 1:04d}⟧'
        output.append(token + '\n')
        blocks.append(''.join(block))
    return ''.join(output), blocks


def prepare(src, work):
    files = documents(src)
    if work.exists() and any(work.iterdir()):
        raise ValueError(f'{work}: 새 작업에는 빈 폴더가 필요합니다')
    blocks = {}
    for path in files:
        masked, blocks[str(path)] = protect(read(src / path), path)
        target = work / 'input' / path
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open('x', encoding='utf-8', newline='') as out:
            out.write(masked)
    (work / 'translated').mkdir(exist_ok=True)
    with (work / 'blocks.json').open('x', encoding='utf-8') as out:
        json.dump(blocks, out, ensure_ascii=False)
    print(f'{len(files)}개 준비: {work / "input"} → {work / "translated"}')


def restore(work, dst):
    blocks = json.loads(read(work / 'blocks.json'))
    paths = documents(work / 'input')
    if set(map(str, paths)) != set(blocks):
        raise ValueError('input 파일 목록이 준비 단계와 다릅니다')
    for path in paths:
        original = blocks[str(path)]
        text = read(work / 'translated' / path)
        expected = [f'⟦CODE-{i:04d}⟧' for i in range(1, len(original) + 1)]
        lines = text.splitlines(keepends=True)
        markers = [line.rstrip('\r\n') for line in lines if '⟦CODE-' in line]
        if markers != expected:
            raise ValueError(f'{path}: 자리표시 누락·순서·독립 줄 확인 필요')
        replacements = dict(zip(expected, original))
        result = ''.join(replacements.get(line.rstrip('\r\n'), line) for line in lines)
        if not result.strip() or protect(result, path)[1] != original:
            raise ValueError(f'{path}: 빈 번역 또는 코드 블록 불일치')
        target = dst / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(result.encode('utf-8'))
    print(f'복원 완료: {dst}')


def check(src, dst):
    errors = []
    for path in documents(src):
        target = dst / path
        if not target.is_file() or not read(target).strip():
            errors.append(f'{path}: 누락 또는 빈 파일')
            continue
        before, original = protect(read(src / path), path)
        after, restored = protect(read(target), path)
        if original != restored:
            errors.append(f'{path}: 코드 블록 불일치')
        expected, actual = inline_codes(before), inline_codes(after)
        for label, diff in [('누락', expected - actual), ('추가', actual - expected)]:
            for code, count in diff.items():
                errors.append(f'{path}: 인라인 코드 {label} {count}회: {code!r}')
        source_body = TOKEN.sub('', before).strip()
        translated_body = TOKEN.sub('', after).strip()
        if source_body and not translated_body:
            errors.append(f'{path}: 본문 전체 누락')
        elif len(translated_body) < 0.35 * len(source_body):
            print(f'검토: {path}: 코드 제외 본문 길이 35% 미만', file=sys.stderr)
    if errors:
        raise ValueError('\n'.join(errors))
    print('OK: 파일 누락·빈 파일·코드 블록·인라인 코드 검사')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['prepare', 'restore', 'check'])
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    src, dst = args.source.resolve(), args.destination.resolve()
    if src == dst or src in dst.parents or dst in src.parents:
        parser.error('입력과 출력은 서로 겹치지 않는 폴더여야 합니다')
    try:
        {'prepare': prepare, 'restore': restore, 'check': check}[args.action](src, dst)
    except (OSError, ValueError, KeyError) as error:
        sys.exit(str(error))
