/* 사실적인 머리(67차 시제품): Mixamo 캐릭터에서 떼어 낸 얼굴·머리카락·수염 메시(`public/heads/` — `dev/mixamo/extract.mjs`가 만든다)를 선수 몸의 머리 뼈에 붙인다.
   지금은 주소에 `?heads`가 있을 때만 받는다(머리 하나 = 삼각형 2.6만·1MB — 폰 영향과 쓸지 말지를 정하기 전). 못 받았으면 `player.ts`가 예전 머리(공 + 그린 얼굴)를 쓴다.
   좌표는 머리 뼈 기준(+X 앞, +Y 위, 머리 가운데가 원점), 묶음 형식은 extract.mjs의 3) 참고 */
import * as THREE from 'three';

export interface HeadAsset { name: string; avg: [number, number, number]; geo: Record<string, THREE.BufferGeometry>; skin: THREE.Texture; hair: THREE.Texture | null; }
export const HEADS: { ready: boolean; list: HeadAsset[] } = { ready: false, list: [] };
const HAIR_AVG = [0.42, 0.31, 0.22]; // 머리카락 그림의 평균 색(갈색) — 선수 머리색으로 물들일 때 나눈다

function parse(buf: ArrayBuffer): { name: string; avg: [number, number, number]; geo: Record<string, THREE.BufferGeometry> } {
  const dv = new DataView(buf), jl = dv.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, jl))); let o = 4 + jl; const geo: Record<string, THREE.BufferGeometry> = {};
  const pad = (n: number) => (n + 3) & ~3;
  for (const p of head.parts as { k: string; nv: number; ni: number; big: boolean }[]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf.slice(o, o + p.nv * 12)), 3)); o += p.nv * 12;
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf.slice(o, o + p.nv * 3)), 3, true)); o += pad(p.nv * 3);
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf.slice(o, o + p.nv * 8)), 2)); o += p.nv * 8;
    const ib = p.ni * (p.big ? 4 : 2); g.setIndex(new THREE.BufferAttribute(p.big ? new Uint32Array(buf.slice(o, o + ib)) : new Uint16Array(buf.slice(o, o + ib)), 1)); o += pad(ib);
    g.computeBoundingSphere(); geo[p.k] = g;
  }
  return { name: head.name, avg: head.avg, geo };
}
const tex = (url: string) => new Promise<THREE.Texture>((res, rej) => new THREE.TextureLoader().load(url, t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; res(t); }, undefined, rej));

/** 머리 묶음을 받는다(한 번). 실패하면 조용히 예전 머리 */
export async function loadHeads(base = './heads/'): Promise<void> {
  try {
    const idx = await (await fetch(base + 'index.json')).json() as { heads: { name: string; hair: boolean }[] };
    for (const h of idx.heads) {
      const [buf, skin, hair] = await Promise.all([fetch(base + h.name + '.bin').then(r => r.arrayBuffer()), tex(base + h.name + '_skin.jpg'), h.hair ? tex(base + h.name + '_hair.png') : Promise.resolve(null)]);
      HEADS.list.push({ ...parse(buf), skin, hair });
    }
    HEADS.ready = HEADS.list.length > 0;
  } catch { HEADS.ready = false; }
}
const mats = new Map<string, THREE.Material>();
const cached = (key: string, make: () => THREE.Material) => { let m = mats.get(key); if (!m) { m = make(); mats.set(key, m); } return m; };

/** 씨앗으로 머리 하나를 고른다 (없으면 null) */
export function headFor(seed: number): HeadAsset | null { return HEADS.ready ? HEADS.list[seed % HEADS.list.length] : null; }

/** 머리 그룹: 피부는 선수 피부색으로, 머리카락·수염은 머리색으로 물들인다. hairOn/beardOn으로 삭발·민얼굴 */
export function buildHead(h: HeadAsset, skinHex: string, hairHex: string, hairOn: boolean, beardOn: boolean, shadow: boolean): THREE.Group {
  const g = new THREE.Group(), sk = new THREE.Color(skinHex), hr = new THREE.Color(hairHex);
  const a = h.avg.map(v => Math.pow(v / 255, 2.2)), tint = new THREE.Color(Math.min(2.2, sk.r / a[0]), Math.min(2.2, sk.g / a[1]), Math.min(2.2, sk.b / a[2])); // 선형 공간에서 '목표 색 ÷ 그림의 평균 살색'
  const ha = HAIR_AVG.map(v => Math.pow(v, 2.2)), htint = new THREE.Color(Math.min(4, Math.max(0.34, hr.r / ha[0])), Math.min(4, Math.max(0.32, hr.g / ha[1])), Math.min(4, Math.max(0.32, hr.b / ha[2]))); // 검은 머리도 가닥이 보이게 바닥값
  const skinM = cached('s' + h.name + skinHex, () => new THREE.MeshLambertMaterial({ map: h.skin, color: tint }));
  const m = new THREE.Mesh(h.geo.skin, skinM); m.castShadow = shadow; g.add(m);
  if (h.hair) {
    const hairM = cached('h' + h.name + hairHex, () => new THREE.MeshLambertMaterial({ map: h.hair!, color: htint, alphaTest: 0.32, side: THREE.DoubleSide }));
    for (const k of ['hair', 'beard', 'lash']) { if (!h.geo[k] || (k === 'hair' && !hairOn) || (k === 'beard' && !beardOn)) continue; const q = new THREE.Mesh(h.geo[k], hairM); q.castShadow = shadow && k === 'hair'; g.add(q); }
  }
  return g;
}
