/* xT 이식 연구 — 표본 수집 (계획: docs/xt-study-plan.md 2~4절).
   120팀이 30경기씩 뛰는 1,800경기(AI 대 AI, 300초)를 돌려, 공을 가진 팀이 있을 때 0.5초마다 표본 하나를 적는다.
   사용: npx tsx tools/xt-study.ts [--out dev/xtstudy/main] [--from 0] [--to 1800] [--jobs 14]
         npx tsx tools/xt-study.ts --pilot          예비 100경기(본 실험과 다른 대진·다른 시드) → dev/xtstudy/pilot
         npx tsx tools/xt-study.ts --schedule       대진표만 확인(팀마다 경기 수·왼쪽 자리 수)
   경기 번호 g의 대진·시드는 g로만 정해진다(--jobs·--from·--to를 바꿔도 같은 경기).
   출력: <out>/part-<j>.jsonl(경기마다 한 줄) · schedule.json · meta.json
   한 줄: { g, a, b, sc, seed, ticks, live, loose, own, goals: [[틱, 팀, 등번호, drive]…], restarts: [[아웃 틱, 종류, 찬 틱]…], S: [틱, 팀, 칸, drive, gd, ga, …] }
     칸   = 공 위치의 연구 칸 번호(cellOf — 팀 기준으로 180° 돌린 120×80야드, iy*120+ix)
     drive = 게임 xT 추적기의 drive 번호. 0 = 그 팀의 drive가 아직 시작되지 않음(재개 킥 전·재개 킥이 날아가는 중)
     gd   = 같은 drive에서 그 팀이 넣은 골까지의 틱(없으면 -1) · ga = drive와 상관없이 그 팀의 다음 골까지의 틱(없으면 -1). 자책골은 세지 않는다
     재개 종류: 0 킥오프 · 1 코너킥 · 2 스로인 · 3 골킥 · 4 프리킥 · 5 페널티 */
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync, appendFileSync, readdirSync, rmSync } from 'node:fs';
import { TEAMS } from '../src/data/teams';
import { createMatch, step } from '../src/sim/match';
import { STEP } from '../src/sim/consts';
import { applySquadStrength, squadOf } from '../src/data/squads';
import { mulberry32 } from '../src/sim/rng';
import { cellOf } from '../src/xt/table';
import { XtTracker } from '../src/xt/tracker';

export const FIXED = '5f7dc71', ROUNDS = 30, SEED0 = 2026122300, SHUFFLE = 20261223, LEN = 300, EVERY = 30, PILOT_OFF = 500000, REC = 6;
const SP = ['corner', 'throw', 'goalkick', 'freekick', 'penalty'];

/** 대진표: 원형 배치 119라운드. 앞 30라운드(1,800경기)는 팀마다 왼쪽 15번·오른쪽 15번이 되게 방향을 준다(닫힌 길로 나눠 길을 따라 방향을 매긴다). 그 뒤 라운드는 예비용 */
export function schedule(): [number, number][] {
  const n = TEAMS.length, m = n - 1, perm = TEAMS.map((_, i) => i), r = mulberry32(SHUFFLE);
  if (n % 2) throw new Error('팀 수가 홀수');
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const all: [number, number][] = [];
  for (let rd = 0; rd < m; rd++) { all.push([perm[rd % m], perm[m]]); for (let i = 1; i < n / 2; i++) all.push([perm[(rd + i) % m], perm[(rd - i + m) % m]]); }
  const N = ROUNDS * n / 2, E = all.slice(0, N), adj: number[][] = Array.from({ length: n }, () => []);
  E.forEach(([u, v], i) => { adj[u].push(i); adj[v].push(i); });
  const used = new Uint8Array(N), ptr = new Int32Array(n);
  for (let s0 = 0; s0 < n; s0++) for (;;) {
    let u = s0, moved = false;
    for (;;) { while (ptr[u] < adj[u].length && used[adj[u][ptr[u]]]) ptr[u]++; if (ptr[u] >= adj[u].length) break; const e = adj[u][ptr[u]]; used[e] = 1; const v = E[e][0] === u ? E[e][1] : E[e][0]; E[e] = [u, v]; u = v; moved = true; }
    if (!moved) break;
  }
  return [...E, ...all.slice(N)];
}

function playOne(g: number, pair: [number, number], seedOff: number) {
  const [ia, ib] = pair, A = TEAMS[ia], B = TEAMS[ib], seed = SEED0 + seedOff + g;
  const s = createMatch({ teams: [A, B], len: LEN, diff: 'normal', tempo: 1, firstKick: g & 1, humans: [null, null], net: false, seed, squads: [squadOf(A), squadOf(B)] });
  const tr = new XtTracker(), st = tr as unknown as { drive: number; driveTeam: number };
  const S: number[] = [], goals: number[][] = [], restarts: number[][] = []; let live = 0, loose = 0, ticks = 0, own = 0;
  while (s.M.phase !== 'full' && ticks < LEN * 60 * 1.6) {
    step(s, STEP); ticks++;
    for (const e of s.ev) if (e.k === 'xt') {
      const last = restarts[restarts.length - 1];
      if (e.e === 'out') restarts.push([e.tick, s.M.phase === 'kickoff' ? 0 : 1 + SP.indexOf(s.M.spType ?? ''), -1]);
      else if ((e.e === 'kick' || e.e === 'shot') && last && last[2] < 0) last[2] = e.tick;
      if (e.e === 'goal') {
        if (e.num === 0) own++;
        else { goals.push([e.tick, e.t, e.num, st.drive]); for (let i = 0; i < S.length; i += REC) if (S[i + 3] === st.drive && S[i + 1] === e.t) S[i + 4] = e.tick - S[i]; }
      }
      tr.push(e);
    }
    s.ev.length = 0;
    if (s.M.phase !== 'live') continue;
    live++;
    if (s.M.tick % EVERY) continue;
    const b = s.ball; let t = -1;
    if (b.owner) t = b.owner.t; else if (b.passTarget && b.kicker && !b.isShot && b.passTarget.t === b.kicker.t) t = b.kicker.t;
    if (t < 0) { loose++; continue; }
    S.push(s.M.tick, t, cellOf(b.x, b.y, t), st.driveTeam === t ? st.drive : 0, -1, -1);
  }
  for (let i = 0; i < S.length; i += REC) { let d = -1; for (const q of goals) if (q[1] === S[i + 1] && q[0] > S[i]) { d = q[0] - S[i]; break; } S[i + 5] = d; }
  return { g, a: ia, b: ib, sc: [s.M.score[0], s.M.score[1]], seed, ticks, live, loose, own, goals, restarts, S };
}

const argv = process.argv.slice(2), has = (k: string) => argv.includes(k), flag = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const git = (c: string) => { try { return execSync('git ' + c, { encoding: 'utf8' }).trim(); } catch { return '?'; } };
async function main() {
  const sch = schedule();
  if (has('--schedule')) {
    const N = ROUNDS * TEAMS.length / 2, cnt = TEAMS.map(() => [0, 0]), seen = new Set<string>(); let dup = 0;
    for (let g = 0; g < N; g++) { const [a, b] = sch[g]; cnt[a][0]++; cnt[b][1]++; const k = Math.min(a, b) + ':' + Math.max(a, b); if (seen.has(k)) dup++; seen.add(k); }
    console.log(`대진 ${N}경기 · 팀 ${TEAMS.length} · 팀마다 왼쪽 자리 ${Math.min(...cnt.map(c => c[0]))}~${Math.max(...cnt.map(c => c[0]))}번 · 오른쪽 ${Math.min(...cnt.map(c => c[1]))}~${Math.max(...cnt.map(c => c[1]))}번 · 같은 짝 반복 ${dup}`);
    console.log('앞 다섯 경기: ' + sch.slice(0, 5).map(([a, b]) => `${TEAMS[a].code}-${TEAMS[b].code}`).join(' '));
    return;
  }
  if (has('--slice')) {
    const i = argv.indexOf('--slice'), j = +argv[i + 1], J = +argv[i + 2], from = +argv[i + 3], to = +argv[i + 4], off = +argv[i + 5], out = argv[i + 6];
    applySquadStrength();
    let n = 0, gl = 0, own = 0, sm = 0, pos = 0;
    for (let g = from + j; g < to; g += J) { const r = playOne(g, sch[g], off); appendFileSync(`${out}/part-${j}.jsonl`, JSON.stringify(r) + '\n'); n++; gl += r.sc[0] + r.sc[1]; own += r.own; sm += r.S.length / REC; for (let k = 4; k < r.S.length; k += REC) if (r.S[k] >= 0 && r.S[k] <= 600) pos++; }
    process.stdout.write(JSON.stringify({ n, gl, own, sm, pos })); return;
  }
  const pilot = has('--pilot'), N = ROUNDS * TEAMS.length / 2, from = +(flag('--from') ?? (pilot ? N : 0)), to = +(flag('--to') ?? (pilot ? N + 100 : N)), off = pilot ? PILOT_OFF : 0;
  const out = flag('--out') ?? (pilot ? 'dev/xtstudy/pilot' : 'dev/xtstudy/main'), J = Math.max(1, Math.min(+(flag('--jobs') ?? 14), to - from));
  mkdirSync(out, { recursive: true }); for (const f of readdirSync(out)) if (/^part-\d+\.jsonl$/.test(f)) rmSync(`${out}/${f}`);
  const head = git('rev-parse HEAD'), diff = git(`diff ${FIXED} -- src/sim src/data src/xt public/xt`), dirty = git('status --porcelain -- src public');
  writeFileSync(`${out}/schedule.json`, JSON.stringify(sch.slice(from, to).map(([a, b], i) => [from + i, TEAMS[a].code, TEAMS[b].code])));
  const t0 = Date.now(), ps: Promise<{ n: number; gl: number; own: number; sm: number; pos: number }>[] = [];
  for (let j = 0; j < J; j++) ps.push(new Promise((res, rej) => {
    const c = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), '--slice', String(j), String(J), String(from), String(to), String(off), out], { stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = ''; c.stdout.on('data', d => { buf += d; }); c.on('close', code => { if (code) rej(new Error('작업 실패 ' + code)); else res(JSON.parse(buf)); });
  }));
  const rs = await Promise.all(ps), tot = (k: 'n' | 'gl' | 'own' | 'sm' | 'pos') => rs.reduce((x, r) => x + r[k], 0);
  const meta = { made: new Date().toISOString(), fixed: FIXED, head, sameAsFixed: diff === '', srcClean: dirty === '', from, to, pilot, seed0: SEED0 + off, len: LEN, every: EVERY, matches: tot('n'), goals: tot('gl'), ownGoals: tot('own'), samples: tot('sm'), positives10: tot('pos'), sec: Math.round((Date.now() - t0) / 1000) };
  writeFileSync(`${out}/meta.json`, JSON.stringify(meta, null, 1));
  console.log(`${out}: ${meta.matches}경기 · 골 ${meta.goals}(경기당 ${(meta.goals / meta.matches).toFixed(2)}, 그중 자책골 ${meta.ownGoals}) · 표본 ${meta.samples}(경기당 ${(meta.samples / meta.matches).toFixed(0)}) · 같은 drive 10초 안 득점 표본 ${meta.positives10} · HEAD ${head.slice(0, 7)} · 고정 커밋과 시뮬·자료·표가 같은가 ${meta.sameAsFixed} · src 깨끗 ${meta.srcClean} · ${meta.sec}s`);
  if (!meta.sameAsFixed || !meta.srcClean) console.log('※ 고정 커밋과 다르거나 커밋 안 된 변경이 있다 — 본 실험 결과로 쓰지 말 것(변형 시험이면 정상).');
}
main();
