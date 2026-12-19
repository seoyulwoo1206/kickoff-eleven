import * as THREE from 'three';

/* 선수 몸(63차): 뼈대에 붙는 한 덩어리 메시(SkinnedMesh)의 지오메트리를 만든다.
   전엔 몸통·골반·위팔·아래팔·허벅지·정강이·발이 따로 도는 16개 조각이라 관절마다 공 모양 이음매가 보이고(무릎·팔꿈치), 바지는 다리마다 따로 달린 원통이었다.
   지금은 단면(고리)을 이어 붙인 관으로 다리·팔을 한 줄로 만들고, 관절 둘레의 점은 두 뼈에 나눠 매달아(가중치) 굽힐 때 살이 이어진다.
   좌표: 선 자세(팔은 내림), +X 앞·Y 위·Z 옆(i=0 다리/팔이 −Z, 1이 +Z). 단위 m, 배율 1(키는 모델의 root 배율). 뼈 번호는 `BONE`. */
export const BONE = { hips: 0, torso: 1, head: 2, thigh: 3, shin: 5, foot: 7, arm: 9, fore: 11 }; // thigh·shin·foot·arm·fore는 +i
export const HIP_Y = 0.9, TORSO_Y = 1.02, HEAD_Y = 1.68, THIGH = 0.44, SHIN = 0.42, UARM = 0.28, FARM = 0.26, ARM_Y = 0.452, LEG_Z = 0.092, ARM_Z = 0.2, FOOT_X = 0.062, FOOT_Y = 0.048;
export interface BodySpec { shirt: string; shorts: string; sock: string; band: string; skin: string; boot: string; gk: boolean; /** 체격(굵기 배율) */ bq: number; /** 사실적인 머리(67차 `heads.ts`)를 붙일 땐 귀·코 덩어리를 만들지 않는다 */ noFace?: boolean; /** 몸통 앞·뒤 반쪽(유니폼 텍스처 좌표가 든 회전체, 몸통 뼈 기준 좌표) */ torso: [THREE.BufferGeometry, THREE.BufferGeometry] }

type W = [number, number, number]; // 뼈 a, 뼈 b, b의 몫(0~1)
interface Ring { c: [number, number, number]; /** 앞(+)·뒤(−) 반지름, 옆 반지름 */ rf: number; rb: number; rz: number; col: string; sh?: number; w: W }
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

class Acc {
  pos: number[] = []; col: number[] = []; uv: number[] = []; si: number[] = []; sw: number[] = []; idx: number[][] = [[], [], []];
  private tmp = new THREE.Color();
  get n() { return this.pos.length / 3; }
  vert(x: number, y: number, z: number, col: string, sh: number, w: W, u = 0, v = 0) {
    const c = this.tmp.set(col); this.pos.push(x, y, z); this.col.push(c.r * sh, c.g * sh, c.b * sh); this.uv.push(u, v); this.si.push(w[0], w[1], 0, 0); this.sw.push(1 - w[2], w[2], 0, 0); return this.n - 1;
  }
  /** 삼각형들을 바깥을 보게 넣는다: 첫 삼각형의 법선이 `from`(관의 안쪽 점)에서 멀어지는 쪽이 아니면 전부 뒤집는다 */
  private tris(t: number[], from: [number, number, number], g = 0) {
    const P = this.pos; let flip = false;
    for (let k = 0; k + 2 < t.length; k += 3) { const a = t[k] * 3, b = t[k + 1] * 3, c = t[k + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (nx * nx + ny * ny + nz * nz < 1e-14) continue;
      flip = nx * ((P[a] + P[b] + P[c]) / 3 - from[0]) + ny * ((P[a + 1] + P[b + 1] + P[c + 1]) / 3 - from[1]) + nz * ((P[a + 2] + P[b + 2] + P[c + 2]) / 3 - from[2]) < 0; break; }
    for (let k = 0; k + 2 < t.length; k += 3) this.idx[g].push(t[k], flip ? t[k + 2] : t[k + 1], flip ? t[k + 1] : t[k + 2]);
  }
  /** 고리들을 차례로 이은 관. axis 'y' = 세로 관(팔다리·목), 'x' = 앞뒤로 누운 관(축구화). inner: 몸 안쪽을 보는 면을 조금 어둡게(±1 = 그 쪽이 안쪽) */
  tube(rings: Ring[], seg: number, o: { axis?: 'y' | 'x'; cap0?: number; cap1?: number; inner?: number; ao?: number; sole?: string } = {}) {
    const ax = o.axis ?? 'y', base = this.n;
    for (const r of rings) for (let j = 0; j < seg; j++) { const th = j / seg * Math.PI * 2, c = Math.cos(th), s = Math.sin(th), sh = (r.sh ?? 1) * (o.inner ? 1 - (o.ao ?? 0.1) * Math.max(0, -o.inner * s) : 1);
      if (ax === 'y') this.vert(r.c[0] + (c >= 0 ? r.rf : r.rb) * c, r.c[1], r.c[2] + r.rz * s, r.col, sh, r.w);
      else { const y = r.c[1] + (c >= 0 ? r.rf * c : -r.rb * Math.min(1, -c * 1.6)); this.vert(r.c[0], y, r.c[2] + r.rz * s * (c < -0.55 ? 0.9 : 1), o.sole && c < -0.5 ? o.sole : r.col, sh, r.w); } } // 축구화: 아래쪽은 평평하게 눌러 밑창
    const t: number[] = [];
    for (let k = 0; k + 1 < rings.length; k++) for (let j = 0; j < seg; j++) { const a = base + k * seg + j, b = base + k * seg + (j + 1) % seg, c = a + seg, d = b + seg; t.push(a, b, d, a, d, c); }
    const mid = rings[rings.length >> 1].c, m2 = rings[Math.max(0, (rings.length >> 1) - 1)].c; this.tris(t, [(mid[0] + m2[0]) / 2, (mid[1] + m2[1]) / 2, (mid[2] + m2[2]) / 2]);
    const cap = (k: number, h: number) => { const r = rings[k], d: [number, number, number] = ax === 'y' ? [0, h, 0] : [h, 0, 0], v = this.vert(r.c[0] + d[0], r.c[1] + d[1], r.c[2] + d[2], r.col, r.sh ?? 1, r.w), f: number[] = [];
      for (let j = 0; j < seg; j++) f.push(v, base + k * seg + j, base + k * seg + (j + 1) % seg); this.tris(f, [r.c[0] - d[0] * 3 - (ax === 'y' ? 0 : Math.sign(h) * 0.05), r.c[1] - d[1] * 3 - (ax === 'y' ? Math.sign(h) * 0.05 : 0), r.c[2]]); };
    if (o.cap0 != null) cap(0, o.cap0); if (o.cap1 != null) cap(rings.length - 1, o.cap1);
  }
  /** 타원체 덩어리 (귀·코·엄지) */
  blob(c: [number, number, number], r: [number, number, number], col: string, w: W, sh = 1) {
    const g = new THREE.SphereGeometry(1, 7, 5), A = g.attributes.position, base = this.n; for (let k = 0; k < A.count; k++) this.vert(c[0] + A.getX(k) * r[0], c[1] + A.getY(k) * r[1], c[2] + A.getZ(k) * r[2], col, sh, w);
    const I = g.index!; for (let k = 0; k < I.count; k++) this.idx[0].push(base + I.getX(k)); g.dispose();
  }
  /** 몸통 반쪽(유니폼 텍스처): 좌표를 굵기·높이에 맞춰 옮기고, 아래 자락은 골반에·어깨 끝은 팔에 조금 매단다 */
  torso(g: THREE.BufferGeometry, group: number, k: number, armZ: number) {
    const A = g.attributes.position, U = g.attributes.uv, I = g.index!, base = this.n;
    for (let v = 0; v < A.count; v++) { const x = A.getX(v) * k, yr = A.getY(v), z = A.getZ(v) * k;
      const wa = sm(armZ * 0.62, armZ * 0.95, Math.abs(z)) * sm(0.31, 0.41, yr) * 0.45, wh = 1 - sm(-0.1, 0.07, yr);
      const w: W = wa > 0.01 ? [BONE.torso, BONE.arm + (z > 0 ? 1 : 0), wa] : [BONE.torso, BONE.hips, wh * 0.85];
      this.vert(x, TORSO_Y + yr, z, '#ffffff', 1, w, U.getX(v), U.getY(v)); }
    for (let q = 0; q < I.count; q++) this.idx[group].push(base + I.getX(q));
  }
  build() {
    const g = new THREE.BufferGeometry(), all = [...this.idx[0], ...this.idx[1], ...this.idx[2]];
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4)); g.setIndex(all);
    let s = 0; this.idx.forEach((ix, m) => { g.addGroup(s, ix.length, m); s += ix.length; });
    g.computeVertexNormals();
    // 같은 자리에 겹친 점(색이 바뀌는 고리·몸통 앞뒤 반쪽의 옆선)은 법선을 평균해 이음매가 안 보이게
    const N = g.attributes.normal, P = this.pos, map = new Map<string, number[]>();
    for (let v = 0; v < this.n; v++) { const key = Math.round(P[v * 3] * 2e3) + ',' + Math.round(P[v * 3 + 1] * 2e3) + ',' + Math.round(P[v * 3 + 2] * 2e3); const a = map.get(key); if (a) a.push(v); else map.set(key, [v]); }
    for (const a of map.values()) { if (a.length < 2) continue; let x = 0, y = 0, z = 0; for (const v of a) { x += N.getX(v); y += N.getY(v); z += N.getZ(v); } const L = Math.hypot(x, y, z) || 1; for (const v of a) N.setXYZ(v, x / L, y / L, z / L); }
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.7); g.boundingBox = new THREE.Box3(new THREE.Vector3(-1.2, -0.2, -1.2), new THREE.Vector3(1.2, 2.2, 1.2));
    return g;
  }
}

// 다리 단면: [골반 관절에서 아래로(m), 앞 반지름, 뒤 반지름, 옆 반지름] — 허벅지는 앞(대퇴근)이, 종아리는 뒤가 볼록하고 무릎·발목에서 가늘다
const LEG: [number, number, number, number][] = [[0.04, 0.05, 0.052, 0.05], [0, 0.076, 0.078, 0.07], [-0.08, 0.08, 0.079, 0.074], [-0.17, 0.076, 0.073, 0.069], [-0.27, 0.067, 0.063, 0.06], [-0.36, 0.057, 0.053, 0.053], [-0.41, 0.05, 0.046, 0.047],
  [-0.44, 0.052, 0.044, 0.048], [-0.47, 0.048, 0.044, 0.046], [-0.5, 0.043, 0.047, 0.045], [-0.56, 0.041, 0.054, 0.049], [-0.62, 0.04, 0.057, 0.05], [-0.69, 0.037, 0.049, 0.043], [-0.76, 0.032, 0.037, 0.034], [-0.81, 0.029, 0.031, 0.03], [-0.845, 0.028, 0.03, 0.029]];
const SOCK_TOP = -0.5, BAND_END = -0.56, HEM = -0.235;
// 팔 단면: [어깨 관절에서 아래로, 앞, 뒤, 옆]. 소매(-0.15까지) → 위팔 → 팔꿈치(-0.28) → 아래팔 → 손목
const SLEEVE: [number, number, number, number, number][] = [[0.022, 0.04, 0.04, 0.034, 0.014], [-0.015, 0.052, 0.052, 0.049, 0.004], [-0.06, 0.054, 0.054, 0.05, 0], [-0.11, 0.051, 0.051, 0.048, 0], [-0.15, 0.052, 0.052, 0.049, 0]]; // 다섯째 값: 몸 쪽으로 당기는 양
const ARM: [number, number, number, number][] = [[-0.15, 0.046, 0.044, 0.043], [-0.2, 0.047, 0.044, 0.043], [-0.245, 0.041, 0.041, 0.039], [-0.28, 0.037, 0.04, 0.037], [-0.31, 0.04, 0.038, 0.038], [-0.37, 0.039, 0.036, 0.037], [-0.45, 0.032, 0.03, 0.03], [-0.51, 0.025, 0.024, 0.023], [-0.54, 0.022, 0.021, 0.02]];
const HAND: [number, number, number, number][] = [[-0.56, 0.024, 0.024, 0.012], [-0.6, 0.031, 0.031, 0.014], [-0.64, 0.029, 0.029, 0.013], [-0.675, 0.019, 0.019, 0.01]];
const lerpLeg = (rel: number) => { for (let k = 1; k < LEG.length; k++) if (rel >= LEG[k][0]) { const a = LEG[k - 1], b = LEG[k], t = (rel - a[0]) / (b[0] - a[0]); return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t]; } return LEG[LEG.length - 1].slice(1); };

export function buildBody(sp: BodySpec): THREE.BufferGeometry {
  const A = new Acc(), bq = sp.bq, kL = 1.14 * bq, kT = 1.06 * bq, dark = (c: string, f: number) => '#' + new THREE.Color(c).multiplyScalar(f).getHexString();
  // 골반(바지 윗부분): 허리 → 엉덩이(뒤가 볼록) → 가랑이
  { const w: W = [BONE.hips, BONE.hips, 0], R = (rel: number, rf: number, rb: number, rz: number, sh = 1): Ring => ({ c: [0, HIP_Y + rel, 0], rf: rf * bq, rb: rb * bq, rz: rz * bq, col: sp.shorts, sh, w });
    A.tube([R(0.135, 0.078, 0.084, 0.136), R(0.07, 0.088, 0.096, 0.15), R(0, 0.1, 0.118, 0.172), R(-0.06, 0.094, 0.114, 0.166, 0.94), R(-0.105, 0.066, 0.08, 0.1, 0.8)], 18, { cap0: 0.012, cap1: -0.02 }); }
  for (const i of [0, 1]) { const s = i ? 1 : -1, z = s * LEG_Z * bq, th = BONE.thigh + i, shn = BONE.shin + i;
    // 바지 자락: 위는 골반에, 아래는 허벅지에 매달려 다리를 들면 같이 딸려 온다. 끝단 안쪽은 어둡게 접어 넣는다
    { const R = (rel: number, rf: number, rb: number, rz: number, wh: number, col = sp.shorts, sh = 1): Ring => ({ c: [0.002, HIP_Y + rel, z], rf: rf * bq, rb: rb * bq, rz: rz * bq, col, sh, w: [th, BONE.hips, wh] }), t = lerpLeg(HEM);
      A.tube([R(0.04, 0.098, 0.102, 0.092, 0.75), R(-0.03, 0.104, 0.107, 0.096, 0.4), R(-0.11, 0.104, 0.104, 0.095, 0), R(-0.19, 0.101, 0.099, 0.092, 0), R(HEM, 0.104, 0.101, 0.095, 0), R(HEM, t[0] * 1.14 + 0.002, t[1] * 1.14 + 0.002, t[2] * 1.14 + 0.002, 0, dark(sp.shorts, 0.5))], 16, { inner: s, ao: 0.12 }); }
    // 다리: 허벅지 → 무릎 → 종아리(스타킹) → 발목. 무릎 둘레(±5cm)는 허벅지·정강이 뼈에 나눠 매단다
    { const rings: Ring[] = []; const add = (rel: number, r: number[], col: string, sh = 1) => rings.push({ c: [rel > -0.4 ? 0.004 : 0, HIP_Y + rel, z], rf: r[0] * kL, rb: r[1] * kL, rz: r[2] * kL, col, sh, w: [th, shn, sm(-0.39, -0.5, rel)] });
      for (const L of LEG) { const rel = L[0], r = L.slice(1), sk = rel > HEM - 0.01 ? 0.78 : rel > -0.3 ? 0.92 : 1; // 바지 밑은 그늘
        if (rel > SOCK_TOP + 1e-6) add(rel, r, rel > -0.1 ? sp.shorts : sp.skin, sk); /* 맨 위(바지 속)는 바지 색 — 골반 옆으로 살색이 비치지 않게 */ else if (rel > BAND_END + 1e-6) { if (rel === SOCK_TOP) add(rel, r, sp.skin); add(rel, r, sp.band); } else { if (rel === BAND_END) add(rel, r, sp.band); add(rel, r, sp.sock); } }
      A.tube(rings, 14, { inner: s, ao: 0.1, cap0: 0.01 }); }
    // 축구화: 뒤꿈치 → 발목 → 발등 → 앞코, 밑은 평평한 밑창
    { const w: W = [BONE.foot + i, BONE.foot + i, 0], R = (x: number, cy: number, ru: number, rz: number): Ring => ({ c: [x, cy, z], rf: ru, rb: cy - 0.004, rz, col: sp.boot, w });
      A.tube([R(-0.068, 0.045, 0.034, 0.03), R(-0.045, 0.05, 0.05, 0.04), R(-0.012, 0.052, 0.056, 0.044), R(0.03, 0.046, 0.048, 0.046), R(0.075, 0.04, 0.035, 0.048), R(0.12, 0.034, 0.026, 0.045), R(0.158, 0.028, 0.019, 0.036)], 12, { axis: 'x', cap0: -0.014, cap1: 0.024, sole: '#0b0b0d' }); }
    // 팔: 어깨(삼각근)·소매 → 위팔 → 팔꿈치 → 아래팔 → 손. 어깨 꼭대기는 몸통에 반쯤 매달아 팔을 들어도 어깨선이 이어진다
    { const az = s * ARM_Z * bq, y0 = TORSO_Y + ARM_Y, ua = BONE.arm + i, fa = BONE.fore + i, slv = sp.shirt, armCol = sp.gk ? sp.shirt : sp.skin;
      const sl: Ring[] = SLEEVE.map(([rel, rf, rb, rz, pull], k): Ring => ({ c: [0, y0 + rel, az - s * pull * bq], rf: rf * kL, rb: rb * kL, rz: rz * kL, col: slv, w: [ua, BONE.torso, k === 0 ? 0.5 : k === 1 ? 0.25 : 0] }));
      const e = ARM[0]; sl.push({ c: [0, y0 + e[0], az], rf: e[1] * kL + 0.002, rb: e[2] * kL + 0.002, rz: e[3] * kL + 0.002, col: dark(slv, 0.5), w: [ua, ua, 0] }); // 소매 끝 안쪽
      A.tube(sl, 12, { inner: s, ao: 0.08, cap0: 0.02 });
      const ar: Ring[] = ARM.map(([rel, rf, rb, rz]): Ring => ({ c: [0, y0 + rel, az], rf: rf * kL, rb: rb * kL, rz: rz * kL, col: armCol, sh: rel > -0.16 ? 0.8 : rel > -0.21 ? 0.94 : 1, w: [ua, fa, sm(-0.24, -0.32, rel)] }));
      const hk = sp.gk ? 1.4 : 1, hz = sp.gk ? 1.9 : 1, hc = sp.gk ? '#ececec' : sp.skin;
      if (sp.gk) { const l = ARM[ARM.length - 1]; ar.push({ c: [0, y0 + l[0], az], rf: l[1] * kL, rb: l[2] * kL, rz: l[3] * kL, col: hc, w: [fa, fa, 0] }); }
      for (const [rel, rf, rb, rz] of HAND) ar.push({ c: [0.004, y0 + rel, az], rf: rf * kL * hk, rb: rb * kL * hk, rz: rz * kL * hz, col: hc, w: [fa, fa, 0] });
      A.tube(ar, 12, { inner: s, ao: 0.08, cap1: -0.014 });
      if (!sp.gk) A.blob([0.032 * kL, y0 - 0.588, az], [0.011, 0.022, 0.009], sp.skin, [fa, fa, 0]); } // 엄지
  }
  // 목: 옷깃 안에서 턱 밑까지 (아래는 몸통, 위는 머리에 매단다)
  { const R = (y: number, r: number, wh: number, sh = 1): Ring => ({ c: [-0.004, y, 0], rf: r, rb: r * 1.04, rz: r * 0.98, col: sp.skin, sh, w: [BONE.torso, BONE.head, wh] });
    A.tube([R(1.47, 0.064, 0, 0.8), R(1.52, 0.055, 0, 0.86), R(1.575, 0.05, 0.5, 0.92), R(1.63, 0.051, 1)], 14); }
  // 귀·코 (머리 뼈)
  if (!sp.noFace) { const w: W = [BONE.head, BONE.head, 0]; A.blob([-0.004, HEAD_Y - 0.004, 0.09], [0.016, 0.028, 0.012], sp.skin, w); A.blob([-0.004, HEAD_Y - 0.004, -0.09], [0.016, 0.028, 0.012], sp.skin, w); A.blob([0.09, HEAD_Y - 0.022, 0], [0.012, 0.017, 0.012], sp.skin, w); }
  A.torso(sp.torso[0], 1, kT, ARM_Z * bq); A.torso(sp.torso[1], 2, kT, ARM_Z * bq);
  return A.build();
}
