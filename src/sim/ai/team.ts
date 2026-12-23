import { W, H, CY } from '../consts';
import { clamp, d, wx } from '../util';
import { DIFF } from '../../data/teams';
import type { Sim, Player } from '../types';
import { gkHands, slideCheck, intercept, interceptT, offsideLine, landSpot } from '../ball';
import { steer, chase, moveTo, targetFor, gapY, defLine, topFW } from '../move';
import { tryTackle, aiCarrier } from './carrier';
import { gkAI } from './gk';
import { TRAP_UP } from '../quick';
const LANE_R = 1.8, LANE_T = 0.7; // 길목 끊기: 패스가 이 거리(m) 안을, 이 시간(초) 안에 지나가면 나간다

/* 팀 AI: 공 없을 땐 가장 빨리 닿는 선수가 추격. 수비 땐 가장 가까운 AI가 (사람과 별개로) 항상 압박, 둘째는 골 쪽 커버,
   나머지 DF/MF는 근처 상대를 골 쪽에서 마크. 공격 땐 공 가진 선수 주변 둘이 앞 좌우로 패스 받을 자리를 잡는다 */
/** 압박하는 수비수의 속도: 방금 제쳐졌으면 0.9, 사람이 조작하는 드리블러를 골에서 27m 밖에서 앞을 막아선 3m 안에선 덤비지 않고 따라붙는 속도(1.02)까지만.
    옆·뒤에서 쫓는 수비수와 AI 드리블러 상대는 그대로 전속 */
/** 드리블러가 어디로 갈지 수비가 읽는 양: 사람이 조작하는 선수는 눈에 비친(0.28초 늦은) 속도로 — 방향 전환에 한 박자 늦는다. AI 드리블러는 실제 속도 */
function seen(s: Sim, c: Player) { const h = s.HU[c.t]; return h && h.ctrl === c ? { x: c.lagVx * 0.3, y: c.lagVy * 0.3 } : { x: c.vx * 0.25, y: c.vy * 0.25 }; }
/** 드리블러 옆·뒤에 붙어 있으면(골 쪽 앞이 아니면) 드리블러와 우리 골 사이 1.3m 앞 지점으로 — 앞을 막아야 몸으로 세우고(integrate) 몸싸움·앞 태클이 된다.
    옆에서 1.1m 간격으로 따라만 가면 드리블러가 골문까지 걸어 들어갔다(스틱만 앞으로 16분에 7골) */
const GS_BEHIND = 7, GS_SP = 6.5; /* GS_SP: 이보다 빨리 몰 때만(질주 드리블) — 천천히 몰 때까지 걸면 중원에서 공을 잡고 5초 버티는 비율이 35 → 5%로 떨어졌다 */
function blockPt(p: Player, c: Player, t: number) {
  const gx = wx(0, t), ux = gx - c.x, uy = CY - c.y, L = Math.hypot(ux, uy) || 1, ax = ux / L, ay = uy / L;
  const fwd = (p.x - c.x) * ax + (p.y - c.y) * ay, lat = Math.abs((p.x - c.x) * -ay + (p.y - c.y) * ax);
  if (fwd > 0.6 && lat < 1.0) return null; // 이미 앞을 막고 있다 → 공으로
  if (Math.hypot(p.x - c.x, p.y - c.y) > 6) return null; // 아직 멀면 곧장 다가간다
  return { x: c.x + ax * 1.3, y: c.y + ay * 1.3 };
}
function jockey(s: Sim, p: Player, c: Player, v: number) {
  if (p.beatT > 0) return 0.9;
  const h = s.HU[c.t]; if (!h || h.ctrl !== c || d(p, c) > 3 || wx(c.x, c.t) > 78) return v;
  const front = Math.cos(c.dir) * (p.x - c.x) + Math.sin(c.dir) * (p.y - c.y) > 0;
  return front ? Math.min(v, 1.02) : v;
}
export function teamAI(s: Sim, t: number, dt: number) {
  const { ball, M, team, HU } = s;
  const D = DIFF[M.diff], own = ball.owner, h = HU[t], Q = M.qt[t]; // Q: 퀵 전술(53차)
  let planHold: Player | null = null; // 코너킥 작전의 주 목표 선수: 조준점이 그 선수의 뛸 자리에 있으면 차기 전엔 시작 자리에서 기다린다
  // 노크온(질주 드리블로 공을 2~3m 앞에 차 놓은 상태)은 공 주인이 없지만 공 가진 것처럼 본다 — 안 그러면 질주 드리블에 수비 대형(커버·마크)이 풀린다
  const knocker = !own && ball.knock && !ball.knock.off && d(ball.knock, ball) < 2.5 ? ball.knock : null, carrier = own ?? knocker;
  // att: 우리 공격 중 — 47차부터 사람 팀은 우리 편에게 가는 패스가 굴러가는 동안도 공격으로 본다. 전엔 공 주인이 없는 그 0.5~1초마다 대형이 중립 자리(10m 넘게 뒤)로 돌아가려 해서, 패스할 때마다 동료들이 멈칫했고 AI 팀은 끝내 올라오지 못했다
  M.ctr[t] = Math.max(0, M.ctr[t] - dt);
  const att = !!carrier && carrier.t === t, def = !!carrier && carrier.t !== t, ownPass = !carrier && !!ball.passTarget && ball.passTarget.t === t && M.phase === 'live'; // ownPass(47차): 우리 편에게 가는 패스가 굴러가는 중 — 그동안에도 공격 자리를 유지하는 선수: 사람 팀은 공격수만(팀 전체면 스크립트 조작이 8경기 47골), AI 팀은 올라온 미드필더·수비수(안 그러면 패스마다 뒤로 물러나 끝내 못 올라온다). 아래 `targetFor` 호출 // 사람 팀만 — AI 팀까지 넣으면 AI끼리 패스 성공률 78 → 71%, AI 수비가 올라간 채로 있어 스크립트 조작이 8경기 44골
  const tac = M.tac[t], outs = team[t].filter(p => p.role !== 'GK' && p !== (h && h.ctrl) && !p.off);
  const humanOn = !!(h && h.ctrl && carrier && carrier.t !== t && d(h.ctrl, carrier) < 3); // 사람 커서 선수가 이미 붙어 있으면 수비수는 마크를 지킨다 (셋이 몰리면 뒷공간이 빈다)
  // 상대가 아직 차지 않은 세트피스: 아무도 공으로 가지 않고(추격·커버 없음) 9.15m(스로인 2.5m) 밖에서 마크·대형만, 벽은 그대로 선다. 전엔 가장 가까운 선수가 5.5m 앞까지 와서 서고 둘째가 그 뒤에 붙었다
  const dd = !!(M.dead && M.dead.t !== t), keepOff = (x: number, y: number) => {
    if (!dd) return { x, y };
    if (M.spType === 'penalty' && wx(x, 1 - t) > W - 17 && Math.abs(y - CY) < 20.5) x = wx(W - 18, 1 - t);
    if (M.spType === 'goalkick' && wx(x, 1 - t) < 17.5 && Math.abs(y - CY) < 21) x = wx(18.5, 1 - t); // 골킥: 찰 때까지 상대는 박스 밖
    const dx = x - M.setX, dy = y - M.setY, q = Math.hypot(dx, dy), R = M.deadR + 0.5; if (q >= R) return { x, y };
    const g = wx(0, t), ux = q > 0.01 ? dx / q : Math.sign(g - M.setX) || 1, uy = q > 0.01 ? dy / q : 0;
    return { x: clamp(M.setX + ux * R, 1, W - 1), y: clamp(M.setY + uy * R, 1, H - 1) };
  };
  let chaser: Player | null = null, cover: Player | null = null; const marks = new Map<Player, Player>(), supports = new Map<Player, { x: number; y: number }>();
  // 마크: 공 없는 상대를 위협 순(우리 골에 가까운 순)으로, 가까운 수비·미드필더가 골 쪽에서 막는다
  const markUp = () => { const g = wx(0, t), threats = team[1 - t].filter(o => o !== carrier && o.role !== 'GK' && !o.off).sort((a, b) => Math.abs(a.x - g) - Math.abs(b.x - g)).slice(0, 6);
    const free = outs.filter(p => p !== chaser && p !== cover && p.role !== 'FW');
    for (const o of threats) { let best: Player | null = null, bd = tac.press === 2 || Q.press > 0 ? 18 : 14; for (const p of free) { if (marks.has(p)) continue; const q = d(p, o); if (q < bd) { bd = q; best = p; } } if (best) marks.set(best, o); } };
  // (47차에 '상대 패스가 굴러가는 동안도 마크 유지'를 시험했으나 뺐다: 벤치 숏패스 수신 79 → 60%, AI끼리 골 1.85 → 1.23)
  if (!carrier) {
    if (ball.passTarget && ball.passTarget.t === t) chaser = ball.passTarget;
    else if (ball.knock && ball.knock.t === t) chaser = (h && h.ctrl === ball.knock) ? null : ball.knock;
    else if (M.react[t] <= 0 || (ball.kicker && ball.kicker.t === t)) { // 상대 패스엔 반응 지연 뒤에 쫓는다
      let bt = 1e9; for (const p of outs) { const tt = interceptT(s, p); if (tt < bt) { bt = tt; chaser = p; } }
      if (h && h.ctrl && interceptT(s, h.ctrl) <= bt - 0.35) chaser = null; // 사람이 확실히 빠를 때만 양보
    }
  } else if (def) {
    let outlet: Player | null = null; for (const p of outs) if (p.role === 'FW' && (!outlet || p.bx > outlet.bx)) outlet = p; // 역습 출구: 가장 앞선 공격수
    const so = outs.filter(p => !h || p !== outlet || d(p, ball) < 5 || wx(ball.x, t) > 62).sort((a, b) => d(a, ball) - d(b, ball)); // 출구 공격수는 공이 코앞이거나 상대 진영 깊숙할 때만 압박에 가담
    /* 64차 — 사람이 모는 드리블러를 막을 선수는 '공에 가까운 순'이 아니라 '골 쪽 앞에서 맞을 수 있는 순'으로 고른다: 드리블러의 골 쪽 앞(2 + 속도×0.5 m) 지점까지 거리 + 이미 뒤처진 선수 GS_BEHIND m + 제쳐진 선수 4m.
       (dribbleCut의 방향 전환 판정도 같은 수비수는 한 번만 센다.) 전엔 방금 제쳐져 뒤에서 쫓는 선수가 가장 가깝다는 이유로 계속 추격·커버를 맡아, 앞의 수비수는 자기 마크만 보고 있었다(녹화: 수비 넷이 뒤에서 따라감). AI끼리는 그대로 */
    if (carrier && !h && Math.hypot(carrier.vx, carrier.vy) > GS_SP) { const hc = HU[carrier.t]; if (hc && hc.ctrl === carrier) {
      const gx = wx(0, t), ux = gx - carrier.x, uy = CY - carrier.y, L = Math.hypot(ux, uy) || 1, ax = ux / L, ay = uy / L, lead = 2 + Math.hypot(carrier.vx, carrier.vy) * 0.5, mx = carrier.x + ax * lead, my = carrier.y + ay * lead;
      const key = (p: Player) => Math.hypot(p.x - mx, p.y - my) + ((p.x - carrier.x) * ax + (p.y - carrier.y) * ay < 0 ? GS_BEHIND : 0) + (p.beatT > 0 || p.stun > 0 ? 4 : 0);
      so.sort((p, q) => key(p) - key(q)); } }
    chaser = so[0]; cover = so[1];
    if (!own) { // 노크온 공은 가장 먼저 닿는 선수가 쫓는다 (뒤에서 따라가는 선수가 아니라 앞에서 끊을 수 있는 선수)
      let bt = 1e9, bp: Player | null = null; for (const p of outs) { const tt = interceptT(s, p); if (tt < bt) { bt = tt; bp = p; } }
      if (bp) { chaser = bp; cover = so.find(p => p !== bp) ?? null; }
      if (h && h.ctrl && interceptT(s, h.ctrl) <= bt - 0.35) chaser = null;
    }
    if (carrier && !humanOn && wx(carrier.x, t) < 38) { const df = so.find(p => p !== chaser && p.role === 'DF' && d(p, carrier) < 14); if (df) cover = df; } // 수비 지역에선 가장 가까운 수비수가 마크를 버리고 드리블러 앞을 막는다
    if (h && h.second && so[2]) cover = so[2]; // 세컨드 디펜더: 둘째도 같이 압박
    if (dd || (own && gkHands(s, own))) { chaser = null; cover = null; } // 키퍼가 손에 든 공엔 달려들지 않는다 (뺏을 수 없다)
    // 마크: 공 없는 상대를 위협 순(우리 골에 가까운 순)으로, 가까운 수비·미드필더가 골 쪽에서 막는다
    markUp();
  } else if (att && carrier && carrier.role !== 'GK') {
    const fx = t === 0 ? 1 : -1, c0 = carrier;
    if (h) { // 사람 팀: 가까운 미드필더 둘이 안쪽 앞(원투 받을 자리)과 뒤(되돌려 받을 자리)에 선다. 공격수는 자기 역할대로, 박스 플레이 땐 각자 박스 자리로
      const bs = Math.sign(c0.y - CY) || 1, box = wx(c0.x, t) > (Q.box > 0 ? 66 : 76) && Math.abs(c0.y - CY) > 9;
      if (!box) { const ms = outs.filter(p => p !== c0 && p.role === 'MF' && p.runT <= 0 && Math.abs(p.by - CY) <= 14).sort((a, b) => d(a, c0) - d(b, c0)); // 가운데 미드필더만 (윙어는 폭을 지킨다)
        if (ms[0]) supports.set(ms[0], { x: c0.x + fx * 6, y: clamp(c0.y - bs * 8, 4, H - 4) });
        if (ms[1]) supports.set(ms[1], { x: c0.x - fx * 7, y: clamp(c0.y - bs * 5, 4, H - 4) }); }
    } else {
      const cands = outs.filter(p => p !== c0 && p.role !== 'DF').sort((a, b) => d(a, c0) - d(b, c0)).slice(0, 2);
      cands.forEach((p, i) => { const side = (i === 0 ? (c0.y < CY ? 1 : -1) : (c0.y < CY ? -1 : 1)); supports.set(p, { x: c0.x + fx * 9, y: clamp(c0.y + side * 9, 3, H - 3) }); });
    }
    if (knocker && !(h && h.ctrl === knocker)) chaser = knocker; // 우리 편 AI가 차 놓은 공은 그 선수가 쫓는다
    if (M.setTaker && M.setTaker.t === t && M.setAim && M.dead === M.setTaker) { // 세트피스 조준: 조준점에 가장 가까운 동료 하나가 그 자리로 들어가 받는다 (3m 넘게 더 가까운 동료가 생기면 바뀜). 골문을 조준(직접 슛)하면 없음
      const goalAim = wx(M.aimX, t) > W - 6 && Math.abs(M.aimY - CY) < 5.7; let best: Player | null = null, bd = 20;
      if (!goalAim) for (const p of outs) { if (p === M.setTaker) continue; const q = Math.hypot(p.x - M.aimX, p.y - M.aimY) - (p === M.aimMan ? 3 : 0); if (q < bd) { bd = q; best = p; } }
      const cm = M.cnr[t] > 0 && M.cnr[t] < 5 ? M.cnrMain[t] : null; // 코너킥 작전(53차): 조준점이 작전 자리(주 목표 선수가 뛰어들 자리 5m 안)에 있으면 그 선수가 받는다
      if (cm && !cm.off && cm.spT !== 0 && Math.hypot(cm.spX - M.aimX, cm.spY - M.aimY) < 5) { M.aimMan = cm; planHold = cm; } else M.aimMan = best;
    }
    if (M.throwIn && M.throwIn.t === t) { // 스로인: 가까운 둘이 받으러 온다 (터치라인 따라 앞 7m, 안쪽 뒤 10m) — 없으면 30m 안에 던질 곳이 없을 때가 있었다
      const th = M.throwIn, sy = th.y < CY ? 1 : -1, near = outs.filter(p => p !== th).sort((a, b) => d(a, th) - d(b, th)).slice(0, 2); supports.clear();
      if (near[0]) supports.set(near[0], { x: th.x + fx * 7, y: clamp(th.y + sy * 4.5, 3, H - 3) });
      if (near[1]) supports.set(near[1], { x: th.x - fx * 3, y: clamp(th.y + sy * 10, 3, H - 3) });
    }
    // 자동 침투: 공격수·앞선 미드필더가 번갈아 뒷공간으로 뛴다 (Q 침투와 같은 runT). 공이 하프라인 근처를 넘었을 때만
    if (M.lastAtt !== t) { M.lastAtt = t; M.autoRun[t] = Math.min(M.autoRun[t], 0.35); if (wx(c0.x, t) < 56) M.ctr[t] = 4.5; } // 역습 시작(47차): 자기 진영에서 뺏으면 4.5초 동안 앞선 동료들이 내달린다 (`targetFor`) // 공을 막 뺏었으면 곧바로 한 명이 뛴다
    M.autoRun[t] -= dt;
    if (h && M.autoRun[t] <= 0 && wx(c0.x, t) > 38 && !(wx(c0.x, t) > 76 && Math.abs(c0.y - CY) > 9)) { // 사람 팀만: AI끼리는 침투하는 동료에게 주는 패스가 끊겨 패스 성공률이 73→58%로 떨어졌다
      const line = offsideLine(s, t), gx = t === 0 ? W : 0;
      const lbx = wx(c0.x, t), isFB = (p: Player) => p.role === 'DF' && Math.abs(p.by - CY) > 14 && (p.by - CY) * (c0.y - CY) > 0 && lbx > 50; // 공 쪽 풀백
      const cs = outs.filter(p => p !== c0 && p.runT <= 0 && (p.role === 'FW' || isFB(p) || (p.role === 'MF' && (p.bx >= 48 || Math.abs(p.by - CY) > 14))) && wx(p.x, t) <= line + 0.3 && wx(p.x, t) > lbx - (isFB(p) ? 16 : 8) && d(p, c0) < 38 && wx(p.x, t) < 96);
      // 가장 넓은 틈 앞에 선 선수가 뛴다 (조금의 무작위). 풀백은 터치라인을 따라 곧장, 나머지는 수비 사이 틈으로
      let r: Player | null = null, bsc = -1e9, ry = 0;
      // 곧장 뛸 틈과 좌우 11m 옆 틈(대각선)을 다 따져, 넓고·공 가진 동료에게서 패스 길이 열리고·내 앞 수비를 비켜 가는 쪽을 고른다
      const tx0 = wx(Math.min(line + 12, 101), t), opp = team[1 - t].filter(o => !o.off && o.role !== 'GK');
      for (const p of cs) {
        const ys = isFB(p) ? [p.y] : [gapY(s, t, p.y, line), gapY(s, t, p.y + 11, line), gapY(s, t, p.y - 11, line)].filter((y, i, a) => a.findIndex(z => Math.abs(z - y) < 2) === i);
        const ahead = opp.some(o => Math.abs(o.y - p.y) < 2.5 && wx(o.x, t) - wx(p.x, t) > 0 && wx(o.x, t) - wx(p.x, t) < 6); // 바로 앞을 막은 수비
        for (const gy of ys) {
          let w = 30, lane = 30; const dg = Math.abs(gy - p.y), ex = tx0 - c0.x, ey = gy - c0.y, el = ex * ex + ey * ey || 1;
          for (const o of opp) { if (wx(o.x, t) >= line - 7) w = Math.min(w, Math.abs(o.y - gy)); const k = clamp(((o.x - c0.x) * ex + (o.y - c0.y) * ey) / el, 0.15, 1); lane = Math.min(lane, Math.hypot(o.x - c0.x - ex * k, o.y - c0.y - ey * k)); }
          const sc = Math.min(w, 8) + (p.role === 'FW' ? 2 : 0) + (dg > 4 && dg < 15 ? 1.5 : 0) - (dg > 16 ? 3 : 0) - (lane < 2.5 ? 2 : 0) - (ahead && dg < 4 ? 2 : 0) + s.rnd() * 3;
          if (sc > bsc) { bsc = sc; r = p; ry = gy; }
        }
      }
      if (r) { const tx = wx(Math.min(line + 14, 101), t); r.runT = 2.5; r.runDir = Math.atan2((isFB(r) ? r.y : ry) - r.y, (isFB(r) ? gx : tx) - r.x); }
      M.autoRun[t] = (lbx > 52 ? 1.5 : 2.2) + s.rnd() * 1.6;
    }
  }
  // 패스 길 열기: 공 가진 동료와 내 목표 사이 선로에 상대가 서 있으면(1.6m) 그 반대쪽으로 3.5m 비켜 선다
  const openLane = (x: number, y: number) => {
    if (!h || !carrier || carrier.t !== t) return { x, y };
    const ax = x - carrier.x, ay = y - carrier.y, L2 = ax * ax + ay * ay; if (L2 < 16) return { x, y };
    let worst = 0, sideSum = 0;
    for (const o of team[1 - t]) { if (o.off) continue; const u = ((o.x - carrier.x) * ax + (o.y - carrier.y) * ay) / L2; if (u < 0.1 || u > 0.95) continue; const cr = ((o.x - carrier.x) * ay - (o.y - carrier.y) * ax) / Math.sqrt(L2); if (Math.abs(cr) < 1.6 && 1.6 - Math.abs(cr) > worst) { worst = 1.6 - Math.abs(cr); sideSum = cr >= 0 ? 1 : -1; } }
    if (!worst) return { x, y };
    const L = Math.sqrt(L2), nx = ay / L, ny = -ax / L; // 선로의 수직 방향 (cr > 0 쪽)
    return { x: clamp(x - nx * sideSum * 3.5, 1, W - 1), y: clamp(y - ny * sideSum * 3.5, 2, H - 2) };
  };
  const pressing = !!(h && h.pressT > 0) || Q.press > 0; // 팀 압박(53차, 퀵 전술): 20초 동안 같은 효과 + 마크 간격 좁힘 // Q 압박 지원: 추격자는 더 빠르고 세게, 커버도 같이 붙는다
  const pressMul = (tac.press === 0 ? 0.88 : tac.press === 2 ? 1.12 : 1) * (pressing ? 1.15 : 1), tk = (h ? 0.4 : D.tackle) * (tac.press === 2 ? 1.15 : tac.press === 0 ? 0.85 : 1) * (pressing ? 1.3 : 1), press = (h ? 1.18 : D.press) * pressMul;
  // 압박 트리거: 공 가진 상대가 자기 골을 보고 있거나 터치가 커졌을 때 더 세게 달라붙는다
  const trig = carrier && carrier.t !== t && (carrier.kickCD > 0 || Math.cos(carrier.dir) * (t === 0 ? -1 : 1) > 0.3) ? 1.12 : 1;
  // 상대의 낮은 패스가 굴러가는 중(반응 지연 뒤): 속도² (아니면 0). 전엔 쫓는 선수 한 명과 받는 선수의 마커만 움직여, 길목 옆에 선 나머지는 공이 지나가는 걸 보고만 있었다
  const lane = h && !ball.owner && ball.kicker && ball.kicker.t !== t && !ball.isShot && ball.z < 0.8 && M.phase === 'live' && !M.dead && M.react[t] <= 0 ? ((v2: number) => v2 > 64 ? v2 : 0)(ball.vx * ball.vx + ball.vy * ball.vy) : 0;
  // 49차 박스 안 경합: 상대가 띄운 공이 받는 선수에게 날아오는 중이면, 그 선수에게 가장 가까운(7m 안) 우리 필드 선수 하나가 골 쪽 0.5m로 붙어 같이 뜬다 (`ballControl`의 공중볼 경합·헤딩 방해는 1.3m·2.2m 안이라야 걸린다 — 전엔 자기 자리에 서서 구경해 코너킥의 절반이 자유 헤딩이었다)
  let air: Player | null = null, airX = 0, airY = 0; const airT = ball.passTarget;
  if (!ball.owner && airT && airT.t !== t && !ball.isShot && (ball.z > 1.5 || ball.vz > 3) && M.phase === 'live') { const ls = ball.setp ? landSpot(ball) : null; airX = ls ? ls.hx : airT.x; airY = ls ? ls.hy : airT.y; /* 53차: 세트피스로 띄운 공은 받는 선수가 지금 선 자리가 아니라 머리 높이로 내려올 자리에서 맞는다 — 뛰어드는 선수(코너킥 작전)를 뒤쫓기만 하면 늘 자유 헤딩이었다 */ let bd = 7; for (const p of team[t]) { if (p.off || p.role === 'GK' || p.stun > 0 || p.slide > 0 || (h && p === h.ctrl)) continue; const q = Math.hypot(p.x - airX, p.y - airY); if (q < bd) { bd = q; air = p; } } }
  for (const p of team[t]) {
    if (p.off) continue;
    if (h && p === h.ctrl) continue;
    if (p.slide > 0) { slideCheck(s, p); continue; }
    if (p.role === 'GK') { gkAI(s, p, dt); continue; }
    if (own === p) { aiCarrier(s, p, dt); continue; }
    if (p.spT > 0 && p !== ball.passTarget && !(own && own.t !== t)) { moveTo(p, p.spX, p.spY, 1.25, dt); continue; } // 코너킥 작전(53차): 차는 순간 약속된 자리로 뛴다 (받는 선수는 공으로)
    if (M.spots && M.dead && (p !== M.aimMan || p === planHold)) { const sp = M.spots.get(p); if (sp) { moveTo(p, sp.x + Math.sin(M.time * 1.3 + p.i * 2.1) * 0.5, sp.y + Math.cos(M.time * 1.1 + p.i * 1.4) * 0.5, 0.8, dt); continue; } } // 골킥: 찰 때까지 배치 자리
    if (p.callT > 0 && own && own.t === t && own !== p) { // 동료 호출(49차): 공 가진 동료 쪽으로 6.5m 앞까지 와서 받는다 (패스 길에 상대가 서 있으면 옆으로 비킨다)
      const dx = p.x - own.x, dy = p.y - own.y, q = Math.hypot(dx, dy) || 1, R = 6.5, g = openLane(own.x + dx / q * R, own.y + dy / q * R);
      moveTo(p, clamp(g.x, 1, W - 1), clamp(g.y, 1.5, H - 1.5), q > R + 2 ? 1.2 : 0.9, dt); continue;
    }
    if (p === air && airT) { moveTo(p, airX + (t === 0 ? -0.5 : 0.5), airY, 1.15, dt); continue; }
    if (dd && M.wall.includes(p)) { steer(p, 0, 0, dt); p.dir = Math.atan2(M.setY - p.y, M.setX - p.x); continue; } // 벽은 찰 때까지 서 있는다
    if (p.runT > 0 && (att || (!own && ball.lastTouch === t))) { // 침투 지시: 지시 방향으로 질주하되 오프사이드 라인 안에서
      const line = offsideLine(s, t); let tx = p.x + Math.cos(p.runDir) * 12, ty = clamp(p.y + Math.sin(p.runDir) * 12, 2, H - 2);
      { const pl = line + p.offE; if (wx(tx, t) > pl - 0.4) tx = wx(pl - 0.4, t); } /* 68차: 침투도 가끔 선을 넘어 미리 나간다 */
      moveTo(p, tx, ty, 1.2, dt); continue;
    }
    if (p === chaser) {
      if (own || (knocker && knocker.t === t)) { if (!own) { const q = intercept(s, p); chase(p, q.x, q.y, 1.25, dt); continue; }
        const sv = seen(s, own); let tx = own.x + sv.x, ty = own.y + sv.y;
        { const hc = HU[own.t]; if (hc && hc.ctrl === own) { const bk = blockPt(p, own, t); if (bk) { tx = bk.x + sv.x; ty = bk.y + sv.y; } } } // 사람이 조작하는 드리블러에게만 (AI끼리까지 걸면 리그 골 0.93→0.75)
        if (M.protect > 0) { const g = wx(0, t), ux = g - ball.x, uy = CY - ball.y, L = Math.hypot(ux, uy) || 1; tx = ball.x + ux / L * 5.5; ty = ball.y + uy / L * 5.5; }
        chase(p, tx, ty, jockey(s, p, own, press * trig), dt); tryTackle(s, p, own, tk * trig); // 3m 안에선 덤비지 않고 따라붙는 속도로
      } else { const q = intercept(s, p); chase(p, q.x, q.y, 1.25, dt); if (knocker && knocker.t !== t) tryTackle(s, p, knocker, tk * trig); } // 노크온 중인 상대는 공이 발에서 떨어져 있으니 발을 뻗어 끊는다
      continue;
    }
    if (lane && p.stun <= 0 && p.kickCD <= 0) { // 길목 끊기: 상대 패스가 곧 내 옆(LANE_R m 안)을 지나가면 그 자리로 한 발 나가 발을 댄다
      const dx = p.x - ball.x, dy = p.y - ball.y, tc = (dx * ball.vx + dy * ball.vy) / lane;
      if (tc > 0.04 && tc < LANE_T) { const cx = ball.x + ball.vx * tc, cy = ball.y + ball.vy * tc, lat = Math.hypot(cx - p.x, cy - p.y); if (lat > 0.25 && lat < LANE_R) { chase(p, cx, cy, 1.15, dt); continue; } }
    }
    if (p === cover) {
      if (carrier && carrier.t !== t && (pressing || (!humanOn && (d(p, carrier) < 3.6 || (wx(carrier.x, t) < 40 && d(p, carrier) < 9))))) { chase(p, carrier.x + seen(s, carrier).x, carrier.y + seen(s, carrier).y, jockey(s, p, carrier, press), dt); tryTackle(s, p, carrier, tk); continue; } // 드리블러가 코앞까지 오면 물러서지 않고 맞붙는다
      const g = wx(0, t), ux = g - ball.x, uy = CY - ball.y, L = Math.hypot(ux, uy) || 1, k = Math.min(6, L * 0.35); moveTo(p, ball.x + ux / L * k, ball.y + uy / L * k, 1.1, dt); tryTackle(s, p, carrier, tk * 0.8); continue;
    }
    const mk = marks.get(p);
    if (mk) {
      const g = wx(0, t), ux = g - mk.x, uy = CY - mk.y, L = Math.hypot(ux, uy) || 1, tg = targetFor(s, p, att || (ownPass && (h ? p.role === 'FW' : p.role !== 'FW' || topFW(s, p) /* 70차: AI 팀의 최전방 공격수는 패스가 굴러가는 동안에도 올라가 있는다 */)), def);
      const md = tac.press === 2 || Q.press > 0 ? 1.6 : tac.press === 0 ? 2.8 : 2.2, mx = mk.x + ux / L * md, my = mk.y + uy / L * md;
      let px = mx * 0.75 + tg.x * 0.25 + Math.sin(M.time * 1.3 + p.i * 2.1) * 0.6; const py = my * 0.75 + tg.y * 0.25 + Math.cos(M.time * 1.1 + p.i * 1.4) * 0.6;
      if (p.role === 'DF' && (own || Q.trap > 0)) { const hold = defLine(wx(ball.x, t), !!h) + tac.line * 3 - 1.5 + (Q.trap > 0 ? TRAP_UP : 0); /* 오프사이드 트랩(53차): 마크를 버리고 라인을 끌어올린다 */ if (wx(px, t) < hold) px = wx(Math.min(hold, Math.max(wx(ball.x, t) - 3, 6)), t); } // 마크를 따라가도 수비 라인 밑으로는 내려가지 않는다 (공이 발에 있는 동안. 패스가 뜨면 따라 내려감)
      { const k = keepOff(px, py); moveTo(p, k.x, k.y, 1.05, dt); }
      if (ball.passTarget === mk && !ball.owner) { // 마크 상대에게 오는 패스: 받기 전에 닿을 수 있으면 선로로 나가 끊는다
        const bs = Math.hypot(ball.vx, ball.vy) || 1, tm = d(ball, mk) / bs, ti = interceptT(s, p);
        if (ti < tm + 0.05 && ti < 1.5) { const q = intercept(s, p); chase(p, q.x, q.y, 1.25, dt); continue; }
      }
      if (ball.passTarget === mk) tryTackle(s, p, carrier, tk * 0.5); continue;
    }
    if (p === M.aimMan && M.setTaker && M.setTaker.t === t) { const line = offsideLine(s, t); moveTo(p, wx(Math.min(wx(M.aimX, t), line - 0.6), t), M.aimY, 1.2, dt); continue; }
    const sp = supports.get(p);
    if (sp) { const line = offsideLine(s, t), lx = Math.min(wx(sp.x, t), line - 0.8 + p.offE), o = openLane(wx(lx, t), sp.y); moveTo(p, o.x, o.y, h && Math.hypot(o.x - p.x, o.y - p.y) > 6 ? 1.2 : 1.05, dt); continue; }
    let tg = targetFor(s, p, att || (ownPass && (h ? p.role === 'FW' : p.role !== 'FW' || topFW(s, p) /* 70차: AI 팀의 최전방 공격수는 패스가 굴러가는 동안에도 올라가 있는다 */)), def); if (att && carrier && p.role !== 'DF') tg = openLane(tg.x, tg.y); tg = keepOff(tg.x, tg.y);
    const q = Math.hypot(tg.x - p.x, tg.y - p.y), ahead = wx(tg.x, t) - wx(p.x, t);
    moveTo(p, tg.x, tg.y, h && att && ahead > 5 ? (p.role === 'DF' && Math.abs(p.by - CY) <= 14 ? 1.1 : 1.2) : h && !att && p.role === 'DF' && ahead < -9 ? 1.2 : !h && !att && p.role !== 'FW' && ahead < -7 ? 1.2 /* 올라갔던 AI 수비·미드필더는 공을 뺏기면 전속으로 돌아온다 (없으면 뒤가 텅 비어 스크립트 조작이 8경기 32골) */ : q > 7 ? 1.05 : 0.78, dt); // 공격 때 앞으로 멀리 가야 하면 질주로 따라붙는다 (풀백도). 올라갔던 수비수는 공을 뺏기면 질주로 돌아온다
  }
}
