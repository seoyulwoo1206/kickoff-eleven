import { W, H, CY } from '../consts';
import { d, wx, clamp } from '../util';
import { DIFF } from '../../data/teams';
import type { Sim, Player } from '../types';
import { sfx, puff } from '../events';
import { gain, knockOn, passTo, throughPass, chipShot, shoot, slideTackle, leadPos, laneRisk, offsideLine, queueKick, n, throwTo, throwPick, kick, setKick, chainOf, chainAdd, CHAIN_TK, OFF_V, OFF_E } from '../ball';
import { steer } from '../move';
import { cornerAim } from '../quick';
import { foulCommitted } from '../rules';

export function tryTackle(s: Sim, p: Player, own: Player | null, rate: number) {
  const { M, HU, INP, ball } = s;
  if (!own || own.t === p.t || (own.role === 'GK' && !own.atFeet) || M.protect > 0 || p.tackleCD > 0 || p.stun > 0 || p.slide > 0 || own.shield > 0) return;
  const q = d(p, own);
  // 공 노출: 공이 수비 발에 닿는 거리(1.0m)면 그대로, 몸으로 가려 1.7m 밖이면 거의 못 뺏는다. 공을 간수하는 선수(ctl)는 더 잘 지킨다
  const db = d(p, ball), expo = clamp((1.7 - db) / 0.7, 0.12, 1) * (1 - n(own.attrs.ctl) * 0.3);
  const front = Math.cos(own.dir) * (p.x - own.x) + Math.sin(own.dir) * (p.y - own.y) > 0; // 수비가 드리블러 앞(얼굴 쪽)에 있다
  const loose = own.kickCD > 0 || Math.hypot(own.vx, own.vy) > 6; // 터치 직후·빨리 달릴 땐 공이 발에서 떨어져 있다
  const hc = !!HU[own.t] && HU[own.t]!.ctrl === own, soft = hc && wx(own.x, own.t) < 78; // 사람이 조작하는 드리블러: 뒤에서는 잘 못 뺏고, 골에서 27m 밖(soft)이면 수비가 덤비지 않고 지켜본다. AI 드리블러에겐 예전 그대로
  if (q < 1.35 && front && p.bodyCD <= 0 && own.spin <= 0) { // 몸싸움: 앞에서 막아설 때만 (뒤에서 밀면 파울), 태클과 별개
    p.bodyCD = 0.55;
    const pr = (0.3 + (n(p.attrs.str) - n(own.attrs.str) * 0.6 - n(own.attrs.bal) * 0.4) * 0.3 - (own.feint > 0 ? 0.3 : 0)) * Math.min(1, rate / 0.36) * expo * (loose ? 1.3 : 0.8);
    if (s.rnd() < pr) {
      if (hc && s.rnd() < 0.5) { // 어깨 싸움에 밀려 공이 흐른다 (깨끗이 뺏기지 않고 둘 다 다시 다툰다)
        const a = own.dir + (s.rnd() < 0.5 ? 1 : -1) * (0.9 + s.rnd() * 0.8);
        ball.owner = null; ball.knock = null; ball.vx = Math.cos(a) * 4.5; ball.vy = Math.sin(a) * 4.5; ball.vz = 0.6; ball.lastTouch = p.t; ball.kicker = p; ball.shot++; ball.passTarget = null; ball.curl = 0;
        own.kickCD = 0.22; p.stun = Math.max(p.stun, 0.2); puff(s, own.x, own.y, 4, 1.4); sfx(s, 'tackle'); return;
      }
      gain(s, p); own.stun = 0.35; own.kickCD = 0.4; sfx(s, 'tackle'); return;
    }
    if (hc) { if (soft) p.stun = Math.max(p.stun, 0.08 + clamp(n(own.attrs.str) - n(p.attrs.str), 0, 0.5) * 0.3); puff(s, own.x, own.y, 3, 1.2); } // 버텨 냈다: 부딪힌 수비가 튕겨 나가 잠깐 틈이 생긴다
  }
  if (q < 1.45) { // 겹침 밀어내기가 1.1m를 유지하므로 발을 뻗는 거리는 그보다 넓게
    const rush = soft && (p.vx * (own.x - p.x) + p.vy * (own.y - p.y)) / (q || 1) > 5.8; // 수비수 자신이 5.8m/s 넘게 달려들 때 (드리블러가 서 있는 수비에게 달려가는 건 해당 없음) // 달려들며 뻗는 발: 덜 정확하고, 헛디디면 그대로 지나친다
    p.tackleCD = 0.45; const side = Math.cos(own.dir) * (p.x - own.x) + Math.sin(own.dir) * (p.y - own.y) > -0.55 * q; // 옆(뒤 123° 밖)
    let r = rate * (front ? 1.3 : !hc ? 1 : wx(own.x, own.t) > 88 ? 0.9 : side ? 0.7 : 0.4) * (p.beatT > 0 ? 0.5 : 1) * (0.85 + n(p.attrs.stk) * 0.4) * (1 - n(own.attrs.bal) * 0.2) * expo * (loose ? 1.4 : 0.7); // 앞을 막고 선 수비가, 공이 발에서 떨어졌을 때 더 잘 뺏는다
    /* 43차: 질주 중 태클 성공 ×.85를 없앴다 — 공을 차 놓고 달리는 드리블이 오히려 더 안 뺏겼다 */
    if (own.feint > 0) r *= 0.5; if (own.spin > 0) r *= 0.3; if (rush) r *= 0.7;
    if (hc && HU[own.t]!.cutO !== p) r *= 1 + CHAIN_TK * chainOf(s, own); /* 64차: 방금 한두 명을 제치고 온 드리블러는 다음 수비에게 더 잘 걸린다 */
    { const os = Math.hypot(own.vx, own.vy); if (hc && front && os > 7 && (own.vx * (p.x - own.x) + own.vy * (p.y - own.y)) / (os * (q || 1)) > 0.8) r *= 1 + 0.55 * clamp((os - 7) / 1.6, 0, 1); } // 43차: 막아선 수비에게 곧장 달려드는 질주 드리블은 발만 뻗어도 걸린다 (전엔 공격수가 그냥 질주만 해도 67% 돌파)
    if (soft && !loose && s.rnd() < 0.5) return; // 공이 발에 붙어 있으면 절반은 지켜본다 (덤비지 않고 기다림)
    p.lunge = 0.3;
    if (s.rnd() < r * (hc ? 1.35 : 1)) { gain(s, p); own.stun = 0.45; own.kickCD = 0.5; sfx(s, 'tackle'); }
    else if (s.rnd() < FOUL_T * (front ? 1 : side ? 1.6 : 3) * (1.3 - n(p.attrs.stk) * 0.6) * (rush ? 1.5 : 1)) { own.stun = Math.max(own.stun, 0.5); p.stun = Math.max(p.stun, 0.3); foulCommitted(s, p, own, false, !front && !side && rush); } /* 68차: 빗나간 태클이 발을 건다 — 뒤에서 3배·옆에서 1.6배, 태클 능력이 낮을수록 잦다. 전엔 파울이 슬라이딩에서만 나 경기당 0.25번이었다 */
    else if (hc && (!HU[p.t] || HU[p.t]!.ctrl !== p)) { const os = Math.hypot(own.vx, own.vy), fast = clamp((os - 7.8) / 0.7, 0, 1); p.stun = Math.max(p.stun, (rush ? 0.26 : 0.14) - 0.055 * fast); chainAdd(s, own, p); if (os > 2 && (own.vx * (p.x - own.x) + own.vy * (p.y - own.y)) / (os * (q || 1)) < 0.6) p.beatT = Math.max(p.beatT, 0.45 - 0.17 * fast); } // 43차: 아주 빠른 드리블러(7.8 → 8.5m/s)에겐 틈을 덜 준다 — 같은 틈이면 빠른 공격수만 유독 잘 빠져나갔다(공격수 78% vs 미드필더 38%) // 헛디딘 뒤의 틈(.26/.14·.45)은 그대로 — 43차에 .2/.1·.3으로 줄여 봤더니 미드필더의 헛다리 돌파가 38 → 2%로 무너졌다 // 발을 뻗었다 실패하면 잠깐 중심을 잃는다(제칠 틈). 드리블러가 수비 쪽이 아닌 방향(53° 넘게 비껴)으로 움직이고 있었으면 0.45초 역동작(추격 0.9배·다음 태클 절반) — 수비에게 곧장 달려드는 드리블엔 안 걸린다(걸면 직진 돌파 8 → 18%)
  }
  else if (q < 3.2 && !HU[p.t] && s.rnd() < rate * 0.02 && (own.kickCD > 0 || Math.hypot(own.vx, own.vy) > 6)) { // AI 슬라이딩: 공이 발에서 떨어졌을 때만, 앞에서
    const front = Math.cos(own.dir) * (p.x - own.x) + Math.sin(own.dir) * (p.y - own.y) > -0.3;
    if (front) slideTackle(s, p, Math.atan2(ball.y - p.y, ball.x - p.x));
  }
}
/** AI의 서서 하는 태클이 빗나갔을 때 파울이 될 기본 확률(68차). 바꾸면 `tools/balance.ts`(파울 1~2회) */
const FOUL_T = 0.004;
/** AI 패스 고르기의 흔들림(68차): 점수에 ±clamp((88 − 시야)/100, 0, 1)×AI_VIS/2 */
const AI_VIS = 9;
/** 패스 타이밍(70차): 수비 선 OFF_NEAR m 안에서 앞으로(2.5m/s+) 달리는 동료에게 줄 때, 확률 OFF_LATE×(1.5 − 받는 선수 rea/100)×(1.5 − 주는 선수 vis/100)로 공이 늦게 나간다(받는 선수가 선을 넘을 만큼, 최대 OFF_HOLD초쯤) — 그동안 받는 선수는 공이 올 줄 알고 멈추지 않고 뛰어 들어간다(`offE`·`runT`). 돌려주는 값 = 킥 준비 시간. 경기당 3번쯤 일어나고 그중 오프사이드가 되는 것은 0.4번쯤(선을 못 넘거나, 공이 끊기거나, 다른 동료가 받는다). 바꾸면 `tools/balance.ts`(오프사이드 0.3~1회) */
const OFF_NEAR = 4.0, OFF_LATE = 1.5, OFF_HOLD = 0.65;
function passWind(s: Sim, p: Player, m: Player) {
  const t = p.t, gap = offsideLine(s, t) - wx(m.x, t), fw = m.vx * (t === 0 ? 1 : -1);
  if (gap > OFF_NEAR || gap < -0.3 || fw < 2.5 || wx(m.x, t) < 55) return 0.1;
  if (s.rnd() >= OFF_LATE * (1.5 - m.attrs.rea / 100) * (1.5 - p.attrs.vis / 100)) return 0.1;
  const wd = 0.1 + clamp((gap + 0.6) / Math.max(fw, 4.5), 0.1, OFF_HOLD) * (0.75 + 0.6 * s.rnd()); /* 받는 선수가 선을 넘을 만큼 늦는다(최대 OFF_HOLD초) */ m.offE = Math.max(m.offE, OFF_E); m.runT = Math.max(m.runT, wd + 0.5); m.runDir = t === 0 ? 0 : Math.PI; /* 공이 올 줄 알고 그대로 뛰어 들어간다 */ return wd;
}
export interface PassChoice { p: Player; score: number; loft: boolean; thru: boolean; }
/** AI 코너킥(49차): 니어 포스트·파 포스트·페널티 스폿 앞 중 한 곳(±1.6m 흩어짐)으로 띄운다 — 사람 팀 세트피스와 같은 식(`setKick` loft), 떨어질 자리에 먼저 닿을 동료가 받는다.
    (가장 열린 동료를 정확히 겨냥하게 했더니 코너킥의 35%가 골이었다.) 박스에 동료가 없으면 false (평소 패스로) */
function aiCorner(s: Sim, p: Player) {
  const { M, team } = s, t = p.t; let inBox = 0;
  if (M.cnr[t] === 5 && M.shortMan && !M.shortMan.off) { const m = M.shortMan; queueKick(s, p, () => passTo(s, p, m, false)); return true; } // 짧은 코너킥(53차)
  for (const m of team[t]) if (m !== p && !m.off && m.role !== 'GK' && wx(m.x, t) > W - 16 && Math.abs(m.y - CY) < 13) inBox++;
  if (!inBox) return false;
  const sd = M.setY < CY ? -1 : 1, r = s.rnd(), z: [number, number] = r < 0.4 ? [W - 6, sd * 3.2] : r < 0.75 ? [W - 7.5, -sd * 4] : [W - 10.5, sd * 0.5], pw = 0.2 + s.rnd() * 0.5;
  const ca = cornerAim(s, t); // 코너킥 작전(53차): 작전 자리로 올린다 — 차는 순간(`setKick`) 약속된 뛰기가 시작된다
  if (ca) { M.aimX = ca.x + (s.rnd() * 2 - 1) * 1.2; M.aimY = ca.y + (s.rnd() * 2 - 1) * 1.2; M.aimMan = M.cnrMain[t]; queueKick(s, p, () => setKick(s, p, 'loft', pw)); return true; }
  M.aimX = wx(z[0] + (s.rnd() * 2 - 1) * 1.6, t); M.aimY = CY + z[1] + (s.rnd() * 2 - 1) * 1.6; M.aimMan = null;
  queueKick(s, p, () => setKick(s, p, 'loft', pw)); return true;
}
export function bestAIPass(s: Sim, p: Player): PassChoice | null {
  let best: PassChoice | null = null, bs = -1e9;
  const line = offsideLine(s, p.t) + (1 - p.attrs.vis / 100) * OFF_V, st = s.M.tac[p.t].style, maxQ = 24 + p.attrs.vis * 0.22; /* 68차: 시야가 나쁠수록 선을 조금 넘은 동료를 온사이드로 본다(전엔 정확히 걸러 오프사이드가 없었다) */ // 시야가 좋을수록 먼 동료도 본다
  for (const m of s.team[p.t]) {
    if (m === p || m.role === 'GK' || m.off || wx(m.x, p.t) > line + 0.3) continue;
    const L = leadPos(p, m), q = Math.hypot(L.x - p.x, L.y - p.y); if (q < 5 || q > maxQ) continue;
    const prog = wx(L.x, p.t) - wx(p.x, p.t), fwd = prog / 10; // 전진 거리를 가장 크게 본다
    let open = 99; for (const o of s.team[1 - p.t]) open = Math.min(open, Math.hypot(o.x - L.x, o.y - L.y));
    const risk = laneRisk(s, p, L, p.t), loft = risk > 1.2 && q > 18; // 26m 넘는 패스는 띄운다
    const run = (m.vx * (p.t === 0 ? 1 : -1)) > 3 && prog > 4 && open > 4;
    const deep = wx(L.x, p.t) > 70 ? 0.6 : 0; // 상대 진영 깊숙이 넣는 패스 가산
    const wideB = st === 'wide' && Math.abs(L.y - CY) > 18 && wx(L.x, p.t) > 60 ? 0.8 : 0;
    const sc = fwd * (st === 'counter' ? 1.5 : st === 'possession' ? 0.7 : 1) + Math.min(open, 8) / 5 * (st === 'possession' ? 1.5 : 1) - (loft ? risk * 0.5 : risk * 1.5) * (st === 'possession' ? 1.4 : 1) - q / 45 + (run ? 0.9 : 0) + deep * (st === 'counter' ? 2 : 1) + wideB - (prog < -6 ? 1 : 0) + (s.rnd() - 0.5) * clamp((88 - p.attrs.vis) / 100, 0, 1) * AI_VIS; /* 68차: 시야가 나쁠수록 고르는 패스가 들쭉날쭉(가장 좋은 패스를 놓친다) */ // 6m 넘게 뒤로 가는 패스는 감점
    if (sc > bs) { bs = sc; best = { p: m, score: sc, loft, thru: run && !loft }; }
  }
  return best;
}
export function aiShoot(s: Sim, p: Player) { const kp = s.team[1 - p.t][0]; shoot(s, p, 0.6 + s.rnd() * 0.3, kp.y < CY ? 1 : -1); }
export function aiCarrier(s: Sim, p: Player, dt: number) {
  if (s.M.throwIn === p) { // 스로인: 동료가 받으러 올 1.1초를 기다렸다 가까운 열린 동료에게 던진다
    steer(p, 0, 0, dt); p.vx = p.vy = 0; p.holdT += dt;
    if (p.holdT > 1.1 && s.M.phase === 'live') { const c = bestAIPass(s, p), m = c && d(c.p, p) < 24 ? c.p : throwPick(s, p, p.dir, false); if (m) throwTo(s, p, m); else if (p.holdT > 3) kick(s, p, Math.cos(p.dir) * 8, Math.sin(p.dir) * 8, 3); }
    return;
  }
  const { M, team } = s;
  const t = p.t, D = DIFF[M.diff], gx = t === 0 ? W : 0, dG = Math.hypot(gx - p.x, CY - p.y);
  let nearest: Player | null = null, nd = 1e9; for (const o of team[1 - t]) { if (o.off) continue; const q = d(o, p); if (q < nd) { nd = q; nearest = o; } }
  p.decT -= dt;
  if (p.kickWind > 0) { steer(p, p.vx * 0.5, p.vy * 0.5, dt); p.holdT += dt; return; } // 와인드업 중
  if (p.decT <= 0 && M.phase === 'live') {
    p.decT = D.react * (0.8 + s.rnd() * 0.6);
    if (p.forceShot) { p.forceShot = false; const pw = 0.75 + s.rnd() * 0.1, ay = s.rnd() < 0.5 ? 1 : -1; queueKick(s, p, () => shoot(s, p, pw, ay)); return; }
    if (p.forcePass) { p.forcePass = false; if (M.spType === 'corner' && M.dead === p && aiCorner(s, p)) return; const m = bestAIPass(s, p); if (m) { queueKick(s, p, () => passTo(s, p, m.p, m.loft)); return; } }
    // 압박받으면 개인기로 흘리기도 한다 (개인기 등급이 높을수록)
    if (nd < 2.2 && p.skill >= 3 && p.feint <= 0 && s.rnd() < 0.03 * p.skill) { p.feint = 0.35; p.burst = 0.45; }
    const kp = team[1 - t][0], kpOut = Math.abs(kp.x - gx) > 7;
    const ang = Math.abs(Math.atan2(p.y - CY, Math.abs(gx - p.x))); // 골문을 보는 각 (0 = 정면)
    if (dG < 30 && ang < 1.05) { const pr = (dG < 11 ? 0.97 : dG < 17 ? 0.75 : dG < 21 ? 0.22 : dG < 26 ? (nd > 4 ? 0.1 : 0.03) : 0.006) * (0.8 + n(p.attrs.fin) * 0.4) * (1 - ang * 0.35); /* 21m 밖에선 거의 안 쏜다 (전엔 슛의 절반이 22~26m 밖·성공 7%라 공격을 버렸다) */ if (s.rnd() < pr) { if (kpOut && dG > 10 && s.rnd() < 0.6) queueKick(s, p, () => chipShot(s, p)); else { const fin = dG > 14 && dG < 24 && p.attrs.fin > 78 && s.rnd() < 0.5; const pw = 0.6 + s.rnd() * 0.3, ay = kp.y < CY ? 1 : -1; queueKick(s, p, () => shoot(s, p, pw, ay, fin)); } return; } }
    const pressed = nd < 2.0;
    if (pressed || p.holdT > 0.9 || s.rnd() < 0.08) {
      const m = bestAIPass(s, p);
      // 압박이면 괜찮은 패스, 아니면 좋은 전진 패스만. 오래 끌면 아무 데나
      if (m && ((pressed && m.score > -0.3) || m.score > 1.2 || (p.holdT > 2.4 && m.score > -1))) { const wd = passWind(s, p, m.p); if (m.thru) { const a = Math.atan2(m.p.y - p.y, m.p.x - p.x); queueKick(s, p, () => throughPass(s, p, a, 0, 30), wd); } else queueKick(s, p, () => passTo(s, p, m.p, m.loft), wd); return; }
    }
  }
  // 49차: 세트피스·킥오프 키커는 찰 때까지 제자리 — 전엔 결정을 기다리는 0.35초 동안 골 쪽으로 몰고 가서, 코너킥은 0.9초 만에 공이 골라인을 넘어 상대 골킥이 됐다(40번 중 40번). 3초 넘게 줄 곳이 없으면 풀린다
  if (M.dead === p && !M.throwIn && M.deadT < 3) { steer(p, 0, 0, dt); p.holdT += dt; return; }
  let dx = t === 0 ? 1 : -1, dy = (CY - p.y) / 40;
  if (nearest && nd < 6) { const w = (6 - nd) / 6 * 1.4; dx += (p.x - nearest.x) / nd * w; dy += (p.y - nearest.y) / nd * w * 1.3; }
  if (p.y < 4) dy += 0.8; if (p.y > H - 4) dy -= 0.8;
  const m = Math.hypot(dx, dy) || 1, sp = p.speed * (nd > 6 ? 1.2 : nd > 3 ? 1.08 : 1.0) * 0.93 * (p.burst > 0 ? 1.12 : 1); steer(p, dx / m * sp, dy / m * sp, dt); // 공간이 있으면 질주, 압박 땐 몸으로 버티며 전진
  p.holdT += dt; if (nd > 8 && p.holdT > 0.3 && Math.hypot(p.vx, p.vy) > 5 && wx(p.x, t) < 82 && M.phase === 'live') knockOn(s, p);
}
