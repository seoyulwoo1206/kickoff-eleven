/* xT 이식 연구 — 분석 (계획: docs/xt-study-plan.md 2.3~2.4·5·7절). tools/xt-study.ts가 적은 표본을 읽어 지표·경기 단위 부트스트랩·표·SVG 지도를 낸다.
   사용: npx tsx tools/xt-study-report.ts [--dir dev/xtstudy/main] [--out <dir>/report] [--boot 2000] [--nmin 300]
         --pilot             예비 경기: '가장 낮은 10분위에 걸리는 골의 몫'과 '표본이 모자랄 구역 수'만 낸다(지표는 계산하지 않는다)
         --synthetic c       도구 검산: 라벨을 버리고 '표 값(DTMC) × c'로 뽑은 가짜 라벨로 바꿔 돌린다(관측/예측 비 ≈ c, 기울기 ≈ 1이 나와야 한다)
         --rounds n          앞 n라운드(경기 번호 < 60n)만 · --excl kickoff|setpiece  그 재개 킥 뒤 10초의 표본을 뺀다(계획 6절)
   출력: results.json · report.md · map-diff.svg · map-grid.svg · calibration.svg
   세부 정의(계획에 없던 것)는 docs/xt-study-plan.md '계획과 달라진 점'에 적었다. */
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { validate, PARTS, MODELS, PART_NAME, MODEL_NAME, NX, NY, type Part, type Model, type TKey } from '../src/xt/table';
import { spearman } from '../src/xt/tracker';
import { mulberry32 } from '../src/sim/rng';

const argv = process.argv.slice(2), has = (k: string) => argv.includes(k), flag = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const DIR = flag('--dir') ?? 'dev/xtstudy/main', OUT = flag('--out') ?? DIR + '/report', B = +(flag('--boot') ?? 2000), NMIN = +(flag('--nmin') ?? 300);
const MAXG = flag('--rounds') ? +flag('--rounds')! * 60 : Infinity, EXCL = flag('--excl') ?? '', SYN = +(flag('--synthetic') ?? 0), PILOT = has('--pilot'), REC = 6, NC = NX * NY, GMIN = 5;
/** 영역(변형 시험용, 계획 6절): Uniform 분할의 구역(10 × 10야드)을 가운데 좌표로 묶는다 */
const REG: { name: string; f: (x: number, y: number) => boolean }[] = [
  { name: 'A 골문 앞(x 110~120, 가운데)', f: (x, y) => x > 110 && y > 20 && y < 60 }, { name: 'B 박스 안 앞쪽(x 100~110, 가운데)', f: (x, y) => x > 100 && x < 110 && y > 20 && y < 60 },
  { name: 'C 박스 앞(x 90~100, 가운데)', f: (x, y) => x > 90 && x < 100 && y > 20 && y < 60 }, { name: 'D 측면 깊은 곳(x 100~, 바깥 20야드)', f: (x, y) => x > 100 && (y < 20 || y > 60) },
  { name: 'E 공격 진영 측면(x 60~100, 바깥 20야드)', f: (x, y) => x > 60 && x < 100 && (y < 20 || y > 60) }, { name: 'F 중원 가운데(x 50~90)', f: (x, y) => x > 50 && x < 90 && y > 20 && y < 60 },
  { name: 'G 자기 진영(x ~50)', f: (x) => x < 50 }];
const pctl = (v: number[]): [number, number] => { const a = v.filter(x => !Number.isNaN(x)).sort((x, y) => x - y); if (!a.length) return [NaN, NaN]; const q = (f: number) => a[Math.min(a.length - 1, Math.max(0, Math.round(f * (a.length - 1))))]; return [q(0.025), q(0.975)]; };
if (has('--compare')) {
  /* 변형 대 기준: 같은 재표본 번호끼리의 차이(같은 대진·같은 시드의 경기가 같은 무게를 받는다) */
  interface Boot { name: string; goals: number; matches: number; point: Record<string, number[]>; boot: Record<string, number[][]>; }
  const i0 = argv.indexOf('--compare'), rest = argv.slice(i0 + 1), dirs = rest.slice(0, rest.findIndex(a => a.startsWith('--')) < 0 ? rest.length : rest.findIndex(a => a.startsWith('--'))), ld = (d: string) => JSON.parse(readFileSync(`${d}/boot.json`, 'utf8')) as Boot, base = ld(dirs[0]);
  const f = (x: number) => (x >= 0 ? '+' : '') + x.toFixed(2), keys: [string, string[]][] = [['dist', PARTS.map(p => '거리 ' + PART_NAME[p])], ['rho', PARTS.map(p => '스피어만 ' + PART_NAME[p])], ['c', ['c Uniform']], ['reg', REG.map(r => r.name)]];
  const out: string[] = [`기준 ${dirs[0]}: ${base.matches}경기 · 골 ${(base.goals / base.matches).toFixed(2)}/경기`, '', '| 지표 | 기준 | ' + dirs.slice(1).map(d => d.replace(/\/report$/, '').split('/').pop()!.replace(/^var_/, '')).join(' | ') + ' |', '|---|---|' + dirs.slice(1).map(() => '---').join('|') + '|'];
  const vs = dirs.slice(1).map(ld);
  out.push('| 골/경기 | ' + (base.goals / base.matches).toFixed(2) + ' | ' + vs.map(v => (v.goals / v.matches).toFixed(2)).join(' | ') + ' |');
  for (const [k, names] of keys) names.forEach((nm, j) => out.push(`| ${nm} | ${base.point[k][j].toFixed(2)} | ` + vs.map(v => { const d = v.point[k][j] - base.point[k][j], ci = pctl(v.boot[k].map((r, b) => r[j] - base.boot[k][b][j])); return `${v.point[k][j].toFixed(2)} (${f(d)} [${f(ci[0])}, ${f(ci[1])}])${ci[0] > 0 || ci[1] < 0 ? ' ✱' : ''}`; }).join(' | ') + ' |'));
  out.push('', '괄호는 변형 − 기준과 그 95% 구간, ✱ = 구간이 0을 벗어남. 거리 = 표본 가중 로그비 RMSE, 영역 값 = ln(게임 득점률 / (c × 표 값)) (Uniform · DTMC · 같은 drive 10초).');
  console.log(out.join('\n')); if (flag('--md')) writeFileSync(flag('--md')!, out.join('\n')); process.exit(0);
}
const tb = validate(JSON.parse(readFileSync('public/xt/xt_tables.json', 'utf8')))!;
/** 라벨 7종: 주 라벨(같은 drive) T = 5·10·15·inf, 보조 라벨(drive 무관) T = 5·10·15 */
const LAB: { key: TKey; T: number; aux: boolean; name: string }[] = [
  { key: '5', T: 300, aux: false, name: '5초' }, { key: '10', T: 600, aux: false, name: '10초' }, { key: '15', T: 900, aux: false, name: '15초' }, { key: 'inf', T: Infinity, aux: false, name: '∞' },
  { key: '5', T: 300, aux: true, name: '5초(보조)' }, { key: '10', T: 600, aux: true, name: '10초(보조)' }, { key: '15', T: 900, aux: true, name: '15초(보조)' }];
const NL = LAB.length, SLOTS = 2 + NL;
/** 블록 = (방향 o, 분할 p). o = 0 게임이 쓰는 방향(cellOf 그대로) · 1 표를 위아래로 뒤집은 경우. 블록 안: 주 표본 수 · 보조 표본 수 · 라벨 7종의 양성 수 (각 M칸) */
interface Block { o: number; p: Part; M: number; off: number; zone: Int32Array; }
const BL: Block[] = []; let D = 0;
for (let o = 0; o < 2; o++) for (const p of PARTS) {
  const P = tb.partitions[p]!, zone = new Int32Array(NC);
  for (let c = 0; c < NC; c++) { const iy = Math.floor(c / NX), ix = c % NX; zone[c] = P.zone[(o ? NY - 1 - iy : iy) * NX + ix]; }
  BL.push({ o, p, M: P.M, off: D, zone }); D += SLOTS * P.M;
}

/* ── 읽기: 경기마다 블록별 개수 한 줄 ── */
interface MatchRec { g: number; sc: number[]; own: number; live: number; loose: number; goals: number[][]; restarts: number[][]; S: number[]; }
const recs: MatchRec[] = [];
for (const f of readdirSync(DIR).filter(f => /^part-\d+\.jsonl$/.test(f))) for (const ln of readFileSync(`${DIR}/${f}`, 'utf8').split('\n')) if (ln) { const r = JSON.parse(ln) as MatchRec; if (r.g < MAXG || PILOT) recs.push(r); }
recs.sort((a, b) => a.g - b.g);
const nM = recs.length, rows = new Uint16Array(nM * D), odd = new Uint8Array(nM), syn = mulberry32(777);
const desc = { matches: nM, goals: 0, ownGoals: 0, samples: 0, driveSamples: 0, excluded: 0, loose: 0, liveSec: 0 };
/** 주 라벨 T = 10초의 양성 표본(게임 방향): 분할별 [구역, 골 번호] — 구역별 골 수·예비 확인용 */
const posL: number[][][] = PARTS.map(() => []);
const gridN = new Float64Array(400), gridK = new Float64Array(400);
const binom = (n: number, q: number) => { let k = 0; for (let i = 0; i < n; i++) if (syn() < q) k++; return k; };
recs.forEach((r, mi) => {
  odd[mi] = r.g & 1; desc.goals += r.sc[0] + r.sc[1]; desc.ownGoals += r.own; desc.loose += r.loose; desc.liveSec += r.live / 60;
  const row = rows.subarray(mi * D, (mi + 1) * D), S = r.S;
  const cut = EXCL ? r.restarts.filter(q => EXCL === 'kickoff' ? q[1] === 0 : q[1] > 0) : [];
  for (let i = 0; i < S.length; i += REC) {
    const tick = S[i], cell = S[i + 2], drv = S[i + 3], gd = S[i + 4], ga = S[i + 5];
    if (cut.length && cut.some(q => tick >= q[0] && (q[2] < 0 || tick <= q[2] + 600))) { desc.excluded++; continue; }
    desc.samples++; if (drv > 0) desc.driveSamples++;
    for (const b of BL) {
      const z = b.zone[cell], o = b.off;
      row[o + b.M + z]++; if (drv > 0) row[o + z]++;
      for (let L = 0; L < NL; L++) { const lb = LAB[L]; if (lb.aux ? ga >= 0 && ga <= lb.T : drv > 0 && gd >= 0 && gd <= lb.T) row[o + (2 + L) * b.M + z]++; }
    }
    if (drv > 0) {
      const hit = gd >= 0 && gd <= 600, gi = Math.floor((cell % NX) / 6) + 20 * Math.floor(Math.floor(cell / NX) / 4);
      gridN[gi]++; if (hit) { gridK[gi]++; PARTS.forEach((_, pi) => posL[pi].push([BL[pi].zone[cell], r.g * 100000 + tick + gd])); }
    }
  }
  if (SYN) for (const b of BL) for (let L = 0; L < NL; L++) { const v = tb.partitions[b.p]!.xt.dtmc![LAB[L].key]!, ns = LAB[L].aux ? 1 : 0; for (let z = 0; z < b.M; z++) row[b.off + (2 + L) * b.M + z] = binom(row[b.off + ns * b.M + z], Math.min(1, SYN * v[z])); }
  r.S = [];
});
const tot = new Float64Array(D), totO = new Float64Array(D), totE = new Float64Array(D);
for (let mi = 0; mi < nM; mi++) { const a = odd[mi] ? totO : totE, o = mi * D; for (let d = 0; d < D; d++) a[d] += rows[o + d]; }
for (let d = 0; d < D; d++) tot[d] = totO[d] + totE[d];

/** 10분위(구역을 통째로): 구역을 표 값 오름차순으로 놓고, 그 구역 표본의 누적 가운데가 속한 10분위에 넣는다 */
function binsOf(n: ArrayLike<number>, pred: ArrayLike<number>, M: number) {
  const idx = Array.from({ length: M }, (_, i) => i).sort((a, b) => pred[a] - pred[b] || a - b), bin = new Int8Array(M); let N = 0, cum = 0;
  for (let z = 0; z < M; z++) N += n[z];
  for (const z of idx) { bin[z] = Math.min(9, Math.floor((cum + n[z] / 2) / Math.max(1, N) * 10)); cum += n[z]; }
  return bin;
}

if (PILOT) {
  /* 예비 경기: 계획 3절의 두 가정만 본다 */
  console.log(`예비 ${nM}경기 · 골 ${desc.goals} · 표본 ${desc.samples}(drive 안 ${desc.driveSamples})`);
  let sum = 0;
  PARTS.forEach((p, pi) => {
    const b = BL[pi], n = tot.subarray(b.off, b.off + b.M), bin = binsOf(n, tb.partitions[p]!.xt.dtmc!['10']!, b.M), all = new Set<number>(), low = new Set<number>();
    for (const [z, gid] of posL[pi]) { all.add(gid); if (bin[z] === 0) low.add(gid); }
    let few = 0, fewN = 0, N = 0; for (let z = 0; z < b.M; z++) { N += n[z]; if (n[z] * 18 < NMIN) { few++; fewN += n[z]; } }
    sum += low.size / Math.max(1, all.size);
    console.log(`  ${PART_NAME[p].padEnd(13)} 가장 낮은 10분위에 양성 표본이 걸린 골 ${low.size}/${all.size} = ${(low.size / Math.max(1, all.size) * 100).toFixed(1)}% · 1,800경기로 늘려도 표본 ${NMIN} 미만일 구역 ${few}/${b.M}개(표본의 ${(fewN / N * 100).toFixed(2)}%)`);
  });
  console.log(`  네 분할 평균 몫 ${(sum / 4 * 100).toFixed(1)}% (계획: 1% 미만이면 경기 수를 3,600으로)`);
  process.exit(0);
}

/* ── 지표 ── */
interface Combo { bl: Block; bi: number; m: Model; L: number; pred: Float64Array; keep: number[]; bin: Int8Array; }
const combos: Combo[] = [];
BL.forEach((bl, bi) => { for (const m of MODELS) for (let L = 0; L < NL; L++) {
  const v = tb.partitions[bl.p]!.xt[m]![LAB[L].key]!, pred = Float64Array.from(v, x => Math.min(1 - 1e-9, Math.max(1e-9, x))), ns = LAB[L].aux ? 1 : 0, n = tot.subarray(bl.off + ns * bl.M, bl.off + (ns + 1) * bl.M);
  const keep: number[] = []; for (let z = 0; z < bl.M; z++) if (n[z] >= NMIN) keep.push(z);
  combos.push({ bl, bi, m, L, pred, keep, bin: binsOf(n, pred, bl.M) });
} });
const cix = (o: number, p: Part, m: Model, L: number) => combos.findIndex(c => c.bl.o === o && c.bl.p === p && c.m === m && c.L === L);
const ST = ['rho', 'wr', 'ratio', 'slope', 'icpt', 'ece', 'bs', 'bssRaw', 'rel', 'res', 'unc', 'c', 'bssCor', 'eceCor'] as const, NS = ST.length;
type Stat = typeof ST[number];
const lgt = (x: number) => Math.log(x / (1 - x));
function wpearson(x: number[], y: number[], w: number[]) {
  let sw = 0, mx = 0, my = 0; for (let i = 0; i < x.length; i++) { sw += w[i]; mx += w[i] * x[i]; my += w[i] * y[i]; } mx /= sw; my /= sw;
  let xy = 0, xx = 0, yy = 0; for (let i = 0; i < x.length; i++) { xy += w[i] * (x[i] - mx) * (y[i] - my); xx += w[i] * (x[i] - mx) ** 2; yy += w[i] * (y[i] - my) ** 2; }
  return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : NaN;
}
/** 로짓 회귀 logit P(Y) = a + b·logit(표 값), 구역별로 묶은 자료에 뉴턴법 */
function logitFit(n: ArrayLike<number>, k: ArrayLike<number>, x: Float64Array, M: number, N: number, K: number): [number, number] {
  let a = lgt(Math.min(1 - 1e-9, Math.max(1e-9, K / N))), b = 0;
  for (let it = 0; it < 40; it++) {
    let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
    for (let z = 0; z < M; z++) { if (!n[z]) continue; const mu = 1 / (1 + Math.exp(-(a + b * x[z]))), w = n[z] * mu * (1 - mu), e = k[z] - n[z] * mu; g0 += e; g1 += e * x[z]; h00 += w; h01 += w * x[z]; h11 += w * x[z] * x[z]; }
    const det = h00 * h11 - h01 * h01; if (!(Math.abs(det) > 1e-12)) return [NaN, NaN];
    const da = (h11 * g0 - h01 * g1) / det, db = (h00 * g1 - h01 * g0) / det; a += da; b += db; if (Math.abs(da) + Math.abs(db) < 1e-9) break;
  }
  return [a, b];
}
const LX = new Map<Combo, Float64Array>(); for (const c of combos) LX.set(c, c.pred.map(lgt));
function met(c: Combo, T: Float64Array, O: Float64Array, E: Float64Array, out: Float64Array | number[], at = 0) {
  const M = c.bl.M, o = c.bl.off, ns = LAB[c.L].aux ? 1 : 0, a0 = o + ns * M, k0 = o + (2 + c.L) * M, p = c.pred;
  let N = 0, K = 0, SP = 0, NO = 0, KO = 0, SO = 0, NE = 0;
  for (let z = 0; z < M; z++) { N += T[a0 + z]; K += T[k0 + z]; SP += T[a0 + z] * p[z]; NO += O[a0 + z]; KO += O[k0 + z]; SO += O[a0 + z] * p[z]; NE += E[a0 + z]; }
  const xs: number[] = [], ys: number[] = [], ws: number[] = [];
  for (const z of c.keep) { const n = T[a0 + z]; if (n > 0) { xs.push(p[z]); ys.push(T[k0 + z] / n); ws.push(n); } }
  const [ic, sl] = logitFit(T.subarray(a0, a0 + M), T.subarray(k0, k0 + M), LX.get(c)!, M, N, K), r = K / N, cc = KO / SO, r0 = KO / NO;
  const bn = new Float64Array(10), bk = new Float64Array(10), bp = new Float64Array(10), en = new Float64Array(10), ek = new Float64Array(10), ep = new Float64Array(10);
  let bs = 0, rel = 0, res = 0, bsc = 0, bsr = 0;
  for (let z = 0; z < M; z++) {
    const n = T[a0 + z], k = T[k0 + z], nE = E[a0 + z], kE = E[k0 + z], q = Math.min(1, cc * p[z]), b = c.bin[z];
    bs += k * (1 - p[z]) ** 2 + (n - k) * p[z] ** 2; if (n > 0) { rel += n * (p[z] - k / n) ** 2; res += n * (k / n - r) ** 2; }
    bsc += kE * (1 - q) ** 2 + (nE - kE) * q * q; bsr += kE * (1 - r0) ** 2 + (nE - kE) * r0 * r0;
    bn[b] += n; bk[b] += k; bp[b] += n * p[z]; en[b] += nE; ek[b] += kE; ep[b] += nE * q;
  }
  let ece = 0, ecc = 0; for (let b = 0; b < 10; b++) { ece += Math.abs(bk[b] - bp[b]); ecc += Math.abs(ek[b] - ep[b]); }
  const v = [spearman(xs, ys), wpearson(xs, ys, ws), K / SP, sl, ic, ece / N, bs / N, 1 - bs / N / (r * (1 - r)), rel / N, res / N, r * (1 - r), cc, 1 - bsc / bsr, ecc / NE];
  for (let i = 0; i < NS; i++) out[at + i] = v[i];
  return { N, K, bn, bk, bp };
}
/** 차이 지도용: 게임 방향·DTMC·T = 10초 주 라벨. 구역별 로그비 log(게임 득점률 / (c·표 값)), c는 홀수 경기에서 */
const MAPC = PARTS.map(p => combos[cix(0, p, 'dtmc', 1)]), ZOFF = [0]; for (const c of MAPC) ZOFF.push(ZOFF[ZOFF.length - 1] + c.bl.M);
function zoneLR(T: Float64Array, O: Float64Array, out: Float32Array | Float64Array, at: number, dist: Float32Array | Float64Array, dat: number) {
  MAPC.forEach((c, pi) => {
    const M = c.bl.M, o = c.bl.off, k0 = o + 3 * M; let KO = 0, SO = 0; for (let z = 0; z < M; z++) { KO += O[k0 + z]; SO += O[o + z] * c.pred[z]; }
    const cc = KO / SO, kp = new Set(c.keep); let sw = 0, ss = 0;
    for (let z = 0; z < M; z++) { const n = T[o + z], k = T[k0 + z], v = n > 0 && k > 0 ? Math.log(k / n / (cc * c.pred[z])) : n > 0 ? -Infinity : NaN; out[at + ZOFF[pi] + z] = v; if (kp.has(z) && isFinite(v)) { sw += n; ss += n * v * v; } }
    dist[dat + pi] = Math.sqrt(ss / sw);
  });
}

const UZ = (() => { const c = MAPC[0], M = c.bl.M, sx = new Float64Array(M), sy = new Float64Array(M), sn = new Float64Array(M); for (let cell = 0; cell < NC; cell++) { const z = c.bl.zone[cell]; sx[z] += cell % NX + 0.5; sy[z] += Math.floor(cell / NX) + 0.5; sn[z]++; } return REG.map(r => Array.from({ length: M }, (_, z) => z).filter(z => r.f(sx[z] / sn[z], sy[z] / sn[z]))); })();
function regionLR(T: Float64Array, O: Float64Array, out: Float32Array | Float64Array, at: number) {
  const c = MAPC[0], M = c.bl.M, o = c.bl.off, k0 = o + 3 * M; let KO = 0, SO = 0; for (let z = 0; z < M; z++) { KO += O[k0 + z]; SO += O[o + z] * c.pred[z]; }
  UZ.forEach((zs, r) => { let k = 0, e = 0; for (const z of zs) { k += T[k0 + z]; e += T[o + z] * c.pred[z]; } out[at + r] = e > 0 ? Math.log(k / (KO / SO * e)) : NaN; });
}
const nc = combos.length, point = new Float64Array(nc * NS), curve: { n: number[]; obs: number[]; pred: number[] }[] = [], NK: [number, number][] = [];
combos.forEach((c, i) => { const r = met(c, tot, totO, totE, point, i * NS); NK.push([r.N, r.K]); curve.push({ n: [...r.bn], obs: [...r.bk].map((k, b) => k / r.bn[b]), pred: [...r.bp].map((s, b) => s / r.bn[b]) }); });
const NZ = ZOFF[4], lrP = new Float64Array(NZ), distP = new Float64Array(4); zoneLR(tot, totO, lrP, 0, distP, 0);
const NR = REG.length, regP = new Float64Array(NR), regB = new Float32Array(B * NR); regionLR(tot, totO, regP, 0);

/* ── 경기 단위 부트스트랩 ── */
const boot = new Float32Array(B * nc * NS), lrB = new Float32Array(B * NZ), distB = new Float32Array(B * 4), rb = mulberry32(20261224);
{
  const w = new Uint16Array(nM), aO = new Float64Array(D), aE = new Float64Array(D), aT = new Float64Array(D), tmp = new Float64Array(NS), t0 = Date.now();
  for (let b = 0; b < B; b++) {
    w.fill(0); for (let i = 0; i < nM; i++) w[Math.floor(rb() * nM)]++;
    aO.fill(0); aE.fill(0);
    for (let mi = 0; mi < nM; mi++) { const wt = w[mi]; if (!wt) continue; const a = odd[mi] ? aO : aE, o = mi * D; for (let d = 0; d < D; d++) a[d] += wt * rows[o + d]; }
    for (let d = 0; d < D; d++) aT[d] = aO[d] + aE[d];
    for (let i = 0; i < nc; i++) { met(combos[i], aT, aO, aE, tmp); boot.set(tmp, (b * nc + i) * NS); }
    zoneLR(aT, aO, lrB, b * NZ, distB, b * 4); regionLR(aT, aO, regB, b * NR);
  }
  console.log(`부트스트랩 ${B}번 · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
const pct = pctl;
const si = (s: Stat) => ST.indexOf(s);
const P = (i: number, s: Stat) => point[i * NS + si(s)];
const BS = (i: number, s: Stat) => { const v = new Array<number>(B), k = si(s); for (let b = 0; b < B; b++) v[b] = boot[(b * nc + i) * NS + k]; return v; };
const CI = (i: number, s: Stat) => pct(BS(i, s));
const diffCI = (i: number, j: number, s: Stat) => { const a = BS(i, s), b = BS(j, s); return { d: P(i, s) - P(j, s), ci: pct(a.map((x, q) => x - b[q])) }; };

/* ── 결과 정리 ── */
const f2 = (x: number) => Number.isNaN(x) ? '–' : x.toFixed(2), f3 = (x: number) => Number.isNaN(x) ? '–' : x.toFixed(3), pc = (x: number, d = 2) => (x * 100).toFixed(d) + '%';
const ci2 = (c: [number, number], f = f2) => `[${f(c[0])}, ${f(c[1])}]`;
const md: string[] = [], T10 = 1;
const meta = (() => { try { return JSON.parse(readFileSync(`${DIR}/meta.json`, 'utf8')); } catch { return {}; } })();
md.push(`# xT 이식 연구 — 결과 표 (${DIR})`, '',
  `- 경기 ${nM} · 골 ${desc.goals}(경기당 ${(desc.goals / nM).toFixed(2)}, 그중 자책골 ${desc.ownGoals}) · 표본 ${desc.samples}(경기당 ${(desc.samples / nM).toFixed(0)}) · 그중 drive 안 ${desc.driveSamples}(${pc(desc.driveSamples / desc.samples, 1)})${EXCL ? ` · 뺀 표본 ${desc.excluded}(${EXCL} 뒤 10초)` : ''}`,
  `- 시뮬 커밋 ${meta.fixed ?? '?'}(HEAD ${String(meta.head ?? '?').slice(0, 7)}, 고정 커밋과 같은가 ${meta.sameAsFixed}) · 부트스트랩 ${B}번(경기 단위) · 구역 표본 하한 ${NMIN}${SYN ? ` · **가짜 라벨(표 값 × ${SYN}) — 도구 검산용**` : ''}`,
  `- 주 라벨 = 같은 drive에서 T초 안 득점(표본은 drive 안의 것만) · 보조 라벨 = drive와 상관없이 T초 안 득점(표본 전부). 구간은 95% 백분위.`, '');
const baseRate = (L: number) => { const [N, K] = NK[cix(0, 'uniform', 'dtmc', L)]; return K / N; };
md.push('## 기준 득점률(게임)', '', '| 라벨 | 표본 | 양성 | 득점률 |', '|---|---|---|---|', ...LAB.map((l, L) => { const [N, K] = NK[cix(0, 'uniform', 'dtmc', L)]; return `| ${l.name} | ${N} | ${K} | ${pc(K / N, 3)} |`; }), '');
function table(o: number, L: number, full: boolean) {
  const h = full ? '| 분할 | 모델 | 스피어만 [구간] | 뺀 구역 | 가중 피어슨 | 관측/예측 비 [구간] | 로짓 기울기 [구간] | 절편 | ECE | Brier | BSS(보정 전) [구간] | 신뢰도 | 분해능 | 불확실성 | c | BSS(크기 보정 뒤) [구간] | ECE(보정 뒤) |' : '| 분할 | 모델 | 스피어만 [구간] | 뺀 구역 | 관측/예측 비 [구간] | 로짓 기울기 | BSS(보정 전) [구간] | BSS(크기 보정 뒤) [구간] |';
  const out = [h, h.replace(/[^|]+/g, '---')];
  for (const p of PARTS) for (const m of MODELS) {
    const i = cix(o, p, m, L), c = combos[i], ex = `${c.bl.M - c.keep.length}/${c.bl.M}`;
    out.push(full
      ? `| ${PART_NAME[p]} | ${MODEL_NAME[m]} | ${f2(P(i, 'rho'))} ${ci2(CI(i, 'rho'))} | ${ex} | ${f2(P(i, 'wr'))} | ${f2(P(i, 'ratio'))} ${ci2(CI(i, 'ratio'))} | ${f2(P(i, 'slope'))} ${ci2(CI(i, 'slope'))} | ${f2(P(i, 'icpt'))} | ${pc(P(i, 'ece'), 3)} | ${P(i, 'bs').toFixed(5)} | ${f3(P(i, 'bssRaw'))} ${ci2(CI(i, 'bssRaw'), f3)} | ${P(i, 'rel').toExponential(2)} | ${P(i, 'res').toExponential(2)} | ${P(i, 'unc').toFixed(5)} | ${f2(P(i, 'c'))} | ${f3(P(i, 'bssCor'))} ${ci2(CI(i, 'bssCor'), f3)} | ${pc(P(i, 'eceCor'), 3)} |`
      : `| ${PART_NAME[p]} | ${MODEL_NAME[m]} | ${f2(P(i, 'rho'))} ${ci2(CI(i, 'rho'))} | ${ex} | ${f2(P(i, 'ratio'))} ${ci2(CI(i, 'ratio'))} | ${f2(P(i, 'slope'))} | ${f3(P(i, 'bssRaw'))} ${ci2(CI(i, 'bssRaw'), f3)} | ${f3(P(i, 'bssCor'))} ${ci2(CI(i, 'bssCor'), f3)} |`);
  }
  return out;
}
md.push('## 1. 주 분석 — 주 라벨 T = 10초, 게임이 쓰는 방향', '', ...table(0, 1, true), '');
for (const L of [0, 2, 3]) md.push(`## 1-${LAB[L].name}. 주 라벨 T = ${LAB[L].name}`, '', ...table(0, L, false), '');
md.push('## 2. 표를 위아래로 뒤집은 경우 — 주 라벨 T = 10초', '', ...table(1, 1, false), '');
for (const L of [5, 4, 6]) md.push(`## 3. 보조 라벨(drive 무관) T = ${LAB[L].name}`, '', ...table(0, L, false), '');

/* 비교: 분할 쌍 × 모델 (T = 10초 주 라벨). 미리 정한 주 비교는 DTMC의 Threat Grid − Uniform 하나 */
const contrasts: { m: Model; a: Part; b: Part; rho: { d: number; ci: [number, number] }; bss: { d: number; ci: [number, number] }; primary: boolean }[] = [];
for (const m of MODELS) for (let x = PARTS.length - 1; x >= 0; x--) for (let y = 0; y < x; y++) { const a = PARTS[x], b = PARTS[y], i = cix(0, a, m, T10), j = cix(0, b, m, T10); contrasts.push({ m, a, b, rho: diffCI(i, j, 'rho'), bss: diffCI(i, j, 'bssCor'), primary: m === 'dtmc' && a === 'threat' && b === 'uniform' }); }
md.push('## 4. 분할끼리의 차이 (T = 10초 주 라벨, 같은 재표본에서의 차이)', '', '| 모델 | 비교 | 스피어만 차이 [구간] | BSS(보정 뒤) 차이 [구간] | 구분 |', '|---|---|---|---|---|',
  ...contrasts.map(c => `| ${MODEL_NAME[c.m]} | ${PART_NAME[c.a]} − ${PART_NAME[c.b]} | ${f2(c.rho.d)} ${ci2(c.rho.ci)} | ${f3(c.bss.d)} ${ci2(c.bss.ci, f3)} | ${c.primary ? '**주 비교**' : '탐색'} |`), '');
/* H5: 모델 폭(분할을 고정했을 때 모델 셋의 최대 − 최소, 네 분할 평균) 대 분할 폭(모델을 고정했을 때 분할 넷의 최대 − 최소, 세 모델 평균) */
const h5 = (get: (i: number) => number) => { let A = 0, Bv = 0; for (const p of PARTS) { const v = MODELS.map(m => get(cix(0, p, m, T10))); A += (Math.max(...v) - Math.min(...v)) / 4; } for (const m of MODELS) { const v = PARTS.map(p => get(cix(0, p, m, T10))); Bv += (Math.max(...v) - Math.min(...v)) / 3; } return [A, Bv]; };
const h5p = h5(i => P(i, 'rho')), h5b: number[][] = []; for (let b = 0; b < B; b++) h5b.push(h5(i => boot[(b * nc + i) * NS]));
const h5ci = { model: pct(h5b.map(v => v[0])), part: pct(h5b.map(v => v[1])), diff: pct(h5b.map(v => v[1] - v[0])) };
md.push('## 5. 모델 폭과 분할 폭 (스피어만, T = 10초 주 라벨)', '', `- 모델 폭(같은 분할 안 모델 셋의 최대 − 최소, 네 분할 평균): ${f3(h5p[0])} ${ci2(h5ci.model, f3)}`, `- 분할 폭(같은 모델 안 분할 넷의 최대 − 최소, 세 모델 평균): ${f3(h5p[1])} ${ci2(h5ci.part, f3)}`, `- 분할 폭 − 모델 폭: ${f3(h5p[1] - h5p[0])} ${ci2(h5ci.diff, f3)}`, '');

/* 가설 판정 — 규칙은 실행 전에 정했다(계획 1절·'계획과 달라진 점') */
const c12 = PARTS.flatMap(p => MODELS.map(m => ({ p, m, i: cix(0, p, m, T10) })));
const tag = (p: Part, m: Model) => `${PART_NAME[p]}·${MODEL_NAME[m]}`;
const h1 = c12.map(x => { const ci = CI(x.i, 'rho'); return { ...x, v: ci[0] >= 0.5 ? '지지' : ci[1] < 0.5 ? '기각' : '판단 불가' }; });
const h2 = c12.map(x => { const r = CI(x.i, 'ratio'), s = CI(x.i, 'bssRaw'); return { ...x, v: r[0] > 1 && s[0] <= 0 ? '지지' : r[1] < 1 || s[0] > 0 ? '반대' : '판단 불가' }; });
const h3 = c12.map(x => { const s = CI(x.i, 'bssCor'); return { ...x, v: s[0] > 0 ? '지지' : s[1] < 0 ? '기각' : '판단 불가' }; });
const cnt = (a: { v: string }[]) => { const o: Record<string, number> = {}; for (const x of a) o[x.v] = (o[x.v] ?? 0) + 1; return Object.entries(o).map(([k, n]) => `${k} ${n}`).join(' · '); };
const list = (a: { p: Part; m: Model; v: string }[], v: string) => a.filter(x => x.v === v).map(x => tag(x.p, x.m)).join(', ') || '없음';
const prim = contrasts.find(c => c.primary)!;
md.push('## 6. 가설별 판정 (규칙대로만)', '',
  `- **H1** (스피어만 ≥ 0.5, 조합마다: 구간 아래 끝 ≥ 0.5면 지지 · 위 끝 < 0.5면 기각 · 그 밖은 판단 불가): ${cnt(h1)}. 기각: ${list(h1, '기각')}. 판단 불가: ${list(h1, '판단 불가')}.`,
  `- **H2** (관측/예측 비 구간이 1보다 위이고 보정 전 BSS 구간의 아래 끝 ≤ 0이면 지지 · 비 구간이 1 아래이거나 보정 전 BSS 구간이 0보다 위면 반대): ${cnt(h2)}. 반대: ${list(h2, '반대')}. 판단 불가: ${list(h2, '판단 불가')}.`,
  `- **H3** (크기 보정 뒤 BSS 구간 아래 끝 > 0이면 지지 · 위 끝 < 0이면 기각): ${cnt(h3)}. 기각: ${list(h3, '기각')}. 판단 불가: ${list(h3, '판단 불가')}.`,
  `- **H4** 주 비교(DTMC, Threat Grid − Uniform 스피어만 차이): ${f2(prim.rho.d)} ${ci2(prim.rho.ci)} → ${prim.rho.ci[0] > 0 ? '지지' : '지지되지 않음'}. 데이터 분할 셋 대 Uniform(모델 3 × 분할 3 = 9개 비교) 가운데 구간이 0보다 위인 것 ${contrasts.filter(c => c.b === 'uniform' && c.rho.ci[0] > 0).length}개, 0보다 아래인 것 ${contrasts.filter(c => c.b === 'uniform' && c.rho.ci[1] < 0).length}개. 셋 가운데 스피어만이 가장 높은 분할: ${MODELS.map(m => `${MODEL_NAME[m]} → ${PART_NAME[(['quadtree', 'tree', 'threat'] as Part[]).sort((a, b) => P(cix(0, b, m, T10), 'rho') - P(cix(0, a, m, T10), 'rho'))[0]]}`).join(', ')}.`,
  `- **H5** (분할 폭 − 모델 폭의 구간 아래 끝 > 0이면 지지 · 위 끝 < 0이면 지지되지 않음): ${f3(h5p[1] - h5p[0])} ${ci2(h5ci.diff, f3)} → ${h5ci.diff[0] > 0 ? '지지' : h5ci.diff[1] < 0 ? '지지되지 않음' : '판단 불가'}.`, '');

/* 보정 곡선 (T = 10초 주 라벨): 10분위별 평균 예측값 대 관측 득점률 */
md.push('## 7. 보정 곡선 — 10분위(구역 통째)별 평균 표 값 → 관측 득점률 (T = 10초 주 라벨)', '');
for (const p of PARTS) { md.push(`**${PART_NAME[p]}**`, '', '| 분위 | ' + MODELS.map(m => `${MODEL_NAME[m]} 표본 | 표 값 | 관측 | 비`).join(' | ') + ' |', '|---|' + MODELS.map(() => '---|---|---|---').join('|') + '|'); for (let b = 0; b < 10; b++) md.push(`| ${b + 1} | ` + MODELS.map(m => { const c = curve[cix(0, p, m, T10)]; return c.n[b] ? `${c.n[b]} | ${pc(c.pred[b], 3)} | ${pc(c.obs[b], 3)} | ${f2(c.obs[b] / c.pred[b])}` : '0 | – | – | –'; }).join(' | ') + ' |'); md.push(''); }

/* 구역 표와 차이 지도 */
interface ZRow { z: number; cx: number; cy: number; cells: number; n: number; k: number; goals: number; rate: number; xt: number; lr: number; lo: number; hi: number; keep: boolean; sig: boolean; }
const zrows: ZRow[][] = MAPC.map((c, pi) => {
  const M = c.bl.M, o = c.bl.off, sx = new Float64Array(M), sy = new Float64Array(M), sn = new Float64Array(M), gs: Set<number>[] = Array.from({ length: M }, () => new Set<number>()), kp = new Set(c.keep);
  for (let cell = 0; cell < NC; cell++) { const z = c.bl.zone[cell]; sx[z] += cell % NX + 0.5; sy[z] += Math.floor(cell / NX) + 0.5; sn[z]++; }
  for (const [z, gid] of posL[pi]) gs[z].add(gid);
  return Array.from({ length: M }, (_, z) => {
    const v = new Array<number>(B); for (let b = 0; b < B; b++) v[b] = lrB[b * NZ + ZOFF[pi] + z];
    const [lo, hi] = pct(v), n = tot[o + z], k = tot[o + 3 * M + z], keep = kp.has(z) && k > 0;
    return { z, cx: sx[z] / sn[z], cy: sy[z] / sn[z], cells: sn[z], n, k, goals: gs[z].size, rate: n ? k / n : NaN, xt: c.pred[z], lr: lrP[ZOFF[pi] + z], lo, hi, keep, sig: keep && gs[z].size >= GMIN && (lo > 0 || hi < 0) };
  });
});
const cMap = MAPC.map(c => P(combos.indexOf(c), 'c'));
md.push('## 8. 게임 표와 실제 표가 가장 다른 구역 (DTMC · T = 10초 주 라벨, 로그비 = ln(게임 득점률 / (c × 표 값)))', '',
  `전체 거리(표본 가중 로그비 RMSE): ` + PARTS.map((p, pi) => `${PART_NAME[p]} ${f3(distP[pi])} ${ci2(pct(Array.from({ length: B }, (_, b) => distB[b * 4 + pi])), f3)}`).join(' · '), '');
PARTS.forEach((p, pi) => {
  const zr = zrows[pi], sig = zr.filter(r => r.sig).sort((a, b) => Math.abs(b.lr) - Math.abs(a.lr));
  md.push(`**${PART_NAME[p]}** — c = ${f2(cMap[pi])} · 견준 구역 ${zr.filter(r => r.keep).length}/${zr.length}개(표본 ${NMIN} 미만이거나 골 0인 구역 제외) · 구간이 0을 벗어나고 골이 ${GMIN}개 이상 걸린 구역 ${sig.length}개(게임에서 더 위험 ${sig.filter(r => r.lr > 0).length} · 덜 위험 ${sig.filter(r => r.lr < 0).length})`, '',
    '| 구역 | 가운데(x, y 야드) | 넓이(칸) | 게임 득점률 | 표 값 | c × 표 값 | 로그비 [구간] | 배 | 표본 | 양성 표본 | 골 |', '|---|---|---|---|---|---|---|---|---|---|---|',
    ...sig.slice(0, 10).map(r => `| ${r.z} | (${r.cx.toFixed(0)}, ${r.cy.toFixed(0)}) | ${r.cells} | ${pc(r.rate, 3)} | ${pc(r.xt, 3)} | ${pc(r.xt * cMap[pi], 3)} | ${f2(r.lr)} ${ci2([r.lo, r.hi])} | ×${Math.exp(r.lr).toFixed(2)} | ${r.n} | ${r.k} | ${r.goals} |`), '');
});

/* ── SVG ── */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const FONT = `font-family="'Malgun Gothic','Apple SD Gothic Neo',sans-serif"`, INK = '#1f1f1f', INK2 = '#666', LINE = '#3a3a3a';
/** 갈래 색(파랑 ↔ 빨강, 가운데 회색): 배(게임/실제)의 구간 7개 */
const DIV = [{ hi: 1 / 3, c: '#0f4a96', t: '⅓배 미만' }, { hi: 0.5, c: '#338ced', t: '⅓~½배' }, { hi: 0.8, c: '#9dc8f7', t: '½~0.8배' }, { hi: 1.25, c: '#efefef', t: '0.8~1.25배' }, { hi: 2, c: '#f4b6a8', t: '1.25~2배' }, { hi: 3, c: '#e2604a', t: '2~3배' }, { hi: Infinity, c: '#a3261a', t: '3배 넘게' }];
const GREY = '#bdbdbd', divCol = (lr: number) => DIV.find(d => Math.exp(lr) < d.hi)!.c;
function pitch(S: number) {
  const l = (x1: number, y1: number, x2: number, y2: number) => `M${x1 * S} ${y1 * S}L${x2 * S} ${y2 * S}`;
  return `<path d="${l(60, 0, 60, 80)}M0 ${18 * S}h${18 * S}v${44 * S}h${-18 * S}M0 ${30 * S}h${6 * S}v${20 * S}h${-6 * S}M${120 * S} ${18 * S}h${-18 * S}v${44 * S}h${18 * S}M${120 * S} ${30 * S}h${-6 * S}v${20 * S}h${6 * S}" fill="none" stroke="${LINE}" stroke-width="1.2" opacity=".75"/><circle cx="${60 * S}" cy="${40 * S}" r="${10 * S}" fill="none" stroke="${LINE}" stroke-width="1.2" opacity=".75"/><rect x="0" y="0" width="${120 * S}" height="${80 * S}" fill="none" stroke="${LINE}" stroke-width="1.5"/><rect x="${120 * S}" y="${36 * S}" width="5" height="${8 * S}" fill="none" stroke="${LINE}" stroke-width="1.5"/>`;
}
function zonePanel(pi: number, S: number) {
  const c = MAPC[pi], zr = zrows[pi], zone = c.bl.zone, rects: string[][] = zr.map(() => []); let border = '';
  for (let iy = 0; iy < NY; iy++) for (let ix = 0; ix < NX;) { const z = zone[iy * NX + ix]; let j = ix; while (j + 1 < NX && zone[iy * NX + j + 1] === z) j++; rects[z].push(`<rect x="${ix * S}" y="${iy * S}" width="${(j - ix + 1) * S}" height="${S}"/>`); ix = j + 1; }
  for (let iy = 0; iy < NY; iy++) for (let ix = 0; ix < NX; ix++) { const z = zone[iy * NX + ix]; if (ix + 1 < NX && zone[iy * NX + ix + 1] !== z) border += `M${(ix + 1) * S} ${iy * S}v${S}`; if (iy + 1 < NY && zone[(iy + 1) * NX + ix] !== z) border += `M${ix * S} ${(iy + 1) * S}h${S}`; }
  let g = '';
  for (const r of zr) {
    const fill = r.keep ? divCol(r.lr) : GREY, tip = `${PART_NAME[c.bl.p]} 구역 ${r.z} · 가운데 (${r.cx.toFixed(0)}, ${r.cy.toFixed(0)})야드\n게임 ${r.n ? pc(r.rate, 3) : '–'} · 표 ${pc(r.xt, 3)} × c ${f2(cMap[pi])}\n` + (r.keep ? `게임/실제 ×${Math.exp(r.lr).toFixed(2)} (구간 ×${Math.exp(r.lo).toFixed(2)}~×${Math.exp(r.hi).toFixed(2)})` : `견주지 않음(표본 ${r.n} · 양성 ${r.k})`) + `\n표본 ${r.n} · 골 ${r.goals}`;
    g += `<g fill="${fill}"><title>${esc(tip)}</title>${rects[r.z].join('')}${r.keep && !r.sig ? `<g fill="url(#hatch)">${rects[r.z].join('')}</g>` : ''}</g>`;
  }
  return `<g shape-rendering="crispEdges">${g}</g><path d="${border}" stroke="#fff" stroke-width="1" fill="none" shape-rendering="crispEdges"/>${pitch(S)}`;
}
function svgDiff() {
  const S = 4, PW = 120 * S, PH = 80 * S, GX = 44, GY = 58, W = 28 + 2 * PW + GX + 28, H = 112 + 2 * PH + GY + 86; let o = '';
  PARTS.forEach((p, pi) => { const x = 28 + (pi % 2) * (PW + GX), y = 112 + Math.floor(pi / 2) * (PH + GY), zr = zrows[pi];
    o += `<text x="${x}" y="${y - 12}" font-size="15" font-weight="600" fill="${INK}">${PART_NAME[p]}</text><text x="${x + PW}" y="${y - 12}" font-size="12" fill="${INK2}" text-anchor="end">구역 ${zr.length}개 중 ${zr.filter(r => r.keep).length}개 견줌 · c = ${f2(cMap[pi])} · 전체 거리 ${f3(distP[pi])}</text><g transform="translate(${x} ${y})">${zonePanel(pi, S)}</g>`; });
  const ly = 112 + 2 * PH + GY + 6; let lg = '', lx = 28;
  for (const d of DIV) { lg += `<rect x="${lx}" y="${ly}" width="26" height="14" fill="${d.c}" stroke="#999" stroke-width=".5"/><text x="${lx + 31}" y="${ly + 11.5}" font-size="12" fill="${INK}">${d.t}</text>`; lx += 31 + d.t.length * 9.2 + 16; }
  lg += `<rect x="28" y="${ly + 26}" width="26" height="14" fill="#efefef" stroke="#999" stroke-width=".5"/><rect x="28" y="${ly + 26}" width="26" height="14" fill="url(#hatch)"/><text x="59" y="${ly + 37.5}" font-size="12" fill="${INK}">빗금: 95% 구간이 1배(차이 없음)를 포함하거나 걸린 골이 ${GMIN}개 미만</text><rect x="470" y="${ly + 26}" width="26" height="14" fill="${GREY}" stroke="#999" stroke-width=".5"/><text x="501" y="${ly + 37.5}" font-size="12" fill="${INK}">회색: 견주지 않음(표본 ${NMIN} 미만이거나 골 0)</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" ${FONT}><defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1.4" height="6" fill="#000" opacity=".38"/></pattern></defs><rect width="${W}" height="${H}" fill="#fff"/>
<text x="28" y="30" font-size="18" font-weight="700" fill="${INK}">게임에서 센 득점률은 실제 축구 표와 어디서 다른가</text>
<text x="28" y="52" font-size="12.5" fill="${INK2}">구역별 (게임 득점률) ÷ (c × 실제 표 값) — DTMC · 같은 drive에서 10초 안 득점 · ${nM}경기 · 골 ${desc.goals}개. 붉을수록 게임에서 더 위험, 푸를수록 덜 위험.</text>
<text x="28" y="70" font-size="12.5" fill="${INK2}">c는 전체 크기 차이를 뺀 상수(분할마다). 공격 방향 → (오른쪽 골문). 좌표는 120 × 80야드.${SYN ? ' ※ 가짜 라벨(도구 검산용)' : ''}</text>${o}${lg}</svg>`;
}
/** 순서 색(파랑 한 색, 밝음 → 어두움): 6 × 4야드 격자의 게임 득점률 */
const SEQ = [{ hi: 0.0025, c: '#e4f0fe', t: '0.25% 미만' }, { hi: 0.005, c: '#b6d5f8', t: '0.25~0.5%' }, { hi: 0.01, c: '#84b9f3', t: '0.5~1%' }, { hi: 0.02, c: '#519ced', t: '1~2%' }, { hi: 0.04, c: '#257de0', t: '2~4%' }, { hi: 0.08, c: '#1757ac', t: '4~8%' }, { hi: Infinity, c: '#0e3d7e', t: '8% 넘게' }];
function svgGrid() {
  const S = 6, PW = 120 * S, PH = 80 * S, W = PW + 56, H = PH + 150; let g = '';
  for (let gy = 0; gy < 20; gy++) for (let gx = 0; gx < 20; gx++) { const i = gx + 20 * gy, n = gridN[i], k = gridK[i], ok = n >= NMIN, r = k / n;
    g += `<rect x="${gx * 6 * S + 1}" y="${gy * 4 * S + 1}" width="${6 * S - 2}" height="${4 * S - 2}" fill="${ok ? SEQ.find(d => r < d.hi)!.c : GREY}"><title>${esc(`x ${gx * 6}~${gx * 6 + 6} · y ${gy * 4}~${gy * 4 + 4}야드\n득점률 ${n ? pc(r, 3) : '–'} · 표본 ${n} · 양성 ${k}`)}</title></rect>`; }
  let lg = '', lx = 28; const ly = 84 + PH + 14;
  for (const d of SEQ) { lg += `<rect x="${lx}" y="${ly}" width="26" height="14" fill="${d.c}" stroke="#999" stroke-width=".5"/><text x="${lx + 31}" y="${ly + 11.5}" font-size="12" fill="${INK}">${d.t}</text>`; lx += 31 + d.t.length * 7.4 + 18; }
  lg += `<rect x="28" y="${ly + 24}" width="26" height="14" fill="${GREY}" stroke="#999" stroke-width=".5"/><text x="59" y="${ly + 35.5}" font-size="12" fill="${INK}">회색: 표본 ${NMIN} 미만</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" ${FONT}><rect width="${W}" height="${H}" fill="#fff"/>
<text x="28" y="30" font-size="18" font-weight="700" fill="${INK}">게임 득점률 지도 — 분할과 무관한 6 × 4야드 격자</text>
<text x="28" y="52" font-size="12.5" fill="${INK2}">그 칸에서 공을 가진 뒤 같은 drive에서 10초 안에 골을 넣은 비율 · ${nM}경기 · 골 ${desc.goals}개 · 공격 방향 →${SYN ? ' ※ 가짜 라벨(도구 검산용)' : ''}</text>
<g transform="translate(28 72)">${g}${pitch(S)}</g>${lg}</svg>`;
}
const SER = [{ m: 'dtmc' as Model, c: '#257de0' }, { m: 'smp' as Model, c: '#f47230' }, { m: 'tf' as Model, c: '#00b894' }];
function svgCal() {
  const PW = 300, PH = 300, GX = 64, W = 60 + 4 * PW + 3 * GX + 24, H = 118 + PH + 64, lo = -4, hi = 0, sx = (v: number) => (Math.log10(Math.max(v, 1e-4)) - lo) / (hi - lo) * PW, sy = (v: number) => PH - (Math.log10(Math.max(v, 1e-4)) - lo) / (hi - lo) * PH; let o = '';
  PARTS.forEach((p, pi) => { const x = 60 + pi * (PW + GX), y = 118; let g = '';
    for (let e = lo; e <= hi; e++) { const t = 10 ** e, lab = (t * 100) + '%'; g += `<path d="M${sx(t)} 0V${PH}M0 ${sy(t)}H${PW}" stroke="#e6e6e6" stroke-width="1"/><text x="${sx(t)}" y="${PH + 16}" font-size="11" fill="${INK2}" text-anchor="middle">${lab}</text><text x="-6" y="${sy(t) + 4}" font-size="11" fill="${INK2}" text-anchor="end">${lab}</text>`; }
    g += `<path d="M0 ${PH}L${PW} 0" stroke="#8a8a8a" stroke-width="1.2" stroke-dasharray="5 4"/><text x="${PW - 6}" y="16" font-size="11" fill="${INK2}" text-anchor="end">관측 = 표 값</text>`;
    for (const s of SER) { const c = curve[cix(0, p, s.m, T10)], pts = c.n.map((n, b) => n > 0 ? [sx(c.pred[b]), sy(c.obs[b]), c.pred[b], c.obs[b], n] : null).filter(Boolean) as number[][];
      g += `<path d="${pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('')}" fill="none" stroke="${s.c}" stroke-width="2"/>` + pts.map(q => `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="4" fill="${s.c}" stroke="#fff" stroke-width="2"><title>${esc(`${PART_NAME[p]} · ${MODEL_NAME[s.m]}\n표 값 ${pc(q[2], 3)} → 관측 ${pc(q[3], 3)} (×${(q[3] / q[2]).toFixed(2)})\n표본 ${q[4]}`)}</title></circle>`).join(''); }
    o += `<text x="${x}" y="${y - 12}" font-size="14" font-weight="600" fill="${INK}">${PART_NAME[p]}</text><g transform="translate(${x} ${y})">${g}<rect width="${PW}" height="${PH}" fill="none" stroke="#bbb"/></g>`; });
  let lg = '', lx = 60; for (const s of SER) { lg += `<path d="M${lx} 76h22" stroke="${s.c}" stroke-width="2"/><circle cx="${lx + 11}" cy="76" r="4" fill="${s.c}" stroke="#fff" stroke-width="2"/><text x="${lx + 28}" y="80" font-size="12" fill="${INK}">${MODEL_NAME[s.m]}</text>`; lx += 40 + MODEL_NAME[s.m].length * 7.4 + 22; }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" ${FONT}><rect width="${W}" height="${H}" fill="#fff"/>
<text x="60" y="30" font-size="18" font-weight="700" fill="${INK}">보정 곡선 — 표가 말한 확률만큼 게임에서 골이 나는가</text>
<text x="60" y="50" font-size="12.5" fill="${INK2}">10분위(구역 통째)별 평균 표 값(가로) 대 관측 득점률(세로) · 같은 drive 10초 안 득점 · 두 축 모두 로그${SYN ? ' ※ 가짜 라벨(도구 검산용)' : ''}</text>${lg}${o}
<text x="${60 + (4 * PW + 3 * GX) / 2}" y="${118 + PH + 44}" font-size="12" fill="${INK2}" text-anchor="middle">평균 표 값(실제 축구 기준 10초 안 득점 확률)</text></svg>`;
}

mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/map-diff.svg`, svgDiff()); writeFileSync(`${OUT}/map-grid.svg`, svgGrid()); writeFileSync(`${OUT}/calibration.svg`, svgCal());
writeFileSync(`${OUT}/report.md`, md.join('\n'));
const res = {
  dir: DIR, meta, desc, B, NMIN, synthetic: SYN, excl: EXCL, labels: LAB.map(l => l.name), baseRates: LAB.map((_, L) => baseRate(L)),
  combos: combos.map((c, i) => ({ flip: c.bl.o, part: c.bl.p, model: c.m, label: LAB[c.L].name, zones: c.bl.M, kept: c.keep.length, N: NK[i][0], K: NK[i][1], ...Object.fromEntries(ST.map(s => [s, P(i, s)])), ci: Object.fromEntries((['rho', 'wr', 'ratio', 'slope', 'ece', 'bssRaw', 'bssCor'] as Stat[]).map(s => [s, CI(i, s)])), curve: c.L === T10 ? curve[i] : undefined })),
  contrasts, h5: { model: h5p[0], part: h5p[1], ci: h5ci }, verdicts: { h1, h2, h3 }, dist: PARTS.map((p, pi) => ({ part: p, rmse: distP[pi], ci: pct(Array.from({ length: B }, (_, b) => distB[b * 4 + pi])), c: cMap[pi] })),
  zones: PARTS.map((p, pi) => ({ part: p, rows: zrows[pi] })), grid: { n: [...gridN], k: [...gridK] },
};
writeFileSync(`${OUT}/results.json`, JSON.stringify(res));
{ /* 변형 비교용: 재표본별 거리·스피어만(DTMC · T = 10초)·c·영역 로그비 */
  const mi = MAPC.map(c => combos.indexOf(c)), r3 = (x: number) => Math.round(x * 1e4) / 1e4, rows2 = (f: (b: number) => number[]) => Array.from({ length: B }, (_, b) => f(b).map(r3));
  writeFileSync(`${OUT}/boot.json`, JSON.stringify({ name: DIR, goals: desc.goals, matches: nM, point: { dist: [...distP], rho: mi.map(i => P(i, 'rho')), c: [P(mi[0], 'c')], reg: [...regP] },
    boot: { dist: rows2(b => PARTS.map((_, pi) => distB[b * 4 + pi])), rho: rows2(b => mi.map(i => boot[(b * nc + i) * NS])), c: rows2(b => [boot[(b * nc + mi[0]) * NS + si('c')]]), reg: rows2(b => REG.map((_, r) => regB[b * NR + r])) } })); }
md.push('## 9. 영역별 로그비 (Uniform · DTMC · T = 10초 주 라벨)', '', '| 영역 | 구역 수 | 로그비 [구간] | 배 |', '|---|---|---|---|', ...REG.map((r, i) => `| ${r.name} | ${UZ[i].length} | ${f2(regP[i])} ${ci2(pct(Array.from({ length: B }, (_, b) => regB[b * NR + i])))} | ×${Math.exp(regP[i]).toFixed(2)} |`), '');
writeFileSync(`${OUT}/report.md`, md.join('\n'));
console.log(md.slice(0, 5).join('\n')); console.log(`→ ${OUT}/report.md · results.json · map-diff.svg · map-grid.svg · calibration.svg`);
