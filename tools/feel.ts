/* 조작감 벤치(62차): 스틱·키를 넣은 뒤 선수가 얼마나 빨리·정확히 따라오는지. 사용: npx tsx tools/feel.ts [--only 1|2|3] [--n 40]
   ① 움직임: 출발(1m·3m까지 시간)·멈춤(거리)·90°·180° 전환(새 방향으로 돌아설 때까지 시간, 옛 방향으로 밀려난 거리, 속도 80% 회복) — 공 없이/공 갖고 × 달리기/질주
   ② 킥 지연: 키를 뗀 뒤(슛·스루·패스·롱패스) 공이 발을 떠날 때까지 — 달리기/질주 드리블, 중앙값·90%·최댓값
   ③ 스틱 충실도: 스틱 방향과 실제로 가는 방향의 차이(`assistDir`) — 상대가 공을 가졌을 때·흐르는 공, 거리 × 스틱 각 */
import { TEAMS } from '../src/data/teams';
import { createMatch, step, placeBall } from '../src/sim/match';
import { STEP, CY } from '../src/sim/consts';
import { squadOf, applySquadStrength } from '../src/data/squads';
import { keyDown, keyUp, type Act } from '../src/input/actions';
import { assistDir } from '../src/sim/human';
import { mulberry32 } from '../src/sim/rng';
import type { Sim, Player } from '../src/sim/types';
applySquadStrength();
const arg = (k: string, d: number) => { const i = process.argv.indexOf('--' + k); return i > 0 ? +process.argv[i + 1] : d; };
const ONLY = arg('only', 0), N = arg('n', 40);
const A = TEAMS.find(t => t.code === 'KOR')!, B = TEAMS.find(t => t.code === 'BRA')!;
const rnd = mulberry32(11);
function fresh(pi: number, ball: boolean): { s: Sim; p: Player } {
  const s = createMatch({ teams: [A, B], len: 600, diff: 'normal', tempo: 1, firstKick: 0, humans: [{ tag: 'P1', col: '#fff', cursor: 'manual' }, null], net: false, seed: (rnd() * 1e9) >>> 0, squads: [squadOf(A), squadOf(B)] });
  const h = s.HU[0]!; s.M.phase = 'live'; s.M.protect = 0; s.M.dead = null; s.M.setTaker = null; s.M.spots = null; // 킥오프 키커는 찰 때까지 제자리라 풀어 둔다
  for (const q of s.players) { if (q.t === 1) { q.x = 103; q.y = 2 + (q.i * 5) % 60; } else if (q.i !== pi) { q.x = 4; q.y = 4 + q.i * 5; } q.vx = q.vy = 0; }
  const p = s.team[0][pi]; p.x = 35; p.y = CY; p.dir = 0; p.vx = p.vy = 0; h.ctrl = p;
  if (ball) { placeBall(s, 35.75, CY); s.ball.owner = p; } else { placeBall(s, 62, 2); s.ball.owner = null; s.ball.knock = null; s.ball.passTarget = null; s.ball.lastTouch = 1; } // 멀리(27m+) 둔 주인 없는 공 — 가까우면 공 쪽으로 끌린다
  return { s, p };
}
const tick = (s: Sim) => { step(s, STEP); s.ev.length = 0; };
const med = (a: number[]) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN; };
const pct = (a: number[], q: number) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(b.length * q))] : NaN; };
const f2 = (v: number) => Number.isFinite(v) ? v.toFixed(2) : '  - ';

if (!ONLY || ONLY === 1) {
  console.log('① 움직임 (시간 초, 거리 m)');
  console.log('선수        상태          | 출발 1m  3m  최고속도 | 멈춤 시간 거리 | 90° 돌아섬 밀림 회복 | 180° 돌아섬 밀림 회복 | 공 잃음');
  for (const pi of [7, 9]) for (const ball of [false, true]) for (const sprint of [false, true]) {
    const r = { t1: [] as number[], t3: [] as number[], top: [] as number[], st: [] as number[], sd: [] as number[], a90: [] as number[], o90: [] as number[], r90: [] as number[], a180: [] as number[], o180: [] as number[], r180: [] as number[] }; let lost = 0, runs = 0, name = '';
    for (let k = 0; k < Math.max(6, N / 4); k++) {
      for (const turn of [0, 90, 180]) {
        const { s, p } = fresh(pi, ball); const I = s.INP[0]; name = p.name; if (sprint) keyDown(I, 'sprint'); I.tx = 1; I.ty = 0;
        let t = 0, t1 = NaN, t3 = NaN; const x0 = p.x;
        while (t < 2.2) { tick(s); t += STEP; if (!Number.isFinite(t1) && p.x - x0 >= 1) t1 = t; if (!Number.isFinite(t3) && p.x - x0 >= 3) t3 = t; }
        const top = Math.hypot(p.vx, p.vy);
        if (turn === 0) { r.t1.push(t1); r.t3.push(t3); r.top.push(top); I.tx = 0; const xs = p.x; let ts = 0; while (ts < 2 && Math.hypot(p.vx, p.vy) > 0.05) { tick(s); ts += STEP; } r.st.push(ts); r.sd.push(p.x - xs); continue; }
        // 전환: 새 방향 단위 벡터 (90° = 화면 위쪽, 180° = 반대)
        const nx = turn === 90 ? 0 : -1, ny = turn === 90 ? -1 : 0; I.tx = nx; I.ty = ny;
        const xt = p.x; let tt = 0, ta = NaN, tr = NaN, over = 0;
        while (tt < 2.5) { tick(s); tt += STEP; const sp = Math.hypot(p.vx, p.vy), along = p.vx * nx + p.vy * ny; over = Math.max(over, p.x - xt);
          if (!Number.isFinite(ta) && sp > 0.5 && along / sp > 0.966) ta = tt; // 가는 방향이 새 방향 15° 안
          if (!Number.isFinite(tr) && along > top * 0.8) tr = tt; }
        (turn === 90 ? r.a90 : r.a180).push(ta); (turn === 90 ? r.o90 : r.o180).push(over); (turn === 90 ? r.r90 : r.r180).push(tr);
        if (ball) { runs++; const b = s.ball; if (!(b.owner === p || b.knock === p || Math.hypot(b.x - p.x, b.y - p.y) < 3)) lost++; }
      }
    }
    console.log(`${name.padEnd(10)} ${(ball ? '공 갖고' : '공 없이') + ' ' + (sprint ? '질주  ' : '달리기')} | ${f2(med(r.t1))} ${f2(med(r.t3))} ${f2(med(r.top))}    | ${f2(med(r.st))} ${f2(med(r.sd))}    | ${f2(med(r.a90))} ${f2(med(r.o90))} ${f2(med(r.r90))}   | ${f2(med(r.a180))} ${f2(med(r.o180))} ${f2(med(r.r180))}    | ${ball ? lost + '/' + runs : ''}`);
  }
}

if (!ONLY || ONLY === 2) {
  console.log('\n② 킥 지연: 키를 뗀 뒤 공이 발을 떠날 때까지 (ms) — 중앙값 / 90% / 최대, 0.8초 안에 못 찬 횟수');
  for (const sprint of [false, true]) for (const act of ['pass', 'through', 'lob', 'shoot'] as Act[]) {
    const lat: number[] = []; let miss = 0;
    for (let k = 0; k < N; k++) {
      const { s, p } = fresh(7, true); const I = s.INP[0]; p.x = 30; s.ball.x = 30.75; s.team[0][9].x = 48; s.team[0][9].y = CY + 4; s.team[0][10].x = 50; s.team[0][10].y = CY - 6;
      if (sprint) keyDown(I, 'sprint'); I.tx = 1; I.ty = 0;
      const pressAt = 1.0 + rnd() * 0.8, hold = act === 'shoot' ? 0.25 : 0.07; let t = 0, relT = NaN, kickT = NaN;
      while (t < pressAt + hold + 0.8) {
        if (t >= pressAt && t < pressAt + STEP) keyDown(I, act);
        if (t >= pressAt + hold && !Number.isFinite(relT)) { keyUp(I, act); relT = t; }
        const before = s.ball.shot; tick(s); t += STEP;
        if (Number.isFinite(relT) && (s.ball.passTarget || s.ball.isShot || (s.ball.shot !== before && s.ball.knock !== p && s.ball.kicker === p && s.ball.owner !== p))) { kickT = t; break; }
      }
      if (Number.isFinite(kickT)) lat.push((kickT - relT) * 1000); else miss++;
    }
    console.log(`${sprint ? '질주  ' : '달리기'} ${act.padEnd(7)}: ${med(lat).toFixed(0).padStart(4)} / ${pct(lat, 0.9).toFixed(0).padStart(4)} / ${Math.max(...lat).toFixed(0).padStart(4)}   못 참 ${miss}/${N}`);
  }
}

if (!ONLY || ONLY === 3) {
  console.log('\n③ 스틱 충실도: 스틱 방향에서 실제 가는 방향이 틀어진 각(°) — 열: 스틱이 공(상대) 쪽에서 벗어난 각 0/30/60/90/120°');
  for (const kind of ['상대가 공을 가짐', '흐르는 공(멈춘 공)'] as const) {
    console.log(kind);
    for (const L of [1.5, 3, 5, 8, 12]) {
      const row: string[] = [];
      for (const th of [0, 30, 60, 90, 120]) {
        const { s, p } = fresh(7, false); const o = s.team[1][7]; p.x = 50; p.y = CY; p.vx = p.vy = 0;
        if (kind === '상대가 공을 가짐') { o.x = 50 + L; o.y = CY; o.vx = o.vy = 0; placeBall(s, o.x - 0.75, CY); s.ball.owner = o; }
        else { placeBall(s, 50 + L, CY); s.ball.owner = null; s.ball.vx = s.ball.vy = 0; s.ball.passTarget = null; s.ball.knock = null; s.ball.lastTouch = 1; }
        const a = th * Math.PI / 180, [ux, uy] = assistDir(s, p, Math.cos(a), Math.sin(a)); let dv = Math.atan2(uy, ux) - a; while (dv > Math.PI) dv -= 2 * Math.PI; while (dv < -Math.PI) dv += 2 * Math.PI;
        row.push((Math.abs(dv) * 180 / Math.PI).toFixed(0).padStart(3));
      }
      console.log(`  거리 ${String(L).padStart(4)}m: ${row.join('  ')}`);
    }
  }
}
