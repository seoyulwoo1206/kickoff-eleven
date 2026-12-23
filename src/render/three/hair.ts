/* 직접 만드는 머리카락(67차): 기성 머리카락 메시(머리 묶음마다 하나, 9종) 대신 머리 모양을 숫자 몇 개(`HairStyle`)로 적고 그 선수 얼굴의 두피 위에 메시를 만든다.
   ① 두피 지도 `scalpOf`: 얼굴 메시의 정점을 머리 가운데(C)에서 본 방향별 반지름으로(귀는 뺀다) — 머리 묶음마다 한 번.
   ② `build`: 정수리(조금 뒤로 기운 극)에서 내려오는 격자. 칸마다 두피 점 S에서 바깥으로 두께 t만큼 띄운다 — t는 정수리·옆·뒤 길이, 앞머리 볼륨, 가르마, 곱슬(덩어리 잡음), 페이드(옆·뒤 아래를 얇고 성기게)로 정하고,
      어디까지 머리가 나는지는 이마선(M자 정도)·구레나룻·귀 위·목덜미 높이로 정한다(가장자리는 정점 알파를 낮춰 가닥 그림의 알파와 곱해 들쭉날쭉하게). 긴 머리는 뒤통수에서 곧게 떨어뜨리고(`hang`), 묶은 머리는 덩어리(`bun`)를 붙인다.
      가까이용은 두 겹(안쪽은 빈틈없이, 바깥은 가닥만 성기게), 멀리용은 한 겹.
   ③ 그림 넷(`texOf`): 0 가닥 · 1 곱슬 · 2 짧게 깎은 점 · 3 땋은 줄 — 회색 + 알파, 재질 색이 머리색.
   좌표는 머리 뼈 기준 cm(x 옆 · y 위 · z 앞) — `chars.ts`의 맞춤 뼈 `HairFit`에 그대로 매단다 */
import * as THREE from 'three';
import { lookBit } from '../../data/looks';

export interface HairStyle {
  k: string; /** 길이(두께 cm): 정수리·옆·뒤 */ top: number; side: number; back: number; /** 앞머리 뿌리를 세운 높이 */ front: number;
  /** 이마로 내려온 앞머리 길이(0 없음)와 모양: 0 일자 · 1 가운데 가르마(양옆으로) · 2 한쪽으로 쓸어 넘김 */ fringe: number; fsh: number; /** 가르마: 0 없음 · ±1 그쪽 옆 */ part: number;
  /** 페이드(옆·뒤 아래가 얇고 성김) 정도와 시작 높이 */ fade: number; fadeY: number; /** 구레나룻 길이 · 목덜미 높이(낮을수록 김) · 귀를 덮는 길이 */ burn: number; nape: number; ear: number;
  /** 뒤로 늘어뜨린 길이 */ hang: number; /** 곱슬 정도·덩어리 크기 */ curl: number; lump: number; /** 삐죽삐죽 */ spike: number; /** 가운데만 세움(모히칸) */ ridge: number;
  /** 묶음: 1 뒤 번 · 2 포니테일 · 3 상투 */ bun: number; /** 그림: 0 가닥 · 1 곱슬 · 2 짧게 깎음 · 3 땋은 줄 */ tex: number; /** 이마선 높이 보정(+ = 높다)·M자 정도 */ line: number; temple: number;
}
const DEF: HairStyle = { k: '', top: 1.4, side: 0.6, back: 0.6, front: 0, fringe: 0, fsh: 0, part: 0, fade: 0, fadeY: 14.5, burn: 1.8, nape: 5, ear: 0, hang: 0, curl: 0, lump: 1.5, spike: 0, ridge: 0, bun: 0, tex: 0, line: 0, temple: 0.3 };
const S = (k: string, o: Partial<HairStyle>): HairStyle => ({ ...DEF, ...o, k });
export const STYLES: Record<string, HairStyle> = Object.fromEntries([
  S('buzz', { top: 0.24, side: 0.2, back: 0.2, tex: 2, burn: 1.2 }), S('buzzFade', { top: 0.34, side: 0.22, back: 0.22, tex: 2, fade: 0.9, fadeY: 15.5, burn: 1 }), S('crew', { top: 0.85, side: 0.38, back: 0.38, front: 0.3, fade: 0.6 }),
  S('shortSide', { top: 1.5, side: 0.55, back: 0.6, front: 0.7, part: 1, fade: 0.5, fadeY: 13.5 }), S('textured', { top: 1.7, side: 0.45, back: 0.5, front: 1.0, spike: 0.6, fade: 0.75 }),
  S('classic', { top: 1.4, side: 1.0, back: 1.0, front: 0.5, part: 1, burn: 2.2 }), S('slick', { top: 1.0, side: 0.6, back: 0.7, front: 0.6, fade: 0.3 }),
  S('caesar', { top: 1.1, side: 0.4, back: 0.45, fringe: 1.4, fade: 0.7 }), S('twoBlock', { top: 2.1, side: 0.45, back: 0.6, fringe: 3.3, fade: 0.85, fadeY: 14 }),
  S('comma', { top: 2.0, side: 0.7, back: 0.8, fringe: 3.0, fsh: 2, part: 1, fade: 0.5, fadeY: 13.5 }), S('curtain', { top: 2.2, side: 1.5, back: 1.4, fringe: 3.6, fsh: 1, ear: 1.5, burn: 2.5 }),
  S('mop', { top: 2.4, side: 1.9, back: 1.8, fringe: 3.1, ear: 2.5, burn: 2.8, nape: 4 }),
  S('quiff', { top: 2.0, side: 0.45, back: 0.5, front: 2.6, fade: 0.75 }), S('pomp', { top: 2.5, side: 0.7, back: 0.8, front: 3.3, fade: 0.4, fadeY: 13.5 }),
  S('hawk', { top: 2.2, side: 0.3, back: 0.4, front: 0.5, ridge: 1, fade: 0.95, fadeY: 16.5 }), S('spiky', { top: 2.0, side: 0.6, back: 0.7, front: 1.4, spike: 1, fade: 0.5 }),
  S('longBack', { top: 1.5, side: 2.5, back: 2.0, front: 0.8, ear: 7, hang: 5.5, nape: 2, burn: 3.5 }), S('longPart', { top: 1.6, side: 2.6, back: 2.1, fringe: 5, fsh: 1, ear: 7, hang: 6.5, nape: 2, burn: 4 }),
  S('shoulder', { top: 1.6, side: 2.6, back: 2.2, front: 0.6, ear: 7, hang: 10, nape: 2, burn: 4 }),
  S('curlShort', { top: 1.2, side: 0.8, back: 0.8, curl: 0.6, lump: 1.2, tex: 1, fade: 0.3 }), S('curlTop', { top: 2.6, side: 0.35, back: 0.4, front: 1.2, curl: 0.9, lump: 1.5, tex: 1, fade: 0.9, fadeY: 15.5 }),
  S('afro', { top: 4.2, side: 3.8, back: 3.8, front: 2, curl: 0.45, lump: 1.8, tex: 1, ear: 2, line: -0.3 }), S('curlMed', { top: 3.0, side: 2.4, back: 2.4, fringe: 2.2, curl: 1, lump: 1.7, tex: 1, ear: 3 }),
  S('manBun', { top: 0.55, side: 0.45, back: 0.5, bun: 1, ear: 0.5 }), S('pony', { top: 0.6, side: 0.5, back: 0.5, bun: 2 }), S('topKnot', { top: 0.7, side: 0.25, back: 0.3, bun: 3, fade: 0.9, fadeY: 16 }),
  S('cornrows', { top: 0.38, side: 0.34, back: 0.34, tex: 3 }), S('braids', { top: 0.45, side: 0.5, back: 0.5, tex: 3, hang: 6, ear: 3, nape: 3 }),
  S('twists', { top: 2.0, side: 0.35, back: 0.4, curl: 1, lump: 0.9, tex: 1, fade: 0.9, fadeY: 15.5, spike: 0.5 }),
].map(s => [s.k, s]));

/** 손으로 정한 머리 모양(영문 이름 → 머리 모양 열쇠 + 고칠 값): 알려진 선수의 '닮은 느낌'을 기억 기준으로 적은 것이라 틀릴 수 있다 — 표에 없는 선수는 `looks.ts`의 사진 참고 값(머리 모양·앞머리·옆머리)으로 묶음을 좁혀 씨앗으로 고른다 */
const PICK: Record<string, [string, Partial<HairStyle>?]> = {
  'Son Heung-min': ['comma', { fringe: 1.7, top: 1.7 }], 'Kim Min-jae': ['shortSide'], 'Lee Kang-in': ['twoBlock'], 'Hwang Hee-chan': ['quiff', { front: 1.6 }], 'Seol Young-woo': ['comma'], 'Lee Jae-sung': ['caesar'], 'Hwang In-beom': ['comma', { fringe: 2.2 }], 'Jo Hyeon-woo': ['twoBlock'],
  'Messi': ['shortSide'], 'Cristiano Ronaldo': ['quiff', { front: 1.8, top: 1.6 }], 'Mbappé': ['buzzFade'], 'Kylian Mbappé': ['buzzFade'], 'Erling Haaland': ['pony'], 'Vinícius Júnior': ['twists'], 'Bellingham': ['curlShort', { fade: 0.8 }], 'Jude Bellingham': ['curlShort', { fade: 0.8 }],
  'Kane': ['shortSide'], 'Harry Kane': ['shortSide'], 'Saka': ['curlShort', { fade: 0.8, top: 0.9 }], 'Bukayo Saka': ['curlShort', { fade: 0.8, top: 0.9 }], 'Kevin De Bruyne': ['textured'], 'Van Dijk': ['manBun'], 'Virgil van Dijk': ['manBun'], 'Lamine Yamal': ['curlTop'],
  'Pedri': ['textured'], 'Wirtz': ['mop', { top: 2, fringe: 2.4 }], 'Florian Wirtz': ['mop', { top: 2, fringe: 2.4 }], 'Musiala': ['curlTop'], 'Jamal Musiala': ['curlTop'], 'Phil Foden': ['crew'], 'Raphinha': ['crew'], 'Marquinhos': ['buzzFade'],
  'Rabiot': ['shoulder', { curl: 0.4 }], 'Adrien Rabiot': ['shoulder', { curl: 0.4 }], 'Rafael Leão': ['twists', { top: 2.6 }], 'Cucurella': ['curlMed', { top: 3.6, side: 3.2, back: 3.4, hang: 4, ear: 6 }], 'Dominik Szoboszlai': ['slick', { top: 1.6, back: 1.2 }],
  'Camavinga': ['twists', { top: 2.6 }], 'Koundé': ['twists'], 'Jules Koundé': ['twists'], 'Olise': ['cornrows'], 'Michael Olise': ['cornrows'], 'Jérémy Doku': ['twists'],
};
/** 선수의 머리 모양: `looks.ts`의 머리 모양(1 짧게 깎음 · 2 짧은 머리 · 3 앞을 세움 · 4 긴 머리 · 5 곱슬 · 6 묶음 · 7 땋음)과 앞머리·옆머리 값으로 묶음을 좁히고 씨앗으로 하나를 골라 길이·이마선을 조금씩 흩는다 */
export function hairFor(style: number, f: { seed: number; fringe?: number; sides?: number }, tone: number, asia: boolean, name?: string): HairStyle | null {
  const pk = name ? PICK[name] : undefined; if (!style && !pk) return null;
  const fr = f.fringe, sd = f.sides, j = (n: number) => lookBit(f.seed, 32 + n) - 0.5;
  const W: [string, number][] = style === 1 ? [['buzz', sd === 1 ? 0.5 : 1], ['buzzFade', sd === 0 ? 0.3 : 1.2], ['crew', 1]]
    : style === 2 ? (fr === 1 ? [['caesar', asia ? 0.3 : 1], ['twoBlock', (asia ? 2 : 0.5) * (sd === 0 ? 0.3 : 1)], ['comma', asia ? 1.5 : 0.7], ['curtain', sd === 1 ? 0.2 : 1], ['mop', sd === 1 ? 0.15 : 0.8]]
      : fr === 0 ? [['shortSide', sd === 0 ? 0.4 : 1], ['textured', sd === 0 ? 0.3 : 1], ['classic', sd === 1 ? 0.15 : 1], ['slick', 0.5]]
      : [['shortSide', 1], ['textured', 1], ['classic', 0.4], ['caesar', 0.5], ['twoBlock', asia ? 1.5 : 0.2], ['comma', asia ? 1 : 0.3]])
    : style === 3 ? [['quiff', 1.2], ['pomp', 0.7], ['spiky', 0.8], ['hawk', 0.15], ['textured', 0.5]]
    : style === 4 ? (fr === 1 ? [['longPart', 1.5], ['curtain', 0.6], ['mop', 0.5]] : [['longBack', 1.2], ['longPart', 0.6], ['shoulder', 0.5]])
    : style === 5 ? (tone >= 3 ? [['curlShort', 1], ['curlTop', 1.2], ['afro', sd === 1 ? 0.1 : 0.5], ['twists', 0.6]] : [['curlTop', sd === 0 ? 0.4 : 1], ['curlMed', sd === 1 ? 0.3 : 1], ['curlShort', 0.7]])
    : style === 6 ? [['manBun', 1.2], ['pony', 0.7], ['topKnot', 0.6]]
    : [['cornrows', 1], ['braids', 0.8], ['twists', 0.8]];
  const tot = W.reduce((a, w) => a + w[1], 0); let r = lookBit(f.seed, 31) * tot, k = W[0][0]; for (const w of W) { r -= w[1]; if (r < 0) { k = w[0]; break; } }
  const b = pk ? { ...STYLES[pk[0]], ...pk[1] } : STYLES[k], q = (v: number) => Math.round(v * 20) / 20, w = pk ? 0.4 : 1; /* 손으로 정한 선수는 조금만 흩는다 */
  return { ...b, top: q(b.top * (1 + j(1) * 0.3 * w)), front: q(b.front * (1 + j(2) * 0.4 * w)), fringe: q(b.fringe * (1 + j(3) * 0.3 * w)), line: q(b.line + j(4) * 0.9), temple: q(Math.max(0, Math.min(0.95, 0.3 + j(5) * 0.9))), part: b.part ? (j(6) < 0 ? -1 : 1) : 0, fadeY: q(b.fadeY + j(7) * 1.2), side: q(b.side * (1 + j(8) * 0.25)) };
}

const NA = 64, NP = 32, CY = 12.5, CZ = 3.3, PI = Math.PI;
const ss = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, gs = (d: number, s: number) => Math.exp(-(d / s) * (d / s));
const h3 = (x: number, y: number, z: number) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); n = Math.imul(n ^ (n >>> 13), 1103515245); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const n3 = (x: number, y: number, z: number) => { const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), u = x - xi, v = y - yi, w = z - zi, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), c = w * w * (3 - 2 * w);
  const L = (p: number, q: number, t: number) => p + (q - p) * t; return L(L(L(h3(xi, yi, zi), h3(xi + 1, yi, zi), a), L(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), a), b), L(L(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), a), L(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), a), b), c); };

/** 두피 지도: C에서 본 방향(극 = 위)마다 머리 표면까지의 거리. 귀는 빼고(머리카락이 귀 모양을 따라 불룩해지지 않게) 빈 칸은 이웃으로 메운다 */
const scalps = new Map<string, Float32Array>();
function scalpOf(name: string, P: ArrayLike<number>, I: ArrayLike<number> | null, hp: THREE.Vector3): Float32Array {
  let m = scalps.get(name); if (m) return m; m = new Float32Array(NA * NP); const M = m;
  const put = (x: number, yy: number, zz: number) => {
    if (Math.abs(x) > 7.2 && yy > 3 && yy < 12.4 && zz > -4.5 && zz < 6) return;
    const y = yy - CY, z = zz - CZ, r = Math.hypot(x, y, z); if (r < 2) return;
    const fj = Math.round(Math.acos(y / r) / PI * NP - 0.5), fi = Math.round((Math.atan2(x, z) / (2 * PI) + 0.5) * NA - 0.5);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const jj = fj + dj; if (jj < 0 || jj >= NP) continue; const k = jj * NA + ((fi + di + NA) % NA); if (r > M[k]) M[k] = r; }
  };
  // 삼각형 안쪽까지 찍는다(정점만 찍으면 정수리 근처의 좁은 칸이 비어 이웃 평균으로 메워졌고, 그 자리에서 얇은 머리카락 밑으로 살이 삐져나왔다)
  const n = I ? I.length : P.length / 3, v = (k: number) => (I ? I[k] : k) * 3;
  for (let t = 0; t + 2 < n; t += 3) { const a = v(t), b = v(t + 1), c = v(t + 2), ax = P[a] - hp.x, ay = P[a + 1] - hp.y, az = P[a + 2] - hp.z, bx = P[b] - hp.x, by = P[b + 1] - hp.y, bz = P[b + 2] - hp.z, cx = P[c] - hp.x, cy = P[c + 1] - hp.y, cz = P[c + 2] - hp.z;
    const sz = Math.max(Math.hypot(bx - ax, by - ay, bz - az), Math.hypot(cx - ax, cy - ay, cz - az), Math.hypot(cx - bx, cy - by, cz - bz)), N = Math.max(1, Math.min(8, Math.ceil(sz / 0.35)));
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N - i; j++) { const u = i / N, w = j / N, q = 1 - u - w; put(ax * q + bx * u + cx * w, ay * q + by * u + cy * w, az * q + bz * u + cz * w); } }
  // 극(정수리) 근처 줄은 칸이 바늘처럼 좁다 — 옆 칸들의 최댓값으로
  for (let j = 0; j < 5; j++) { const w = Math.min(NA >> 1, Math.ceil(1.3 / Math.sin((j + 0.5) / NP * PI))), row = M.slice(j * NA, (j + 1) * NA); for (let i = 0; i < NA; i++) { let mx = 0; for (let d = -w; d <= w; d++) mx = Math.max(mx, row[(i + d + NA * 2) % NA]); M[j * NA + i] = mx; } }
  for (let it = 0; it < 12; it++) { let holes = 0; const c = m.slice(); for (let j = 0; j < NP; j++) for (let i = 0; i < NA; i++) { if (c[j * NA + i] > 0) continue; let s = 0, n = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const jj = j + dj; if (jj < 0 || jj >= NP) continue; const v = c[jj * NA + ((i + di + NA) % NA)]; if (v > 0) { s += v; n++; } } if (n) m[j * NA + i] = s / n; else holes++; } if (!holes) break; }
  { const c = m.slice(); for (let j = 0; j < NP; j++) for (let i = 0; i < NA; i++) { let s = 0, n = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const jj = j + dj; if (jj < 0 || jj >= NP) continue; const w = dj || di ? 1 : 3; s += c[jj * NA + ((i + di + NA) % NA)] * w; n += w; } m[j * NA + i] = Math.max(c[j * NA + i], s / n); } } /* 고르게 하되 낮추지는 않는다 — 낮아진 자리(이마 모서리)에서 얇은 머리카락 밑으로 살이 삐져나왔다 */
  scalps.set(name, m); return m;
}
const rad = (m: Float32Array, th: number, ph: number) => { const fj = Math.max(0, Math.min(NP - 1.001, th / PI * NP - 0.5)), fi = ((ph / (2 * PI) + 0.5) * NA - 0.5 + NA) % NA, j0 = fj | 0, i0 = fi | 0, tj = fj - j0, ti = fi - i0, i1 = (i0 + 1) % NA;
  return (m[j0 * NA + i0] * (1 - ti) + m[j0 * NA + i1] * ti) * (1 - tj) + (m[(j0 + 1) * NA + i0] * (1 - ti) + m[(j0 + 1) * NA + i1] * ti) * tj; };

/** 방향 칸 지도의 크기와 (머리 뼈 기준 cm 자리 → 칸 번호) — `chars.ts`가 얼굴 그림에서 '머리가 그려진 자리' 지도를 같은 칸으로 만든다 */
export const HAIR_BINS = NA * NP;
/** 방향 칸 지도를 읽을 각(θ, φ) — 텍셀마다 한 번만 구해 `hairTap`으로 칸·몫까지 풀어 둔다(선수마다 acos·atan2를 다시 하지 않게). 머리 가운데 2cm 안이면 null */
export function hairDir(x: number, yy: number, zz: number): [number, number] | null { const y = yy - CY, z = zz - CZ, r = Math.hypot(x, y, z); return r < 2 ? null : [Math.acos(Math.max(-1, Math.min(1, y / r))), Math.atan2(x, z)]; }
/** `rad`의 겹선형 읽기를 미리 풀어 둔 것 — [윗줄 왼쪽 칸, 윗줄 오른쪽 칸, 세로 몫, 가로 몫], 아랫줄은 칸 번호 + `HAIR_NA`. 값 = (m[a](1−ti) + m[b]ti)(1−tj) + (m[a+NA](1−ti) + m[b+NA]ti)tj */
export const HAIR_NA = NA;
export function hairTap(th: number, ph: number): [number, number, number, number] { const fj = Math.max(0, Math.min(NP - 1.001, th / PI * NP - 0.5)), fi = ((ph / (2 * PI) + 0.5) * NA - 0.5 + NA) % NA, j0 = fj | 0, i0 = fi | 0; return [j0 * NA + i0, j0 * NA + (i0 + 1) % NA, fj - j0, fi - i0]; }
export function hairBin(x: number, yy: number, zz: number): number { const y = yy - CY, z = zz - CZ, r = Math.hypot(x, y, z); if (r < 2) return -1; const j = Math.max(0, Math.min(NP - 1, Math.round(Math.acos(y / r) / PI * NP - 0.5))), i = (Math.round((Math.atan2(x, z) / (2 * PI) + 0.5) * NA - 0.5) + NA) % NA; return j * NA + i; }

function build(sc: Float32Array, paint: Float32Array | null, st: HairStyle, seed: number, lo: boolean): THREE.BufferGeometry {
  const thin = st.top < 0.5 && st.side < 0.6 && !st.curl, Na = lo ? 28 : 72, Nt = lo ? 14 : 38, Nh = st.hang > 0 ? (lo ? 3 : 8) : 0, TH = 2.25, shells = lo || thin ? 1 : 2;
  const tau = 0.3, sig = st.part * 0.2, ct = Math.cos(tau), stt = Math.sin(tau), cs = Math.cos(sig), sn = Math.sin(sig), nz = (seed % 991) * 0.37, y0 = 18.3 + st.line;
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], seams: [number, number][] = [], grids: [number, number, number, number, number][] = []; /* 격자: [첫 정점, 가닥 방향 칸 수, 가로 칸 수, 가닥 방향 걸음, 가로 걸음] */
  const cols = Na + 1, rows = Nt + Nh + 1;
  for (let sh = 0; sh < shells; sh++) {
    const base = pos.length / 3, inner = shells > 1 && sh === 0, al = new Float32Array(rows * cols);
    for (let i = 0; i <= Na; i++) {
      const ph = (i % Na) / Na * 2 * PI, rg = n3(Math.cos(ph) * 9 + 20, Math.sin(ph) * 9 + 20, (seed % 991) * 0.13) - 0.5, rg2 = n3(Math.cos(ph) * 7 + 40, Math.sin(ph) * 7 + 40, (seed % 991) * 0.13); let keep = 0, lx = 0, ly = 0, lz = 0, la = 0, lv = 0;
      for (let j = 0; j < rows; j++) {
        let x: number, y: number, z: number, a: number, u: number, v: number, shd: number;
        if (j <= Nt) {
          const th = j / Nt * TH; let dx = Math.sin(th) * Math.sin(ph), dy = Math.cos(th), dz = Math.sin(th) * Math.cos(ph);
          { const x1 = dx * cs + dy * sn, y1 = -dx * sn + dy * cs; dx = x1; dy = y1; } { const y1 = dy * ct + dz * stt, z1 = -dy * stt + dz * ct; dy = y1; dz = z1; } // 극을 가르마 쪽·뒤로 기울인다(가마)
          const thh = Math.acos(Math.max(-1, Math.min(1, dy))), phh = Math.atan2(dx, dz), R = rad(sc, thh, phh), sx = dx * R, sy = CY + dy * R, sz = CZ + dz * R, ax = Math.abs(sx), wt = ss(0.25, 0.75, dy), hy = CY + (PI / 2 - Math.acos(Math.max(-1, Math.min(1, dy)))) * 10; /* hy = 표면을 따라 잰 높이(눈썹 높이 근처에선 y와 같다) — 이마선·페이드를 y로 재면 누운 정수리 쪽에서 몇 배로 늘어난다 */
          // 어디까지 나나: 이마선(가운데 y0, 관자놀이 위는 M자만큼 올라가고 옆으로 가며 내려온다) → 구레나룻 → 귀 위 → 목덜미
          const yF = y0 + st.temple * 1.3 * gs(ax - 4.4, 1.3) - ss(5.0, 7.4, ax) * (y0 - 14.2), wF = ss(6.2, 8.2, sz), wE = ss(4.6, 3.4, sz), wB = ss(-1.2, -3.6, sz);
          let yB = 12.6 - st.burn; yB += (yF - yB) * wF; yB += (12.3 - st.ear - yB) * wE; yB += (st.nape - yB) * wB; yB += rg * 0.3; // 칸마다 끝 길이가 조금씩 다르다(들쭉날쭉한 머리끝)
          let ae = ss(yB - 0.3, yB + 0.55, hy), fz = 0, ao = ss(yB - 1.1, yB + 0.3, hy); /* ao = 바깥 겹의 가장자리: 안쪽 겹보다 0.7cm쯤 더 나가며 가닥이 성겨진다(잔머리) */
          if (paint && wF > 0 && hy > 15.5) { const pa = ss(0.3, 0.6, rad(paint, thh, phh)) * wF; ae = Math.max(ae, pa); ao = Math.max(ao, pa); } // 얼굴 그림에 머리가 그려진 이마 자리는 늘 덮는다(그 얼굴의 원래 이마선 — 안 덮으면 띠처럼 남는다)
          if (st.fringe > 0) { const shp = st.fsh === 1 ? ss(0.0, 1.5, ax) : st.fsh === 2 ? Math.max(0.2, Math.min(1.1, 0.6 - 0.5 * st.part * sx / 6)) : 1 - 0.3 * (ax / 6.5) * (ax / 6.5), yFr = yF - st.fringe * shp * (0.86 + 0.28 * rg2); fz = ss(yFr - 0.4, yFr + 1.0, hy) * wF * ss(7.6, 6.6, ax); ae = Math.max(ae, fz); ao = Math.max(ao, ss(yFr - 1.1, yFr + 0.6, hy) * wF * ss(7.8, 6.6, ax)); }
          // 두께
          const sd2 = dx * dx, f2 = dz * dz, tl = (st.side * sd2 + (dz < 0 ? st.back : st.side) * f2) / (sd2 + f2 + 1e-4); let t = tl + (st.top - tl) * wt;
          if (st.front) t += st.front * gs(hy - (y0 + 0.6), 2.4) * ss(4.5, 8.5, sz) * ss(6.8, 4.2, ax);
          if (st.ridge) t *= Math.max(0.2, 1 + st.ridge * wt * (1.25 * gs(ax, 2.0) - 0.6));
          if (st.part) { t *= 1 - 0.5 * gs(sx - st.part * 3.4, 0.45) * wt * ss(-3, 2, sz); t *= 1 + 0.22 * wt * ss(0, 4, -st.part * sx); }
          if (fz > 0) t += (0.55 - t) * ss(yF + 1.2, yF - 0.8, hy) * wF; // 이마선 아래(이마 위에 뜬 앞머리)는 얇게
          if (st.ear > 1) t = Math.max(t, 2.45 * ss(13.2, 11.6, sy) * ss(6.6, 5.2, sz) * ss(-5.5, -3.8, sz)); // 귀를 덮는 머리는 귀 바깥으로
          let ad = st.tex === 2 ? 0.72 : 1, fw = 0; if (st.fade) { const k = ss(9, 6.8, sz); fw = ss(st.fadeY + 2.2, st.fadeY - 0.6, hy) * k; ad *= 1 - st.fade * (0.4 * fw + 0.09 * ss(st.fadeY - 1.5, st.fadeY - 5.5, hy) * k); }
          if (st.curl) t = t * (1 + st.curl * (n3(sx / st.lump + nz, sy / st.lump, sz / st.lump) - 0.45)) + st.curl * 0.25;
          if (st.spike) t *= 1 + st.spike * wt * (n3(sx * 0.85 + nz, sy * 0.85, sz * 0.85) - 0.45) * 0.9;
          t *= 0.92 + 0.16 * n3(sx * 0.3 + nz, sy * 0.3 + 5, sz * 0.3);
          if (fw > 0) t += (Math.max(0.1, t * 0.14) - t) * st.fade * fw;
          if (fz < 0.5) t *= 0.12 + 0.88 * ss(yB - 0.1, yB + 1.4 + Math.min(1.2, t * 0.3), hy); // 가장자리(이마선·귀 위·목덜미)로 갈수록 두피에 붙는다 — 안 그러면 머리카락 겹이 두피 위에 떠서 밑이 들여다보인다
          const off = shells === 1 ? 0.2 + t * (lo ? 0.9 : 1) : inner ? 0.16 + t * 0.72 : 0.22 + t;
          x = sx + dx * off; y = sy + dy * off; z = sz + dz * off;
          if (st.hang > 0) { const hr = Math.hypot(x, z - 1); if (hr >= keep) keep = hr; else if (sy < 13.5) { const k = keep / Math.max(hr, 0.01) * (inner ? 0.97 : 1); x *= k; z = 1 + (z - 1) * k; keep *= 0.994; } } // 긴 머리: 뒤통수 아래로 말려 들어가지 않고 곧게 떨어진다
          a = shells === 1 ? ae * ad : inner ? Math.min(1, ae * 1.4) * ad : ao * ad * (st.tex === 1 ? 0.68 : 0.66); shd = (0.72 + 0.28 * ss(-0.1, 0.8, dy)) * (inner ? 0.74 : 1);
          if (st.tex === 0) { u = i / Na * 3; v = th * 1.3; } else if (st.tex === 3) { u = Math.atan2(sx, sy - 6) * 0.8; v = sz / 5; } else { const K = st.tex === 1 ? 1.43 : 2; u = th * Math.sin(ph) * K; v = th * Math.cos(ph) * K; }
          if (j === Nt) { lx = x; ly = y; lz = z; la = ss(0.2, 0.55, ae) * (inner ? 1 : st.tex === 1 ? 0.68 : 0.66); lv = v; }
        } else {
          const s = (j - Nt) / Nh, k = 1 - 0.12 * s + 0.025 * Math.sin(ph * 7 + s * 3 + nz); x = lx * k; z = 0.5 + (lz - 0.5) * k; y = ly - s * st.hang * (0.82 + 0.36 * rg2);
          a = la * (1 - 0.7 * ss(0.8, 1, s)); shd = inner ? 0.6 : 0.78; u = st.tex === 3 ? i / Na * 12 : i / Na * 3; v = lv + s * st.hang / 7.7;
        }
        pos.push(x, y, z); uv.push(u, v); const c = Math.round(shd * 255); col.push(c, c, c, Math.round(Math.max(0, Math.min(1, a)) * 255)); al[i * rows + j] = a;
      }
    }
    // 정점은 세로줄(i)마다 위에서 아래로(j) 넣었다: 번호 = i × rows + j
    for (let i = 0; i < Na; i++) for (let j = 0; j < rows - 1; j++) { const p = i * rows + j; if (Math.max(al[p], al[p + 1], al[p + rows], al[p + rows + 1]) < 0.03) continue; const A = base + p; idx.push(A, A + 1, A + rows, A + rows, A + 1, A + rows + 1); }
    for (let j = 0; j < rows; j++) seams.push([base + j, base + Na * rows + j]); grids.push([base, rows, cols, 1, rows]);
  }
  // 묶은 머리: 덩어리(극이 뒤 또는 위)와 포니테일(아래로 가늘어지는 관)
  const blob = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, up: boolean, n = 10, m = 7) => { const base = pos.length / 3;
    for (let jj = 0; jj <= m; jj++) for (let ii = 0; ii <= n; ii++) { const th = jj / m * PI, ph = ii / n * 2 * PI, a = Math.sin(th) * Math.cos(ph), b = Math.sin(th) * Math.sin(ph), c = Math.cos(th), k = 1 + 0.1 * (n3(a * 2 + nz, b * 2, c * 2) - 0.5);
      if (up) pos.push(cx + a * rx * k, cy + c * ry * k, cz + b * rz * k); else pos.push(cx + a * rx * k, cy + b * ry * k, cz - c * rz * k); uv.push(ii / n * 1.5, th * 0.6); col.push(232, 232, 232, 255); }
    for (let jj = 0; jj < m; jj++) for (let ii = 0; ii < n; ii++) { const A = base + jj * (n + 1) + ii; idx.push(A, A + n + 1, A + 1, A + 1, A + n + 1, A + n + 2); } grids.push([base, m + 1, n + 1, n + 1, 1]); };
  if (st.bun === 1) blob(0, 16.2, -8.6, 2.7, 2.5, 2.1, false); else if (st.bun === 3) blob(0, 23.6, -1.8, 2.3, 1.9, 2.3, true);
  else if (st.bun === 2) { blob(0, 16.4, -8.0, 1.5, 1.4, 1.3, false, 8, 5); const base = pos.length / 3, n = 8, m = lo ? 4 : 7;
    for (let jj = 0; jj <= m; jj++) { const s = jj / m, cy = 16.2 - 10.5 * Math.pow(s, 1.35), cz = -8.6 - 2.4 * Math.sin(PI * Math.pow(s, 0.7)) - 0.8 * s, r = 1.45 * (1 - 0.62 * s) * (1 + 0.12 * Math.sin(s * 9 + nz));
      for (let ii = 0; ii <= n; ii++) { const ph = ii / n * 2 * PI; pos.push(Math.sin(ph) * r, cy, cz + Math.cos(ph) * r * 0.8); uv.push(ii / n * 1.5, s * 1.4); col.push(225, 225, 225, jj === m ? 120 : 255); } }
    for (let jj = 0; jj < m; jj++) for (let ii = 0; ii < n; ii++) { const A = base + jj * (n + 1) + ii; idx.push(A, A + n + 1, A + 1, A + 1, A + n + 1, A + n + 2); } grids.push([base, m + 1, n + 1, n + 1, 1]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(col), 4, true));
  g.setIndex(pos.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1)); g.computeVertexNormals();
  const N = g.attributes.normal as THREE.BufferAttribute; for (const [a, b] of seams) { const x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1; N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); } // 이음매(앞 가운데)의 법선을 맞춘다
  // 가닥 방향(격자의 줄 방향) — 윤기(가닥을 따라 늘어지는 반사)에 쓴다
  const T = new Float32Array(pos.length); for (const [b, r, c, sj, si] of grids) for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) { const p = b + j * sj + i * si, a = (b + Math.max(0, j - 1) * sj + i * si) * 3, e = (b + Math.min(r - 1, j + 1) * sj + i * si) * 3; let x = pos[e] - pos[a], y = pos[e + 1] - pos[a + 1], z = pos[e + 2] - pos[a + 2]; const l = Math.hypot(x, y, z) || 1; T[p * 3] = x / l; T[p * 3 + 1] = y / l; T[p * 3 + 2] = z / l; }
  g.setAttribute('hairT', new THREE.BufferAttribute(T, 3));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 10, 0), 24);
  return g;
}
/** 머리카락이 덮는 정도(방향 칸마다 0~1) — 민머리 얼굴 그림의 두피에 머리 밑동 그늘을 깔 때 쓴다(안 깔면 짧게 깎은 머리·페이드 사이로 맨살이 그대로 비친다) */
const covers = new WeakMap<THREE.BufferGeometry, Float32Array>();
export function hairCover(g: THREE.BufferGeometry): Float32Array {
  let m = covers.get(g); if (m) return m; const raw = new Float32Array(NA * NP), P = g.attributes.position, C = g.attributes.color;
  for (let i = 0; i < P.count; i++) { const b = hairBin(P.getX(i), P.getY(i), P.getZ(i)); if (b >= 0) raw[b] = Math.max(raw[b], C.getW(i)); }
  m = new Float32Array(NA * NP); for (let j = 0; j < NP; j++) for (let i = 0; i < NA; i++) { let mx = 0, sum = 0, n = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const jj = j + dj; if (jj < 0 || jj >= NP) continue; const v = raw[jj * NA + ((i + di + NA) % NA)]; mx = Math.max(mx, v); sum += v; n++; } m[j * NA + i] = raw[j * NA + i] > 0 ? raw[j * NA + i] : Math.min(mx, sum / n * 2); }
  for (let it = 0; it < 2; it++) { const c = m.slice(); for (let j = 0; j < NP; j++) for (let i = 0; i < NA; i++) { let sum = 0, n = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const jj = j + dj; if (jj < 0 || jj >= NP) continue; const w = dj || di ? 1 : 2; sum += c[jj * NA + ((i + di + NA) % NA)] * w; n += w; } m[j * NA + i] = sum / n; } } // 칸 경계가 얼굴 그림에 네모로 찍히지 않게 고르게
  covers.set(g, m); return m;
}
/** 방향 칸 지도를 (머리 뼈 기준 cm) 자리에서 부드럽게 읽는다 */
export function hairSample(m: Float32Array, x: number, yy: number, zz: number): number { const y = yy - CY, z = zz - CZ, r = Math.hypot(x, y, z); return r < 2 ? 0 : rad(m, Math.acos(Math.max(-1, Math.min(1, y / r))), Math.atan2(x, z)); }
const geos = new Map<string, THREE.BufferGeometry>();
/** 이 얼굴(머리 묶음)에 맞춘 머리카락 지오메트리. face = 얼굴 메시(자리만 읽는다), hp = 머리 뼈 자리 */
export function ownHair(head: string, face: THREE.BufferGeometry, hp: THREE.Vector3, paint: Float32Array | null, st: HairStyle, seed: number, lo: boolean): THREE.BufferGeometry {
  const key = head + (lo ? 'L' : 'H') + (seed % 991) + Object.values(st).join(); let g = geos.get(key);
  if (!g) { g = build(scalpOf(head, face.attributes.position.array, face.index ? face.index.array : null, hp), paint, st, seed, lo); geos.set(key, g); }
  return g;
}

// 그림(256², 회색 + 알파 0.55~1 — 안쪽 겹(정점 알파 1)은 늘 통과하고 바깥 겹·가장자리는 가닥마다 끊긴다)
const texs: (THREE.Texture | null)[] = [null, null, null, null];
function texOf(kind: number): THREE.Texture {
  let t = texs[kind]; if (t) return t;
  const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d')!, im = g.createImageData(N, N), d = im.data, hs = (a: number, b = 0) => h3(a, b, 7 + kind);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let l = 1, a = 1;
    if (kind === 0) { // 가닥: 굵은 뭉치 48개(밝기) + 가는 가닥 160개(알파 — 짧은 토막으로 끊겨 가장자리·페이드가 길게 찢어지지 않는다), 세로로 살짝 구불
      const c = x + 2.4 * Math.sin(2 * PI * (y / N * 2 + x / N * 3)), w = N / 48, id = ((Math.floor(c / w) % 48) + 48) % 48, e = Math.abs((c / w) - Math.floor(c / w) - 0.5) * 2, fid = ((Math.floor(c / 1.6) % 160) + 160) % 160, fine = hs(fid, 3);
      const al1 = 0.5 + 0.5 * Math.sin(2 * PI * (y / N * (1 + (id % 3)) + hs(id, 1))), dash = 0.5 + 0.5 * Math.sin(2 * PI * (y / N * (7 + (fid % 6)) + hs(fid, 2)));
      l = (0.34 + 0.5 * hs(id) + 0.16 * fine) * (1 - 0.45 * e * e) * (0.84 + 0.16 * al1); a = 0.46 * hs(id, 5) + 0.2 * fine + 0.34 * dash;
    } else if (kind === 1) { // 곱슬: 칸마다 고리 하나
      const C = 32, cx = Math.floor(x / C), cy = Math.floor(y / C); let ring = 0, fill = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const gx = (cx + i + 8) % 8, gy = (cy + j + 8) % 8, px = (cx + i + 0.5 + (hs(gx, gy) - 0.5) * 0.8) * C, py = (cy + j + 0.5 + (hs(gx, gy + 40) - 0.5) * 0.8) * C, r = 7 + hs(gx, gy + 80) * 6, dd = Math.hypot(x - px, y - py); ring = Math.max(ring, gs(dd - r, 3.2)); fill = Math.max(fill, ss(r + 3, r - 4, dd)); }
      l = 0.5 + 0.5 * ring; a = Math.max(ring, fill * 0.5) * 0.8 + 0.2 * hs(x >> 1, y >> 1);
    } else if (kind === 2) { const p = hs(x >> 1, y >> 1), q = hs(x, y + 300); l = 0.62 + 0.3 * p + 0.08 * q; a = 0.85 * p + 0.15 * q; } // 짧게 깎은 점
    else { const rx = (x % 32) / 32, e = Math.abs(rx - 0.5) * 2, braid = ss(0.72, 0.55, e), kn = 0.5 + 0.5 * Math.sin(2 * PI * (y / 16 + Math.abs(rx - 0.5) * 1.6)); l = 0.45 + 0.55 * kn * (1 - 0.35 * e); a = 0.2 + 0.8 * braid; } // 땋은 줄: 줄 사이로 두피가 보인다
    const i = (y * N + x) * 4, v = Math.round(Math.max(0, Math.min(1, l)) * 255); d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = Math.round((kind === 3 ? Math.max(0.2, Math.min(1, a)) : 0.55 + 0.45 * Math.max(0, Math.min(1, a))) * 255);
  }
  g.putImageData(im, 0, 0); t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; t.premultiplyAlpha = false; texs[kind] = t; return t;
}
const mats = new Map<string, THREE.Material>();
/** 머리카락 재질: 회색 그림 × 머리색, 그늘에서 죽지 않게 조금 스스로 낸다. 윤기 = 가닥 방향(hairT)을 따라 늘어지는 반사(해 쪽 조명 하나) + 가장자리 빛 — 검은 머리도 덩어리로 보이지 않게 */
export function hairMat(kind: number, hex: string): THREE.Material {
  const key = kind + hex; let m = mats.get(key); if (m) return m;
  const c = new THREE.Color(hex), map = texOf(kind), k = 2.4, col = new THREE.Color(Math.min(1, c.r * k + 0.012), Math.min(1, c.g * k + 0.011), Math.min(1, c.b * k + 0.01)); /* 검은 머리도 완전히 검지는 않게 */
  const mm = new THREE.MeshLambertMaterial({ map, color: col, emissive: col.clone().multiplyScalar(0.12), emissiveMap: map, vertexColors: true, alphaTest: 0.5, alphaToCoverage: true /* 가장자리를 계단 대신 다중 표본 덮개로 — 머리카락 경계가 딱딱하게 끊겨 보였다 */, side: THREE.DoubleSide });
  mm.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 hairT;\nvarying vec3 vHairT;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHairT = ( modelViewMatrix * vec4( hairT, 0.0 ) ).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vHairT;').replace('#include <envmap_fragment>', `
      {
        vec3 hV = normalize( vViewPosition ), hT = normalize( vHairT );
        float hx = HAIR_SPEC;
        #ifdef USE_MAP
          hx *= sampledDiffuseColor.g * 1.6;
        #endif
        #if NUM_DIR_LIGHTS > 0
          vec3 hH = normalize( directionalLights[ 0 ].direction + hV );
          float hd = dot( hT, hH ), hs = pow( max( 0.0, 1.0 - hd * hd ), 34.0 ) * max( 0.0, dot( normal, directionalLights[ 0 ].direction ) * 0.6 + 0.4 );
          outgoingLight += directionalLights[ 0 ].color * hs * ( diffuseColor.rgb * 1.3 + vec3( 0.11 ) * hx * hx );
        #endif
        float hr = pow( 1.0 - abs( dot( normal, hV ) ), 3.0 );
        outgoingLight += hr * ( diffuseColor.rgb * 0.6 + vec3( 0.035 ) * hx );
      }
      #include <envmap_fragment>`);
  };
  mm.defines = { HAIR_SPEC: ['1.0', '0.45', '0.3', '0.7'][kind] }; mm.customProgramCacheKey = () => 'ko11hair' + kind; mats.set(key, mm); return mm;
}
