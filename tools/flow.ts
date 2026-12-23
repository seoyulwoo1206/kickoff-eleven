/* 체감 벤치: 사람처럼 조작하는 간단한 컨트롤러가 KOR(사람)로 AI와 경기를 뛰며 패스·슛·수비 체감 지표를 잰다.
   사용: npx tsx tools/flow.ts [--n 4] [--len 300] [--team KOR] [--opp BRA] [--diff normal] [--seed 1]
   지표: 조준한 동료에게 패스가 갔는가(의도 일치), 수신률, 가로채기, 누르고 차기까지 지연, 받는 선수가 잡기까지 시간, 트래핑 바운스, 점유·슈팅·골 */
import { TEAMS, type DiffKey } from '../src/data/teams';
import { createMatch, step } from '../src/sim/match';
import { STEP, W, CY } from '../src/sim/consts';
import { d, angDiff } from '../src/sim/util';
import { laneRisk, leadPos } from '../src/sim/ball';
import { keyDown, keyUp } from '../src/input/actions';
import { squadOf, applySquadStrength } from '../src/data/squads';
import type { Player } from '../src/sim/types';

const argv = process.argv.slice(2);
const flag = (n: string, def: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : def; };
applySquadStrength();
const SUP_AFTER = +flag('--after', '2'); const NODEF = argv.includes('--nodef'), DBG = argv.includes('--dbg'); const N = +flag('--n', '4'), LEN = +flag('--len', '300'), SEED = +flag('--seed', '1'), DIFF = flag('--diff', 'normal') as DiffKey;
const pick = (c: string) => TEAMS.find(t => t.code === c) ?? TEAMS[0];
const A = pick(flag('--team', 'KOR')), B = pick(flag('--opp', 'BRA'));

interface PassRec { passer: Player; kind: 'short' | 'thru'; intended: Player | null; target: Player | null; pressT: number; kickT: number; gotT: number; result: string; bobble: boolean; back: boolean; stick: number; risk: number; no: number; ang: number; x?: any; }
const sup = [0, 1, 2].map(() => ({ n: 0, ahead: 0, openAhead: 0, shortOpt: 0, moving: 0, runners: 0, dfGap: 0, mfGap: 0, fwGap: 0, noOpt: 0 }));
const recv: number[] = []; const hist = new Array(11).fill(0); // 공을 받은 순간 가장 가까운 상대 거리
const passes: PassRec[] = []; let shots = 0, shotPress = 0; const agg = { goals: [0, 0], poss: [0, 0], shotsFor: [0, 0], onT: [0, 0], aiPassA: 0, aiPassC: 0, lostHold: 0, holdSum: 0, holdN: 0, cursorSwitch: 0, tackledWhileHolding: 0, nearTicks: 0 };

const offsAgg = [0, 0], foulsAgg = [0, 0]; /* 70차: 사람 팀 쪽 오프사이드·파울도 본다 */
for (let g = 0; g < N; g++) {
  const s = createMatch({ teams: [A, B], len: LEN, diff: DIFF, tempo: 1, firstKick: g & 1, humans: [{ tag: 'P1', col: '#fff', cursor: 'manual' }, null], net: false, seed: SEED + g, squads: [squadOf(A), squadOf(B)] });
  const I = s.INP[0], h = s.HU[0]!; let teamSince = 1e9; let t = 0, holdSince = -1, shootT = -1, cur: PassRec | null = null, lastCtrl: Player | null = null, nextKind: 'short' | 'thru' = 'short', lastPassT = -9;
  const simT = () => t;
  while (s.M.phase !== 'full') {
    const p = h.ctrl, ball = s.ball, own = ball.owner;
    { const ours = (own && own.t === 0) || (!own && ball.lastTouch === 0); if (!ours) teamSince = 1e9; else if (teamSince > t) teamSince = t; } // 우리 팀 소유가 이어진 시작 시각
    if (p && lastCtrl && p !== lastCtrl) agg.cursorSwitch++; lastCtrl = p;
    // 진행 중인 패스 기록 추적
    if (cur) {
      if (cur.kickT >= 0 && ball.passTarget) (cur as any).re = ball.passTarget; // 구르는 동안 받는 선수가 바뀌면(retarget) 그 선수가 받아도 성공
      if (cur.kickT < 0 && ball.owner !== cur.passer) { cur.kickT = t; cur.target = ball.passTarget; if (cur.target) { const tg = cur.target; let mk: Player | null = null, md = 1e9; for (const o of s.team[1]) { const q = d(o, tg); if (q < md) { md = q; mk = o; } } cur.x = { v0: Math.hypot(ball.vx, ball.vy), kx: ball.x, ky: ball.y, tx: tg.x, ty: tg.y, tv: tg.vx, md, mk, dist: d(cur.passer, tg), off: tg.offs }; } if (cur.target) cur.ang = Math.abs(angDiff(cur.stick, Math.atan2(cur.target.y - cur.passer.y, cur.target.x - cur.passer.x))); if (!ball.passTarget && ball.owner && ball.owner.t === 1) { cur.result = 'lostBeforeKick'; if (DBG && passes.filter(x => x.result === 'lostBeforeKick').length < 8) { const o = ball.owner, pp = cur.passer; console.log(`LOST ${(t - cur.pressT).toFixed(3)}s after press: by ${o.name.slice(0, 3)} d=${Math.hypot(o.x - pp.x, o.y - pp.y).toFixed(2)} oTackleCD=${o.tackleCD.toFixed(2)} oBodyCD=${o.bodyCD.toFixed(2)} oSlide=${o.slide.toFixed(2)} oRole=${o.role} | passer shield=${pp.shield.toFixed(2)} kickWind=${pp.kickWind.toFixed(2)} stun=${pp.stun.toFixed(2)} kickCD=${pp.kickCD.toFixed(2)} knock=${ball.knock === pp} pv=${Math.hypot(pp.vx, pp.vy).toFixed(1)}`); } passes.push(cur); cur = null; } }
      else if (cur.kickT >= 0 && ball.owner) { const o = ball.owner; cur.gotT = t; if (cur.x) { cur.x.by = o; cur.x.frac = Math.hypot(ball.x - cur.x.kx, ball.y - cur.x.ky) / (cur.x.dist || 1); cur.x.gx = ball.x; cur.x.tgd = cur.target ? d(cur.target, ball) : 0; } cur.bobble = ball.knock === o && false; cur.result = (o === cur.target || o === (cur as any).re) ? 'ok' : o.t === 1 ? 'opp' : o === cur.passer ? 'passerAgain' : 'otherMate'; passes.push(cur); cur = null; }
      else if (cur.kickT >= 0 && (t - cur.kickT > 4 || s.M.phase !== 'live')) { cur.result = s.M.phase !== 'live' ? 'dead' : 'none'; passes.push(cur); cur = null; }
      else if (cur.kickT < 0 && t - cur.pressT > 0.6) { cur.result = 'noKick'; passes.push(cur); cur = null; }
    }
    if (p && s.M.phase === 'live') {
      if (own === p && s.M.setTaker === p && s.M.setAim) { // 세트피스: 조준점은 그대로 두고 코너킥은 롱패스, 골문 조준이면 슛, 나머지(골킥·먼 프리킥)는 조준 방향 동료에게 짧게
        const k = s.M.aimX > W - 6 ? 'shoot' : s.M.spType === 'corner' ? 'lob' : 'pass'; I.tx = 0; I.ty = 0;
        if (I.down[k]) { if (I.holdT[k] > (k === 'shoot' ? 0.55 : k === 'lob' ? 0.2 : 0.05)) keyUp(I, k); } else if (s.M.setT > 0.6 && p.kickWind <= 0) keyDown(I, k);
        step(s, STEP); s.ev.length = 0; t += STEP; continue;
      }
      if (I.down.lob) keyUp(I, 'lob');
      if (own === p) {
        const gx = W, dxg = gx - p.x, dyg = CY - p.y, dG = Math.hypot(dxg, dyg); let no = 1e9; for (const o of s.team[1]) no = Math.min(no, d(o, p));
        if (holdSince < 0) { holdSince = t; recv.push(no); }
        if (Math.round(t * 60) % 15 === 0 && t - teamSince >= SUP_AFTER) { // 지원 상황 표본: 우리 팀이 공을 잡은 지 SUP_AFTER초가 지난 뒤 동료들이 어디서 무엇을 하는가
          const lbx = p.x, zone = lbx < 35 ? 0 : lbx < 70 ? 1 : 2, S = sup[zone]; S.n++;
          const xs = s.team[1].filter(o => !o.off).map(o => o.x).sort((x, y) => y - x), line = Math.max(xs[1] || 0, lbx, 52.5);
          let ahead = 0, openAhead = 0, shortOpt = 0, moving = 0, runners = 0, nOut = 0, dfx = 0, ndf = 0, mfx = 0, nmf = 0, fwx = 0, nfw = 0;
          for (const m of s.team[0]) {
            if (m === p || m.role === 'GK' || m.off) continue; nOut++;
            const q = d(m, p); let op = 99; for (const o of s.team[1]) op = Math.min(op, d(o, m));
            const open = op > 3 && laneRisk(s, p, m, 0) < 0.3 && m.x <= line + 0.5;
            if (m.x > lbx + 4 && q < 40) { ahead++; if (open) openAhead++; }
            if (q > 6 && q < 16 && open) shortOpt++;
            if (Math.hypot(m.vx, m.vy) > 2.5) moving++;
            if (m.role === 'FW' && m.x > line - 4 && m.vx > 3) runners++;
            if (m.role === 'DF') { dfx += m.x; ndf++; } else if (m.role === 'MF') { mfx += m.x; nmf++; } else { fwx += m.x; nfw++; }
          }
          S.ahead += ahead; S.openAhead += openAhead; S.shortOpt += shortOpt; S.moving += moving / Math.max(1, nOut); S.runners += runners;
          S.dfGap += lbx - dfx / Math.max(1, ndf); S.mfGap += lbx - mfx / Math.max(1, nmf); S.fwGap += fwx / Math.max(1, nfw) - lbx; S.noOpt += openAhead === 0 ? 1 : 0;
        }
        // 기본 스틱: 골 방향, 중앙으로 살짝
        let sx = dxg / dG, sy = dyg / dG * 0.6; const m = Math.hypot(sx, sy); sx /= m; sy /= m;
        if (I.down.shoot && shootT < 0) keyUp(I, 'shoot'); // 수비 때 누르던 압박 키
        I.tx = sx; I.ty = sy; if (no > 5 && dG > 28 && !I.down.sprint) keyDown(I, 'sprint'); if ((no <= 5 || dG <= 28) && I.down.sprint) keyUp(I, 'sprint');
        if (dG < 20) agg.nearTicks++; hist[Math.min(10, Math.floor(p.x / 10))]++;
        if (shootT >= 0) { if (t - shootT > 0.35) { keyUp(I, 'shoot'); shootT = -1; } }
        else if (dG < 20 && Math.abs(Math.atan2(dyg, dxg)) < 0.9 && p.kickWind <= 0) { keyDown(I, 'shoot'); shootT = t; shots++; shotPress++; }
        else if (!cur && p.kickWind <= 0 && t - lastPassT > 0.5 && (no < 2.6 || t - holdSince > 1.6)) {
          // 조준: 앞쪽 25m 안에서 가장 열린 동료를 고르고 스틱을 그쪽으로
          let best: Player | null = null, bs = -1e9;
          for (const q of s.team[0]) { if (q === p || q.role === 'GK' || q.off) continue; const dx = q.x - p.x, dy = q.y - p.y, qd = Math.hypot(dx, dy); if (qd < 3 || qd > 28 || dx < -4) continue; let op = 99; for (const o of s.team[1]) op = Math.min(op, d(o, q)); const sc = Math.min(op, 8) + dx / 10 - Math.abs(qd - 14) / 10; if (sc > bs) { bs = sc; best = q; } }
          if (best) { const dx = best.x - p.x, dy = best.y - p.y, qd = Math.hypot(dx, dy); I.tx = dx / qd; I.ty = dy / qd; }
          const kind = nextKind; nextKind = (agg.holdN % 3) === 1 ? 'thru' : 'short'; // 숏 2 : 스루 1
          if (DBG && best && kind === 'short') { const sc = (m: Player) => { const L = leadPos(p, m), dx = L.x - p.x, dy = L.y - p.y, q = Math.hypot(dx, dy), c = (dx * I.tx + dy * I.ty) / q; return { n: m.name.slice(0, 3), q: +q.toFixed(1), c: +c.toFixed(2), risk: +laneRisk(s, p, L, 0).toFixed(2), sc: +(Math.min(c, 0.92) / 0.92 * 4 - Math.max(0, q - 9) / 16 - laneRisk(s, p, L, 0) * 1.2).toFixed(2) }; }; const all = s.team[0].filter(m => m !== p && m.role !== 'GK').map(sc).sort((x, y) => y.sc - x.sc); if (all[0].n !== best.name.slice(0, 3)) console.log('MISMATCH aim', JSON.stringify(sc(best)), 'top', JSON.stringify(all.slice(0, 2)), 'no', no.toFixed(1)); }
          keyDown(I, kind === 'short' ? 'pass' : 'through'); cur = { kind, intended: best, target: null, pressT: t, kickT: -1, gotT: -1, result: '?', bobble: false, back: !!best && best.x < p.x - 6, passer: p, stick: Math.atan2(I.ty, I.tx), risk: best ? laneRisk(s, p, best, 0) : 0, no, ang: 0 };
          lastPassT = t; agg.holdSum += t - holdSince; agg.holdN++;
          step(s, STEP); s.ev.length = 0; t += STEP; keyUp(I, kind === 'short' ? 'pass' : 'through'); continue;
        }
      } else {
        const mineKnock = !own && ball.knock === p; // 질주 드리블 중 (공을 앞에 차 놓은 상태)
        if (holdSince >= 0 && !mineKnock) { holdSince = -1; }
        if (mineKnock) { const dG = Math.hypot(W - p.x, CY - p.y); if (dG < 22 && d(p, ball) < 1.4 && shootT < 0) { keyUp(I, 'sprint'); keyDown(I, 'shoot'); shootT = t; shots++; } else if (dG < 26 && I.down.sprint) keyUp(I, 'sprint'); step(s, STEP); s.ev.length = 0; t += STEP; continue; }
        if (I.down.sprint) keyUp(I, 'sprint'); if (shootT >= 0 && t - shootT > 0.35) { keyUp(I, 'shoot'); shootT = -1; }
        if (NODEF) { I.tx = 0; I.ty = 0; if (I.down.shoot && shootT < 0) keyUp(I, 'shoot'); }
        else if (own && own.t === 1) { const dx = own.x - p.x, dy = own.y - p.y, q = Math.hypot(dx, dy) || 1; I.tx = dx / q; I.ty = dy / q; if (!I.down.shoot) keyDown(I, 'shoot'); }
        else { if (I.down.shoot && shootT < 0) keyUp(I, 'shoot'); const dx = ball.x - p.x, dy = ball.y - p.y, q = Math.hypot(dx, dy) || 1; I.tx = dx / q; I.ty = dy / q; }
      }
    }
    step(s, STEP); s.ev.length = 0; t += STEP;
  }
  const st = s.M.stats; offsAgg[0] += st.offs[0]; offsAgg[1] += st.offs[1]; foulsAgg[0] += st.fouls[0]; foulsAgg[1] += st.fouls[1]; agg.goals[0] += s.M.score[0]; agg.goals[1] += s.M.score[1]; agg.poss[0] += st.poss[0]; agg.poss[1] += st.poss[1]; agg.shotsFor[0] += st.shots[0]; agg.shotsFor[1] += st.shots[1]; agg.onT[0] += st.onT[0]; agg.onT[1] += st.onT[1]; agg.aiPassA += st.passA[1]; agg.aiPassC += st.passC[1];
  console.log(`경기 ${g + 1}: ${A.code} ${s.M.score[0]} : ${s.M.score[1]} ${B.code} · 슈팅 ${st.shots[0]}(유효 ${st.onT[0]}) vs ${st.shots[1]}(${st.onT[1]}) · 점유 ${Math.round(st.poss[0] / (st.poss[0] + st.poss[1] || 1) * 100)}%`);
}
const by = (k: 'short' | 'thru') => passes.filter(x => x.kind === k);
const pct = (a: number, b: number) => b ? `${(a / b * 100).toFixed(0)}%` : '-';
for (const k of ['short', 'thru'] as const) {
  const L = by(k), ok = L.filter(x => x.result === 'ok'), kicked = L.filter(x => x.kickT >= 0 && x.target);
  const match = kicked.filter(x => x.intended && x.target === x.intended).length, intended = kicked.filter(x => x.intended).length;
  const res: Record<string, number> = {}; for (const x of L) res[x.result] = (res[x.result] || 0) + 1;
  const delay = kicked.reduce((a, x) => a + (x.kickT - x.pressT), 0) / (kicked.length || 1), arrive = ok.reduce((a, x) => a + (x.gotT - x.kickT), 0) / (ok.length || 1);
  const mis = kicked.filter(x => x.intended && x.target !== x.intended), misAng = mis.reduce((a, x) => a + x.ang, 0) / (mis.length || 1) * 180 / Math.PI, misRisk = mis.filter(x => x.risk > 0.3).length, misOk = mis.filter(x => x.result === 'ok').length, matchOk = kicked.filter(x => x.intended && x.target === x.intended && x.result === 'ok').length;
  console.log(`${k === 'short' ? '숏패스' : '스루패스'} n=${L.length}: 수신 ${pct(ok.length, L.length)} · 조준한 동료에게 ${pct(match, intended)} (n=${intended}, 그때 수신 ${pct(matchOk, match)}) · 빗나간 ${mis.length}건: 평균 ${misAng.toFixed(0)}° 다른 동료, 조준 선로 막힘 ${misRisk}, 수신 ${pct(misOk, mis.length)} · 누르고 차기까지 ${(delay * 1000).toFixed(0)}ms · 도착까지 ${arrive.toFixed(2)}s · ${Object.entries(res).map(([a, b]) => `${a} ${b}`).join(', ')}`);
}
console.log('사람 소유 x 분포(10m 단위, 초):', hist.map(v => (v / 60).toFixed(0)).join(' ')); if (argv.includes('--support')) {
  const zn = ['자기 진영(~35m)', '중원(35~70m)', '상대 진영(70m~)'];
  sup.forEach((S, i) => { if (!S.n) return; const f = (v: number) => (v / S.n).toFixed(1); console.log(`[지원] ${zn[i]} 표본 ${S.n}: 앞쪽 동료 ${f(S.ahead)}명(그중 받을 수 있는 ${f(S.openAhead)}) · 근거리 선택지 ${f(S.shortOpt)} · 앞에 줄 곳 없음 ${(S.noOpt / S.n * 100).toFixed(0)}% · 움직이는 동료 ${(S.moving / S.n * 100).toFixed(0)}% · 라인 뒤 침투 ${f(S.runners)} · 수비 라인은 공 뒤 ${f(S.dfGap)}m · 미드필더 공 뒤 ${f(S.mfGap)}m · 공격수 공 앞 ${f(S.fwGap)}m`); });
}
if (argv.includes('--thru')) {
  const T = passes.filter(x => x.kind === 'thru' && x.x), okT = T.filter(x => x.result === 'ok'), opp = T.filter(x => x.result === 'opp');
  const avg = (L: PassRec[], f: (x: PassRec) => number) => (L.reduce((a, x) => a + f(x), 0) / (L.length || 1)).toFixed(1);
  console.log(`[스루 상세] 성공 ${okT.length}: 공 속도 ${avg(okT, x => x.x.v0)}m/s · 받는 선수까지 ${avg(okT, x => x.x.dist)}m · 마커 거리 ${avg(okT, x => x.x.md)}m · 받은 곳 전진 ${avg(okT, x => x.x.gx - x.passer.x)}m · 도착 ${avg(okT, x => x.gotT - x.kickT)}s`);
  console.log(`[스루 상세] 가로채임 ${opp.length}: 공 속도 ${avg(opp, x => x.x.v0)}m/s · 받는 선수까지 ${avg(opp, x => x.x.dist)}m · 마커 거리 ${avg(opp, x => x.x.md)}m · 끊긴 지점 ${avg(opp, x => x.x.frac * 100)}% · 그때 받는 선수와 공 거리 ${avg(opp, x => x.x.tgd)}m`);
  const byMk = opp.filter(x => x.x.by === x.x.mk).length, byGK = opp.filter(x => x.x.by.role === 'GK').length, early = opp.filter(x => x.x.frac < 0.4).length, late = opp.filter(x => x.x.frac > 0.85).length;
  console.log(`[스루 상세] 끊은 선수: 받는 선수의 마커 ${byMk} · 키퍼 ${byGK} · 그 외 ${opp.length - byMk - byGK} | 선로 초반(40% 전) ${early} · 받는 지점 근처(85% 뒤) ${late} | 받는 선수가 오프사이드 표시 ${T.filter(x => x.x.off).length}`);
  const sl = (lo: number, hi: number) => { const L = T.filter(x => x.x.dist >= lo && x.x.dist < hi); return `${lo}~${hi}m ${L.filter(x => x.result === 'ok').length}/${L.length}`; };
  console.log(`[스루 상세] 거리별 성공: ${sl(0, 10)} · ${sl(10, 18)} · ${sl(18, 28)} · ${sl(28, 60)} | 마커 3m 안 ${T.filter(x => x.x.md < 3 && x.result === 'ok').length}/${T.filter(x => x.x.md < 3).length} · 3m 밖 ${T.filter(x => x.x.md >= 3 && x.result === 'ok').length}/${T.filter(x => x.x.md >= 3).length}`);
}
recv.sort((a, b) => a - b); console.log(`받는 순간 가장 가까운 상대: 중앙값 ${recv[recv.length >> 1]?.toFixed(1)}m · 2m 안 ${pct(recv.filter(v => v < 2).length, recv.length)} · 4m 밖 ${pct(recv.filter(v => v > 4).length, recv.length)}`);
console.log(`오프사이드(사람 팀 : AI) ${offsAgg[0]}:${offsAgg[1]} · 파울 ${foulsAgg[0]}:${foulsAgg[1]} (${N}경기 합)`);
console.log(`합계 ${N}경기: 골 22m 안 소유 ${(agg.nearTicks / 60).toFixed(0)}s · 슛 시도 ${shots} · 골 ${agg.goals[0]}:${agg.goals[1]} · 슈팅 ${agg.shotsFor[0]}(유효 ${agg.onT[0]}) vs ${agg.shotsFor[1]}(${agg.onT[1]}) · 점유 ${pct(agg.poss[0], agg.poss[0] + agg.poss[1])} · AI 패스 ${pct(agg.aiPassC, agg.aiPassA)} · 공 잡고 평균 ${(agg.holdSum / (agg.holdN || 1)).toFixed(2)}s 뒤 패스 · 커서 전환 ${(agg.cursorSwitch / N).toFixed(0)}/경기`);
