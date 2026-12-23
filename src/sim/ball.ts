import { W, H, CX, CY, GH, GZ, G, SG, FA, FB, STEP } from './consts';
import { clamp, d, wx, angDiff } from './util';
import { DIFF } from '../data/teams';
import type { Sim, Player, Pred, Human } from './types';
import { banner, sfx, crowdSwell, puff, xtEv } from './events';
import { setPiece } from './match';
import { foulCommitted } from './rules';
import { startCornerRuns } from './quick';

/** 사람 팀 땅볼 패스의 마찰 배율 (51차): 세게 나가서 점점 느려진다 — 15m 패스 20 → 16 → 10m/s(전 18 → 15.5 → 12.5, 걸리는 시간은 같다), 24m/s 스루패스는 28m에서 멈춘다(전 50m) */
export const WT = 1.8;
/** 능력치 정규화: 50 → 0, 100 → 1, 0 → -1 */
export const n = (v: number) => (v - 50) / 50;
/** 가장 가까운 상대까지 거리로 압박도 0~1 (2.5m 안이면 1) */
export function pressure(s: Sim, p: Player) { let nd = 1e9; for (const o of s.team[1 - p.t]) if (!o.off) nd = Math.min(nd, d(o, p)); return clamp(1 - (nd - 1) / 2.5, 0, 1); }

/* ---------- 공 소유·킥 ---------- */
/** 질주 드리블: 공을 앞에 차 놓고 쫓아간다. 볼컨트롤이 높을수록 짧고 정확 */
export function knockOn(s: Sim, p: Player) {
  const { ball, M } = s;
  let nd = 1e9; for (const o of s.team[1 - p.t]) if (!o.off) nd = Math.min(nd, d(o, p));
  const close = nd < 3.5; // 상대가 가까우면 공을 짧게 차 놓는다 (긴 터치는 바로 뺏긴다)
  const sp = Math.hypot(p.vx, p.vy), a = Math.atan2(p.vy, p.vx) + (s.rnd() - 0.5) * (0.12 - n(p.attrs.ctl) * 0.08), v = sp * 1.0 + (close ? 0.8 : 1.6) - n(p.attrs.ctl) * 0.8; // 공이 1~1.5m 앞에서 다시 발에 붙을 정도 (길면 상대가 먼저 닿는다)
  if (!s.HU[1 - p.t]) M.react[1 - p.t] = Math.max(M.react[1 - p.t], DIFF[M.diff].react * 0.3); // 상대 AI는 터치를 읽는 데 잠깐 걸린다 (0.5면 AI끼리 골 1.57, 0이면 .95)
  ball.owner = null; ball.x = clamp(p.x + Math.cos(a) * 0.8, 0.3, W - 0.3); ball.y = clamp(p.y + Math.sin(a) * 0.8, 0.3, H - 0.3); ball.z = 0; ball.vz = 0;
  ball.vx = Math.cos(a) * v; ball.vy = Math.sin(a) * v; ball.lastTouch = p.t; ball.kicker = p; ball.passTarget = null; ball.knock = p; ball.isShot = false; ball.curl = 0; p.kickCD = close ? 0.12 : 0.18; ball.spin += 0.5;
}
/** 치달(치고 달리기): 공을 10m쯤 굴러가게 길게 차 놓고 전속으로 쫓는다 (공과 3~4m까지 벌어졌다가 1초쯤 뒤 다시 잡는다). 빈 공간에선 드리블보다 빠르지만(공 없이 뛰는 속도 + 가속), 다시 닿을 때까지 공은 주인이 없다 */
export function bigKnock(s: Sim, p: Player, ang: number) {
  const { ball, M } = s, sp = Math.hypot(p.vx, p.vy), c = n(p.attrs.ctl);
  const a = ang + (s.rnd() - 0.5) * (0.16 - c * 0.1), q = 8.5 + sp * 0.35 - c * 0.8, v = Math.max(groundSpeed(q, 5.5), sp + 6 - c); // 달리던 속도보다 초속 5~6m 빠르게 (그래야 공이 앞으로 벌어진다)
  if (!s.HU[1 - p.t]) M.react[1 - p.t] = Math.max(M.react[1 - p.t], DIFF[M.diff].react * 0.5);
  // 역동작: 5m 안에서 다가오던 AI 수비수 옆(25°~125°)으로 쳐 내면 그 수비수는 한 박자 늦는다(beatT — 차 놓은 공을 못 건드리고 0.9배로 쫓는다). 정면으로 찬 공은 그대로 수비 발에 간다
  for (const o of s.team[1 - p.t]) {
    if (o.off || o.role === 'GK' || o.stun > 0 || o.beatT > 0) continue; const h2 = s.HU[o.t]; if (h2 && h2.ctrl === o) continue;
    const dx = o.x - p.x, dy = o.y - p.y, od = Math.hypot(dx, dy); if (od > 5 || od < 0.1) continue;
    const off = Math.abs(angDiff(a, Math.atan2(dy, dx))); if (off < 0.45 || off > 2.2) continue;
    const closing = -(o.vx * dx + o.vy * dy) / od, diff = s.HU[o.t] ? 1 : clamp(DIFF[M.diff].react / 0.28, 0.6, 1.4);
    if (s.rnd() < clamp(0.3 + closing * 0.07 + n(p.attrs.acc) * 0.2 + n(p.attrs.spd) * 0.15 - n(o.attrs.rea) * 0.2 - n(o.attrs.agi) * 0.1, 0.1, 0.85) * diff) { o.beatT = 1.2; o.stun = Math.max(o.stun, 0.25); }
  }
  ball.owner = null; ball.x = clamp(p.x + Math.cos(a) * 0.8, 0.3, W - 0.3); ball.y = clamp(p.y + Math.sin(a) * 0.8, 0.3, H - 0.3); ball.z = 0; ball.vz = 0;
  ball.vx = Math.cos(a) * v; ball.vy = Math.sin(a) * v; ball.lastTouch = p.t; ball.kicker = p; ball.passTarget = null; ball.knock = p; ball.thru = false; ball.wt = 1; ball.isShot = false; ball.curl = 0; p.kickCD = 0.55; p.burst = Math.max(p.burst, 1.5); ball.spin += 1; sfx(s, 'kick'); // kickCD: 그동안은 다시 못 건드린다 (0.22면 0.8m 앞의 공을 바로 다시 잡아, 공은 발에 붙은 채 가속만 계속 받았다)
}
export function kick(s: Sim, p: Player, vx: number, vy: number, vz = 0, curl = 0) {
  const { ball, M, team } = s; const thrown = M.throwIn === p; if (thrown) M.throwIn = null; if (M.setTaker === p) M.setTaker = null; ball.setp = M.dead === p && !thrown; const gkick = ball.setp && M.spType === 'goalkick'; if (M.dead === p) { M.dead = null; M.wall = []; M.spots = null; }
  for (const g of [team[0][0], team[1][0]]) if (g !== p) g.atFeet = false; // 다른 선수가 차면 키퍼는 다시 손을 쓸 수 있다
  ball.owner = null; ball.knock = null; ball.thru = false; ball.wt = 1; ball.x = clamp(p.x + Math.cos(p.dir) * 0.8, 0.3, W - 0.3); ball.y = clamp(p.y + Math.sin(p.dir) * 0.8, 0.3, H - 0.3); ball.z = 0.01;
  ball.vx = vx; ball.vy = vy; ball.vz = vz; ball.curl = curl; p.kickCD = 0.3; p.kickWind = 0; ball.lastTouch = p.t; ball.kicker = p; ball.shot++; ball.isShot = false; sfx(s, 'kick');
  M.react[1 - p.t] = DIFF[M.diff].react * (s.HU[1 - p.t] ? 0.6 : 0.8); // 상대 AI는 패스를 읽는 데 잠깐 걸린다 (사람 팀의 AI 동료도 — 0이면 AI의 패스가 37% 끊겨 사람 팀 상대로 슈팅이 경기당 0.3개였다. 커서 선수는 사람이 직접 읽는다)
  // 찬 순간의 오프사이드 위치 기록 (스로인은 제외)
  if (!thrown && !gkick && (M.phase === 'live' || M.spType !== 'throw')) { const line = offsideLine(s, p.t); /* 골킥은 오프사이드가 없다 */ for (const m of team[p.t]) m.offs = m !== p && wx(m.x, p.t) > line + 0.3; }
  else for (const m of team[p.t]) m.offs = false;
  if (Math.hypot(vx, vy) > 20) puff(s, ball.x, ball.y, 4, 2);
  xtEv(s, 'kick', p.t, p.num, p.x, p.y);
}
/** 킥 와인드업: 0.1초 뒤에 실행 (애니메이션 발 접촉 프레임에 공이 출발). 그 사이 공을 잃으면 취소 */
export function queueKick(s: Sim, p: Player, fn: () => void, wind = 0.1) {
  if (p.kickWind > 0) return; // 이미 차는 중
  p.kickWind = wind; p.pending = fn;
}
export function runPending(s: Sim, p: Player, dt: number) {
  if (p.kickWind <= 0 || !p.pending) return;
  p.kickWind -= dt;
  if (s.ball.owner !== p) { p.kickWind = 0; p.pending = null; return; }
  if (p.kickWind <= 0) { const fn = p.pending; p.pending = null; p.kickWind = 0; fn(); }
}
/** 드리블 방향 전환: 공 가진 선수가 달리던 방향에서 52° 넘게 꺾으면, 3.4m 안에서 따라 움직이던 AI 수비수는 속아 넘어갈 수 있다(잠깐 휘청임).
    (판정 각도는 지금 속도와 0.28초 늦은 속도 사이 39°.) 민첩·볼 컨트롤·개인기 등급이 높을수록, 헛다리 직후일수록 잘 속고, 수비수의 반응·민첩이 높으면 덜 속는다. 서 있는 수비수는 속지 않는다 */
// 드리블 돌파(사람이 조작하는 선수의 방향 전환에 AI 수비가 속는 정도). 43차에 낮춤 — 전엔 .42·1.5초·.45초·0.7초라 공격수는 방향 전환·헛다리·치달의 75~80%, 그냥 질주만 해도 67%가 뚫려 '제치고 슛'만 하게 됐다
const CUT_BASE = 0.37, CUT_BEAT = 1.2, CUT_STUN = 0.36, CUT_CD = 0.8;
/** 연속 돌파(64차, 사람이 조작하는 드리블러만): 수비 한 명을 제칠 때마다(헛디딘 태클·방향 전환에 속음) `Human.cutN`이 하나 오르고 CHAIN_T초 동안 남는다.
    그동안 '다른' 수비수가 방향 전환에 속을 확률 ×CHAIN^n, AI 태클 성공 ×(1 + CHAIN_TK×n)(`tryTackle`, n은 3까지; 방금 제친 그 수비수에겐 안 건다) — 한 명은 전처럼 제치지만 셋·넷을 연달아 제치기는 어렵다.
    녹화에서 한 선수가 센터서클에서 박스까지 수비 넷을 차례로 지나갔다(`tools/solo.ts --evade` 박스 진입 38%, 들어간 경우 제친 수비 4.7명) */
export const CHAIN = 0.5, CHAIN_T = 6, CHAIN_TK = 0.45;
export function chainOf(s: Sim, c: Player): number { const h = s.HU[c.t]; return h && h.ctrl === c && h.cutT !== undefined && s.M.tick - h.cutT < CHAIN_T * 60 ? Math.min(3, h.cutN ?? 0) : 0; }
/** o = 제쳐진 수비수: 같은 수비수를 거듭 제친 것은 한 번으로 센다(1대1에선 전과 같다) */
export function chainAdd(s: Sim, c: Player, o: Player) { const h = s.HU[c.t]; if (!h || h.ctrl !== c) return; const n0 = chainOf(s, c); if (n0 > 0 && h.cutO === o) { h.cutT = s.M.tick; return; } h.cutN = n0 + 1; h.cutT = s.M.tick; h.cutO = o; }
export function dribbleCut(s: Sim) {
  const { ball, M, HU } = s, c = ball.owner ?? (ball.knock && d(ball.knock, ball) < 2.2 ? ball.knock : null); // 질주로 차 놓은 상태도 드리블로 본다
  if (!c || c.role === 'GK' || c.cutCD > 0 || M.phase !== 'live') return;
  { const hc = HU[c.t]; if (!hc || hc.ctrl !== c) return; } // 사람이 조작하는 선수만 (AI 드리블러까지 되면 상대 슈팅이 6→24로 늘었다)
  const sp = Math.hypot(c.vx, c.vy), ls = Math.hypot(c.lagVx, c.lagVy); if (sp < 3.2 || ls < 2.2) return;
  if ((c.vx * c.lagVx + c.vy * c.lagVy) / (sp * ls) > 0.78) return;
  { const I = s.INP[c.t], m = Math.hypot(I.mx, I.my); if (m < 0.5 || (I.mx * c.lagVx + I.my * c.lagVy) / (m * ls) > 0.78 || (I.mx * c.vx + I.my * c.vy) / (m * sp) < 0.6) return; } // 스틱을 실제로 꺾었을 때만 (몸에 부딪혀 속도가 틀어진 건 방향 전환이 아니다 — 이게 없으면 직진만으로 2분에 1골) // 39° 넘게 꺾었을 때
  c.cutCD = CUT_CD; let beat: Player | null = null; const ch = chainOf(s, c);
  for (const o of s.team[1 - c.t]) {
    if (o.off || o.role === 'GK' || o.stun > 0 || o.beatT > 0 || d(o, c) > 3.4 || Math.hypot(o.vx, o.vy) < 2) continue; // 이미 제쳐진 수비수는 다시 속지 않는다 (연속 방향 전환으로 묶어 두는 것 방지)
    const h = HU[o.t]; if (h && h.ctrl === o) continue; // 사람이 조작하는 수비수는 스스로 판단한다
    const diff = HU[o.t] ? 1 : clamp(DIFF[M.diff].react / 0.28, 0.6, 1.4); // 쉬움은 더 잘 속고 어려움은 덜 속는다
    const pb = clamp((CUT_BASE + n(c.attrs.agi) * 0.25 + n(c.attrs.ctl) * 0.12 + (c.skill - 3) * 0.05 - n(o.attrs.rea) * 0.2 - n(o.attrs.agi) * 0.12 + (c.feint > 0 ? 0.25 : 0)) * diff * Math.pow(CHAIN, HU[c.t]!.cutO === o ? 0 : ch), 0.04, 0.9);
    if (s.rnd() < pb) { o.stun = Math.max(o.stun, c.feint > 0 ? CUT_STUN + 0.12 : CUT_STUN); o.beatT = CUT_BEAT; beat = o; } // 속으면 잠깐 휘청이고, 그 뒤 1.5초는 따라가기 급급하다
  }
  if (beat) { c.burst = Math.max(c.burst, 0.8); chainAdd(s, c, beat); } // 제친 순간 치고 나간다
}
/** 페이크 슛(52차, 사람만 — 슛을 모으는 중 패스 키 / 폰은 슛 버튼을 옆으로 밀기): 차는 동작(0.12초)만 하고 공을 끌어 방향키 쪽으로 꺾는다.
    슛할 만한 거리(골 34m 안)에서만 속는다: 골 쪽 앞 4.5m 안을 막은 AI 수비수는 슛을 막으려 발을 뻗다 휘청이고(`stun` .45·`beatT` 1.1초), 골 18m 안에서 13m 안의 AI 키퍼는 몸을 던진다(`stun` .9 — 그동안 선방 ×0.4·발밑 덮치기 없음).
    2.5초 안에 다시 쓰면 0.3배만 속는다. 확률은 `FAKE_DF`·`FAKE_GK` + 개인기·결정력 − 수비의 반응·민첩, 난이도 배율 */
const FAKE_DF = 0.6, FAKE_GK = 0.42;
export function fakeShot(s: Sim, p: Player, h: Human) {
  const { M, ball } = s, t = p.t, gx = t === 0 ? W : 0, dG = Math.hypot(gx - p.x, CY - p.y), ga = Math.atan2(CY - p.y, gx - p.x);
  const fresh = h.fakeT > 0 ? 0.3 : 1; h.fakeT = 2.5;
  if (dG < 34) for (const o of s.team[1 - t]) {
    if (o.off || o.stun > 0 || o.beatT > 0) continue; const h2 = s.HU[o.t]; if (h2 && h2.ctrl === o) continue;
    const dx = o.x - p.x, dy = o.y - p.y, q = Math.hypot(dx, dy), diff = h2 ? 1 : clamp(DIFF[M.diff].react / 0.28, 0.6, 1.4);
    if (o.role === 'GK') { if (dG < 18 && q < 13 && s.rnd() < clamp(FAKE_GK + (p.skill - 3) * 0.04 - n(o.attrs.rea) * 0.2, 0.12, 0.65) * diff * fresh) { o.dive = 0.5; o.diveDir = Math.sign(ball.y - o.y) || 1; o.stun = Math.max(o.stun, 0.9); o.tackleCD = Math.max(o.tackleCD, 1.1); } continue; }
    if (q > 4.5 || q < 0.1 || Math.abs(angDiff(ga, Math.atan2(dy, dx))) > 1.2) continue; // 골 쪽 앞을 막고 선 수비만
    if (s.rnd() < clamp(FAKE_DF + (p.skill - 3) * 0.05 + n(p.attrs.fin) * 0.1 - n(o.attrs.rea) * 0.2 - n(o.attrs.agi) * 0.1, 0.08, 0.8) * diff * (dG < 24 ? 1 : 0.55) * fresh) { o.stun = Math.max(o.stun, 0.45); o.beatT = 1.1; o.lunge = 0.3; }
  }
  p.shield = Math.max(p.shield, 0.16);
  queueKick(s, p, () => { // 차는 동작이 끝나는 순간: 공을 끌어 방향키 쪽(없으면 보던 쪽)으로 꺾는다. 공은 있던 자리에서 새 발밑으로 끌려온다(첫 터치와 같은 스프링)
    const I = s.INP[t], mg = Math.hypot(I.mx, I.my), a = mg > 0.15 ? Math.atan2(I.my, I.mx) : p.dir, v = p.speed * 0.8;
    ball.sx = clamp(ball.x - (p.x + Math.cos(a) * 0.75), -1.5, 1.5); ball.sy = clamp(ball.y - (p.y + Math.sin(a) * 0.75), -1.5, 1.5); ball.svx = ball.svy = 0; ball.sph = 1; ball.sOwn = p;
    p.dir = a; p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v; p.burst = Math.max(p.burst, 0.7); p.feint = Math.max(p.feint, 0.3); p.cutCD = Math.max(p.cutCD, CUT_CD); p.shield = Math.max(p.shield, 0.12);
  }, 0.12);
}
/** 오프사이드(68차 — 전엔 AI가 늘 선 0.8m 앞에서 멈추고 패스하는 쪽도 선을 넘은 동료를 정확히 걸러 경기당 0.00~0.01번이었다): 선 앞 여유 OFF_M m에서 `Player.offE`를 뺀 자리까지 나간다 — offE는 OFF_T틱(1.5초)마다 확률 OFF_P×(1.6 − rea/100)로 0~OFF_E m(그 밖엔 0). 패스하는 쪽은 선을 0.3 + (1 − vis/100)×OFF_V m 넘은 동료까지는 온사이드로 본다. 바꾸면 `tools/balance.ts`(오프사이드 0.3~1회) */
export const OFF_M = 0.6, OFF_P = 0.35, OFF_E = 2.2, OFF_V = 2.5, OFF_T = 90;
/** 팀 t 기준 좌표의 오프사이드 라인 (뒤에서 두 번째 상대 또는 공 위치, 상대 진영에서만) */
export function offsideLine(s: Sim, t: number) {
  const xs = s.team[1 - t].filter(o => !o.off).map(o => wx(o.x, t)).sort((a, b) => b - a); return Math.max(xs[1] || 0, wx(s.ball.x, t), 52.5);
}
export function offside(s: Sim, p: Player) {
  const { M, players } = s;
  const t = p.t; M.stats.offs[t]++;
  banner(s, 'OFFSIDE', `${M.teams[t].name} ${p.name}`, 1400); sfx(s, 'whistle');
  for (const q of players) q.offs = false;
  setPiece(s, 'freekick', 1 - t, clamp(p.x, 1, W - 1), clamp(p.y, 1, H - 1));
}
/** 패스 통계(54차): 시도는 찬 킥마다 한 번(`ball.pa` = 그 킥의 번호), 성공은 받는 선수가 잡을 때 — 시도로 안 센 킥(머리로 넘김·걷어낸 공 등 `passTarget`만 정한 것)을 받으면 시도도 같이 센다. 전엔 성공만 세어 '패스 성공 7/5'가 나왔다 */
function passAtt(s: Sim, t: number) { s.M.stats.passA[t]++; s.ball.pa = s.ball.shot; }
function passDone(s: Sim, t: number) { if (s.ball.pa !== s.ball.shot) passAtt(s, t); s.M.stats.passC[t]++; }
export function gain(s: Sim, p: Player) {
  const { ball, M, players, HU } = s;
  const prev = ball.owner ?? (ball.knock && d(ball.knock, ball) < 2.5 ? ball.knock : null); // 직전 소유자 (노크온 포함)
  const wasPass = ball.passTarget === p;
  if (p.offs && M.phase === 'live' && ball.kicker && ball.kicker.t === p.t && ball.kicker !== p) { offside(s, p); return; }
  for (const q of players) q.offs = false;
  if (ball.passTarget === p && ball.kicker && ball.kicker.t === p.t) passDone(s, p.t); // 패스 성공
  // 백패스 규칙: 동료가 발로 찬 공(스로인 포함)을 키퍼가 받으면 손을 못 쓴다 — 발밑에 두고 필드 선수처럼 다룬다. 손에서 내려놓은 공(`atFeet`)도 다른 선수가 건드릴 때까지 그대로
  if (p.role === 'GK' && !p.atFeet) p.atFeet = !!(ball.kicker && ball.kicker !== p && ball.kicker.t === p.t && ball.lastTouch === p.t && !ball.isShot);
  for (const g of [s.team[0][0], s.team[1][0]]) if (g !== p) g.atFeet = false;
  xtEv(s, 'gain', p.t, p.num, p.x, p.y);
  ball.owner = p; ball.knock = null; ball.lastTouch = p.t; ball.passTarget = null; ball.isShot = false; ball.z = 0; ball.vz = 0; ball.curl = 0; p.holdT = 0; p.decT = Math.max(p.decT, 0.15); p.cutCD = Math.max(p.cutCD, 0.45); ball.wt = 1;
  { // 첫 터치(51차): 공은 잡은 자리에서 발밑(몸 앞 0.75m)까지 들어오던 빠르기로 마저 굴러와(`sph` 0), 발에 닿으면 들어온 속도만큼 튕겼다가(1) 돌아와 붙는다 — 전엔 1.5m 밖에서 닿은 공이 속도와 상관없이 그 틱에 발밑으로 옮겨져 자석처럼 붙었다
    const fx = p.x + Math.cos(p.dir) * 0.75, fy = p.y + Math.sin(p.dir) * 0.75; let ox = ball.x - fx, oy = ball.y - fy; const oq = Math.hypot(ox, oy); if (oq > 2.2) { ox *= 2.2 / oq; oy *= 2.2 / oq; }
    ball.sx = ox; ball.sy = oy; ball.svx = ball.svy = 0; ball.sin = Math.hypot(ball.vx - p.vx, ball.vy - p.vy); ball.sph = 0; ball.sOwn = p;
  }
  if (p.role === 'GK') p.dir = p.t === 0 ? 0 : Math.PI;
  const h = HU[p.t]; if (h) { h.ctrl = p; h.lock = 0; if (wasPass) p.shield = Math.max(p.shield, 0.4); } // 공을 잡은 선수에게 커서 (키퍼 포함). 패스를 받은 직후 .3초는 뺏기지 않는다
  const ho = HU[1 - p.t]; if (ho && prev && prev === ho.ctrl) ho.lostT = 0.6; // 사람이 방금 뺏겼다
}

/* ---------- 지면 패스 모델 ----------
   공 마찰은 dv/dt=-(FA+FB·v) (updateBall과 동일). 거리 s를 굴러가 v1로 도착하는 초기 속도와 걸리는 시간을 닫힌 식으로 구한다 */
export const groundTime = (v0: number, v1: number, k = 1) => Math.log((v0 + FA / FB) / (v1 + FA / FB)) / FB / k; // k: 마찰 배율 (`ball.wt`) — 시간·거리가 1/k
export const groundDist = (v0: number, v1: number, k = 1) => ((v0 - v1) / FB - (FA / FB) * groundTime(v0, v1)) / k;
export function groundSpeed(dist: number, v1: number, k = 1) {
  let lo = v1, hi = k > 1 ? 46 : 34;
  for (let i = 0; i < 16; i++) { const v = (lo + hi) / 2; if (groundDist(v, v1, k) < dist) lo = v; else hi = v; }
  return (lo + hi) / 2;
}
const lead = (m: Player, t: number) => ({ x: clamp(m.x + m.vx * t * 0.9, 1, W - 1), y: clamp(m.y + m.vy * t * 0.9, 1, H - 1) });
/** 받는 선수가 공 도착 시점에 있을 자리와, 거기 맞춘 초기 속도 */
export function groundLead(p: Player, m: Player, arrive: number, k = 1) {
  let L = { x: m.x, y: m.y }, q = d(p, m), v = 0, t = 0;
  for (let i = 0; i < 3; i++) { v = groundSpeed(q, arrive, k); t = groundTime(v, arrive, k); L = lead(m, t); q = Math.hypot(L.x - p.x, L.y - p.y); }
  return { x: L.x, y: L.y, v, t };
}
export const leadPos = (p: Player, m: Player) => groundLead(p, m, 11);
export function laneRisk(s: Sim, p: Player, tg: { x: number; y: number }, t: number) {
  const ax = tg.x - p.x, ay = tg.y - p.y, L2 = ax * ax + ay * ay || 1; let r = 0;
  for (const o of s.team[1 - t]) {
    if (o.off) continue; const u = ((o.x - p.x) * ax + (o.y - p.y) * ay) / L2; if (u < 0.05 || u > 1.05) continue;
    const q = Math.hypot(o.x - (p.x + ax * u), o.y - (p.y + ay * u)); if (q < 2) r += (2 - q) / 2 + 0.3;
  }
  return r;
}
/** 코앞 차단: 패스 선로의 첫 3m 안에 상대 발이 있으면(1.1m) 차자마자 막힌다 */
export function nearBlock(s: Sim, p: Player, tg: { x: number; y: number }, t: number, far = 3.2, w = 1.1) {
  const ax = tg.x - p.x, ay = tg.y - p.y, L = Math.hypot(ax, ay) || 1, ux = ax / L, uy = ay / L;
  for (const o of s.team[1 - t]) {
    if (o.off) continue; const dx = o.x - p.x, dy = o.y - p.y, u = dx * ux + dy * uy; if (u < 0.3 || u > far) continue;
    if (Math.abs(-dx * uy + dy * ux) < w) return true;
  }
  return false;
}
/** 패스 방향 오차 (rad): 패스 능력치·압박·약발·체력 */
/** 원터치로 차는 정도 0~1 (52차): 방금 잡은 공이 아직 발밑에 안 붙었을 때(첫 터치 중) 차면, 들어온 속도가 빠를수록 부정확하다 — 6m/s 아래는 0, 22m/s에서 1 */
export function firstTime(s: Sim, p: Player) { const b = s.ball; return s.HU[p.t] && b.sOwn === p && b.sph < 2 ? clamp((b.sin - 6) / 16, 0, 1) : 0; } // 사람 팀만: AI는 받자마자 차는 일이 많아 AI끼리 리그 골이 1.45 → 1.22로 줄었다
function passErr(s: Sim, p: Player, long: boolean) {
  const skill = long ? p.attrs.lp : p.attrs.sp;
  const base = 0.01 + (1 - skill / 100) * 0.09, pr = pressure(s, p);
  const tired = p.sta < 0.4 ? (0.4 - p.sta) * 0.6 : 0;
  return (s.rnd() - 0.5) * 2 * base * (1 + pr * 0.6 + tired + firstTime(s, p) * 0.5) * (s.HU[p.t] ? 1 : clamp(1 + (75 - skill) / 100 * AI_PERR, 0.45, 4));
}
/** AI 팀의 패스 능력(68차 — 전엔 패스 능력치 95와 55의 승률이 같았다): 방향 오차 ×clamp(1 + (75 − 능력)/100×AI_PERR, 0.45, 4) — 75보다 못하면 크게·잘하면 전보다 정확하게, 세기 오차 ±clamp((85 − 능력)/100, 0, 1)×AI_PW(너무 세거나 약한 공 — 받는 선수가 늦거나 지나친다). 사람 팀은 그대로. 처음엔 오차를 일괄 4배로 했는데 사람 팀을 상대하는 AI의 슈팅이 46 → 26개(flow 12경기)로 줄어 평균 중심으로 바꿨다. 바꾸면 `tools/balance.ts --mirror --groups none,pass` */
export const AI_PERR = 6, AI_PW = 1.3;
function passW(s: Sim, p: Player, long: boolean) { return s.HU[p.t] ? 1 : 1 + (s.rnd() - 0.5) * 2 * clamp((85 - (long ? p.attrs.lp : p.attrs.sp)) / 100, 0, 1) * AI_PW; }
function rot(vx: number, vy: number, a: number): [number, number] { const c = Math.cos(a), si = Math.sin(a); return [vx * c - vy * si, vx * si + vy * c]; }
/** 띄운 공의 체공 시간: 거리가 멀수록 길게(20m 1.1초·40m 1.7초), 세게 누르면 조금 낮고 빠르게 */
const loftTime = (q: number, power = 0) => clamp(0.5 + q / 34, 0.85, 1.75) * (1 - 0.12 * power);
/** 거리 q를 체공 T초에 날아가 떨어지는 초기 속도 (공기저항은 수치로 보정). 예전 식은 중력 22에 vz가 작아 24m 로빙이 0.5초·51m/s였다 */
function loftKick(q: number, T: number, zt = 0) { // zt: 받는 선수 자리에 도착할 때의 높이 (크로스는 머리, 보통 로빙은 허벅지). 땅(0)에 맞추면 머리 높이일 땐 아직 2~5m 앞이다
  const vz = (zt + G * T * T / 2) / T / (1 - 0.06 * T); let v = q / T;
  for (let i = 0; i < 3; i++) { const b = { vx: v, vy: 0, vz, z: 0.01, curl: 0 }; let x = 0; for (let k = 0; k < 240; k++) { b.vz -= G * STEP; b.z += b.vz * STEP; airStep(b, STEP); x += b.vx * STEP; if (b.vz < 0 && b.z <= zt) break; } v *= q / Math.max(1, x); }
  return { v, vz };
}
/** power 0~1: 숏패스 도착 속도 11→16m/s, 로빙은 더 낮고 빠르게 */
export function passTo(s: Sim, p: Player, m: Player, loft: boolean, power = 0, mode = 0) { // mode(52차): 1 = 땅볼 크로스(28m가 넘어도 굴린다, 조금 더 세게 도착) · 2 = 낮고 빠른 롱패스(체공 0.76배)
  const { ball, HU } = s;
  let q = d(p, m);
  const e = passErr(s, p, loft);
  if (mode !== 1 && (loft || q > 28)) { // 로빙: 체공 시간으로 리드 (28m 넘는 패스는 땅볼로 굴리지 않는다 — 운동장을 가르는 레이저 패스 방지)
    let L = { x: m.x, y: m.y }, T = 1;
    const gxm = p.t === 0 ? W : 0, cross = mode !== 2 && Math.hypot(gxm - m.x, CY - m.y) < 20 && wx(p.x, p.t) > 66; // 골문 앞 동료에게 올리는 공 = 크로스: 낮고 빠르게, 머리 높이로
    for (let i = 0; i < 3; i++) { T = cross ? clamp(0.42 + q / 40, 0.75, 1.3) : loftTime(q, power) * (mode === 2 ? 0.76 : 1); L = lead(m, T); q = Math.hypot(L.x - p.x, L.y - p.y) || 1; }
    const dx = L.x - p.x, dy = L.y - p.y, k = loftKick(q, T, cross ? 1.95 : 0.7), pw2 = passW(s, p, true); p.dir = Math.atan2(dy, dx) + e; const [kx, ky] = rot(dx / q * k.v * pw2, dy / q * k.v * pw2, e); kick(s, p, kx, ky, k.vz);
  } else { // 지면: 받는 자리에 11m/s(+세기)로 도착
    const hu = !!HU[p.t]; // 사람 팀(51차): 마찰 `WT`배 — 더 세게 나가서 받는 자리엔 10m/s(+세기 4)로 느려져 도착한다. 걸리는 시간은 전(12.5m/s 도착)과 같다. AI 팀은 11m/s 도착 그대로
    const g = hu ? groundLead(p, m, mode === 1 ? 12 + power * 3 : 10 + power * 4, WT) : groundLead(p, m, 11 + power * 5), dx = g.x - p.x, dy = g.y - p.y, gv = hu ? clamp(g.v, 16, mode === 1 ? 31 : 28) : Math.min(Math.max(14, g.v), 24) * passW(s, p, false); q = Math.hypot(dx, dy) || 1;
    p.dir = Math.atan2(dy, dx) + e; const [kx, ky] = rot(dx / q * gv, dy / q * gv, e); kick(s, p, kx, ky, 0); if (hu) ball.wt = WT;
  }
  ball.passTarget = m; passAtt(s, p.t);
  const h = HU[p.t]; if (h && m.role !== 'GK') { h.ctrl = m; h.lock = 0.5; } // 커서는 차는 순간 받는 선수로
  // 주고 뛰기(43차, 사람 팀): 상대 진영 쪽(자기 골 40m 밖)에서 땅볼 패스를 준 미드필더·공격수는 1.4초 동안 골 쪽 빈 곳으로 뛰어 들어간다 — 받은 동료가 바로 돌려주면 2대1 패스가 된다.
  // 방향은 골 쪽에서 받는 선수 반대편으로 25° 벌린다(같은 길로 겹치지 않게). 오프사이드 라인은 `teamAI`의 침투 처리가 지킨다
  if (h && !loft && q <= 28 && p.role !== 'DF' && p.role !== 'GK' && wx(p.x, p.t) > 40 && s.M.phase === 'live' && !s.M.dead) {
    const gx = p.t === 0 ? W : 0, ga = Math.atan2(CY - p.y, gx - p.x), side = Math.sin(Math.atan2(m.y - p.y, m.x - p.x) - ga) > 0 ? -1 : 1;
    p.runT = 1.4; p.runDir = ga + side * 0.44;
  }
}
const LOCK = 1.6, TOUCH_OUT = 1.1;
/** 숏패스가 갈 동료 (없으면 null) */
export const KEEP_S = 0.5, KEEP_T = 0.7; // 화면에 표시 중인 받을 선수에게 주는 가산(57차, 미리보기만 — 비슷한 두 동료 사이에서 표시가 오락가락하지 않게)
export function shortPick(s: Sim, p: Player, ang: number, power = 0, tie = 0.2, sharp = false, keep: Player | null = null): Player | null { // tie: 조준에서 이 각(rad) 안은 동점 — 방향키 없이 누른 패스는 넓게(0.4). sharp: 아날로그 스틱(폰·패드) — 벗어난 각을 더 크게 친다
  let best: Player | null = null, bs = -1e9;
  const maxD = 22 + power * 14, KA = sharp ? 9 : 6; // 탭은 22m 안의 동료에게만, 길게 누르면 36m까지
  for (const minC of [0.45, 0.1, -1]) { // 조준 방향 안에 없으면 각도를 넓히고, 그래도 없으면 방향에 가장 가까운 동료에게라도 준다
    for (const m of s.team[p.t]) {
      if (m === p || m.off) continue; const L = leadPos(p, m), dx = L.x - p.x, dy = L.y - p.y, q = Math.hypot(dx, dy), cx = m.x - p.x, cy = m.y - p.y, cq = Math.hypot(cx, cy);
      if (q < 2.5 || Math.min(q, cq) > (minC < 0 ? Math.max(26, maxD) : maxD)) continue;
      // 조준에서 벗어난 각(51차): 동료가 지금 보이는 방향과 공을 받을 자리(리드) 방향 사이 어디를 겨눠도 0. 전엔 받을 자리만 봐서, 12m 옆을 가로질러 달리는 동료는 보이는 자리를 정확히 겨눠도 22° 빗나간 걸로 쳤다
      const dL = angDiff(ang, Math.atan2(dy, dx)), dC = cq > 0.5 ? angDiff(ang, Math.atan2(cy, cx)) : dL, raw = dL * dC <= 0 && Math.abs(dL) + Math.abs(dC) < Math.PI ? 0 : Math.min(Math.abs(dL), Math.abs(dC));
      if (Math.cos(raw) < minC) continue;
      const off = Math.max(0, raw - tie), lock = raw < 0.09 && tie < 0.3 ? LOCK : 0; // 5° 안으로 겨눈 동료는 따로 가산 (가까운 다른 동료·선로 위험에 밀리지 않게)
      const sc = 4 - off * KA + lock - Math.max(0, q - 13 - power * 20) / 16 - laneRisk(s, p, L, p.t) * 1.2 - (m.role === 'GK' ? 2 : 0) + (m.runT > 0 ? 0.8 : 0) + (m.callT > 0 ? 1.2 : 0) - (nearBlock(s, p, L, p.t) ? 3 : 0) - power * Math.max(0, 8 + power * 16 - q) / 8 + (m === keep ? KEEP_S : 0); // 조준 방향이 먼저: 20° 비껴 선 동료는 조준한 동료보다 12m 가까워야 이긴다 (전엔 ±23°가 동점·30°도 0.23점이라 늘 가까운 동료에게 갔다). 같은 방향이면 탭은 가까운 동료(13m까지 감점 없음), 길게 누르면 먼 동료 — 누른 만큼 가까운 동료를 감점한다(끝까지 누르면 24m 안쪽은 1m당 1/8점; 전엔 가까운 동료 감점이 없어 길게 눌러도 가까운 동료에게 갔다). 코앞 상대 발은 피한다
      if (sc > bs) { bs = sc; best = m; }
    }
    if (best) break;
  }
  return best;
}
export function shortPass(s: Sim, p: Player, ang: number, power = 0, tie = 0.2, sharp = false) {
  const best = shortPick(s, p, ang, power, tie, sharp);
  if (best) passTo(s, p, best, false, power); else { p.dir = ang; kick(s, p, Math.cos(ang) * 13, Math.sin(ang) * 13, 0); }
}
/** low(52차, 감아차기 키를 누른 채 롱패스): 측면 크로스 자리에선 땅볼 크로스(박스 안 동료 발밑·없으면 컷백 자리로 깔아 준다), 그 밖에선 낮고 빠른 롱패스 */
export function longPass(s: Sim, p: Player, ang: number, power = 0.5, low = false) {
  const t = p.t, ax = Math.cos(ang), ay = Math.sin(ang), lx = wx(p.x, t), wide = Math.abs(p.y - CY) > 13 && lx > 72;
  let best: Player | null = null, bs = -1e9;
  const pw = clamp((power - 0.35) / 0.65, 0, 1), pref = 16 + pw * 34, maxD = 30 + pw * 30; // 탭은 16m 안팎, 끝까지 누르면 50m
  for (const m of s.team[t]) {
    if (m === p || m.role === 'GK' || m.off) continue; const L = leadPos(p, m), dx = L.x - p.x, dy = L.y - p.y, q = Math.hypot(dx, dy);
    if (q < (wide ? 6 : 10) || q > (wide ? 46 : maxD)) continue; // 크로스는 세기와 상관없이 박스 안 동료에게 닿는다 (탭 사거리 30m로는 대상이 없어 그냥 걷어 찼다)
    let sc: number;
    if (wide) { const Lc = lead(m, 1.0), mlx = wx(Lc.x, t); if (mlx < 82 || Math.abs(Lc.y - CY) > 16) continue; // 1초 뒤 박스 안에 있을 동료 (뛰어 들어오는 중이어도 올린다)
      let open = 99; for (const o of s.team[1 - t]) open = Math.min(open, d(o, L)); sc = Math.min(open, 6) * 0.6 + (22 - Math.min(22, Math.hypot(wx(W, t) - Lc.x, CY - Lc.y))) / 2.5 + (dx * ax + dy * ay) / q * 2 - Math.abs(q - (low ? 11 + pw * 10 : 18 + pw * 18)) / (low ? 7 : 9) - (low ? laneRisk(s, p, L, t) * 2 + (nearBlock(s, p, L, t) ? 3 : 0) + Math.max(0, q - 22) / 3 + (22 - Math.min(22, Math.hypot(wx(W, t) - Lc.x, CY - Lc.y))) / 5 : 0); } /* 땅볼 크로스: 길이 막힌 동료·22m 넘게 먼 동료를 피하고(굴러가는 30m는 거의 끊긴다), 골문 가까이보다 열린 동료 쪽 */ // 크로스: 골문에 가까운 동료 우선(헤딩슛은 13.5m 안에서만 나온다), 탭은 니어 포스트 쪽(18m)·길게는 파 포스트 쪽(36m), 조준 방향 우대
    else { const c = (dx * ax + dy * ay) / q; if (c < 0.64) continue; sc = Math.min(c, 0.94) / 0.94 * 6 - Math.abs(q - pref) / 14 - laneRisk(s, p, L, t) * 0.2; } // 조준 방향(±50° 안에서만, ±20° 안은 동점)이 먼저, 그다음 누른 세기에 맞는 거리. 전엔 먼 동료 가산(q/25)으로 15m 앞 동료를 조준해도 38m 뒤 동료에게 갔다
    if (sc > bs) { bs = sc; best = m; }
  }
  if (!best && wide && low) { // 땅볼 크로스인데 박스에 아무도 없다: 컷백 자리(골라인 13m 앞, 가운데에서 공 쪽 3m)로 깔아 주고 가장 가까운 동료가 받으러 간다
    const hu = !!s.HU[t], tx = wx(92, t), ty = CY + (p.y < CY ? -3 : 3), dx = tx - p.x, dy = ty - p.y, q = Math.hypot(dx, dy) || 1, v = clamp(groundSpeed(q, 8, hu ? WT : 1), 14, 30), e = passErr(s, p, false);
    p.dir = Math.atan2(dy, dx) + e; kick(s, p, Math.cos(p.dir) * v, Math.sin(p.dir) * v, 0); if (hu) s.ball.wt = WT; passAtt(s, t);
    let m: Player | null = null, md = 14; for (const o of s.team[t]) { if (o === p || o.off || o.role === 'GK') continue; const dd = Math.hypot(o.x - tx, o.y - ty); if (dd < md) { md = dd; m = o; } }
    if (m) { s.ball.passTarget = m; const h = s.HU[t]; if (h) { h.ctrl = m; h.lock = 0.5; } }
    return;
  }
  if (!best && wide) { // 박스에 아직 아무도 없으면 골문 앞(페널티 스폿 근처, 먼 쪽)으로 올려 놓는다
    const tx = wx(94, t), ty = CY + (p.y < CY ? 2.5 : -2.5), dx = tx - p.x, dy = ty - p.y, q = Math.hypot(dx, dy), k = loftKick(q, clamp(0.42 + q / 40, 0.75, 1.3), 1.95), e = passErr(s, p, true);
    p.dir = Math.atan2(dy, dx) + e; kick(s, p, Math.cos(p.dir) * k.v, Math.sin(p.dir) * k.v, k.vz); passAtt(s, t); return;
  }
  if (best) passTo(s, p, best, !(low && wide), pw, low ? (wide ? 1 : 2) : 0); else { p.dir = ang; const q = 18 + pw * 22, k = loftKick(q, loftTime(q, pw) * (low ? 0.76 : 1)); kick(s, p, ax * k.v, ay * k.v, k.vz); } // 받을 동료가 없으면 그 방향으로 띄워 걷어 낸다
}
/** 스루패스: 조준 방향(±12° 보정)으로 공을 차고, 그 공 선로에 가장 먼저 뛰어들 수 있는 동료를 받는 선수로 정한다 */
export interface ThruPlan { sc: number; m: Player; a: number; v: number; cut: boolean; x: number; y: number; tt: number }
/** 스루패스가 갈 길을 고르기만 한다 (차지 않는다): 받는 선수 m·방향 a·초기 속도 v·만나는 자리 (x, y)·걸리는 시간 tt. 화면의 미리보기와 실제 킥이 같이 쓴다 */
export function throughPlan(s: Sim, p: Player, ang: number, power = 0, maxR?: number, o: { only?: Player | null; sharp?: boolean; keep?: Player | null } = {}): ThruPlan | null { // power(51차, 사람 팀): 누른 시간 0~1 — 받는 선수 앞으로 내주는 거리(3 → 11m)·닿는 거리(30 → 44m)·공 속도가 는다. only: 이 동료에게만(온라인 게스트가 고른 선수). maxR: 받는 선수까지 최대 거리 (질주 누른 채면 길게, AI는 30m)
  const t = p.t, opps = s.team[1 - t].filter(o => !o.off), line = offsideLine(s, t);
  let best: ThruPlan | null = null; const hu = !!s.HU[t], R = maxR ?? (hu ? 30 + power * 14 : power > 0.5 ? 42 : 32), KW = hu ? WT : 1, Ld = 3 + power * 8, tieT = o.sharp ? 0.09 : 0.2, KT = o.sharp ? 7 : 5;
  const speeds = hu ? (power > 0.5 ? [31, 28, 25, 22, 19, 16] : [28, 25, 22, 19, 16, 13]) : power > 0.5 ? [27, 24, 21, 18, 15] : [24, 21, 18, 15, 12];
  const VOK = !hu ? 22 : 11 + power * 4, FAR = hu ? 0.25 : 0.5; // 사람 팀(51차): 공이 가서 느려지므로 받는 순간 속도 한계를 낮춘다 — 먼 동료에게 주는 여유도 절반(최대 +3) // 받는 순간 이 속도를 넘는 만큼 감점: 필요한 만큼만 세게 찬다 (전엔 10m 앞 동료에게도 늘 24m/s — 놓치면 30m 넘게 굴러갔다). AI 팀은 22 그대로: 13으로 하면 리그 골 1.30→0.83
  for (const off of [0, -0.21, 0.21]) {
    const a = ang + off, ax = Math.cos(a), ay = Math.sin(a);
    for (const m of s.team[t]) {
      if (m === p || m.role === 'GK' || m.off || (o.only && m !== o.only)) continue;
      const rx = m.x - p.x, ry = m.y - p.y, rq = Math.hypot(rx, ry); if (rq < 2 || rq > R) continue;
      if ((rx * ax + ry * ay) / rq < 0.6) continue; // 선로 기준 ±53° 밖의 동료는 제외
      // 받는 선수가 닿을 수 있는 범위: 달리던 속도 그대로 간 자리에서, 가속(7m/s²)과 남은 속도 여유만큼 벗어날 수 있다. 전엔 0.15초 뒤 어느 쪽으로든 최고 속도로 간다고 쳐서,
      // 옆에서 나란히 달리는 동료에게 닿지도 못할 빠른 공을 앞으로 길게 찼다 (`tools/thruline.ts` 옆 5m·앞 10m: 수비가 100% 가져감)
      const mcur = Math.hypot(m.vx, m.vy), mdv = Math.max(2.5, m.speed * 1.2 - mcur * 0.6);
      for (const v0 of speeds) { // 모든 속도를 따져 가장 좋은 공을 고른다 (빠르기만 한 공은 받는 선수를 지나친다)
        let v = v0, dist = 0, cut = false, meet: { x: number; y: number; tt: number; v: number } | null = null;
        for (let tt = 0.1; tt <= 2.8; tt += 0.1) {
          v = Math.max(0, v - (FA + FB * v) * KW * 0.1); dist += v * 0.1;
          const bx = p.x + ax * dist, by = p.y + ay * dist; if (bx < 0.5 || bx > W - 0.5 || by < 0.5 || by > H - 0.5) break;
          const k = Math.min(tt, 0.3); // 0.3초까지는 지금 달리던 대로, 그 뒤는 반응해서 질주
          // 상대가 공보다 먼저 이 지점에 닿는가 (반응 .35초, 발 1.0m)
          if (!cut && dist > 1.5) for (const o of opps) if (Math.hypot(o.x + o.vx * k - bx, o.y + o.vy * k - by) <= o.speed * 1.0 * Math.max(0, tt - 0.35) + 1.0) { cut = true; break; }
          // 동료가 공보다 조금 먼저 닿는 첫 지점 (반응 .15초 + 전속 1.15배, 발 .9m)
          { const tau = Math.max(0, tt - 0.15), km = Math.min(tt, 1.6); if (Math.hypot(m.x + m.vx * km - bx, m.y + m.vy * km - by) <= 0.9 + Math.min(3.5 * tau * tau, mdv * tau)) { meet = { x: bx, y: by, tt, v }; break; } }
          if (v < 2) break;
        }
        if (!meet) continue;
        // 받는 선수가 한 발 늦으면 그대로 선 밖으로 나갈 공인가 (만나는 지점에서 더 굴렸을 때)
        let outSoon = 0; { let v2 = meet.v, d2 = 0; for (let k = 0; k < 7 && v2 > 1; k++) { v2 = Math.max(0, v2 - (FA + FB * v2) * KW * 0.1); d2 += v2 * 0.1; const ox = meet.x + ax * d2, oy = meet.y + ay * d2; if (oy < 0 || oy > H) { outSoon = 2; break; } if (ox < 0 || ox > W) { outSoon = k < 4 ? 1 : 0; break; } } } // 터치라인(스로인)은 0.7초, 골라인은 0.4초 안
        let open = 99; for (const o of opps) open = Math.min(open, Math.hypot(o.x + o.vx * Math.min(meet.tt, 0.5) - meet.x, o.y + o.vy * Math.min(meet.tt, 0.5) - meet.y));
        const prog = wx(meet.x, t) - wx(p.x, t), lead = wx(meet.x, t) - wx(m.x, t); // 전진 거리, 받는 선수 앞으로 내준 거리
        // 사람 팀(51차): 조준에서 벗어난 각은 '동료가 지금 있는 방향 ~ 0.8초 뒤 있을 방향' 사이 어디를 겨눠도 0, 그 밖은 1rad당 5~7점(전엔 cos×7 — 30° 비껴도 0.7점이라 조준보다 전진·빈 공간이 앞섰다). 리드는 누른 세기에 맞춘 거리(Ld)에 가까울수록, 길게 누르면 먼 동료를
        let aimS = Math.min((rx * Math.cos(ang) + ry * Math.sin(ang)) / rq, 0.96) / 0.96 * 7, leadS = clamp(lead, -3, 8) / 4;
        if (hu) { const dC = angDiff(ang, Math.atan2(ry, rx)), dF = angDiff(ang, Math.atan2(ry + m.vy * 0.8, rx + m.vx * 0.8)), raw = dC * dF <= 0 && Math.abs(dC) + Math.abs(dF) < Math.PI ? 0 : Math.min(Math.abs(dC), Math.abs(dF)); aimS = 7 - Math.max(0, raw - tieT) * KT + (raw < 0.09 ? LOCK : 0); leadS = 1 - Math.abs(clamp(lead, -3, 14) - Ld) / 4 - power * Math.max(0, 10 + power * 12 - rq) / 8; }
        const sc = Math.min(prog, 22) / 6 + leadS + Math.min(open, 8) / 3 - meet.tt * 0.4 - (cut ? 3 : 0) - Math.max(0, meet.v - VOK - clamp((rq - 12) * FAR, 0, FAR * 12)) / 3.5 - (off ? 0.5 : 0)
          + Math.max(0, m.vx * ax + m.vy * ay) / 4 - (wx(m.x, t) > line + 1.0 ? 3 : 0) + aimS + (m.runT > 0 ? 1.5 : 0) - (nearBlock(s, p, meet, t) ? 3 : 0) - outSoon + (o.keep === m ? KEEP_T : 0); // outSoon: 한 발 늦으면 선 밖으로 나갈 공 (터치라인 2, 골라인 1) // 조준한 동료가 최우선(±16° 안은 동점). 스루는 앞 공간으로: 전진·리드 우대, 조준 방향·침투 중인 동료 우대, 선로를 끊길 공·받을 때 너무 빠른 공 감점
        if (!best || sc > best.sc) best = { sc, m, a, v: v0, cut, x: meet.x, y: meet.y, tt: meet.tt };
      }
    }
  }
  return best;
}
export function throughPass(s: Sim, p: Player, ang: number, power = 0, maxR?: number, o: { only?: Player | null; sharp?: boolean } = {}) {
  const t = p.t, hu = !!s.HU[t], best = throughPlan(s, p, ang, power, maxR, o);
  if (!best) { if (o.only) passTo(s, p, o.only, false, power); else shortPass(s, p, ang, power, o.sharp ? 0.1 : 0.2, o.sharp); return; } // 뛰어들 동료가 없으면 숏패스로
  if (best.cut && hu) { if (o.only) passTo(s, p, o.only, false, power); else shortPass(s, p, ang, power, o.sharp ? 0.1 : 0.2, o.sharp); return; } // 사람 팀: 가장 나은 공도 상대가 먼저 닿는 선로면(앞이 막혔다) 길게 차 버리지 않고 발밑으로 준다 // 뛰어들 동료가 없으면 숏패스로. 사람 팀: 가장 나은 공도 상대가 먼저 닿는 선로면(앞이 막혔다) 길게 차 버리지 않고 발밑으로 준다
  const e = passErr(s, p, false) * 0.8, tw = passW(s, p, false);
  p.dir = best.a + e; kick(s, p, Math.cos(best.a + e) * best.v * tw, Math.sin(best.a + e) * best.v * tw, 0); s.ball.passTarget = best.m; s.ball.thru = true; if (hu) s.ball.wt = WT; passAtt(s, t);
  const h = s.HU[t]; if (h) { h.ctrl = best.m; h.lock = 0.6; }
}
/** 스루패스가 구르는 동안: 받기로 한 선수가 상대보다 늦게 닿게 생겼는데, 공이 가는 쪽 앞에 있는 다른 동료가 상대보다 먼저 닿을 수 있으면 그 선수가 받는다 (커서도 넘어간다).
    받는 선수 말고는 우리 편이 패스를 건드리지 않으므로, 판정이 뒤처진 동료에게 가면 앞에서 뛰던 동료는 공을 지나치고 상대가 주웠다.
    단순히 "더 먼저 닿는 동료"로 바꾸면 패서 근처 동료가 공을 중간에서 끊어 스루패스가 죽는다(받은 곳 전진 +15m → −4m) */
export function retarget(s: Sim) {
  const { ball, M, HU } = s, tg = ball.passTarget; if (!ball.thru || ball.owner || !tg || M.tick % 6) return;
  const sp = Math.hypot(ball.vx, ball.vy); if (sp < 3) return;
  let ot = 9; for (const o of s.team[1 - tg.t]) if (!o.off) ot = Math.min(ot, interceptT(s, o));
  const t0 = interceptT(s, tg); if (t0 <= ot + 0.1) return; // 받는 선수가 먼저면 그대로
  let best: Player | null = null, bt = Math.min(t0 - 0.2, ot);
  for (const m of s.team[tg.t]) { if (m === tg || m === ball.kicker || m.role === 'GK' || m.off || m.stun > 0) continue; if ((m.x - ball.x) * ball.vx + (m.y - ball.y) * ball.vy < 0) continue; const it = interceptT(s, m); if (it < bt) { bt = it; best = m; } }
  if (!best) return;
  ball.passTarget = best; const h = HU[tg.t]; if (h && h.ctrl === tg) { h.ctrl = best; h.lock = 0.5; }
}
/** 스로인: 두 손으로 머리 위에서 던진다 (최대 24m, 받는 선수 발밑·가슴으로 떨어지는 포물선) */
export function throwTo(s: Sim, p: Player, m: Player) {
  let q = d(p, m), T = 0.8, L = { x: m.x, y: m.y };
  for (let i = 0; i < 3; i++) { T = clamp(q / 13, 0.45, 1.25); L = lead(m, T * 0.8); q = Math.hypot(L.x - p.x, L.y - p.y) || 1; }
  const dx = L.x - p.x, dy = L.y - p.y, qq = Math.min(q, 24), vz = Math.max(0.3, (G * T * T / 2 - 1.5) / T), v = qq / T * 1.07;
  p.dir = Math.atan2(dy, dx); kick(s, p, dx / q * v, dy / q * v, vz); s.ball.z = 2.0; s.ball.passTarget = m; passAtt(s, p.t);
  const h = s.HU[p.t]; if (h && m.role !== 'GK') { h.ctrl = m; h.lock = 0.5; }
}
/** 스로인 받을 동료: 조준 방향 우선, far면 먼 동료(24m)·아니면 가까운 동료(8m 안팎). 조준 쪽에 없으면 가장 가까운 동료 */
export function throwPick(s: Sim, p: Player, ang: number, far: boolean) {
  const ax = Math.cos(ang), ay = Math.sin(ang); let best: Player | null = null, bs = -1e9, near: Player | null = null, nd = 1e9;
  for (const m of s.team[p.t]) {
    if (m === p || m.role === 'GK' || m.off) continue; const dx = m.x - p.x, dy = m.y - p.y, q = Math.hypot(dx, dy); if (q < 2.5 || q > 26) continue;
    if (q < nd) { nd = q; near = m; }
    const c = (dx * ax + dy * ay) / q; if (c < 0.3) continue;
    let open = 9; for (const o of s.team[1 - p.t]) if (!o.off) open = Math.min(open, d(o, m));
    const sc = Math.min(c, 0.92) / 0.92 * 4 - Math.abs(q - (far ? 20 : 8)) / 7 + Math.min(open, 5) / 3; if (sc > bs) { bs = sc; best = m; }
  }
  if (!best && !near) for (const m of s.team[p.t]) { if (m === p || m.role === 'GK' || m.off) continue; const q = d(m, p); if (q < nd) { nd = q; near = m; } } // 26m 안에 아무도 없으면 가장 가까운 동료 쪽으로라도 던진다
  return best ?? near;
}
/* ---------- 세트피스: 조준점으로 차기 + 궤적 미리보기 ---------- */
type Vel = { vx: number; vy: number; vz: number };
/** 띄운 공: (fx,fy)에서 (tx,ty)에 높이 zt로 T초쯤 뒤 닿는 초기 속도. 휘는 공(curl)은 휘는 만큼 처음 방향·세기를 수치로 맞춘다 */
function planLoft(fx: number, fy: number, tx: number, ty: number, T: number, zt: number, curl: number): Vel {
  const dx = tx - fx, dy = ty - fy, q = Math.hypot(dx, dy) || 1, ta = Math.atan2(dy, dx), vz = (zt + G * T * T / 2) / T / (1 - 0.06 * T); let a = ta, v = q / T;
  for (let i = 0; i < 5; i++) {
    const b = { vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz, z: 0.01, curl }; let x = 0, y = 0;
    for (let k = 0; k < 300; k++) { b.vz -= G * STEP; b.z += b.vz * STEP; airStep(b, STEP); x += b.vx * STEP; y += b.vy * STEP; if (b.vz < 0 && b.z <= zt) break; }
    v *= q / Math.max(1, Math.hypot(x, y)); a += angDiff(Math.atan2(y, x), ta);
  }
  return { vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz };
}
/** 슛: 수평 속도 sp로 차서 (tx,ty)를 높이 zt로 지나는 초기 속도 (슛 중력 SG) */
function planShot(fx: number, fy: number, tx: number, ty: number, zt: number, sp: number, curl: number): Vel {
  const dx = tx - fx, dy = ty - fy, q = Math.hypot(dx, dy) || 1, ta = Math.atan2(dy, dx), g = G * SG, ca = Math.cos(ta), sa = Math.sin(ta); let a = ta, vz = (zt + g * (q / sp) * (q / sp) / 2) / (q / sp);
  for (let i = 0; i < 6; i++) {
    const b = { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz, z: 0.01, curl }; let x = 0, y = 0, tt = 0;
    for (let k = 0; k < 360; k++) { b.vz -= g * STEP; b.z += b.vz * STEP; airStep(b, STEP); x += b.vx * STEP; y += b.vy * STEP; tt += STEP; if (x * ca + y * sa >= q) break; }
    vz += (zt - b.z) / tt; a += angDiff(Math.atan2(y, x), ta);
  }
  return { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz };
}
/** 조준점이 골문을 가리키는가 (골라인 6m 안·포스트 2m 안, 공이 골에서 40m 안) — 그러면 슛 키는 직접 슛 */
export function setShotAim(s: Sim) { const { M } = s, k = M.setTaker; if (!k || !M.setAim) return false; return wx(M.aimX, k.t) > W - 6 && Math.abs(M.aimY - CY) < GH + 2 && Math.hypot(wx(W, k.t) - M.setX, CY - M.setY) < 40; }
/** 세트피스 킥의 초기 속도 (미리보기와 실제 킥이 같은 식을 쓴다). loft 띄우기·drive 낮고 빠르게·shot 직접 슛. pw 0~1 = 누른 세기, e* = 실제 킥의 오차 */
function setPlan(s: Sim, p: Player, kind: 'loft' | 'drive' | 'shot', pw: number, ex = 0, ey = 0, ez = 0) {
  const { M } = s, t = p.t, fx = M.setX, fy = M.setY, dirx = t === 0 ? 1 : -1;
  if (kind === 'shot') { // 감아차기: 포스트 바깥에서 출발해 골문 안쪽으로 휜다. 누른 세기 = 속도와 골라인에서의 높이(1.0~2.6m — 탭은 벽에 걸리고 끝까지 누르면 크로스바를 넘는다)
    const gx = t === 0 ? W + 0.3 : -0.3, ty = clamp(M.aimY + ey, CY - GH - 1.5, CY + GH + 1.5), zt = Math.max(0.1, 1.0 + pw * 1.6 + ez), sp = (23.5 + 7.5 * pw) * (0.92 + n(p.attrs.pow) * 0.1);
    const curl = Math.sign(CY - ty) * dirx * (3.5 + n(p.attrs.fin) * 1.5) * clamp(Math.abs(ty - CY) / 1.5, 0, 1);
    return { v: planShot(fx, fy, gx, ty, zt, sp, curl), curl, shot: true };
  }
  const tx = M.aimX + ex, ty = M.aimY + ey, q = Math.hypot(tx - fx, ty - fy) || 1, box = wx(tx, t) > 80 && Math.abs(ty - CY) < 21, wide = Math.abs(fy - CY) > 13 && wx(fx, t) > 60;
  let T = box ? clamp(0.42 + q / 40, 0.75, 1.3) : loftTime(q, 0); T = Math.max(T * (kind === 'drive' ? 0.74 : 1 - 0.18 * pw), q / 30);
  const zt = box ? (kind === 'drive' ? 1.6 : 1.95) : 0.7, gx = wx(W, t);
  const curl = wide ? Math.sign((tx - fx) * (CY - fy) - (ty - fy) * (gx - fx)) * (3 + n(p.attrs.cro) * 1.2) : 0; // 측면에서 올리는 공은 골문 쪽으로 감긴다
  return { v: planLoft(fx, fy, tx, ty, T, zt, curl), curl, shot: false };
}
export function setKick(s: Sim, p: Player, kind: 'loft' | 'drive' | 'shot', pw: number) {
  const { M, ball, team, HU } = s, t = p.t, A = p.attrs, tx = M.aimX, ty = M.aimY, fx = M.setX, fy = M.setY;
  if (kind === 'shot') {
    const dist = Math.hypot(wx(W, t) - fx, CY - fy), ey = (s.rnd() * 2 - 1) * (0.25 + dist * 0.03) * (1.22 - A.fin / 100) * (1 + pw * 0.6), ez = (s.rnd() * 2 - 1) * (0.15 + pw * 0.4) * (1.45 - A.fin / 100 * 0.6);
    const pl = setPlan(s, p, 'shot', pw, 0, ey, ez), sp = Math.hypot(pl.v.vx, pl.v.vy), kp = team[1 - t][0];
    p.dir = Math.atan2(pl.v.vy, pl.v.vx); kick(s, p, pl.v.vx, pl.v.vy, pl.v.vz, pl.curl); ball.isShot = true; xtEv(s, 'shot', t, p.num, p.x, p.y); ball.shotT = dist / sp;
    kp.reactT = HU[1 - t] ? 0.3 - n(kp.attrs.rea) * 0.08 : (0.32 - n(kp.attrs.rea) * 0.08) / DIFF[M.diff].gk; M.stats.shots[t]++; crowdSwell(s, 0.1, 1.2); return;
  }
  startCornerRuns(s, t); // 코너킥 작전(53차): 아직 안 뛰었으면 지금
  const e = passErr(s, p, true) * 0.7, pl = setPlan(s, p, kind, pw, -(ty - fy) * e, (tx - fx) * e);
  p.dir = Math.atan2(pl.v.vy, pl.v.vx); kick(s, p, pl.v.vx, pl.v.vy, pl.v.vz, pl.curl); passAtt(s, t);
  let m: Player | null = M.aimMan && !M.aimMan.off && Math.hypot(M.aimMan.x - tx, M.aimMan.y - ty) < 10 ? M.aimMan : null, bt = 1e9; if (!m) for (const o of team[t]) { if (o === p || o.off || o.role === 'GK') continue; const q = Math.hypot(o.x - tx, o.y - ty); if (q > 16) continue; const tt = q / o.speed; if (tt < bt) { bt = tt; m = o; } } // 조준점으로 들어와 있던 동료(없으면 떨어질 자리에 가장 먼저 닿을 동료)가 받는다
  if (m) { ball.passTarget = m; const h = HU[t]; if (h) { h.ctrl = m; h.lock = 0.5; } }
}
/** 화면에 그릴 궤적: 지금 누르고 있는 키(슛을 모으는 중·롱패스를 누르는 중)와 세기 그대로, 아무것도 안 눌렀으면 조준점이 골문일 때 슛·아니면 띄우기 */
export function setPreview(s: Sim): { pts: { x: number; y: number; z: number }[]; shot: boolean; kind: 'loft' | 'drive' | 'shot' } | null {
  const { M, HU, INP } = s, p = M.setTaker; if (!p || !M.setAim || s.ball.owner !== p || p.kickWind > 0) return null;
  const h = HU[p.t], I = INP[p.t]; if (!h) return null;
  const goalAim = setShotAim(s), kind = h.charging ? (goalAim ? 'shot' : 'drive') : I.down.lob ? 'loft' : goalAim ? 'shot' : 'loft';
  const pw = h.charging ? h.charge : I.down.lob ? clamp((I.holdT.lob - 0.1) / 0.5, 0, 1) : 0;
  const pl = setPlan(s, p, kind, pw), g = G * (pl.shot ? SG : 1), b = { ...pl.v, z: 0.01, curl: pl.curl }, pts = [{ x: M.setX, y: M.setY, z: 0 }]; let x = M.setX, y = M.setY;
  for (let k = 1; k <= 260; k++) { b.vz -= g * STEP; b.z += b.vz * STEP; airStep(b, STEP); x += b.vx * STEP; y += b.vy * STEP; const end = b.z <= 0 || x < -0.3 || x > W + 0.3 || y < -1 || y > H + 1; if (k % 3 === 0 || end) pts.push({ x, y, z: Math.max(0, b.z) }); if (end) break; }
  return { pts, shot: pl.shot, kind };
}
export function chipShot(s: Sim, p: Player) {
  const { ball, M, team } = s;
  const t = p.t, gx = t === 0 ? W : 0, k = team[1 - t][0];
  const L = Math.abs(gx - ball.x) + 0.8, T = clamp(L / 15, 0.9, 1.5), vz = G * T / 2, sp = L / T;
  const ty = CY + (s.rnd() - 0.5) * (3.5 - n(p.attrs.fin) * 2) + (k.y < CY ? 1.2 : -1.2);
  const dx = gx - ball.x, dy = ty - ball.y, q = Math.hypot(dx, dy) || 1;
  p.dir = Math.atan2(dy, dx); kick(s, p, dx / q * sp, dy / q * sp, vz); ball.isShot = true; ball.shotK = 2; xtEv(s, 'shot', p.t, p.num, p.x, p.y); M.stats.shots[t]++; k.reactT = 0.3;
}
const LOW_VZ = 3.6, FIN_WIDE = 0.65;
/** 땅볼 슛으로 바꾸기(66차, DD): 방금 찬 일반 슛이 아직 발 앞(5m 안)이면 낮고 조금 빠른 궤적으로 바꾼다 — 슛 키를 뗀 뒤 `DD_T` 안에 한 번 더 누른 경우(준비 동작 중이면 `humanUpdate`가 처음부터 땅볼로 찬다) */
export function lowShotNow(s: Sim, p: Player): boolean {
  const { ball } = s; if (!ball.isShot || ball.owner || ball.kicker !== p || (ball.shotK ?? 0) !== 0 || d(p, ball) > 5) return false;
  ball.vx *= 1.05; ball.vy *= 1.05; ball.vz = Math.min(ball.vz, 1.4 + s.rnd() * 1.6); ball.shotK = 3; return true;
}
/** 약발로 차는가: 목표 방향이 몸 기준으로 주발 반대쪽에 있으면 */
function weakFoot(p: Player, aimAng: number) { const rel = angDiff(p.dir, aimAng); return p.foot === 'R' ? rel < -0.25 : rel > 0.25; }
/** 슛. finesse면 감아차기(휘고 느리고 정확), 공중볼이면 발리(세고 부정확) */
/** 슛 종류(66차 — FC 온라인·EA FC 패드·FC 모바일의 조합을 따름): 0 일반(D) · 1 감아차기(Z+D) · 2 칩슛(Q+D, `chipShot`) · 3 땅볼 슛(D 뒤 D 한 번 더) · 4 파워 슛(Q+Z+D) · 5 아웃프런트(C+D).
    감아차기: 느리고 정확, 안으로 휜다. 땅볼: 낮고 조금 빠르며 끝까지 모아도 뜨지 않는다(멀면 땅에 튄다). 파워: 가장 빠르지만 준비 동작이 길고(`PWR_WIND`, 그동안 뺏길 수 있다) 압박·과충전에 약하다.
    아웃프런트: 주발 바깥으로 차 반대로 휜다 — 약발 쪽 각도에서도 약발 감점이 없다. AI는 0·1만 쓴다(난수 소비가 같아 AI끼리 경기는 그대로) */
/** AI의 흐르는 경기 슛(68차): 조준 = 골문 가운데에서 AI_AIM + n(fin)×AI_AIMF m(포스트는 3.66m), 좌우 오차 ×AI_ERR, 높이 흔들림 ×AI_ZS×(1 + 거리×0.02), 키퍼가 자리를 잡을 시간 `ball.shotT` ÷AI_READ(몸을 던져 닿는 범위와 '시간이 있으면 확실히 막는다' 보정이 준다 — 이게 없으면 유효 슈팅을 줄인 만큼 골이 준다: 골문 안 슛의 골 비율이 24%에서 안 오른다. 키퍼 반응 시간을 늦추는 것은 효과가 없었다). 바꾸면 `tools/balance.ts`(유효 슈팅 비율·골)와 `--mirror --groups none,shot` */
const AI_AIM = 2.9, AI_AIMF = 0.5, AI_ERR = 1.5, AI_ZS = 1.4, AI_READ = 3;
export const SHOT_NAME = ['', '감아차기', '칩슛', '땅볼 슛', '파워 슛', '아웃프런트'];
export function shoot(s: Sim, p: Player, power: number, aimY: number, kindIn: boolean | number = false) {
  let kind = kindIn === true ? 1 : kindIn === false ? 0 : kindIn, finesse = kind === 1;
  const { ball, M, team, HU } = s;
  const t = p.t, A = p.attrs, gx = t === 0 ? W + 0.3 : -0.3;
  const dist = Math.hypot(gx - p.x, CY - p.y);
  const kp = team[1 - t][0];
  if (dist > 45 && !M.so) { // 슛 사거리 밖(골에서 45m 넘게 — 자기 진영): 슛이 아니라 앞으로 걷어 낸다, 누른 세기에 따라 22~34m 지점에 떨어지게 높이 띄운다(낮게 차면 떨어진 뒤 20m 넘게 더 굴러간다).
    // 전엔 골라인 높이에 맞춰 역산한 슛이 그대로 나가 탭만 해도 최고 35m 높이로 80m를 날아 매번 상대 키퍼에게 갔다
    const pw = clamp((power - 0.5) / 0.5, 0, 1), q = p.role === 'GK' ? 40 + pw * 18 : 22 + pw * 12, ang = Math.atan2((CY - p.y) * 0.35, gx - p.x) + (Math.abs(aimY) > 0.2 ? Math.sign(aimY) * 0.45 : 0) + (s.rnd() - 0.5) * 0.12;
    const k = loftKick(q, loftTime(q, 0) * 1.2), lx = p.x + Math.cos(ang) * q, ly = p.y + Math.sin(ang) * q;
    p.dir = ang; kick(s, p, Math.cos(ang) * k.v, Math.sin(ang) * k.v, k.vz);
    let m: Player | null = null, md = 14; for (const o of team[t]) { if (o === p || o.off || o.role === 'GK') continue; const dd = Math.hypot(o.x - lx, o.y - ly); if (dd < md) { md = dd; m = o; } } // 떨어질 자리 14m 안의 동료가 받으러 간다
    if (m) { ball.passTarget = m; const h = HU[t]; if (h) { h.ctrl = m; h.lock = 0.5; } }
    return;
  }
  let ty = CY + (Math.abs(aimY) > 0.2 ? Math.sign(aimY) * 2.7 : (kp.y < CY ? 1 : -1) * 2.4); // 조준 없으면 키퍼 반대쪽 포스트 안쪽
  const volley = ball.z > 0.4;
  const aiS = !HU[t] && !M.so && !(M.spType === 'penalty' && M.protect > 0); /* 68차: AI의 흐르는 경기 슛 — 결정력만큼 구석을 노리고, 오차·높이가 커서 골문을 벗어나기도 한다(전엔 슛의 72%가 골문 안·1%만 밖으로 나갔고, 결정력 95와 55의 승률이 같았다) */
  if (aiS) ty = CY + Math.sign(ty - CY) * (AI_AIM + n(A.fin) * AI_AIMF);
  if (M.spType === 'freekick' && M.protect > 0.3) { finesse = true; kind = 1; } // 프리킥은 감아찬다
  const low = kind === 3, pwr = kind === 4, out = kind === 5;
  if ((finesse || out) && HU[t]) ty += Math.sign(ty - CY) * FIN_WIDE; /* 휘는 슛은 포스트에 더 붙여 노린다 (사람만) */
  const aimAng = Math.atan2(ty - ball.y, gx - ball.x);
  let err = (s.rnd() * 2 - 1) * (0.35 + dist * 0.05) * (1.22 - A.fin / 100) * (1 + power * 0.5) * (1 + pressure(s, p) * 0.4);
  if (power > 0.9) err *= 1 + (power - 0.9) * (low ? 2.5 : 6); // 끝까지 채우면(사람 풀파워) 많이 흔들린다
  if (pwr && power > 0.8) err *= 1 + (power - 0.8) * 4; /* 파워 슛은 80%부터 흔들린다 (FC 모바일: 절반쯤만 채울 것) */
  if (weakFoot(p, aimAng) && p.def && !out) err *= 1 + (5 - p.def.weak) * 0.09;
  if (out) err *= 0.85; if (pwr) err *= (0.85 + Math.max(0, dist - 16) * 0.03) * (1 + pressure(s, p) * 0.7); /* 파워 슛은 16m 밖에서 거리만큼 더 흔들린다 */
  if (finesse) err *= HU[t] ? 0.5 : 0.7; if (volley) err *= 1.6; else err *= 1 + firstTime(s, p) * 0.6; // 원터치 슛(52차): 굴러온 공을 바로 차면 조금 덜 정확하다
  if (p.sta < 0.4) err *= 1 + (0.4 - p.sta) * 0.8;
  if (!HU[t]) err *= DIFF[M.diff].err * (aiS ? AI_ERR : 1);
  ty = clamp(ty + err, CY - GH - (aiS ? 5 : 1.5), CY + GH + (aiS ? 5 : 1.5));
  const sp = (19 + 16 * power) * (0.92 + n(A.pow) * 0.1) * (finesse ? (HU[t] ? 0.88 : 0.85) : out ? 0.93 : low ? 1.04 : pwr ? 1.17 : 1) * (volley ? 1.08 : 1), dx = gx - ball.x, dy = ty - ball.y, q = Math.hypot(dx, dy);
  // 높이: 골라인을 지날 때의 목표 높이 zt를 정하고 거기 맞는 vz를 역산한다. 세게 찰수록 높고 들쭉날쭉(풀파워는 크로스바를 넘기도), 결정력이 좋으면 덜 흔들린다.
  // 예전 식 vz=1+power×4×(.3~.9)는 중력 22에서 최고 높이가 8~75cm라 전부 깔아 차는 슛이었다
  let zt = 0.3 + power * 1.1 + (s.rnd() * 2 - 1) * (0.45 + power * 0.55) * (1.45 - A.fin / 100 * 0.6) * (aiS ? AI_ZS * (1 + dist * 0.02) : 1); if (power > 0.85) zt += (power - 0.85) * 1.4; if (finesse) zt = (HU[t] ? 1.15 : 0.9) + s.rnd() * 0.9; if (volley) zt += 0.3;
  if (low) zt = 0.1 + s.rnd() * 0.32; else if (pwr) zt = 0.5 + s.rnd() * 1.1 + Math.max(0, power - 0.8) * 5 * s.rnd(); else if (out) zt = 0.7 + s.rnd() * 0.9;
  zt = Math.max(0.05, zt);
  let T = q / sp; T = q / (sp * (1 - (0.05 + 0.0038 * sp) * T * 0.5)); // 공기저항으로 조금 늦게 도착
  let vz = (zt + G * SG * T * T / 2) / T / (1 - (0.05 + 0.0038 * sp) * T * 0.3);
  if (low) vz = Math.min(vz, LOW_VZ); /* 꼭대기 0.6m — 먼 거리에선 골 앞에서 땅에 튄다 */
  // 감아차기: 조준점 바깥쪽으로 향했다가 안으로 휘어 들어온다
  // 휘는 슛: 감아차기는 조준점 바깥으로 출발해 안으로, 아웃프런트는 안쪽(키퍼 쪽)으로 출발해 바깥 포스트로 휜다. 출발 각은 휘는 만큼(0.5·curl·T²) 맞춘다 —
  // 66차 전의 감아차기는 0.14rad 고정이라 16m에서 조준점보다 1.2m 안쪽(키퍼 쪽)에 떨어져 일반 슛보다 안 들어갔다(9m 32% vs 65%). AI·프리킥 자동 감아차기는 예전 식 그대로(AI끼리 수치 유지)
  const curlDir = finesse || out ? Math.sign(ty - CY) || 1 : 0, cs = t === 0 ? 1 : -1, kc = 3.5 + n(A.fin) * 1.5; let curl = 0, aOff = 0;
  if (finesse && !HU[t]) { curl = curlDir * cs * kc; aOff = -curlDir * cs * 0.14; }
  else if (finesse) { curl = -curlDir * cs * kc; aOff = curlDir * cs * Math.min(0.3, 0.5 * kc * T * T / q); }
  else if (out) { const ko = kc + 0.7; curl = curlDir * cs * ko; aOff = -curlDir * cs * Math.min(0.3, 0.5 * ko * T * T / q); }
  const a0 = Math.atan2(dy, dx) + aOff;
  p.dir = a0; kick(s, p, Math.cos(a0) * sp, Math.sin(a0) * sp, vz, curl); ball.isShot = true; ball.shotK = kind; xtEv(s, 'shot', p.t, p.num, p.x, p.y); ball.shotT = dist / sp / (aiS ? AI_READ : 1);
  kp.reactT = (HU[1 - t] ? 0.3 - n(kp.attrs.rea) * 0.08 : (0.32 - n(kp.attrs.rea) * 0.08) / DIFF[M.diff].gk) * (dist < 12 ? 0.8 : 1); // 키퍼 반응 지연
  M.stats.shots[t]++;
  if (dist < 30) crowdSwell(s, 0.1, 1.2);
}

/* ---------- 태클·파울 ---------- */
export function slideTackle(s: Sim, p: Player, ang: number) {
  if (p.slide > 0 || p.stun > 0 || p.tackleCD > 0) return;
  p.slide = 0.55; p.tackleCD = 0.9; p.vx = Math.cos(ang) * 11; p.vy = Math.sin(ang) * 11; p.dir = ang; sfx(s, 'tackle'); puff(s, p.x, p.y, 8, 3);
}
export function slideCheck(s: Sim, p: Player) {
  const { ball, M } = s;
  const o = ball.owner;
  if (!o) {
    if (d(p, ball) < 1.2 && ball.z < 0.8 && p.kickCD <= 0) { const a = Math.atan2(p.vy, p.vx); ball.vx = Math.cos(a) * 12; ball.vy = Math.sin(a) * 12; ball.vz = 1.5; ball.lastTouch = p.t; ball.kicker = p; ball.shot++; p.kickCD = 0.4; }
    return;
  }
  if (o.t === p.t || (o.role === 'GK' && !o.atFeet) || M.protect > 0 || o.shield > 0) return; // 누른 킥은 슬라이딩에도 지켜 준다. 키퍼는 발밑에 둔 공만 뺏을 수 있다
  const q = d(p, o); if (q > 1.8) return;
  const ba = Math.atan2(ball.y - p.y, ball.x - p.x), ma = Math.atan2(p.vy, p.vx);
  const qb = d(p, ball), into = Math.abs(angDiff(ma, Math.atan2(o.y - p.y, o.x - p.x))) < 0.9; // into: 상대 몸 쪽으로 미끄러진다 (옆에서 나란히 미끄러지는 건 몸에 안 닿는다)
  const behind = into && Math.cos(o.dir) * Math.cos(ma) + Math.sin(o.dir) * Math.sin(ma) > 0.6 && qb > q; // 뒤에서: 공보다 사람 몸이 먼저다
  const aimed = Math.abs(angDiff(ma, ba)) <= 1.1; // 공 쪽으로 미끄러지고 있다
  const fast = Math.hypot(p.vx, p.vy) > 9;
  // 실제로 닿았을 때만 판정한다: 공을 노리고 발이 닿는 거리(1.5m)거나, 몸이 부딪혔거나(0.95m, 뒤에서는 1.25m). 아니면 계속 미끄러진다
  // (전엔 상대 1.8m 안에 들기만 하면 판정했고, 공을 못 따내면 전부 파울이었다 — 나란히 쫓다가 누르면 닿기도 전에 100% 파울·카드 40%)
  const atBall = !behind && aimed && qb < 1.5; if (!atBall && !(into && q < (behind ? 1.25 : 0.95))) return;
  p.slide = 0; p.stun = 0.7;
  if (atBall && s.rnd() < 0.55 + n(p.attrs.slt) * 0.3 - (o.feint > 0 ? 0.25 : 0)) { ball.owner = null; ball.vx = Math.cos(ma) * 9; ball.vy = Math.sin(ma) * 9; ball.vz = 1.5; ball.lastTouch = p.t; ball.kicker = p; ball.shot++; o.stun = 0.5; o.kickCD = 0.5; p.kickCD = 0.3; return; }
  // 못 따냈다. 공을 노린 태클은 늦어서 발을 건 경우만 파울(30% 안팎), 나머지는 상대가 넘어가고 태클한 선수만 바닥에 남는다. 몸으로 들어간 태클은 대개 파울(뒤에서 90%·옆에서 75%)
  const pf = atBall ? clamp(0.3 - n(p.attrs.slt) * 0.15 + (fast ? 0.08 : 0), 0.12, 0.5) : behind ? 0.9 : 0.75;
  if (s.rnd() < pf) { o.stun = 0.6; foulCommitted(s, p, o, !atBall && !behind && fast, behind); }
  else o.stun = Math.max(o.stun, 0.12); // 뛰어넘느라 한 박자
}
export function foul(s: Sim, by: Player, on: Player) { foulCommitted(s, by, on, false, false); }
/** 스탠딩 태클: 공이 발에서 떨어진 순간(노크온·터치 직후)이 기회. 밸런스 높은 상대는 잘 안 뺏긴다 */
export function standTackle(s: Sim, p: Player) {
  const { ball, M } = s;
  const o = ball.owner; if (!o || o.t === p.t || (o.role === 'GK' && !o.atFeet) || p.tackleCD > 0 || M.protect > 0 || o.shield > 0) return;
  const q = d(p, o); if (q > 2.4) return; p.tackleCD = 0.5; p.lunge = 0.34;
  const ux = (o.x - p.x) / (q || 1), uy = (o.y - p.y) / (q || 1); p.vx = ux * p.speed * 1.3; p.vy = uy * p.speed * 1.3; p.dir = Math.atan2(uy, ux); // 발을 뻗는 런지
  const front = Math.cos(o.dir) * (p.x - o.x) + Math.sin(o.dir) * (p.y - o.y) > 0;
  const loose = o.kickCD > 0 || Math.hypot(o.vx, o.vy) > 6.5; // 질주 중·터치 직후엔 공이 발에서 떨어져 있다
  const pr = (front ? 0.6 : 0.42) + n(p.attrs.stk) * 0.25 - n(o.attrs.bal) * 0.12 + (loose ? 0.18 : 0) - (o.feint > 0 ? 0.4 : 0) - (o.spin > 0 ? 0.5 : 0);
  if (s.rnd() < pr) { gain(s, p); o.stun = 0.45; o.kickCD = 0.5; sfx(s, 'tackle'); } else p.stun = 0.4; // 헛디디면 뻗은 방향으로 쓸려 가며(humanUpdate) 0.4초 중심을 잃는다 — 역동작
}

/* ---------- 공 물리 ---------- */
/** 공중: 공기저항(속도 비례 증가) + 마그누스(curl, 진행 방향에 수직 가속) */
function airStep(b: { vx: number; vy: number; vz: number; z: number; curl: number }, dt: number) {
  const sp = Math.hypot(b.vx, b.vy, b.vz);
  const drag = (0.05 + 0.0038 * sp) * dt; b.vx *= 1 - drag; b.vy *= 1 - drag; b.vz *= 1 - drag * 0.6;
  if (b.curl && sp > 1) { const hs = Math.hypot(b.vx, b.vy) || 1, ax = -b.vy / hs * b.curl, ay = b.vx / hs * b.curl; b.vx += ax * dt; b.vy += ay * dt; }
}
/** 띄운 공(슛 제외)이 떨어질 자리(51차, 화면 표시용): 땅에 닿는 곳 (x, y)·남은 시간 t, 머리 높이(2m)로 내려오는 곳 (hx, hy)·ht. 공의 자리·속도만 쓰므로 온라인 게스트 화면에서도 계산된다 */
export function landSpot(ball: { x: number; y: number; z: number; vx: number; vy: number; vz: number; curl: number; owner: unknown; isShot: boolean }): { x: number; y: number; t: number; hx: number; hy: number; ht: number } | null {
  if (ball.owner || ball.isShot || (ball.z < 1.5 && ball.vz < 3)) return null;
  const b = { x: ball.x, y: ball.y, z: ball.z, vx: ball.vx, vy: ball.vy, vz: ball.vz, curl: ball.curl || 0 }, DT = 1 / 60; let hx = NaN, hy = NaN, ht = 0, top = b.z;
  for (let i = 1; i <= 300; i++) {
    b.vz -= G * DT; b.z += b.vz * DT; airStep(b, DT); b.x += b.vx * DT; b.y += b.vy * DT; if (b.z > top) top = b.z;
    if (isNaN(hx) && b.vz < 0 && b.z <= 2.0 && top > 2.0) { hx = b.x; hy = b.y; ht = i * DT; }
    if (b.z <= 0) return top < 2.4 ? null : { x: b.x, y: b.y, t: i * DT, hx: isNaN(hx) ? b.x : hx, hy: isNaN(hy) ? b.y : hy, ht: ht || i * DT };
  }
  return null;
}
export function computePred(s: Sim) {
  const { ball, pred } = s;
  pred.length = 0; const b = { x: ball.x, y: ball.y, z: ball.z, vx: ball.vx, vy: ball.vy, vz: ball.vz, curl: ball.curl }; const PDT = 0.05;
  let wt = ball.wt;
  for (let i = 0; i < 60; i++) {
    if (b.z > 0 || b.vz > 0) { if (b.z > 0.4) wt = 1; b.vz -= G * (ball.isShot ? SG : 1) * PDT; b.z += b.vz * PDT; airStep(b, PDT); if (b.z <= 0) { b.z = 0; b.vz = b.vz < -2 ? -b.vz * 0.45 : 0; b.curl *= 0.5; } }
    else { const sp = Math.hypot(b.vx, b.vy); if (sp > 0) { const ns = Math.max(0, sp - (FA + FB * sp) * wt * PDT); b.vx *= ns / sp; b.vy *= ns / sp; } if (b.curl) { const hs = Math.hypot(b.vx, b.vy) || 1; b.vx += -b.vy / hs * b.curl * 0.5 * PDT; b.vy += b.vx / hs * b.curl * 0.5 * PDT; b.curl *= 1 - 1.5 * PDT; } }
    b.x += b.vx * PDT; b.y += b.vy * PDT; pred.push({ x: clamp(b.x, -1, W + 1), y: clamp(b.y, -1, H + 1), z: b.z, t: (i + 1) * PDT });
  }
}
export function interceptT(s: Sim, p: Player) {
  const sp = p.speed * 1.25;
  for (const q of s.pred) if (q.z < 1.8 && Math.hypot(q.x - p.x, q.y - p.y) <= sp * q.t + 0.6) return q.t;
  const q = s.pred[s.pred.length - 1]; return q ? q.t + Math.hypot(q.x - p.x, q.y - p.y) / sp : 0;
}
/** 상대가 띄운 공이 머리 높이(2.2m)로 내려오는 자리 — 닿을 수 있으면. 수비수가 공중볼을 다투러 갈 곳 */
export function headSpot(s: Sim, p: Player): Pred | null {
  const { ball, pred } = s; if (ball.owner || ball.isShot || ball.lastTouch === p.t || (ball.z < 1.6 && ball.vz < 3)) return null;
  let up = ball.z > 2.2; for (const q of pred) { if (q.z > 2.2) { up = true; continue; } if (!up) continue; return q.z > 1.2 && Math.hypot(q.x - p.x, q.y - p.y) <= p.speed * 1.24 * q.t + 1.2 ? q : null; }
  return null;
}
export function intercept(s: Sim, p: Player): { x: number; y: number } {
  const { ball, pred } = s;
  if (ball.owner || !pred.length) return ball; const sp = p.speed * 1.25;
  for (const q of pred) if (q.z < 1.8 && Math.hypot(q.x - p.x, q.y - p.y) <= sp * q.t + 0.6) return q;
  return pred[pred.length - 1] as Pred;
}
export function updateBall(s: Sim, dt: number) {
  const { ball, M, HU, INP } = s;
  const o = ball.owner;
  if (o) {
    const h = HU[o.t], osp = Math.hypot(o.vx, o.vy), spr = h && h.ctrl === o && INP[o.t].down.sprint && osp > 4, ah = spr ? 1.1 : 0.75; // 질주 드리블은 공을 더 앞에
    if (M.setTaker === o) { ball.x = M.setX; ball.y = M.setY; ball.z = 0; ball.vx = ball.vy = ball.vz = 0; return; } // 세트피스: 공은 놓인 자리에 그대로 (키커가 돌아서도 공이 선 밖으로 끌려 나가지 않게)
    if (M.throwIn === o) { ball.x = o.x + Math.cos(o.dir) * 0.12; ball.y = o.y + Math.sin(o.dir) * 0.12; ball.z = 2.0; ball.vx = ball.vy = ball.vz = 0; return; } // 스로인: 머리 위로 들고 있다
    if (o.role === 'GK' && !o.atFeet && M.dead !== o && !gkHands(s, o)) o.atFeet = true; // 손에 든 채 박스를 나오면 내려놓는다 (다시 들어가도 손으로 못 잡는다)
    if (gkHands(s, o)) { ball.x = o.x + Math.cos(o.dir) * 0.36; ball.y = o.y + Math.sin(o.dir) * 0.36; ball.z += clamp(1.16 - ball.z, -7 * dt, 7 * dt); ball.vx = o.vx; ball.vy = o.vy; ball.vz = 0; return; } // 키퍼가 자기 박스에서 잡은 공은 가슴 앞에 든다
    if (o.spin > 0) { const a = o.dir + Math.PI / 2 * (o.spinDir || 1); ball.x = o.x + Math.cos(a) * 0.55; ball.y = o.y + Math.sin(a) * 0.55; } // 룰렛: 공이 몸 옆에서 돈다
    else { ball.x = o.x + Math.cos(o.dir) * ah; ball.y = o.y + Math.sin(o.dir) * ah; }
    if (ball.sOwn !== o) { ball.sx = ball.sy = ball.svx = ball.svy = 0; ball.sph = 2; ball.sOwn = null; }
    else if (ball.sph < 2) { // 첫 터치: 0 = 발밑으로 굴러오는 중(들어오던 속도의 85%, 최소 7m/s), 1 = 발에 맞고 튕김 — 들어온 속도가 '부드럽게 받는 한계'(8 + 볼 컨트롤 ±3m/s)를 넘는 만큼 온 쪽으로 튀었다가 스프링(감쇠비 0.55)으로 돌아온다: 10m/s 0m·16m/s 0.4m·22m/s 0.8m (컨트롤 80)
      const q = Math.hypot(ball.sx, ball.sy);
      if (ball.sph === 0) { const stp = Math.max(7, ball.sin * 0.85) * dt; if (q <= stp) { const vo = q > 1e-6 ? clamp(ball.sin - (8 + n(o.attrs.ctl) * 3), 0, 15) * TOUCH_OUT : 0; ball.svx = q > 1e-6 ? ball.sx / q * vo : 0; ball.svy = q > 1e-6 ? ball.sy / q * vo : 0; ball.sx = ball.sy = 0; ball.sph = vo > 0.3 ? 1 : 2; } else { ball.sx -= ball.sx / q * stp; ball.sy -= ball.sy / q * stp; } }
      else { const w = 8.5; ball.svx += (-2 * 0.55 * w * ball.svx - w * w * ball.sx) * dt; ball.svy += (-2 * 0.55 * w * ball.svy - w * w * ball.sy) * dt; ball.sx += ball.svx * dt; ball.sy += ball.svy * dt; if (q < 0.04 && Math.hypot(ball.svx, ball.svy) < 0.5) { ball.sx = ball.sy = ball.svx = ball.svy = 0; ball.sph = 2; } }
      ball.x += ball.sx; ball.y += ball.sy;
    }
    ball.z = Math.max(0, ball.z - 7 * dt); ball.vx = o.vx; ball.vy = o.vy; ball.vz = 0; ball.spin += osp * dt * 3; return; // z가 남아 있으면(뜬 공을 떨궈 잡은 직후) 초속 7m로 내려온다
  }
  if (ball.z > 0 || ball.vz > 0) {
    if (ball.z > 0.4) ball.wt = 1; ball.vz -= G * (ball.isShot ? SG : 1) * dt; ball.z += ball.vz * dt; airStep(ball, dt);
    if (ball.z <= 0) { ball.z = 0; if (ball.vz < -2) { ball.vz = -ball.vz * 0.45; ball.vx *= 0.85; ball.vy *= 0.85; ball.curl *= 0.5; } else ball.vz = 0; }
  } else {
    const sp = Math.hypot(ball.vx, ball.vy); if (sp > 0) { const ns = Math.max(0, sp - (FA + FB * sp) * ball.wt * dt); ball.vx *= ns / sp; ball.vy *= ns / sp; }
    if (ball.curl) { const hs = Math.hypot(ball.vx, ball.vy) || 1; ball.vx += -ball.vy / hs * ball.curl * 0.5 * dt; ball.vy += ball.vx / hs * ball.curl * 0.5 * dt; ball.curl *= 1 - 1.5 * dt; }
  }
  const px = ball.x; ball.x += ball.vx * dt; ball.y += ball.vy * dt; ball.spin += Math.hypot(ball.vx, ball.vy) * dt * 3;
  // 골포스트·크로스바
  for (const gx of [0, W]) {
    if ((px - gx) * (ball.x - gx) <= 0 && px !== ball.x) {
      const yy = ball.y, inY = Math.abs(yy - CY) < GH;
      if (inY && ball.z > GZ && ball.z < GZ + 0.35) { ball.vz = -Math.abs(ball.vz) * 0.5 - 2; ball.vx *= -0.5; ball.x = px; sfx(s, 'post'); }
      else if (!inY && Math.abs(Math.abs(yy - CY) - GH) < 0.3 && ball.z < GZ + 0.3) { ball.vx *= -0.55; ball.vy *= 0.6; ball.x = px; sfx(s, 'post'); }
    }
  }
  if (M.phase === 'goal') { // 그물 안에서 튕김
    if (ball.x < -2) { ball.x = -2; ball.vx *= -0.2; } if (ball.x > W + 2) { ball.x = W + 2; ball.vx *= -0.2; }
    if ((ball.x < 0 || ball.x > W) && Math.abs(ball.y - CY) > GH - 0.2) { ball.y = CY + Math.sign(ball.y - CY) * (GH - 0.2); ball.vy *= -0.2; }
    if ((ball.x < 0 || ball.x > W) && ball.z > GZ - 0.2) { ball.z = GZ - 0.2; ball.vz = -Math.abs(ball.vz) * 0.3; }
  }
}
/** 트래핑·헤딩. 동료에게 가는 패스는 받는 선수 외의 우리 편(패서 포함)은 건드리지 않는다. 퍼스트 터치 품질은 볼컨트롤·공 속도·높이에 따라 */
/** 이긴 헤딩을 동료에게: 4~20m 안의 열린 동료(방향키 쪽 우선)가 가슴 높이로 받게 머리로 넘긴다. 줄 동료가 없으면 false (걷어 낸다) */
function headTo(s: Sim, p: Player, ang: number | null): boolean {
  const { ball } = s, t = p.t, g = wx(0, t); let best: Player | null = null, bs = -1e9;
  for (const m of s.team[t]) {
    if (m === p || m.off || m.role === 'GK' || m.stun > 0) continue; const dx = m.x - p.x, dy = m.y - p.y, q = Math.hypot(dx, dy); if (q < 4 || q > 20) continue;
    let open = 8; for (const o of s.team[1 - t]) if (!o.off) open = Math.min(open, d(o, m)); if (open < 2) continue;
    const sc = open * 0.5 - Math.abs(q - 10) / 5 + (ang !== null ? (dx * Math.cos(ang) + dy * Math.sin(ang)) / q * 3 : 0) + (Math.abs(m.x - g) - Math.abs(p.x - g)) / 12 - (Math.abs(m.x - g) < 18 && Math.abs(m.y - CY) < 14 ? 3 : 0); // 열린 동료 · 10m 안팎 · 방향키 쪽 · 우리 골에서 먼 쪽. 우리 골문 앞으로는 넘기지 않는다
    if (sc > bs) { bs = sc; best = m; }
  }
  if (!best) return false;
  const T = clamp(d(p, best) / 12, 0.55, 1.05), L = lead(best, T), e = (s.rnd() - 0.5) * (0.26 - n(p.attrs.hea) * 0.12), a = Math.atan2(L.y - ball.y, L.x - ball.x) + e, v = Math.hypot(L.x - ball.x, L.y - ball.y) / T * 1.05;
  ball.vx = Math.cos(a) * v; ball.vy = Math.sin(a) * v; ball.vz = (0.9 - ball.z + G * T * T / 2) / T; ball.isShot = false; ball.curl = 0; ball.thru = false; ball.wt = 1; ball.setp = false; ball.lastTouch = t; ball.kicker = p; ball.shot++; ball.knock = null;
  ball.passTarget = best; p.kickCD = 0.35; p.dir = a; const h = s.HU[t]; if (h) { h.ctrl = best; h.lock = 0.5; }
  sfx(s, 'kick'); xtEv(s, 'clear', t, p.num, p.x, p.y); return true;
}
/** 떨궈 주기(53차, 코너킥 작전 '파 포스트'): 파 포스트에서 공을 따낸 선수가 직접 넣지 않고 골문 앞(골에서 10m 안·가운데 4.5m 안) 동료 머리 위로 되돌려 준다 — 받은 동료의 헤딩슛으로 이어진다.
    파 포스트에서 반대쪽 구석을 노리는 헤딩은 키퍼가 거의 다 막는다(300번에 1~3골). 줄 동료가 없으면 false(평소처럼 헤딩슛) */
function knockDown(s: Sim, p: Player): boolean {
  const { ball, M, HU } = s, t = p.t, gx = wx(W, t), kp = s.team[1 - t][0]; let m: Player | null = null, bs = 1e9;
  for (const q of s.team[t]) { if (q === p || q.off || q.role === 'GK') continue; const dq = d(q, p); if (dq < 2.5 || dq > 11) continue; const dg = Math.hypot(gx - q.x, CY - q.y); if (dg > 10 || Math.abs(q.y - CY) > 4.5) continue; const sc = dg * 0.3 - Math.abs(q.y - kp.y); /* 키퍼에게서 옆으로 먼 동료 (키퍼 정면 7m 헤딩은 다 막혔다) */ if (sc < bs) { bs = sc; m = q; } }
  if (!m) return false;
  const T = clamp(d(m, p) / 14, 0.3, 0.6), tx = m.x + m.vx * T * 0.5, ty = m.y + m.vy * T * 0.5;
  ball.vx = (tx - ball.x) / T; ball.vy = (ty - ball.y) / T; ball.vz = (1.8 - ball.z + G * T * T / 2) / T; ball.isShot = false; ball.curl = 0; ball.thru = false; ball.wt = 1; ball.setp = false;
  ball.lastTouch = t; ball.kicker = p; ball.shot++; ball.passTarget = m; p.kickCD = 0.35; p.dir = Math.atan2(ty - p.y, tx - p.x); passAtt(s, t); sfx(s, 'kick'); xtEv(s, 'kick', t, p.num, p.x, p.y);
  const h = HU[t]; if (h) { h.ctrl = m; h.lock = 0.4; }
  return true;
}
const BODY = 0.4; // 몸에 맞는 폭(m, 38차 0.5 → 39차 0.4). 슛은 전처럼 확률로만 막는다 (슛까지 반드시 막으면 골이 준다 — 리그 1.55 → 1.44)
const HUM_REACH = 0.1, HUM_PR = 0.05; // 사람이 조작하는 선수의 가로채기: 발이 조금 더 닿고 덜 헛디딘다 (38차 0.2·0.15는 1.5m 밖 공이 발에 붙어 판정이 너무 후했다)
const REACH = 1.0, REACH_INT = 0.1; // 발을 뻗어 닿는 거리(m): 1.0 + 가로채기 능력 ±0.1 (전 1.15 ± 0.15)
export function ballControl(s: Sim) {
  const { ball, M, players } = s;
  if (ball.owner) return;
  const sp = Math.hypot(ball.vx, ball.vy); let best: Player | null = null, bd = 1e9, solid = false;
  const pt = ball.passTarget;
  // 공중볼 맞이: 나한테 오는 뜬 공이 0.35초 안에 머리 높이(2.0m)로 내려오는 지점 — 이미 그 아래면 가장 가까워지는 지점 — 으로 몸을 붙여 간다 (초속 4m까지; 더 길게·빠르게 해도 크로스 첫 터치는 같았다).
  // 전엔 1.5m 밖에서 공이 닿은 걸로 치고 그 틱에 몸을 0.5~1m 옮겨 붙였다 — 헤딩·가슴 트래핑이 순간이동처럼 보였다
  const meet = (pt: Player) => { if (pt.off || pt.stun > 0 || pt.kickCD > 0) return;
    const rvx = ball.vx - pt.vx, rvy = ball.vy - pt.vy, rv2 = rvx * rvx + rvy * rvy; let th = -1;
    if (ball.z > 2.0) { const g = G * (ball.isShot ? SG : 1); th = (ball.vz + Math.sqrt(ball.vz * ball.vz + 2 * g * (ball.z - 2.0))) / g; }
    else if (rv2 > 1) th = ((pt.x - ball.x) * rvx + (pt.y - ball.y) * rvy) / rv2;
    if (th > 0 && th < 0.35) { const ex = ball.x + rvx * th - pt.x, ey = ball.y + rvy * th - pt.y, q = Math.hypot(ex, ey); if (q > 0.25 && q < 3) { const k = Math.min(q - 0.25, 4 * STEP) / q; pt.x += ex * k; pt.y += ey * k; } }
  };
  if (ball.z > 0.9 && sp > 6) { if (pt) meet(pt); for (const h of s.HU) if (h && h.ctrl && h.ctrl !== pt && h.ctrl.role !== 'GK' && ball.lastTouch !== h.t && !ball.isShot && ball.z > 1.5) meet(h.ctrl); } // 사람이 조작하는 선수도 상대가 띄운 공엔 같이 몸을 붙여 뜬다
  for (const p of players) {
    if (p.kickCD > 0 || p.stun > 0 || p.off || p.dumT > 0) continue; if (p.beatT > 0 && ball.knock && ball.knock.t !== p.t) continue; // 방금 제쳐진 수비수는 상대가 차 놓은 공에 발을 못 댄다
    const gk = p.role === 'GK', mine = pt === p, humA = !gk && !mine && ball.lastTouch !== p.t && s.HU[p.t]?.ctrl === p; // hum: 사람이 조작하는 선수는 상대가 띄운 공 밑에 가 있으면 머리로 따낸다 (전엔 받는 선수가 아니면 1.7m 위의 공에 못 닿았다)
    if (ball.z > (gk ? (!ball.isShot && wx(p.x, p.t) < 16.5 ? 2.85 : 2.4) : mine || humA ? 2.45 : 1.7)) continue; // 받는 선수는 뛰어올라 2.45m까지 (뜬 공은 0.85m 안에 와야 닿으므로, 2.2면 머리 위로 지나가는 공이 늘어 리그 골 2.03→1.72)
    // 공이 지나가는 길에서 옆으로 떨어진 거리. BODY 안이면 몸에 맞는다 — 발을 뻗는 가로채기(확률)와 달리 반드시 건드린다.
    // 전엔 길 위에 서 있어도 20m/s 패스의 27%·26m/s의 50%가 몸을 그냥 통과했다 (가로채기 시험: 길 옆 0.5m에서 73%·50%)
    const lat = sp > 1 ? Math.abs((p.x - ball.x) * ball.vy - (p.y - ball.y) * ball.vx) / sp : 9, ahead = (p.x - ball.x) * ball.vx + (p.y - ball.y) * ball.vy > 0;
    const hum = s.HU[p.t]?.ctrl === p;
    if (pt && !mine && pt.t === p.t && !gk && sp > 5) continue; // 동료에게 가는 패스는 받는 선수 말고는 흘려 준다
    const passing = !mine && ball.knock !== p && sp > 8; // 나한테 오는 공이 아닌데 지나간다 → 발을 뻗어 끊는 시도
    if (passing && !gk) { const dq = d(p, ball) || 1, c = ((p.x - ball.x) * ball.vx + (p.y - ball.y) * ball.vy) / (dq * sp); if (c < (ball.isShot ? 0 : -0.5)) continue; } // 이미 지나간 공엔 발이 안 닿는다: 슛은 옆·뒤(90° 밖), 패스는 뒤(120° 밖)에서 못 막는다 (슈터 옆·뒤에 붙은 수비가 슛의 68%를 잡아 버렸다. 패스까지 90°로 하면 리그 패스 성공률 75→88%·압박 회수 77→57%)
    const q = d(p, ball), reach = gk ? (ball.z > 1.5 && !ball.isShot ? 1.3 : 1.1) : mine ? (ball.z > 0.9 ? 0.85 : 0.95 + clamp((sp - 3) / 7, 0, 1) * 0.55) : ball.knock === p ? 1.4 : passing ? REACH + n(p.attrs.int) * REACH_INT + (hum ? HUM_REACH : 0) : 0.95; if (q < reach && q < bd) { bd = q; best = p; solid = passing && !gk && ahead && !ball.isShot && lat < BODY; } // 자기가 차 놓은 공은 발을 뻗어 다시 잡는다
  }
  if (!best) return;
  if (best.role !== 'GK' && ball.passTarget !== best && ball.knock !== best && sp > 8) { // 가로채기 판정: 빠른 공일수록·가로채기 능력이 낮을수록 헛발 (한 번 헛디디면 .25초 다시 못 뻗음)
    const pr = clamp(1.35 - sp / 30, 0.3, 1) * (0.9 + n(best.attrs.int) * 0.2) * (best.stun > 0 ? 0 : 1) + (s.HU[best.t]?.ctrl === best ? HUM_PR : 0);
    if (!solid && !ball.isShot && M.react[best.t] > 0 && ball.kicker && ball.kicker.t !== best.t && !!s.HU[ball.kicker.t] && !s.HU[best.t]) return; // 사람 팀이 방금 찬 패스: AI 수비는 읽는 동안(반응 지연)엔 발을 못 뻗는다 — 빠르게 주고받으면 압박 사이로 빠진다. 길 위의 몸은 그대로 막는다
    if (!solid && s.rnd() >= pr) { best.kickCD = 0.25; return; }
    if (ball.isShot && ball.kicker && ball.kicker.t !== best.t && sp > 14) { // 슛 블록: 잡지 못하고 몸에 맞고 튄다 (코너킥·세컨드 볼)
      const a = Math.atan2(ball.vy, ball.vx) + (s.rnd() < 0.5 ? 1 : -1) * (0.5 + s.rnd() * 1.5), v = sp * (0.25 + s.rnd() * 0.2);
      ball.vx = Math.cos(a) * v; ball.vy = Math.sin(a) * v; ball.vz = 1.5 + s.rnd() * 3; ball.isShot = false; ball.passTarget = null; ball.curl = 0; ball.lastTouch = best.t; ball.kicker = best; ball.shot++; best.kickCD = 0.3; sfx(s, 'tackle'); xtEv(s, 'clear', best.t, best.num, best.x, best.y); return;
    }
    if (!solid && ball.z < 0.9) { // 발을 뻗어 끊었다: 뻗는 동작을 보이고 몸을 공 쪽으로 조금 옮긴다 (1m 밖 공이 그냥 발에 붙어 보이지 않게)
      const dx = ball.x - best.x, dy = ball.y - best.y, q = Math.hypot(dx, dy); best.lunge = 0.25;
      if (q > 0.6) { const k = Math.min(q - 0.6, 0.3) / q; best.x += dx * k; best.y += dy * k; best.dir = Math.atan2(dy, dx); }
    }
  }
  if (best.role === 'GK' && ball.z > 1.5 && !ball.isShot) { // 키퍼의 공중볼: 뛰어올라 잡는다. 상대가 붙어 있으면 반쯤은 주먹으로 쳐낸다
    const k = best, t = k.t, han = k.def?.gk?.han ?? k.attrs.rea; let near = 9; for (const o of s.team[1 - t]) if (!o.off && o.stun <= 0) near = Math.min(near, d(o, k));
    { const dx = ball.x - k.x, dy = ball.y - k.y, q = Math.hypot(dx, dy); if (q > 0.4) { const kk = (q - 0.4) / q; k.x += dx * kk; k.y += dy * kk; } }
    if (s.rnd() < (near < 1.5 ? 0.5 + n(han) * 0.25 : 0.93 + n(han) * 0.05)) { ball.vx = ball.vy = 0; gain(s, k); }
    else { const g = wx(0, t), a = Math.atan2((k.y - CY) * 0.6 + (s.rnd() - 0.5) * 14, k.x - g + (t === 0 ? 6 : -6)) + (s.rnd() - 0.5) * 0.5, v = 11 + s.rnd() * 5; // 쳐내기: 골에서 먼 쪽으로 15~25m
      ball.vx = Math.cos(a) * v; ball.vy = Math.sin(a) * v; ball.vz = 6 + s.rnd() * 3; ball.passTarget = null; ball.curl = 0; ball.thru = false; ball.wt = 1; ball.lastTouch = t; ball.kicker = k; ball.shot++; k.kickCD = 0.45; sfx(s, 'tackle'); xtEv(s, 'clear', t, k.num, k.x, k.y); }
    return;
  }
  if (ball.z > 1.5 && best.role !== 'GK' && ball.passTarget !== best && ball.lastTouch !== best.t && s.HU[best.t]?.ctrl === best) { // 사람이 조작하는 선수의 헤딩 경합: 상대가 띄운 공 밑에 먼저 가 있으면 머리로 걷어 내거나(압박·자기 진영) 떨궈 잡는다
    const p = best, t = p.t, I = s.INP[t]; let o: Player | null = null, od = 1.3; for (const q of s.team[1 - t]) { if (q.off || q.role === 'GK' || q.stun > 0) continue; const dd = d(q, p); if (dd < od) { od = dd; o = q; } }
    if (o && s.rnd() >= clamp(0.66 + (n(p.attrs.hea) + n(p.attrs.jmp) - n(o.attrs.hea) - n(o.attrs.jmp)) * 0.3, 0.3, 0.92)) { p.kickCD = 0.3; return; } // 졌다: 공은 그대로 간다 (39차: 기본 .55 → .66)
    let press = 9; for (const q of s.team[1 - t]) if (!q.off) press = Math.min(press, d(q, p));
    if (press < 4 || wx(p.x, t) < 32) { // 걷어 내는 헤딩: 방향키 쪽(없으면 우리 골에서 먼 쪽)으로 12~18m, 떨어질 자리 가까운 동료가 받으러 간다
      { const dx = ball.x - p.x, dy = ball.y - p.y, q = Math.hypot(dx, dy); if (q > 0.45) { const k = (q - 0.45) / q; p.x += dx * k; p.y += dy * k; } }
      const mg = Math.hypot(I.mx, I.my), g = wx(0, t), a = mg > 0.3 ? Math.atan2(I.my, I.mx) : Math.atan2((p.y - CY) * 0.7, p.x - g), v = 10 + n(p.attrs.hea) * 2 + s.rnd() * 3;
      if (o) o.kickCD = Math.max(o.kickCD, 0.3);
      if (headTo(s, p, mg > 0.3 ? a : null)) return; // 줄 동료가 있으면 머리로 넘긴다 (전엔 늘 12~18m 걷어내기라 이겨도 소유가 안 됐다)
      ball.vx = Math.cos(a) * v; ball.vy = Math.sin(a) * v; ball.vz = 5.5 + s.rnd() * 2; ball.isShot = false; ball.curl = 0; ball.thru = false; ball.wt = 1; ball.lastTouch = t; ball.kicker = p; ball.shot++; p.kickCD = 0.35; p.dir = a; if (o) o.kickCD = Math.max(o.kickCD, 0.3);
      const lx = p.x + Math.cos(a) * v * 1.1, ly = p.y + Math.sin(a) * v * 1.1; let m: Player | null = null, md = 12; for (const q of s.team[t]) { if (q === p || q.off || q.role === 'GK') continue; const dd = Math.hypot(q.x - lx, q.y - ly); if (dd < md) { md = dd; m = q; } }
      ball.passTarget = m; sfx(s, 'kick'); xtEv(s, 'clear', t, p.num, p.x, p.y); return;
    }
  }
  if (ball.z > 0.9 && best.role !== 'GK') { // 헤딩 / 가슴 트래핑
    { const dx = ball.x - best.x, dy = ball.y - best.y, q = Math.hypot(dx, dy); if (q > 0.45) { const k = (q - 0.45) / q; best.x += dx * k; best.y += dy * k; } } // 몸을 공에 갖다 댄다 (떨어진 채 공만 방향이 바뀌어 보이지 않게)
    const t = best.t, gx = t === 0 ? W : 0; const dG = Math.hypot(gx - best.x, CY - best.y), mine = ball.passTarget === best;
    if (mine && ball.z > 1.5 && sp > 8) { // 공중볼 경합: 받는 선수 1.3m 안에 붙은 상대 필드 선수는 같이 뛰어올라 머리로 걷어 낼 수 있다 (헤딩·점프 대결). 없으면 받는 선수가 자리만 잡으면 코너킥 열에 아홉이 헤딩슛이 됐다
      let o: Player | null = null, od = 1.3; for (const q of s.team[1 - t]) { if (q.off || q.role === 'GK' || q.stun > 0 || q.slide > 0) continue; const dd = d(q, best); if (dd < od) { od = dd; o = q; } }
      if (o && s.rnd() < clamp(0.42 + (n(o.attrs.hea) + n(o.attrs.jmp) - n(best.attrs.hea) - n(best.attrs.jmp)) * 0.2 + (1.3 - od) * 0.12 + (s.HU[o.t]?.ctrl === o ? 0.15 : 0), 0.12, 0.85) * (ball.setp || s.HU[o.t]?.ctrl === o ? 1 : s.HU[o.t] ? 0.8 : 0.25)) { // 39차: 사람이 조작하는 수비수 +.15, 사람 팀의 AI 동료는 흐르는 경기에서도 ×.8 (×.25로는 열에 하나만 따냈다) // 세트피스는 수비가 자리를 잡고 기다린다. 흐르는 경기의 크로스는 그 0.25배 (0.4배면 크로스 받는 선수 첫 터치 92/96/85 → 85/86/78%)
        best.kickCD = 0.3; o.kickCD = 0.35; if (headTo(s, o, null)) return; // 줄 동료가 있으면 머리로 넘긴다
        const og = wx(0, o.t), a = Math.atan2(o.y - CY + (s.rnd() - 0.5) * 16, o.x - og) + (s.rnd() - 0.5) * 0.9, v = 9 + s.rnd() * 6; // 없으면 우리 골에서 멀어지는 쪽으로
        ball.vx = Math.cos(a) * v; ball.vy = Math.sin(a) * v; ball.vz = 4 + s.rnd() * 4; ball.isShot = false; ball.passTarget = null; ball.curl = 0; ball.thru = false; ball.wt = 1; ball.lastTouch = o.t; ball.kicker = o; ball.shot++; o.kickCD = 0.35; best.kickCD = 0.3; o.dir = a; sfx(s, 'kick'); xtEv(s, 'clear', o.t, o.num, o.x, o.y); return;
      }
    }
    if (mine && ball.setp && M.cnr[t] === 2 && best === M.cnrMain[t] && knockDown(s, best)) return; // 코너킥 작전 '파 포스트'(53차): 직접 넣지 않고 골문 앞 동료에게 떨궈 준다
    if (dG < 13.5 && sp > 8 && (!mine || ball.z > 1.5)) { /* 골문 13.5m 안에서만 헤딩슛 (18m 밖 헤딩은 느리게 떠서 키퍼가 다 잡았다 — 그 밖에선 떨궈 잡는다) */ let hp = 9; for (const q of s.team[1 - t]) if (!q.off && q.role !== 'GK') hp = Math.min(hp, d(q, best)); hp = clamp((2.2 - hp) / 1.4, 0, 1); /* 49차 박스 안 경합: 수비가 2.2m 안에 붙어 있으면(0.8m 안이면 최대) 헤딩이 덜 정확하고(좌우 ×1.9까지·높이는 크로스바 위로도) 약하다(×.86까지) — 붙어 있기만 해도 방해가 된다 */ const kp = s.team[1 - t][0], dx = gx - ball.x, dy = CY + (kp.y < CY ? 2.2 : -2.2) + (s.rnd() - 0.5) * (5.5 - n(best.attrs.hea) * 3) * (1 + hp * 0.9) - ball.y, q = Math.hypot(dx, dy); const hv = (17 + n(best.attrs.hea) * 6) * (1 - hp * 0.14); /* 키퍼 반대쪽 구석을 노린다 */ { const T = q / hv, zt = 0.2 + s.rnd() * (1.5 + hp * 1.3); ball.vz = (zt - ball.z + G * SG * T * T / 2) / T; } /* 골라인에서 0.2~1.7m 높이로 (예전엔 vz −1로 바로 땅에 떨어져 굴러갔다) */
      ball.vx = dx / q * hv; ball.vy = dy / q * hv; best.dir = Math.atan2(dy, dx); ball.lastTouch = t; ball.kicker = best; ball.shot++; ball.isShot = true; xtEv(s, 'shot', best.t, best.num, best.x, best.y); ball.shotT = Math.min(0.45, q / hv); best.kickCD = 0.3; best.head = 0.7; M.stats.shots[t]++; sfx(s, 'kick'); }
    else { const z0 = ball.z; ball.vx *= 0.2; ball.vy *= 0.2; ball.vz = 0; ball.z = 0; gain(s, best); if (ball.owner === best) ball.z = z0; } // 머리·가슴으로 떨군다: 공은 받은 높이에서 발밑으로 내려온다 (updateBall, 0.3초쯤). 그 사이 차면 발리
    return;
  }
  const toMe = ball.passTarget === best, ctl = best.attrs.ctl;
  const clean = (toMe ? 17 : 11) + ctl * 0.15 + (ball.z > 0.3 ? -4 : 0); // 이 속도까지는 발에 붙는다 (ctl 85: 29.8 / 23.8)
  if (sp < clean || (best.role === 'GK' && sp < 23)) gain(s, best);
  else if (best.role !== 'GK') { // 튀어나가는 퍼스트 터치: 볼컨트롤이 낮을수록 멀리·엉뚱하게
    const bad = clamp((sp - clean) / 12, 0.2, 1) * (1.3 - n(ctl) * 0.6);
    const a = Math.atan2(ball.vy, ball.vx) + (s.rnd() - 0.5) * (toMe ? 0.6 : 1.4) * bad, ns = sp * (toMe ? 0.2 : 0.33) * (0.6 + bad * 0.6);
    if (toMe && ball.kicker && ball.kicker.t === best.t) passDone(s, best.t); // 받긴 받았다 (터치가 컸을 뿐)
    ball.vx = Math.cos(a) * ns; ball.vy = Math.sin(a) * ns; ball.vz = toMe ? 0.6 : 1.8; ball.lastTouch = best.t; best.kickCD = 0.2; ball.kicker = best; ball.shot++; ball.passTarget = null; ball.knock = best; ball.curl = 0;
  }
}
/** 키퍼가 자기 페널티 박스 안에서 공을 갖고 있다 = 손에 들고 있다 (세트피스 키커일 땐 아님) */
export const gkHands = (s: Sim, o: Player) => o.role === 'GK' && !o.atFeet && s.M.setTaker !== o && s.M.dead !== o && wx(o.x, o.t) < 16.5 && Math.abs(o.y - CY) < 20.16;
export const inBoxOf = (x: number, y: number, t: number) => wx(x, t) > W - 16.5 && Math.abs(y - CY) < 20.16;
export { CX };
