# 온라인 대전 (NET)

> 원래 `CLAUDE.md` 한 파일에 있던 내용을 주제별로 옮긴 것이다(2026-12-23). 글 속의 "위 파일 구조"는 `docs/structure.md`, "게임 규칙 절"은 `docs/rules-*.md`, "측정값"은 `docs/measurements.md`, "알려진 개선 과제"는 `docs/notes.md`·`docs/chars.md`를 가리킨다. 목차는 `CLAUDE.md`.

## 동작

- PeerJS 방 코드 방식. 호스트 peer id는 `ko11-<4글자>`. `netHost`/`netJoin`/`setupConn`/`onNetData`.
- 호스트 권한: 호스트만 `step`을 돌리고(`main.ts`의 60Hz `setInterval` → `runSteps`, 렌더와 분리 — `simTick`이라는 이름은 지금 코드에 없다) 2틱마다 `makeSnap` 스냅샷(`t:'s'`)을 보냄. 게스트는 `INP[0]`을 60Hz 타이머로 `t:'i'`(이동 벡터 + down/press/rel 비트)로 보내고, 받은 스냅샷을 `netInterp`가 호스트 시계 기준 80ms 전으로 보간(`applySnap`)해서 그림.
- 배너·효과음·관중 환호·경기 종료는 호스트가 `t:'ev'`로 보냄 (시뮬은 `s.ev`에 push만 하고 `main.ts` `applyLocalEv`가 처리하면서 게스트에 중계한다 — `netEv`라는 이름은 지금 코드에 없다). 일시정지·재개·나가기는 양쪽 다 보낼 수 있음.
- 호스트 = 팀 0(왼쪽), 게스트 = 팀 1. `LOCAL()`이 로컬 사람의 팀 인덱스. 로비에서 팀 선택은 `t:'lobby'`로 동기화, 경기 시간은 호스트가 정함.
- 온라인 중엔 창 포커스를 잃어도 일시정지하지 않음(탭이 숨겨질 때만).

## 알아 둘 것

- 게스트 입력 지연 = 왕복 핑. 클라이언트 예측은 없음.
- 입력 메시지 `InputMsg`에 51차부터 `g`·`gk`(게스트가 고른 받을 선수, 선택 항목 — 옛 빌드와 섞여도 무시될 뿐)
- 스냅샷은 선수당 21값(sta·kickWind·spin·feint·off·runT·runDir·lunge·head 포함), 리플레이 프레임은 17값. 필드를 늘리면 `protocol.ts` k=i*21과 `scene.ts` PF를 같이 바꿀 것
