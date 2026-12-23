import { W, H, CY } from './consts';
import { clamp, wx, angApproach, angDiff } from './util';
import type { Sim, Player } from './types';
import { offsideLine, OFF_M } from './ball';
import { TRAP_UP } from './quick';

/* 움직임 모델: 정지에서 8.5m/s²로 가속(빠를수록 둔해짐), 감속은 11m/s². 회전 속도는 빠를수록 느려 전력질주 중엔 크게 돈다.
   가려는 방향과 현재 방향이 많이 다르면 속도를 줄여서 돈다 */
export function steer(p: Player, dvx: number, dvy: number, dt: number, brake = 1) { // brake: 멈출 때 감속 배율(사람이 방향키를 놓았을 때 1.35 — 63차)
  const sp = Math.hypot(p.vx, p.vy), dsp = Math.hypot(dvx, dvy);
  const A = p.attrs, nAcc = (A.acc - 50) / 50, nAgi = (A.agi - 50) / 50, nBal = (A.bal - 50) / 50;
  if (dsp < 0.05) { const dec = (sp > 7 ? 8 : 10 + nBal * 2) * brake * dt; if (sp <= dec) { p.vx = p.vy = 0; } else { p.vx -= p.vx / sp * dec; p.vy -= p.vy / sp * dec; } return; } // 질주하다 멈추면 조금 미끄러진다
  const ag = p.role === 'GK' ? 1.7 : 1; // 키퍼는 짧은 거리 반응이 빠르다
  const ta = Math.atan2(dvy, dvx); let ca = sp > 0.3 ? Math.atan2(p.vy, p.vx) : ta;
  const turn = clamp((14 + nAgi * 4) - sp * (1.25 - nAgi * 0.3), 3.6, 18) * ag * dt; ca = angApproach(ca, ta, turn); // 민첩할수록 빠르게·질주 중에도 잘 돈다
  const df = Math.abs(angDiff(ca, ta));
  const want = dsp * Math.max(0.3, Math.cos(df));
  const acc = (want > sp ? Math.max(3, (7.3 + nAcc * 2.4) - sp * 0.35) : 10 + nBal * 2) * ag * dt * (p.burst > 0 ? 1.4 : 1);
  const ns = want > sp ? Math.min(want, sp + acc) : Math.max(want, sp - acc);
  p.vx = Math.cos(ca) * ns; p.vy = Math.sin(ca) * ns;
}
/** 움직이는 공을 쫓을 땐 끝까지 전속 */
export function chase(p: Player, tx: number, ty: number, f: number, dt: number) {
  const dx = tx - p.x, dy = ty - p.y, q = Math.hypot(dx, dy); if (q < 0.3) { steer(p, 0, 0, dt); return; }
  const sp = p.speed * f * (p.stun > 0 ? 0.4 : 1); steer(p, dx / q * sp, dy / q * sp, dt);
}
/** 정지 목표: 가까워지면 감속 */
export function moveTo(p: Player, tx: number, ty: number, f: number, dt: number) {
  const dx = tx - p.x, dy = ty - p.y, q = Math.hypot(dx, dy); if (q < 0.25) { steer(p, 0, 0, dt); return; }
  const sp = Math.min(p.speed * f * (p.stun > 0 ? 0.4 : 1), q * 2.6); steer(p, dx / q * sp, dy / q * sp, dt);
}
/** 수비 라인 높이(자기 골에서 m): 공이 자기 골에서 lb m 떨어져 있을 때. 60m→34, 45m→25, 35m→19, 25m→12.5, 15m→6 */
/** 수비 선(70차): 공이 자기 골에서 lb m일 때 수비수가 이보다 처지지 않는 선 = clamp(lb×DL_K − DL_C, 6, DL_MAX). DL_K 0.62 → 0.78 — 0.62에선 공이 38m일 때 선이 20m(공보다 17m 뒤)라 공격수가 선 근처에 가지 못해 오프사이드가 0이었다. 선만 올리면 골이 준다(0.75에서 1.61 → 1.13): 최전방 공격수가 선에 붙어 서는 것(`TOP_*`)과 함께 써야 골이 유지된다. 바꾸면 `tools/balance.ts`·`tools/line.ts` */
const DL_K = 0.78, DL_KH = 0.62, DL_C = 3, DL_MAX = 46; /* DL_KH: 사람 팀의 수비 선은 예전 높이 그대로 — 같이 올리면 사람 팀을 상대하는 AI의 슈팅이 57 → 20개(flow 12경기, 보통)로 줄어 너무 쉬워진다 */
export const defLine = (lb: number, hu = false) => clamp(lb * (hu ? DL_KH : DL_K) - DL_C, 6, DL_MAX);
/** 수비 사이 빈 틈: 최종 라인 근처(7m 안) 상대들의 y 사이에서 y0에 가까우면서 가장 넓은 틈의 가운데 */
export function gapY(s: Sim, t: number, y0: number, line: number) {
  const ys = s.team[1 - t].filter(o => !o.off && o.role !== 'GK' && wx(o.x, t) > line - 7).map(o => o.y).sort((a, b) => a - b);
  if (!ys.length) return clamp(y0, 4, H - 4);
  const edges = [Math.max(3, ys[0] - 10), ...ys, Math.min(H - 3, ys[ys.length - 1] + 10)]; let best = clamp(y0, 4, H - 4), bs = -1e9;
  for (let i = 0; i < edges.length - 1; i++) { const mid = (edges[i] + edges[i + 1]) / 2, w = edges[i + 1] - edges[i]; if (Math.abs(mid - y0) > 15) continue; const sc = Math.min(w, 14) - Math.abs(mid - y0) * 0.35; if (sc > bs) { bs = sc; best = mid; } }
  return best;
}
/** 대형 위치: 공 위치에 따라 블록이 움직이고, 공격 땐 FW는 공보다 앞, MF는 공 근처까지 전진. 오프사이드 라인 뒤에 선다 */
const FWU = 14; // 수비 중 가장 앞선 공격수가 공보다 앞에 서는 거리 (20이면 스크립트 조작 8경기 17:4·슈팅 68개로 너무 쉬웠다)
const TOP_FROM = 40, TOP_AHEAD = 24;
/** 팀에서 가장 앞선 공격수인가(기본 자리 기준, 같으면 번호가 앞선 쪽) */
export function topFW(s: Sim, p: Player) { return p.role === 'FW' && !s.team[p.t].some(q => q !== p && q.role === 'FW' && !q.off && (q.bx > p.bx || (q.bx === p.bx && q.i < p.i))); }
export function targetFor(s: Sim, p: Player, att: boolean, def: boolean) {
  const { ball, M } = s;
  const t = p.t, lb = wx(ball.x, t), tac = M.tac[t], Q = M.qt[t]; // Q: 퀵 전술(53차)
  let x = p.bx + (lb - 52.5) * 0.62 + (att ? 10 : def ? -3 : 0) + (att && p.role === 'FW' ? 6 : 0) + tac.line * (p.role === 'DF' ? 6 : p.role === 'MF' ? 4 : 2); // 라인 높이
  if (att && !s.HU[t]) { // AI 팀의 공격 대형. 47차: 미드필더·수비수도 올라온다 — 전엔 미드필더가 공 4m 뒤·수비 넷이 공 35m 뒤(43m 선)에 남아, 공을 뺏는 순간 공보다 골 쪽에 상대가 8.1명이라 역습할 공간이 없었다
    const wideP = Math.abs(p.by - CY) > 14, same = (p.by - CY) * (ball.y - CY) > 0;
    if (p.role === 'FW') { x = Math.max(x, lb + 9); if (lb > TOP_FROM && topFW(s, p)) x = Math.max(x, Math.min(offsideLine(s, t) - OFF_M + p.offE, lb + TOP_AHEAD)); } /* 70차: 가장 앞선 공격수는 공이 TOP_FROM m 너머면 최종 수비 선에 붙어 선다(공 TOP_AHEAD m 앞까지) — 전엔 공보다 9m 앞에만 서서 수비 선(공보다 17m 뒤)과 늘 8m 넘게 떨어져 있었다 */
    else if (p.role === 'MF') x = Math.max(x, wideP ? lb + (same ? 4 : 1) : p.i % 2 ? lb + 1 : lb - 7); // 측면은 공 앞, 가운데 둘은 하나가 앞·하나가 뒤를 받친다
    else if (p.role === 'DF') x = Math.max(x, wideP ? Math.min(lb - (same ? 7 : 15), 80) : Math.min(lb - 25, 60)); // 풀백은 공 가까이까지, 센터백은 하프라인 너머까지
  }
  let hy: number | null = null, overlap = false, fbUp = false; // 사람 팀 전용: y를 직접 정한 경우 / 풀백 오버래핑 중 / 풀백이 올라간 상태
  if (att && s.HU[t]) { // 사람 팀: 내가 공을 잡으면 동료들이 공을 따라 올라오고, 역할을 나눠 움직인다
    const line = offsideLine(s, t), wide = Math.abs(p.by - CY) > 14, bs = Math.sign(ball.y - CY) || 1, mine = ball.owner === p;
    const boxPlay = lb > (Q.box > 0 ? 66 : 76) && Math.abs(ball.y - CY) > 9; // '박스로'(53차)면 10m 일찍 // 공이 상대 진영 측면 깊숙이: 크로스·컷백을 받을 자리로
    if (p.role === 'FW') {
      const fws = s.team[t].filter(q => q.role === 'FW' && !q.off), idx = fws.indexOf(p), ph = Math.floor(M.tick / 270); // 4.5초마다 역할 교대
      const short = fws.length > 1 ? (idx + ph) % fws.length === 0 : ph % 3 === 0; // 한 명은 내려와 받아 주고, 나머지는 수비 뒤를 노린다
      if (M.ctr[t] > 0 && !boxPlay && lb < 78) x = Math.max(x, Math.min(line - 0.6, lb + 22)); // 역습: 내려와 받지 않고 최종 라인까지 내달린다 (전엔 뺏은 지 3초 뒤 공보다 8m 넘게 앞선 동료가 0.4명뿐이었다)
      else if (boxPlay) { const near = fws.length < 2 || (idx + ph) % 2 === 0; x = near ? 98 : 97; hy = CY + (near ? bs * 3.2 : -bs * 4.2); } // 니어 포스트 / 파 포스트
      else if (lb <= 30) x = Math.max(x, lb + 9);
      else if (short) { x = Math.max(lb + 7, Math.min(line - 0.8, lb + 9)); hy = clamp(ball.y + (Math.sign(p.by - ball.y) || 1) * 5, 6, H - 6); } // 내려와서 발밑으로 받을 자리 (공 옆 5m)
      else { x = Math.max(x, Math.min(line - 0.8, lb + 20)); hy = gapY(s, t, p.by + (ball.y - CY) * 0.2 - bs * 4, line) + Math.sin(M.time * 1.3 + p.i) * 2.2; } // 최종 라인에서 수비 사이 빈 틈으로
    } else if (p.role === 'MF') {
      const adv = p.bx >= 48 || wide;
      if (boxPlay && adv) { const far = (p.by - CY) * bs < 0; x = far ? 95 : 93; hy = far ? CY - bs * 8 : CY + bs * 1.5; } // 반대쪽 윙어는 파 포스트 뒤, 가운데는 컷백 자리
      else if (boxPlay && Q.box > 0) { if (p.i % 2 === 0) { x = 96; hy = CY + bs * 1.2; } else { x = 91; hy = CY - bs * 3.5; } } // 박스로(53차): 수비형 미드필더 둘도 골문 앞·페널티 스폿으로 들어간다
      else if (boxPlay) { if (p.i % 2 === 0) { x = 92; hy = CY + bs * 1.5; } else { x = 84; hy = CY - bs * 3; } } // 수비형 둘 중 하나는 컷백 자리, 하나는 박스 앞 세컨드 볼
      else x = Math.max(x, adv ? lb + 5 : lb - 6); // 공격형·측면 미드필더는 공보다 앞, 수비형은 공 바로 뒤
    } else if (p.role === 'DF') {
      const same = (p.by - CY) * (ball.y - CY) > 0, mid = Math.abs(ball.y - CY) < 6, sd = Math.sign(p.by - CY);
      // 풀백은 많이, 센터백은 조금 올라간다 (31차 — 전엔 공 쪽 풀백만 공이 45m를 넘어야 올라갔고 나머지는 공 뒤 19~23m라 공이 중원 가운데면 넷이 한 줄(35~42m)에 서 있었다)
      if (wide && same && !mid && lb > 35 && lb < 86 && !mine && Math.abs(ball.y - p.by) < 20) { overlap = true; x = Math.min(lb + 7, 94); hy = CY + sd * (H / 2 - 3.5); } // 공 쪽 풀백 오버래핑: 공 가진 동료 바깥으로 돌아 앞에 선다
      else if (wide && same && !mid && lb >= 86 && !mine) { fbUp = true; x = 84; hy = CY + sd * (H / 2 - 8); } // 공이 깊숙이 들어갔으면 뒤에서 받아 줄 자리 (다시 올릴 크로스)
      else if (wide) { fbUp = true; x = Math.max(x, Math.min(lb - (mid ? 5 : 9), 80)); } // 반대쪽 풀백·가운데 공: 공 바로 뒤까지 올라와 넓게 선다
      else x = Math.max(x, Math.min(lb - 19 + tac.line * 3, 64)); // 센터백은 공 뒤 19m, 하프라인 조금 넘어서까지
    }
    if (M.ctr[t] > 0 && !boxPlay && lb < 78 && p.role === 'MF' && !mine) x = Math.max(x, Math.min(line - 0.6, lb + (wide ? 11 : p.i % 2 ? 6 : 0))); // 역습: 측면 미드필더는 공보다 앞에서, 가운데 하나도 따라 올라간다
    if (!boxPlay && lb >= line - 1.5 && p.role !== 'DF') x = Math.max(x, lb - 1); // 공이 최종 라인을 넘었으면 옆에서 같이 뛴다
  }
  let y = hy ?? p.by + (ball.y - CY) * (p.role === 'DF' ? 0.3 : 0.45);
  const wideSide = Math.abs(p.by - CY) > 14, sameSide = (p.by - CY) * (ball.y - CY) > 0;
  if (att && wideSide && hy === null) {
    if ((p.pos === 'LB' || p.pos === 'RB') && sameSide && lb > 50 && !s.HU[t]) x += 12; // 풀백 오버래핑 (AI 팀: 공이 자기 쪽일 때 조금 올라옴)
    if ((p.pos === 'LW' || p.pos === 'RW' || p.pos === 'LM' || p.pos === 'RM') && lb > 55) { x += 6; y += (CY - p.by) * 0.25; } // 윙어 침투: 안쪽으로 파고든다
    if (tac.style === 'wide') y += (p.by - CY) * 0.15; // 측면 전술: 더 넓게
  }
  if (!att && p.role === 'FW') { // 수비 중에도 공격수는 올라가 있는다 (역습 출구): 가장 앞선 공격수는 공보다 FWU m 앞, 나머지는 그 절반쯤 앞 — 상대 최종 수비보다는 뒤.
    // 없으면 공을 뺏는 순간 공보다 8m 넘게 앞선 동료가 0.2명이라 역습이 혼자 뛰는 것밖에 안 됐다 (기본 대형 bx가 전부 자기 진영이라 공격수도 공과 나란히 내려온다)
    const fws = s.team[t].filter(q => q.role === 'FW' && !q.off), top = fws.reduce((a, b) => (b.bx > a.bx ? b : a), fws[0]) === p;
    x = Math.max(x, Math.min(lb + (top ? FWU : FWU * 0.55), offsideLine(s, t) - 2, 72));
  }
  if (!att && p.role === 'MF' && Math.abs(p.by - CY) > 14) x = Math.max(x, Math.min(lb - 1, 56)); // 측면 미드필더는 풀백 줄까지 내려가지 않고 공 높이에서 버틴다 (뺏으면 바로 측면 출구)
  if (att && p.role === 'FW' && tac.style === 'counter') x += 4;
  if (!att && tac.style === 'possession' && p.role === 'MF') x -= 2;
  if (!att && p.role === 'DF') { const tr = Q.trap > 0, hold = defLine(lb, !!s.HU[t]) + (tr ? TRAP_UP : 0); x = Math.min(Math.max(x, hold + tac.line * 3), Math.max(lb - (tr ? 1 : 3), 6)); } // 오프사이드 트랩(53차): 3초 동안 라인을 9m 끌어올린다 // 수비 라인은 공 거리에 맞춰 올라온다 (공보다는 항상 골 쪽)
  // 제자리에 서 있지 않고 조금씩 움직인다 (걷는 속도의 느린 흔들림 둘을 겹침)
  x += Math.sin(M.time * 1.15 + p.i * 1.7) * 1.3 + Math.sin(M.time * 0.41 + p.i * 0.9) * 0.9; y += Math.cos(M.time * 0.97 + p.i * 2.3) * 1.5 + Math.cos(M.time * 0.33 + p.i * 1.3) * 1.0;
  if (att || (!ball.owner && ball.lastTouch === t)) { const line = offsideLine(s, t) - OFF_M + p.offE; if (x > line) x = line; } /* 68차: 여유 0.8m 고정 → OFF_M − offE (가끔 선을 넘어 미리 나가 있다) */
  const lim = ({ DF: [7, 68], MF: [14, 86], FW: [22, 99], GK: [0, 20] } as Record<string, [number, number]>)[p.role];
  return { x: wx(clamp(x, lim[0], overlap ? 96 : fbUp ? 88 : hy !== null && p.role === 'MF' ? 96 : lim[1]), t), y: clamp(y, 2, H - 2) };
}
/** 위치 적분 + 선수끼리 겹침 밀어내기 */
export function integrate(s: Sim, dt: number) {
  const { players, ball } = s;
  for (const p of players) {
    p.x = clamp(p.x + p.vx * dt, -2.5, W + 2.5); p.y = clamp(p.y + p.vy * dt, -2.5, H + 2.5);
    const sp = Math.hypot(p.vx, p.vy); if (sp > 0.5) p.dir = angApproach(p.dir, Math.atan2(p.vy, p.vx), (ball.owner === p ? 9 : 16) * dt); p.run += sp * dt;
  }
  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j], dx = b.x - a.x, dy = b.y - a.y, q2 = dx * dx + dy * dy;
      if (q2 < 1.96 && q2 > 1e-6) { // 1.1m 안은 밀어내고, 1.4m 안에서 공 가진 선수는 상대 몸에 막힌다
        const q = Math.sqrt(q2), push = Math.max(0, 1.1 - q) / 2, ux = dx / q, uy = dy / q; a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
        if (a.t !== b.t && a.slide <= 0 && b.slide <= 0) { // 공 가진 선수는 상대 몸에 막혀 느려진다 (앞을 막고 선 수비를 뚫고 지나갈 수 없다)
          const kn = !ball.owner && ball.knock && Math.hypot(ball.knock.x - ball.x, ball.knock.y - ball.y) < 2.5 ? ball.knock : null, c = ball.owner === a || kn === a ? a : ball.owner === b || kn === b ? b : null; // 노크온 중인 선수도 몸에 막힌다 if (c && c.spin <= 0) { const o = c === a ? b : a; const ahead = ((o.x - c.x) * c.vx + (o.y - c.y) * c.vy) > 0; if (ahead) { const f = 1 - 0.12 * (1.4 - q) / 1.4; c.vx *= f; c.vy *= f; } }
        }
      }
    }
  }
}
