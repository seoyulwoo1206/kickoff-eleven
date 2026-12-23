/* 균형 측정: 같은 시드의 무작위 짝으로 국가대표 N경기 + 클럽 N경기(AI끼리)를 돌려 전후를 견준다.
   사용: npx tsx tools/balance.ts [--n 200] [--len 300] [--seed 1] [--jobs 10] [--pool nat|club|both] [--gap 6] [--diff normal] [--json 파일]
         npx tsx tools/balance.ts --mirror [--n 200]        능력치 민감도: 같은 팀끼리 붙이고 한쪽만 능력치 묶음 하나를 95, 반대쪽은 55로
         npx tsx tools/balance.ts --check                   범위 검사(배포 전): 지표가 범위를 벗어나거나 결정론이 깨지면 실패(exit 1)
   --gap g: 전력차(선발 평균 차)가 g 이상인 짝만 뽑는다(강팀 승률을 적은 경기로 재려고).
   짝과 경기 시드는 (seed, 풀, 경기 번호)로만 정해지므로 --jobs를 바꿔도 결과가 같다. */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import { TEAMS, NATIONS } from '../src/data/teams';
import { createMatch, step } from '../src/sim/match';
import { STEP } from '../src/sim/consts';
import { applySquadStrength, squadOf, strengthOf } from '../src/data/squads';
import { mulberry32 } from '../src/sim/rng';
import type { Sim } from '../src/sim/types';
import type { DiffKey } from '../src/data/teams';
applySquadStrength();
const argv = process.argv.slice(2), has = (n: string) => argv.includes(n), flag = (n: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const N = +(flag('--n') ?? 200), LEN = +(flag('--len') ?? 300), SEED = +(flag('--seed') ?? 1), JOBS = +(flag('--jobs') ?? 10), DIFFK = (flag('--diff') ?? 'normal') as DiffKey;
let GAP = +(flag('--gap') ?? 0);
const OVR = TEAMS.map(T => { const sq = squadOf(T); return sq ? strengthOf(sq).ovr : 75; });
type Pool = 'nat' | 'club';
const idsOf = (p: Pool) => p === 'nat' ? TEAMS.map((_, i) => i).filter(i => i < NATIONS) : TEAMS.map((_, i) => i).filter(i => i >= NATIONS);

/** 능력치 묶음(민감도 시험): Detail의 항목들 — 키퍼는 선수 자료의 gk 항목 */
export const GROUPS: Record<string, string[]> = {
  pass: ['sp', 'lp', 'vis', 'cro'], shot: ['fin', 'pow', 'lon'], tackle: ['stk', 'slt', 'int', 'mrk'], gk: ['@gk'], speed: ['spd', 'acc'],
  dribble: ['ctl', 'agi', 'bal'], body: ['str', 'sta', 'jmp', 'hea'], react: ['rea'],
};
function setGroup(s: Sim, t: number, g: string, v: number) {
  for (const p of s.team[t]) {
    if (g === 'gk') { if (p.role === 'GK' && p.def?.gk) { p.def = { ...p.def, gk: { div: v, han: v, kic: p.def.gk.kic, ref: v, pos: v } }; p.attrs = { ...p.attrs, rea: v, jmp: Math.min(99, v * 0.7 + 25) }; } continue; }
    if (p.role === 'GK') continue;
    const a = { ...p.attrs } as unknown as Record<string, number>; for (const k of GROUPS[g]) a[k] = v; p.attrs = a as unknown as typeof p.attrs;
    if (g === 'speed') p.speed0 = p.speed = 6.0 + (v - 60) / 40 * 1.7;
  }
}

interface Rec { a: number; b: number; sc: [number, number]; shots: number; onT: number; passA: number; passC: number; fouls: number; offs: number; yel: number; red: number; hash: number; boost?: number; }
/** (풀, 경기 번호)의 짝 — 앞 경기들과 무관하게 정해진다 */
function pairOf(pool: Pool, g: number): [number, number] {
  const ids = idsOf(pool), r = mulberry32((SEED * 7919 + g * 104729 + (pool === 'nat' ? 0 : 5003)) >>> 0);
  for (let k = 0; k < 400; k++) { const ia = ids[Math.floor(r() * ids.length)]; let j = Math.floor(r() * (ids.length - 1)); const ib = ids[j >= ids.indexOf(ia) ? j + 1 : j]; if (Math.abs(OVR[ia] - OVR[ib]) >= GAP) return [ia, ib]; }
  return [ids[0], ids[1]];
}
function play(ia: number, ib: number, seed: number, g: number, mod?: (s: Sim) => void): Rec {
  const A = TEAMS[ia], B = TEAMS[ib];
  const s = createMatch({ teams: [A, B], len: LEN, diff: DIFFK, tempo: 1, firstKick: g & 1, humans: [null, null], net: false, seed, squads: [squadOf(A), squadOf(B)] });
  mod?.(s);
  let ticks = 0; while (s.M.phase !== 'full' && ticks < LEN * 60 * 1.6) { step(s, STEP); s.ev.length = 0; ticks++; }
  const st = s.M.stats, sum = (v: number[]) => v[0] + v[1];
  let h = 0; for (const p of s.players) h = (Math.imul(h, 31) + Math.round(p.x * 1000) + Math.round(p.y * 1000) * 7) | 0; h = (Math.imul(h, 31) + Math.round(s.ball.x * 1000) + s.M.score[0] * 131 + s.M.score[1] * 17 + ticks) | 0;
  return { a: ia, b: ib, sc: [s.M.score[0], s.M.score[1]], shots: sum(st.shots), onT: sum(st.onT), passA: sum(st.passA), passC: sum(st.passC), fouls: sum(st.fouls), offs: sum(st.offs), yel: sum(st.yel), red: sum(st.red), hash: h };
}
function runSlice(kind: string, from: number, to: number): Rec[] {
  const out: Rec[] = [];
  for (let g = from; g < to; g++) {
    if (kind === 'nat' || kind === 'club') { const [ia, ib] = pairOf(kind, g); out.push(play(ia, ib, SEED * 1000003 + g * 2 + (kind === 'nat' ? 0 : 1), g)); }
    else { // mirror:<묶음> — 같은 팀끼리, 한쪽(짝수 경기는 팀 0·홀수는 팀 1)만 그 묶음 95·반대쪽 55
      const g2 = kind.slice(7), ia = g % NATIONS, bt = g & 1;
      const r = play(ia, ia, SEED * 1000003 + g, g, g2 === 'none' ? undefined : s => { if (g2 === 'all') { for (const k of Object.keys(GROUPS)) { setGroup(s, bt, k, 95); setGroup(s, 1 - bt, k, 55); } } else { setGroup(s, bt, g2, 95); setGroup(s, 1 - bt, g2, 55); } });
      r.boost = bt; out.push(r);
    }
  }
  return out;
}
const SELF = fileURLToPath(import.meta.url);
function runPar(kind: string, n: number, gap = GAP): Promise<Rec[]> {
  const jobs = Math.max(1, Math.min(JOBS, n)), per = Math.ceil(n / jobs), ps: Promise<Rec[]>[] = [];
  for (let j = 0; j < jobs; j++) {
    const a = j * per, b = Math.min(n, a + per); if (a >= b) break;
    ps.push(new Promise((res, rej) => {
      const c = spawn(process.execPath, [...process.execArgv, SELF, '--slice', kind, String(a), String(b), '--len', String(LEN), '--seed', String(SEED), '--gap', String(gap), '--diff', DIFFK], { stdio: ['ignore', 'pipe', 'inherit'] });
      let buf = ''; c.stdout.on('data', d => { buf += d; }); c.on('close', code => { if (code) rej(new Error('작업 실패 ' + code)); else res(JSON.parse(buf)); });
    }));
  }
  return Promise.all(ps).then(a => a.flat());
}

export interface Sum { n: number; goals: number; goalsSE: number; shots: number; onT: number; onPct: number; pass: number; passPct: number; fouls: number; offs: number; yel: number; red: number; draws: number; gap6: [number, number, number, number]; gap35: [number, number, number, number]; gap02: [number, number, number, number]; }
export function summarize(rs: Rec[]): Sum {
  const n = rs.length, tot = (f: (r: Rec) => number) => rs.reduce((x, r) => x + f(r), 0), g = rs.map(r => r.sc[0] + r.sc[1]), mean = tot(r => r.sc[0] + r.sc[1]) / n, sd = Math.sqrt(g.reduce((x, v) => x + (v - mean) ** 2, 0) / Math.max(1, n - 1));
  const bucket = (lo: number, hi: number): [number, number, number, number] => { const v: [number, number, number, number] = [0, 0, 0, 0]; for (const r of rs) { const dd = Math.abs(OVR[r.a] - OVR[r.b]); if (dd < lo || dd >= hi) continue; const st = OVR[r.a] >= OVR[r.b] ? 0 : 1; v[r.sc[st] > r.sc[1 - st] ? 0 : r.sc[st] === r.sc[1 - st] ? 1 : 2]++; v[3]++; } return v; };
  return { n, goals: mean, goalsSE: sd / Math.sqrt(n), shots: tot(r => r.shots) / n, onT: tot(r => r.onT) / n, onPct: tot(r => r.onT) / Math.max(1, tot(r => r.shots)) * 100, pass: tot(r => r.passA) / n, passPct: tot(r => r.passC) / Math.max(1, tot(r => r.passA)) * 100,
    fouls: tot(r => r.fouls) / n, offs: tot(r => r.offs) / n, yel: tot(r => r.yel) / n, red: tot(r => r.red) / n, draws: rs.filter(r => r.sc[0] === r.sc[1]).length / n * 100, gap6: bucket(6, 99), gap35: bucket(3, 6), gap02: bucket(0, 3) };
}
const wdl = (v: [number, number, number, number]) => v[3] ? `승 ${(v[0] / v[3] * 100).toFixed(0)}% 무 ${(v[1] / v[3] * 100).toFixed(0)}% 패 ${(v[2] / v[3] * 100).toFixed(0)}% (n=${v[3]})` : '(없음)';
function show(name: string, s: Sum) {
  console.log(`[${name}] ${s.n}경기 · 골 ${s.goals.toFixed(2)}±${s.goalsSE.toFixed(2)} · 슈팅 ${s.shots.toFixed(1)} · 유효 ${s.onT.toFixed(1)}(${s.onPct.toFixed(0)}%) · 패스 ${s.pass.toFixed(0)}회 ${s.passPct.toFixed(0)}% · 파울 ${s.fouls.toFixed(2)} · 오프사이드 ${s.offs.toFixed(2)} · 경고 ${s.yel.toFixed(2)} · 퇴장 ${s.red.toFixed(2)} · 무 ${s.draws.toFixed(0)}%`);
  console.log(`   전력차 6+ 강팀 ${wdl(s.gap6)} · 3~5 ${wdl(s.gap35)} · 0~2 ${wdl(s.gap02)}`);
}

/** 배포 전 범위 검사에 쓰는 범위(국가대표 + 클럽 합친 값) — 균형을 다시 잡으면 여기도 같이 고친다 */
export const RANGES: Record<string, [number, number]> = { goals: [1.1, 2.4], onPct: [44, 61], fouls: [0.9, 2.4], passPct: [58, 78], offs: [0.15, 1.1], gap6win: [40, 70], gap6loss: [0, 30] };
/* 범위는 70차 값(골 1.66 · 유효 55% · 파울 1.69 · 패스 67% · 오프사이드 0.41 · 강팀 승 56%·패 14%)에 표본 오차(40 + 40·50 + 50경기)의 두 배쯤을 둔 것 */
/* 70차: 오프사이드 범위를 넣었다(목표 0.3~1회, 지금 0.41회 — 40 + 40경기의 표본 오차를 봐 0.15~1.1) */

async function main() {
  if (has('--slice')) { const i = argv.indexOf('--slice'); process.stdout.write(JSON.stringify(runSlice(argv[i + 1], +argv[i + 2], +argv[i + 3]))); return; }
  const t0 = Date.now();
  if (has('--mirror')) {
    const gs = (flag('--groups') ?? 'none,pass,shot,tackle,gk,speed,dribble,body,react,all').split(',');
    console.log(`능력치 민감도: 같은 팀끼리 ${N}경기 × ${LEN}초(국가대표 24팀을 돌아가며, 좌우 번갈아), 한쪽은 그 묶음 95·반대쪽 55 (시드 ${SEED})`);
    console.log('묶음      | 올린 쪽 승 | 무   | 패   | 골(올린 쪽 : 반대쪽) | 슈팅 합');
    for (const g of gs) {
      const rs = await runPar('mirror:' + g, N); let w = 0, dr = 0, l = 0, gf = 0, ga = 0, sh = 0;
      for (const r of rs) { const b = r.boost ?? 0, x = r.sc[b], y = r.sc[1 - b]; gf += x; ga += y; sh += r.shots; if (x > y) w++; else if (x === y) dr++; else l++; }
      console.log(`${g.padEnd(9)} | ${(w / N * 100).toFixed(0).padStart(4)}%      | ${(dr / N * 100).toFixed(0).padStart(3)}% | ${(l / N * 100).toFixed(0).padStart(3)}% | ${(gf / N).toFixed(2)} : ${(ga / N).toFixed(2)}          | ${(sh / N).toFixed(1)}`);
    }
    console.log(`(${((Date.now() - t0) / 1000).toFixed(0)}s)`); return;
  }
  if (has('--check')) { // 무작위 짝 n+n경기(골·유효 슈팅·파울·패스) + 전력차 6 이상 짝 m+m경기(강팀 승률) + 결정론
    const n = +(flag('--n') ?? 40), m = +(flag('--m') ?? 50), [a, b] = await Promise.all([runPar('nat', n, 0), runPar('club', n, 0)]), [ga, gb] = await Promise.all([runPar('nat', m, 6), runPar('club', m, 6)]);
    const all = summarize([...a, ...b]), gp = summarize([...ga, ...gb]);
    GAP = 0; const again = runSlice('nat', 0, 2), det = again.every((r, i) => r.hash === a[i].hash && r.sc[0] === a[i].sc[0] && r.sc[1] === a[i].sc[1]);
    const vals: Record<string, number> = { goals: all.goals, onPct: all.onPct, fouls: all.fouls, passPct: all.passPct, offs: all.offs, gap6win: gp.gap6[0] / gp.gap6[3] * 100, gap6loss: gp.gap6[2] / gp.gap6[3] * 100 };
    let bad = 0; show(`검사 — 무작위 짝 국가대표 ${n} + 클럽 ${n}`, all); console.log(`[검사 — 전력차 6 이상 짝 ${m} + ${m}] 강팀 ${wdl(gp.gap6)}`);
    for (const [k, [lo, hi]] of Object.entries(RANGES)) { const v = vals[k], ok = v >= lo && v <= hi; if (!ok) bad++; console.log(`  ${ok ? '통과' : '실패'} ${k} = ${v.toFixed(2)} (범위 ${lo} ~ ${hi})`); }
    console.log(`  ${det ? '통과' : '실패'} 결정론(같은 시드의 두 경기를 다시 돌려 선수 위치·점수 해시 비교)`); if (!det) bad++;
    console.log(`(${((Date.now() - t0) / 1000).toFixed(0)}s)`); if (bad) { console.error(`균형 검사 실패 ${bad}건`); process.exit(1); } return;
  }
  const pool = flag('--pool') ?? 'both', res: Record<string, Rec[]> = {};
  if (pool !== 'club') res.nat = await runPar('nat', N);
  if (pool !== 'nat') res.club = await runPar('club', N);
  console.log(`시드 ${SEED} · ${LEN}초 · 난이도 ${DIFFK}${GAP ? ` · 전력차 ${GAP}+만` : ''} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  if (res.nat) show('국가대표', summarize(res.nat)); if (res.club) show('클럽', summarize(res.club));
  if (res.nat && res.club) show('합', summarize([...res.nat, ...res.club]));
  const out = flag('--json'); if (out) writeFileSync(out, JSON.stringify(res));
}
main();
