# 킥오프 일레븐 (축구 게임)

11대11 축구 게임. Vite + TypeScript + Three.js. 시뮬(`src/sim`)은 화면과 분리된 결정론(시드 난수·고정 60Hz)이라 브라우저 없이 경기를 돌려 잴 수 있다. 국가대표 24팀 + 클럽 96팀, 키보드·게임패드·폰 터치, 온라인 1대1(PeerJS).

**이 파일은 매번 필요한 것만 둔다(1만 자 이하 유지). 자세한 설명은 `docs/`에 있고, 아래 '문서 목차'를 보고 필요한 것만 읽는다.** 새로 알게 된 것은 여기가 아니라 해당 `docs/` 문서에 적는다.

## 명령
- `npm run dev`(5173) · `npm run build` → `dist/` · `npm run typecheck` · `npm run sim`(헤드리스 AI vs AI)
- 로컬 확인: `.claude/launch.json`의 `kickoff`(개발 서버)·`dist`(빌드본, 4173)
- 헤드리스 도구: `npx tsx tools/<이름>.ts …`(목록은 `docs/tools.md`). `tsx -e`는 이 환경에서 멈추니 스크립트 파일로 돌릴 것
- 결정론 확인: `npx tsx tools/simulate.ts 6 300 KOR BRA --seed 1` · 배포 전 검사: `npm run check`(균형 지표 범위 + 결정론 — 배포 워크플로도 빌드 전에 돌린다)
- 배포: `main`에 push하면 GitHub Actions가 빌드해 GitHub Pages에 올린다(https://seoyulwoo1206.github.io/kickoff-eleven/ , 공개 저장소 `seoyulwoo1206/kickoff-eleven`). **push가 곧 배포이므로 push 전에 매번 사용자 확인**

## 지킬 규칙
1. **시뮬(`src/sim`)**: DOM·오디오·렌더에 의존하지 않는다. 모든 함수는 `Sim` 객체 `s`가 첫 인자. 난수는 `s.rnd()`만 — `Math.random` 금지(결정론). 연출은 `events.ts`의 `banner/sfx/crowdSwell/puff/shake`로 `s.ev`에 push. `process`·`globalThis`·`console.log`를 남기지 말 것. 확인: `grep -rn "process\.\|globalThis\|console\.log\|Math.random" src/sim src/xt src/rating.ts` → `rng.ts` 한 줄만 나와야 한다
2. **줄 중간에 `//` 주석 금지**(한 줄에 문장이 여럿이라 뒤 코드가 주석에 묻힌다 — 실제로 `kickoff`·`integrate`·`body.ts`·`setPixelRatio`에서 났다). `/* */`만 쓴다
3. **숫자·식을 바꾸면 재고 바꾼다**: 바꾸기 전후로 해당 도구를 돌리고(아래 표) `PROGRESS.md`에 기록, 그 차수 숫자는 `docs/measurements.md`에 한 줄
4. **한 차수 마무리**: `PROGRESS.md`에 '피드백/한 일/확인한 방법/남은 문제' → 바뀐 내용을 해당 `docs/` 문서에 반영 → `index.html`의 `#build` 올리기(폰에서 옛 파일인지 확인용) → `npm run typecheck`·`npm run build` → 커밋 → (확인받고) push
5. **사람 팀 / AI 팀 구분**: 많은 규칙이 '사람이 조작하는 팀(또는 선수)'에만 걸려 있다. AI 팀에도 걸면 리그 수치가 깨진 사례가 많다(`docs/rules-ai.md`) — 범위를 넓힐 땐 `league`·`bench`·`flow`를 같이 돌릴 것
6. **순서·개수를 바꾸면 안 되는 것**: 액션 목록 `ACTS`(온라인 비트마스크 순서 — 새 액션은 맨 뒤), `TEAMS` 앞의 국가대표 24개 순서(`opts.sel`·월드컵 저장), 스냅샷 선수당 값 개수(`protocol.ts`와 `scene.ts` 리플레이를 같이)
7. **xT·평점**: 시뮬은 `'xt'` 사건만 내보내고 계산은 `src/xt`·`src/rating.ts`에서 — 경기 결과를 바꾸지 않는다
8. **실제 인물·상표**: 실제 리그·구단 로고·중계 화면을 베끼지 않는다. 실제 선수 사진으로 3D 얼굴을 만들지 않는다(사진은 특징 참고만, 게임에 넣지 않는다 — 얼굴은 가상 인물). 실제 해설자 목소리를 쓰지 않는다
9. **에셋·저장소**: `dev/`는 gitignore(시험 도구·원본 에셋·기록 영상). `public/chars/`는 `index.json`·`ch42.bin`·`ch42_skin.jpg`·`h_t12.bin`·`h_t12_face.jpg` 다섯 파일만 커밋한다(나머지 시험용 머리는 로컬에만). 출처·라이선스는 README '에셋 출처'
10. **화면 확인**: 화면에 보이는 것을 바꾸면 개발 서버에서 직접 본다. 폰 화면은 에뮬레이션 740×360(가로)·375×812(세로)로 메뉴·입장·경기·일시정지·결과. 사용자의 갤럭시 탭이 USB로 붙어 있으면 실기기에서 잰다(방법은 `docs/chars.md`)
11. 지오메트리·텍스처 캐시 열쇠(`geo('body2…')` 등)는 모양을 바꾸면 올린다. 음성 문구·선수단을 바꾸면 음성 묶음도 다시 만들어야 한다(지금은 꺼 둠 — 아래)

## 구조
```
src/main.ts          앱 진입점 — 상태 머신·프레임 루프·시뮬 사건 처리·온라인 호스트
src/sim/             시뮬: match(경기 진행·킥오프·세트피스) ball(킥·패스·슛·트래핑) move(이동·대형 목표)
                     human(사람 조작) ai/team·carrier·gk  rules(파울·카드·교체) quick(코너킥 작전·퀵 전술)
                     shootout tactics types consts util rng events
src/input/           actions(액션 추상화) keyboard gamepad touch
src/render/three/    scene(장면·카메라·오버레이·심판·리플레이) stadium(잔디·관중석·관중) player(자세 계산)
                     body(도형 몸) chars(사실적인 몸·머리) hair(머리카락 생성) textures
src/render/          canvas2d(2D 폴백) minimap aim(받을 선수 표시) types
src/ui/              menu hud result lineup pitch intro keys cup onboard(첫 실행 연습·키 안내·경기 뒤 평가)
src/data/            teams(국가대표) clubs(+clubs/*.ts) squad·squads·formations looks(겉모습 표) teams/*.json
src/xt/ rating.ts    xT 표·추적·패널, 선수 평점
src/commentary.ts voice.ts cmt/phrases.ts   해설(자막·음성)
src/net/             peer(PeerJS) protocol(스냅샷·입력)
src/cup.ts options.ts audio.ts style.css
tools/               헤드리스 측정·검증 도구
public/              PWA(manifest·sw·icon) · xt/(연구 표) · chars/(선수 몸·머리 묶음)
legacy/ _backup/     이전 단일 파일 버전
PLAN.md PROGRESS.md  계획 · 차수별 기록(한 일·확인한 방법·남은 문제)
```

## 좌표계
월드 105×68 m, x 0→105, y 0→68, z 위. 팀 0은 오른쪽(+x) 공격, 팀 1은 왼쪽. `wx(x,t)`가 팀 기준 좌표 뒤집기. 3D는 시뮬 (x, y, z높이) → 월드 (x, Y=z높이, Z=y). 선수 모델은 로컬 +X가 정면.

## 지금 상태 (옛 설명과 헷갈리기 쉬운 것)
- **선수 모델**: 기본은 사실적인 몸·머리(`chars.ts` — Mixamo에서 만든 몸 하나 `ch42` + 가상 얼굴 틀 하나 `t12`, 선수 차이는 얼굴 변형·피부·머리카락·수염·키·체격). 묶음은 저장소·배포본에 들어 있다. 옵션 `opts.chars`('선수 모델' 사실적/기본), 기본값은 `options.ts` `charsDefault`(PC 사실적, 폰은 성능이 넉넉해 보이는 기기만). '기본'이면 `body.ts`의 도형 몸(스킨 메시 하나)
- **관중**: 줄마다 세운 그림 띠(`crowdCards`) + 가까운 관중 입체 모형. 예전 `crowdImpostor` 방식 설명은 옛것
- **해설**: 기본은 자막. 음성 클립 묶음은 빼 둔 상태(`voice.ts` `PACKS = false`, `public/voice/` 없음) — 음성을 켜면 기기의 한국어 목소리가 자막을 읽는다
- **죽은 코드**: `move.ts` `integrate`의 '앞을 막은 상대에게 공 가진 선수가 느려진다' 식은 `//` 주석 뒤에 붙어 실행되지 않는다(살리려면 `diagnose`·`hold`·`league`로 다시 잴 것)
- 문서 속 '전엔 …'은 그때의 이야기다. 숫자가 의심스러우면 코드를 본다(`docs/`의 숫자는 그 차수에 적은 것)

## 문서 목차 — 필요할 때만 읽는다
| 문서 | 내용 | 읽을 때 |
|---|---|---|
| `docs/structure.md` | 파일·모듈마다 든 것(함수·상수 이름), PWA·배포, 폰 화면 배치, 2D 폴백 | 모르는 파일을 열기 전 |
| `docs/tools.md` | 측정 도구와 '무엇을 바꾸면 무엇을 돌리나' | 숫자·식을 바꿀 때 |
| `docs/rules-player.md` | 능력치·움직임(`steer`)·드리블 돌파·치달·질주 드리블·태클 | 이동·드리블·태클 |
| `docs/rules-input.md` | 입력 액션(공격/수비)·커서·이동 어시스트·옵션 | 키·커서·조작감 |
| `docs/rules-ball.md` | 공 물리·패스·스루·띄운 공·슛·트래핑·가로채기·공중볼·키퍼·오프사이드 | 공·패스·슛·키퍼 |
| `docs/rules-ai.md` | `teamAI`·대형(`targetFor`)·수비 라인·역습·AI 슛 판단 | AI·대형 |
| `docs/rules-setpiece.md` | 세트피스 조준·코너킥·골킥·킥오프·스로인·골 연출 | 세트피스·킥오프 |
| `docs/rules-new-moves.md` | 51~53차: 패스 대상·스루 세기·첫 터치·원터치·페이크 슛·흘리기·코너킥 작전·퀵 전술 | 그 기능들 |
| `docs/net.md` | 온라인 대전(호스트 권한·스냅샷·입력 메시지) | 온라인·스냅샷 필드 |
| `docs/chars.md` | 67차: 사실적인 선수 모델·머리카락·얼굴 그림·탭 실기기(adb) 재는 법·관중·경기 시작 멈춤 | 선수 모델·성능·탭 |
| `docs/notes.md` | 차수별 메모: 어디를 고쳤나·안 한 것·주의(26~66차) | 그 차수의 기능을 다시 손댈 때 |
| `docs/measurements.md` | 차수별 측정값(그 시점의 기록) | 전후 비교 기준이 필요할 때 |
| `docs/xt-study-plan.md` | xT 표의 게임 이식 연구 사전 계획(가설·지표·경기 수 — 결과를 보기 전에 적은 것, 실행 뒤엔 위쪽을 고치지 않는다) | xT 연구를 돌리거나 결과를 적을 때 |
| `docs/xt-study-results.md` | xT 이식 연구 결과(1,800경기 — 표·판정·차이 지도, 그림은 `docs/xt-study/`) | xT 연구 결과를 볼 때 |
| `PROGRESS.md` | 차수별 전체 기록 | 왜 그렇게 했는지 |
| `PLAN.md` | 단계별 계획, 5절 = 남은 업그레이드 후보 | 다음 할 일 |

## 무엇을 바꾸면 무엇을 돌리나 (자주 쓰는 것)
| 바꾼 것 | 도구 |
|---|---|
| 아무 시뮬 숫자 | `simulate`(결정론) · `balance`(국가대표 200 + 클럽 200) · `keys`(전부 60/60) · `audit`(이상 0) · `npm run check` |
| 조작·물리 | `bench --seeds 4 --n 80` · `flow --n 8` · `feel` |
| 드리블·태클·몸싸움 | `diagnose` · `hold` · `dribble` · `solo` |
| 패스·스루·크로스·스로인 | `passes` · `thruline` · `cross` · `throwin` · `intercept` |
| 슛·키퍼·공중볼 | `shots` · `aerial` |
| 대형·AI | `line` · `shape` · `support` · `counter` · `attack` · `balance --gap 6`(강팀 승률) · `balance --mirror`(능력치 민감도) |
| xT·평점 | `xt` · `rating` |
| 선수단·클럽 데이터 | `validate-data` · `validate-clubs` · `gen-squad-index` |
