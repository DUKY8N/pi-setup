# Pandoc 변환 문제별 조치

## Markdown과 수식

- **목록 앞 빈 줄**: pandoc은 문단 바로 다음 줄의 `- `/`1. `을 목록으로 보지 않고 문단에 이어 붙입니다("…한다. - 항목 - 항목"). 앞줄이 비어 있지 않고 목록·표·제목도 아니면 빈 줄을 넣습니다.
- **수식**: `$…$`가 인라인 코드와 붙어 있으면(`` `f(`$x$`)` ``) pandoc이 경계를 잘못 잡습니다. 인라인 코드를 먼저 토큰으로 빼고 남은 부분의 `$…$`/`$$…$$`를 `\(…\)`/`\[…\]`로 바꾼 뒤 `-tex_math_dollars+tex_math_single_backslash --mathml`로 읽힙니다. `environment` 없이 `\\`로 줄을 나눈 디스플레이 수식은 `\begin{array}{l}…\end{array}`로 감쌉니다. 빌드 출력의 `Could not convert TeX math` 경고가 0이 될 때까지 고칩니다.

## 인코딩과 EPUB 후처리

- **비ASCII 값은 명령줄에 넣지 말고 전부 meta.yaml에** 둡니다(목차 제목 `toc-title`, 제목, 저자 등). 셸 로캘이 `POSIX`/`C`이면 pandoc이 명령줄 인자를 UTF-8로 읽지 못해 `--metadata toc-title=목차`가 목차 페이지에 `������`로 찍힙니다. 같은 값이라도 YAML 파일은 UTF-8로 읽혀 멀쩡합니다. 이 사고가 반복된 적이 있으니 `--metadata`에는 ASCII 값만 쓰고, `locale -a`로 확인한 UTF-8 로캘을 씁니다.
- 빌드 후 손볼 것(파이썬 zipfile로 다시 묶되 `mimetype`을 첫 항목·무압축으로):
  - pandoc 3.1.x는 SVG를 `fileN.svgz`로 저장합니다. 압축 안 된 SVG에 `.svgz`는 틀린 확장자라 `.svg`로 바꾸고 xhtml·opf의 참조도 함께 고칩니다.
  - `--mathml` 출력의 `<mfrac displaystyle="…">`는 EPUBCheck 오류입니다. 속성을 지우고, 분수가 작아지지 않게 CSS에 `math[display="block"] mtd, math[display="block"] mfrac { math-style: normal; }`를 넣습니다.
  - 원본 SVG에 `<?xml-stylesheet href="…fonts.css"?>` 같은 외부 참조가 있으면 복사본에서 그 처리 명령만 지웁니다(줄 전체를 지우면 같은 줄의 `<svg` 시작 태그까지 사라져 치명 오류).
- EPUBCheck가 비ASCII 경로를 찾지 못하면 ASCII 이름의 복사본을 검사합니다.
