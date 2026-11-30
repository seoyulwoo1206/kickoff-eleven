import type { Inp } from '../input/actions';
import type { Player, Sim } from '../sim/types';
import type { ThruPlan } from '../sim/ball';
import { passPreview, aimOf } from '../sim/human';
import { angDiff } from '../sim/util';
/** 받을 선수 표시의 지금 상태(57차): short = 세모가 붙은 동료, thru = 고리가 놓인 스루패스(없으면 null), sA·tA = 세모·고리의 진하기 0~1, rx·ry = 고리를 그리는 자리. 나머지는 바꿀지 재는 값 */
export interface Pick {
  o: Player; short: Player | null; thru: ThruPlan | null; at: number; sA: number; tA: number; rm: Player | null; rx: number; ry: number;
  cS: Player | null | undefined; tS: number; gS: number; aS: number; cT: Player | null | undefined; tT: number; gT: number; aT: number;
}
/** 화면 표시(받을 선수·스루패스 도착 지점)에 쓰는 로컬 입력: 팀 번호 → 그 팀을 이 기기에서 조작하는 입력, 없으면 null (온라인 상대·AI). `main.ts`가 넣는다.
    pick = 팀별로 지금 화면에 표시된 받을 선수 — `main.ts`가 패스·스루 키를 떼는 틱에 이 선수를 그대로 받는 선수로 지정한다(보이는 대로 간다) */
export const AIM: { of: (t: number) => Inp | null; pick: (Pick | null)[] } = { of: () => null, pick: [null, null] };
/* 표시 붙잡기(57차 — 전엔 2프레임마다 새로 고른 대로 그려, 점수가 비슷한 두 동료 사이에서 세모가 초에 2번·고리가 4번 바뀌었다):
   ① 새로 고른 동료가 표시된 동료와 다르면 그 답이 hold 0.3초(조준을 turn 0.3rad 넘게 돌렸으면 swing 0.08초, 패스·스루 키를 누르는 중이면 key 0.07초·돌렸으면 바로) 이어져야 바꾼다.
      표시된 동료가 빠졌으면 바로, max 0.6초 넘게 계속 다른 답이면 그때의 답으로. 고를 때 표시된 동료를 조금 우대한다(`KEEP_S/KEEP_T`)
   ② 바뀐 표시는 fade 0.3초에 걸쳐 진해진다(키를 누르는 중이면 바로) — 잠깐 스치는 답은 거의 안 보인다. 고리는 같은 동료면 자리를 부드럽게 옮긴다 */
export const PICK = { hold: 0.3, swing: 0.08, key: 0.07, turn: 0.3, max: 0.6, fade: 0.3, keep: true };
/** 표시를 새로 고른다(2프레임마다). force = 키를 떼는 틱(`main.ts`) — 누르는 중과 같은 규칙 */
export function holdPick(st: Pick | null, sim: Sim, o: Player, I: Inp, now: number, force = false): Pick {
  const fresh = !st || st.o !== o || now - st.at > 0.3 || now < st.at, a = aimOf(I, o).a;
  const q = passPreview(sim, o, I, fresh || !PICK.keep ? undefined : { short: st!.short, thru: st!.thru ? st!.thru.m : null });
  const qS = q.short ?? (q.thru && q.thru.cut ? q.thru.m : null), qT = q.thru && !q.thru.cut ? q.thru : null, kT = qT ? qT.m : null;
  if (fresh) return { o, short: qS, thru: qT, at: now, sA: 0, tA: 0, rm: kT, rx: qT ? qT.x : 0, ry: qT ? qT.y : 0, cS: undefined, tS: now, gS: now, aS: a, cT: undefined, tT: now, gT: now, aT: a };
  const p = st!; p.at = now;
  const wait = (key: boolean, turned: boolean) => (key ? (turned ? 0 : PICK.key) : turned ? PICK.swing : PICK.hold);
  if (qS === p.short) { p.cS = undefined; p.gS = now; p.aS = a; }
  else {
    if (p.cS !== qS) { p.cS = qS; p.tS = now; }
    if (!p.short || p.short.off || now - p.gS > PICK.max || now - p.tS >= wait(force || I.down.pass, Math.abs(angDiff(a, p.aS)) > PICK.turn)) { p.short = qS; p.cS = undefined; p.gS = now; p.aS = a; p.sA = 0; }
  }
  const cur = p.thru ? p.thru.m : null;
  if (kT === cur) { p.thru = qT; p.cT = undefined; p.gT = now; p.aT = a; }
  else {
    if (p.cT !== kT) { p.cT = kT; p.tT = now; }
    if ((cur && cur.off) || now - p.gT > PICK.max || now - p.tT >= wait(force || I.down.through, Math.abs(angDiff(a, p.aT)) > PICK.turn)) { p.thru = qT; p.cT = undefined; p.gT = now; p.aT = a; }
  }
  return p;
}
/** 표시의 진하기·고리 자리를 한 프레임 옮긴다 */
export function fadePick(p: Pick, dt: number, I: Inp) {
  p.sA = I.down.pass ? 1 : Math.min(1, p.sA + dt / PICK.fade);
  const th = p.thru;
  if (th) {
    if (p.rm !== th.m || p.tA <= 0) { if (p.rm !== th.m) p.tA = 0; p.rm = th.m; p.rx = th.x; p.ry = th.y; }
    else { const k = 1 - Math.exp(-dt * 10); p.rx += (th.x - p.rx) * k; p.ry += (th.y - p.ry) * k; }
    p.tA = I.down.through ? 1 : Math.min(1, p.tA + dt / PICK.fade);
  } else p.tA = Math.max(0, p.tA - dt / 0.12);
}
