/** 미니맵 자리(왼쪽 위 모서리, CSS px). PC·세로 폰은 오른쪽 위(버튼 줄 아래), 가로 폰(터치)은 화면 아래 가운데 —
    좁은 가로 화면에선 오른쪽 위에 두면 경기장을 넓게 가린다(41차). 오른쪽 아래 버튼 묶음과 겹치면 왼쪽으로 민다 */
/** 미니맵 배율(px/m): 가로 폰(터치)에선 작게(44차 — 화면 아래 가운데에 있어 크면 경기를 가린다) */
export function miniScale(cw: number, ch: number, base: number, lo: number, hi: number) {
  if (cw > ch && document.body.classList.contains('touch')) return Math.max(0.62, Math.min(1.0, cw * 0.125 / 105));
  return Math.max(lo, Math.min(hi, cw * base / 105));
}
let bKey = '', bLeft = 0;
/** 버튼 묶음의 왼쪽 끝(패스 버튼)에서 화면 오른쪽 끝까지 — 크기 옵션·가로 폰 맞춤 배율(`--btn-fit`)이 다 들어간 실제 자리(61차, 전엔 배율을 따로 계산) */
function btnSpan(cw: number, ch: number, fallback: number) {
  const k = cw + '|' + ch + '|' + document.documentElement.style.getPropertyValue('--btn-scale');
  if (k !== bKey) { const r = document.getElementById('bA')?.getBoundingClientRect(); if (r && r.width > 0) { bLeft = window.innerWidth - r.left; bKey = k; } else return fallback; }
  return bLeft;
}
export function miniPos(cw: number, ch: number, mw: number, mh: number, ins: { t: number; r: number; b: number; l: number }) {
  if (cw > ch && document.body.classList.contains('touch')) {
    const sc = parseFloat(document.documentElement.style.getPropertyValue('--btn-scale')) || 1;
    const right = cw - btnSpan(cw, ch, Math.max(16, ins.r + 10) + 169 * sc) - 12; // 버튼 묶음의 왼쪽 끝 (패스 버튼)
    return { x: Math.max(ins.l + 8, Math.min((cw - mw) / 2, right - mw)), y: ch - mh - Math.max(8, ins.b) - 4 };
  }
  return { x: cw - mw - Math.max(12, ins.r), y: ins.t + 56 };
}
