/* 슛 종류별 결과(66차): 일반·감아차기·땅볼·파워·아웃프런트·칩슛을 거리·세기별로 차서 골 비율과 골라인까지 걸린 시간을 잰다.
   키퍼만 있는 빈 박스(bench의 슛 시험과 같은 배치)라 수비 압박·준비 동작 중 뺏기는 위험은 안 들어간다 — 그건 flow·직접 조작으로.
   사용: npx tsx tools/shots.ts [--n 200] [--team KOR --opp BRA] [--weak]  (--weak: 약발 쪽 각도에서만 — 아웃프런트 비교용)
   슛 식(`ball.ts` `shoot`)·키퍼 선방을 바꾸면 돌릴 것 */
import { TEAMS } from '../src/data/teams';
import { createMatch, step, placeBall } from '../src/sim/match';
import { shoot, chipShot, SHOT_NAME } from '../src/sim/ball';
import { STEP, W, CY } from '../src/sim/consts';
import { applySquadStrength, squadOf } from '../src/data/squads';
import { mulberry32 } from '../src/sim/rng';
applySquadStrength();
const argv = process.argv.slice(2), flag = (n: string, d: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const N = +flag('--n', '200'), WEAK = argv.includes('--weak');
const pick = (c: string) => TEAMS.find(t => t.code === c.toUpperCase()) ?? TEAMS[0], A = pick(flag('--team', 'KOR')), B = pick(flag('--opp', 'BRA'));
const s = createMatch({ teams: [A, B], len: 600, diff: 'normal', tempo: 1, firstKick: 0, humans: [{ tag: 'P1', col: '#fff', cursor: 'manual' }, null], net: false, seed: 7, squads: [squadOf(A), squadOf(B)] });
const rnd = mulberry32(11), KINDS = [0, 1, 3, 4, 5, 2], DISTS: [number, number][] = [[9, 0.6], [14, 0.7], [18, 0.8], [18, 1.0], [24, 0.9]];
console.log(`${A.code} 9번 vs ${B.code} 키퍼 · 종류마다 ${N}번${WEAK ? ' · 약발 쪽 각도' : ''} — 골% (골라인까지 초)`);
console.log('거리·세기      ' + KINDS.map(k => (SHOT_NAME[k] || '일반').padEnd(12)).join(''));
for (const [dist, power] of DISTS) {
  let line = `${String(dist).padStart(2)}m · ${power.toFixed(1)}   `;
  for (const kind of KINDS) {
    let goals = 0, tsum = 0, tn = 0;
    for (let k = 0; k < N; k++) {
      s.M.phase = 'live'; s.M.time = 0; s.M.protect = 0; const p = s.team[0][9];
      for (const q of s.players) { q.x = q.t === 0 ? 30 : 75; q.y = 10 + (q.i * 5) % 50; q.vx = q.vy = 0; q.stun = 0; q.kickCD = 0; }
      const k0 = s.team[1][0]; k0.x = W - 1.5; k0.y = CY; k0.reactT = 0; k0.dive = 0;
      let ang = (rnd() - 0.5) * 0.9; if (WEAK) ang = (p.foot === 'R' ? -1 : 1) * (0.25 + rnd() * 0.3); // 오른발잡이가 왼쪽(화면 위)에서 — 먼 포스트를 노리면 약발 쪽
      p.x = W - dist * Math.cos(ang); p.y = CY + dist * Math.sin(ang); p.dir = Math.atan2(CY - p.y, W - p.x); p.vx = p.vy = 0;
      placeBall(s, p.x + Math.cos(p.dir) * 0.8, p.y + Math.sin(p.dir) * 0.8); s.ball.owner = p; s.ball.lastTouch = 0;
      const before = s.M.score[0];
      if (kind === 2) chipShot(s, p); else shoot(s, p, power, 0, kind);
      let t = 0, crossed = false;
      for (let i = 0; i < 170 && s.M.phase === 'live'; i++) { step(s, STEP); s.ev.length = 0; t += STEP; if (!crossed && s.ball.x > W - 0.6) { crossed = true; tsum += t; tn++; } }
      if (s.M.score[0] > before) goals++;
      s.M.score[0] = 0; s.M.phase = 'live';
    }
    line += `${String(Math.round(100 * goals / N)).padStart(3)}% (${(tsum / Math.max(1, tn)).toFixed(2)}) `.padEnd(12);
  }
  console.log(line);
}
