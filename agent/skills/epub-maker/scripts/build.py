"""Build and check a book using files next to book.md and the bundled assets."""

import argparse
import re
import subprocess
import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
ASSETS = SCRIPTS.parent / 'assets'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('book', type=Path)
    parser.add_argument('--toc-title', help='Expected title for validation')
    parser.add_argument('--mathml', action='store_true')
    args = parser.parse_args()
    book = args.book.resolve()
    folder = book.parent
    version = subprocess.check_output(['pandoc', '--version'], text=True).splitlines()[0]
    match = re.search(r'(\d+)\.(\d+)', version)
    if not match or int(match[1]) < 3:
        sys.exit(f'Pandoc 3 이상 필요: {version}')
    highlight = '--syntax-highlighting' if tuple(map(int, match.groups())) >= (3, 8) else '--highlight-style'
    command = [
        'pandoc', '--metadata-file=meta.yaml',
        '-f', 'markdown-smart+fenced_divs+bracketed_spans+pipe_tables',
        '-t', 'epub3', '-o', 'out.epub', '--toc', '--toc-depth=2', '--split-level=2',
        '--css', str(ASSETS / 'epub.css'), f'{highlight}={ASSETS / "nocolor.theme"}',
    ]
    if (folder / 'cover.png').is_file():
        command.append('--epub-cover-image=cover.png')
    if args.mathml:
        options = subprocess.check_output(['pandoc', '--help'], text=True)
        command.append('--math-method=mathml' if '--math-method' in options else '--mathml')
    subprocess.run([*command, str(book)], cwd=folder, check=True)
    check = [sys.executable, str(SCRIPTS / 'validate.py'), 'out.epub']
    if args.toc_title:
        check.extend(['--toc-title', args.toc_title])
    subprocess.run(check, cwd=folder, check=True)
    print(folder / 'out.epub')


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.exit(error.returncode)
    except OSError as error:
        sys.exit(str(error))
