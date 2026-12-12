# 리더 호환성과 렌더 검사

알아둘 리더 동작:
- **Readest**: 다크 모드에서 책 CSS의 밝은 단색 배경(휘도 > 0.85인 hex/rgb)을 앱 배경색으로 바꿈. `body.theme-dark code`에 자기 배경을 칠하므로 `<pre>` 안 inline `<code>`가 **줄마다 박스**로 보임. 문단에 앱 설정의 들여쓰기·양쪽 정렬을 적용. 테마 신호는 `body.theme-dark`/`theme-light`, `html { color-scheme }`.
- **Apple 도서**: `:root { color-scheme: light dark }` + `prefers-color-scheme` 지원. 회색/야간 테마에서 `background-color`가 무시된다는 보고. 테마 클래스 `epub-white/sepia/gray/night`(iOS 15+), `__ibooks_internal_theme` 속성.
- **Readium 계열**: `html.readium-night-on`.
- 스크롤이 안 되는 리더(전자잉크 등): `pre-wrap`이 없으면 긴 코드 줄이 잘림.
- `word-break: keep-all` + 리더의 양쪽 정렬 = 띄어쓰기가 적은 줄에 큰 공백(한국어·중국어·일본어에서 두드러짐) → 쓰지 않음.
- pandoc은 코드 줄마다 `<a aria-hidden>` 앵커를 넣고, `<head>`에 `white-space: pre` 같은 인라인 스타일을 넣음 → `!important`로 덮어씀.

원칙: 색은 **CSS 변수**로, 배경은 **반투명 rgba**로 둡니다. 어떤 페이지 배경(흰색·세피아·검정) 위에서도 "살짝 구분되는 블록"이 되고 Readest의 밝은 배경 치환 대상에서도 빠집니다. 테마 신호를 모두 받아 변수만 바꿉니다.

책 속 목차 페이지(nav.xhtml)도 같은 CSS를 씁니다. 리더의 양쪽 정렬이 긴 제목의 글자 사이를 벌리고, 목록 번호가 제목에 이미 있는 절 번호와 겹치므로 `assets/epub.css`에서 목차를 왼쪽으로 정렬하고 목록 번호를 숨깁니다.

그림(SVG는 대개 투명 배경에 검은 선)은 다크 테마에서 안 보이므로 다크 변수에서만 `img { background: rgba(255,255,255,.94) }`를 줍니다(불투명 hex 흰색은 Readest가 앱 배경색으로 바꿔 버림).

## 모바일 폭 비교

- **렌더 비교**: EPUB을 풀어 xhtml을 Playwright(Chrome)로 폭 360~390px 스크린샷. 본문 몇 쪽과 함께 **nav.xhtml(목차 페이지)도 반드시** 찍습니다. 네 가지를 나란히 비교합니다:
  1) 라이트
  2) Readest 다크 재현: `body`에 `theme-dark` 추가 + `html,body{text-align:justify;background:#222;color:#ddd}`, `p{text-indent:2em}`, `pre,code{white-space:pre-wrap!important}`, `body.theme-dark code{background:#1f1f1f}` 주입
  3) 세피아: `html,body{background:#f8f1e3}`
  4) 기기 다크: `color_scheme='dark'` + 어두운 배경
  확인할 것: 긴 코드 줄 줄바꿈, 코드 블록 배경이 한 덩어리인지, 토큰 색 대비, 인라인 코드, 라벨·콜아웃, 문단 들여쓰기.
