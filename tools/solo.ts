/* 혼자 몰고 들어가기(64차 — 사용자 녹화: 센터서클에서 박스까지 수비 2~4명을 달고 8초).
   실제 흐름에서 우리 미드필더·공격수가 중원(자기 골에서 38~60m)에서 공을 잡는 순간부터 사람이 질주만으로 골 쪽으로 몬다(패스·슛 없음).
   박스 진입·뺏김(앞/옆/뒤 어느 쪽 수비에게)·전진 거리·걸린 시간·달리는 동안 3m 안 상대 수.
   사용: npx tsx tools/solo.ts [--n 60] [--a RMA --b LIV] [--evade] [--diff normal] [--dbg]
   --evade: 앞 7m 안의 가장 가까운 상대 반대쪽으로 35° 꺾는다(없으면 골 쪽 직진). 수비 추격·몸 막기·태클 숫자를 바꾸면 돌릴 것 */
import { TEAMS } from '../src/data/teams';
import { createMatch, step } from '../src/sim/match';
import { STEP, W, CY } from '../src/sim/consts';
import { squadOf, applySquadStrength } from '../src/data/squads';
import { keyDown, keyUp } from '../src/input/actions';
import { wx } from '../src/sim/util';
import type { Player, Sim } from '../src/sim/types';
applySquadStrength();
const arg = (k: string, d: string) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const N = +arg('n', '60'), EV = process.argv.includes('--evade'), DBG = process.argv.includes('--dbg'), DIFFK = arg('diff', 'normal') as 'normal';
const A = TEAMS.find(t => t.code === arg('a', 'RMA'))!, B = TEAMS.find(t => t.code === arg('b', 'LIV'))!;
let n = 0, box = 0, zone = 0, lost = 0, dead = 0, time = 0, adv = 0, lostAdv = 0, lostT = 0, goalSide = 0, crowd = 0, crowdN = 0, spd = 0, boxT = 0;
let beats = 0, stuns = 0, beatsBox = 0, aheadN = 0, aheadC = 0;
const from = { front: 0, side: 0, back: 0 }, roles: Record<string, number[]> = {};
for (let k = 0; k < N * 3 && n < N; k++) {
  const s: Sim = createMatch({ teams: [A, B], len: 900, diff: DIFFK, tempo: 1, firstKick: k % 2, humans: [{ tag: 'P1', col: '#fff', cursor: 'manual' }, null], net: false, seed: 4000 + k, squads: [squadOf(A), squadOf(B)] });
  const h = s.HU[0]!, I = s.INP[0]; s.HU[0] = null; // 시작 상황까지는 양 팀 AI
  let c: Player | null = null; const wait = 60 * (8 + (k % 5) * 4);
  for (let i = 0; i < 60 * 70 && !c; i++) { step(s, STEP); s.ev.length = 0; if (i < wait || s.M.phase !== 'live' || s.M.dead) continue; const o = s.ball.owner; if (o && o.t === 0 && o.role !== 'GK' && o.role !== 'DF' && o.x > 38 && o.x < 60 && Math.abs(o.y - CY) < 22) c = o; }
  if (!c) continue;
  s.HU[0] = h; h.ctrl = c; h.had = true; n++;
  const x0 = c.x, gs = s.team[1].filter(p => p.role !== 'GK' && !p.off && p.x > c!.x + 1).length; goalSide += gs; spd += c.attrs.spd;
  let res = '', t = 0, oppT = 0, inZone = false, bt = 0; keyDown(I, 'sprint'); const was = new Map<Player, number>();
  while (!res && t < 14) {
    const b = s.ball, mine = b.owner === c || (!b.owner && b.knock === c);
    const gx = W - c.x, gy = CY - c.y; let a = Math.atan2(gy * 0.6, gx);
    if (EV) { let o: Player | null = null, od = 7; for (const q of s.team[1]) { if (q.role === 'GK' || q.off) continue; const dx = q.x - c.x, dy = q.y - c.y, dd = Math.hypot(dx, dy); if (dd < od && dx * Math.cos(a) + dy * Math.sin(a) > 0) { od = dd; o = q; } }
      if (o) { const cr = Math.cos(a) * (o.y - c.y) - Math.sin(a) * (o.x - c.x); a += cr > 0 ? -0.6 : 0.6; } }
    I.tx = Math.cos(a); I.ty = Math.sin(a);
    step(s, STEP); s.ev.length = 0; t += STEP;
    for (const q of s.team[1]) { const w = was.get(q) ?? 0, v = (q.beatT > 0 ? 1 : 0) + (q.stun > 0 ? 2 : 0); if ((v & 1) && !(w & 1)) { beats++; bt++; } if ((v & 2) && !(w & 2)) stuns++; was.set(q, v); }
    if (mine) { let ah = 0; for (const q of s.team[1]) if (!q.off && q.role !== 'GK' && q.x > c.x + 0.5 && Math.hypot(q.x - c.x, q.y - c.y) < 12 && Math.abs(q.y - c.y) < 6) ah++; aheadN += ah; aheadC++; }
    if (mine) { let m = 0; for (const q of s.team[1]) if (!q.off && Math.hypot(q.x - c.x, q.y - c.y) < 3) m++; crowd += m; crowdN++; }
    if (mine && Math.hypot(W - c.x, CY - c.y) < 22) inZone = true;
    if (mine && c.x > W - 16.5 && Math.abs(c.y - CY) < 20.15) { res = 'box'; break; }
    if (s.M.phase !== 'live' || s.M.dead) { res = 'dead'; break; }
    const o = s.ball.owner;
    if (o && o.t === 1) { oppT += STEP; if (oppT > 0.25) { res = 'lost'; const va = Math.atan2(c.vy, c.vx), ta = Math.atan2(o.y - c.y, o.x - c.x), df = Math.abs(Math.atan2(Math.sin(ta - va), Math.cos(ta - va))); if (df < 1.0) from.front++; else if (df < 2.1) from.side++; else from.back++; } } else oppT = 0;
    if (o && o.t === 0 && o !== c) { res = 'dead'; break; }
  }
  keyUp(I, 'sprint'); I.tx = 0; I.ty = 0; if (!res) res = 'time';
  const ad = wx(c.x, 0) - x0; adv += ad; time += t; if (inZone) zone++;
  if (res === 'box') { box++; boxT += t; beatsBox += bt; } else if (res === 'lost') { lost++; lostAdv += ad; lostT += t; } else dead++;
  (roles[c.role] ??= [0, 0])[0]++; if (res === 'box') roles[c.role][1]++;
  if (DBG) console.log(`#${k} ${c.name}(${c.role} spd ${c.attrs.spd}) x ${x0.toFixed(0)} 골 쪽 상대 ${gs} → ${res} ${t.toFixed(1)}s 전진 ${ad.toFixed(0)}m`);
}
const pc = (a: number, b: number) => (100 * a / Math.max(1, b)).toFixed(0) + '%';
console.log(`${A.code} vs ${B.code} ${DIFFK}${EV ? ' · 피해 가기' : ' · 직진'} n=${n}: 박스 진입 ${pc(box, n)}(평균 ${(boxT / Math.max(1, box)).toFixed(1)}초) · 골 22m 안 ${pc(zone, n)} · 뺏김 ${pc(lost, n)}(전진 ${(lostAdv / Math.max(1, lost)).toFixed(0)}m·${(lostT / Math.max(1, lost)).toFixed(1)}초, 앞 ${from.front}·옆 ${from.side}·뒤 ${from.back}) · 아웃/파울/기타 ${pc(dead, n)}`);
console.log(`  평균 전진 ${(adv / n).toFixed(0)}m · 시작 때 골 쪽 상대 ${(goalSide / n).toFixed(1)}명 · 모는 동안 3m 안 상대 ${(crowd / Math.max(1, crowdN)).toFixed(2)}명 · 드리블러 속력 ${(spd / n).toFixed(0)} · 제쳐진 수비(beatT) 경기당 ${(beats / n).toFixed(2)}(박스 진입 때 ${(beatsBox / Math.max(1, box)).toFixed(2)})·굳음(stun) ${(stuns / n).toFixed(2)} · 앞 12m·좌우 6m 안 상대 ${(aheadN / Math.max(1, aheadC)).toFixed(2)}명 · ` + Object.entries(roles).map(([r, v]) => `${r} ${v[1]}/${v[0]}`).join(' · '));
