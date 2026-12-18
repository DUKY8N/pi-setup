---
name: ego-bookmarks
description: ego 브라우저에서 URL 없이 사이트 이름만으로 열어 달라고 할 때 Raindrop.io 북마크에서 찾아 연다.
---

# ego-bookmarks

아래 명령에서 `이름`만 바꿔 실행한다. 스크립트 파일은 읽지 않는다.

```bash
{ cat ~/.pi/agent/skills/ego-bookmarks/open.js; echo 'await openBookmark("이름");'; } | ego-browser nodejs
```

출력은 Raindrop.io에서 찾은 북마크 목록(JSON)이다. ego에 로그인된 Raindrop 세션을 쓴다.

- `{"error":"login"}`: Raindrop 로그인 페이지를 열어 두었다. 사용자에게 로그인을 부탁한다.

- 1개: 이미 열려 있다. 연 사이트를 알린다.
- 여러 개: 후보를 보여 주고 사용자에게 고르게 한다. 고르면 그 제목으로 다시 실행한다.
- 0개: 추측해서 열지 않는다. 북마크에 없다고 알린다.
