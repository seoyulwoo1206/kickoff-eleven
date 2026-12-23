/* 사실적인 선수 몸(67차): Mixamo 캐릭터에서 옮긴 몸·옷 메시와 뼈대 하나(`public/chars/<몸>.bin`) + 바꿔 끼우는 머리 여럿(`h_<이름>.bin` — 얼굴·머리카락·수염·속눈썹). 묶음은 `dev/mixamo/extract_char.mjs`가 만든다.
   주소에 `?chars`·`#chars`가 있거나 localStorage `ko11chars`가 있을 때만 받는다(`main.ts`). `PlayerModel`은 자세를 예전처럼 자기 뼈 13개로 계산하고(`update`), `CharRig.sync`가 그 회전을 Mixamo 뼈대(65개)로 옮긴다:
   우리 뼈의 모델 공간 회전 D(쉬는 자세 = 회전 없음)를 Mixamo 뼈의 '기준 자세'(T자 자세에서 팔만 내린 것) 위에 얹는다 — Q = D × A × R_T. 매달리지 않은 뼈(척추 위쪽·쇄골·목·손가락)는 쉬는 자세 그대로 부모를 따른다.
   유니폼: 셔츠 앞·뒤는 지금의 유니폼 텍스처(무늬·등번호)를 평면으로 입히고, 바지·스타킹·축구화는 한 메시에 정점 색. 피부는 선수 피부색 ÷ 그림의 평균 살색으로 물들인다(몸·머리 따로).
   머리는 몸의 머리 뼈 자리·머리 크기에 맞춰 옮겨져 있어 어느 캐릭터 것이든 같은 뼈대에 매달린다(이음매는 셔츠 깃 안) — `charFor`가 머리 모양·수염·피부 톤에 가장 맞는 머리를 고른다.
   메시마다 가까이용(전체)·멀리용(이름 끝 L — 격자로 줄인 것) 두 벌: `setDetail` */
import * as THREE from 'three';
import { lookBit } from '../../data/looks';
import { HAIR_BINS, hairBin, hairCover, hairFor, hairMat, hairSample, hairDir, hairTap, HAIR_NA, ownHair, STYLES } from './hair';
import type { HairStyle } from './hair';

interface BoneDef { n: string; p: number; pos: number[]; quat: number[]; scl: number[]; }
type Geos = Record<string, THREE.BufferGeometry>;
export interface BodyAsset { name: string; avg: number[]; height: number; hipY: number; bones: BoneDef[]; geo: Geos; skin: THREE.Texture; inv: THREE.Matrix4[]; restQ: THREE.Quaternion[]; /** 뼈마다 그 뼈의 정점이 따라갈 뼈(자기 또는 접힌 조상 — `foldMap`) */ fold: Int16Array; }
export interface HeadAsset { name: string; avg: number[]; hairAvg: number[] | null; beardAvg: number[] | null; geo: Geos; face: THREE.Texture; hair: THREE.Texture | null; beard: THREE.Texture | null; hasHair: boolean; hasBeard: boolean; meta: HeadMeta; /** 두개골(눈썹 위)·턱 치수, 머리 뼈 기준 cm */ skull: { w: number; top: number; zf: number; zb: number }; jaw: { w: number; chin: number; zf: number }; /** 큰 그림(1024²)을 쓰는 머리 — 선수별 얼굴 그림을 768²로 */ big?: boolean; /** 이 얼굴의 표지 높이 [입, 코끝, 눈, 눈썹] — 기성 얼굴과 다르면(생성한 머리) `canonY`가 기성 자리로 대응시킨다 */ lm?: number[]; }
export const CHARS: { ready: boolean; /** 옵션으로 끔(`opts.chars`) — 묶음을 받았어도 예전 모델 */ off: boolean; body: BodyAsset | null; heads: HeadAsset[] } = { ready: false, off: false, body: null, heads: [] };
/** 틀 하나(2026-12-22, 사용자: '선수 전체를 하나의 AI 모형틀로, 키·몸무게·머리카락·눈 등만 바꿔 개성만'): 모든 선수가 이 머리 묶음 하나를 쓰고 변형·피부색·머리카락·수염 그림·눈 크기로만 달라진다. 받는 것도 몸 + 이 머리뿐(배포본 약 1.5MB). null이면 전처럼 여러 얼굴에서 고른다 */
export const ONE: { head: string | null } = { head: 't12' };

/** 머리마다: face = 얼굴로 쓸 몫(0이면 머리카락만 빌려 쓴다 — 여자 캐릭터), tone = 원래 피부 톤(0 밝음 ~ 5 어두움), asia = 동아시아 선수에게 더 어울리는 정도,
    hair = 그 머리카락이 맡는 머리 모양(`looks.ts`: 1 짧게 깎음 · 2 짧은 머리 · 3 앞을 세운 머리 · 4 긴 머리 · 5 곱슬 · 6 묶은 머리 · 7 땋은 머리 — 삭발 0은 머리카락을 빼면 된다). 표에 없는 머리는 기본값 */
/** tr = 그 얼굴이 원래 가진 생김새 [얼굴형 0 길쭉·1 보통·2 둥근·3 각진, 눈썹, 눈, 코, 입술 (0 작게·1 보통·2 크게)] — 선수의 사진 참고 값과 가까운 얼굴을 고르고 모자란 만큼만 변형한다.
    fr·sd = 그 머리카락이 앞머리를 내렸나·옆을 짧게 쳤나 */
interface HeadMeta { face: number; tone: number; asia?: number; hair?: number[]; tr?: number[]; fr?: number; sd?: number; /** 이 선수(영문 이름) 전용 얼굴 — 그 선수의 특징을 글로 적어 만든 가상 인물. 다른 선수에겐 안 쓰고 변형도 안 한다 */ who?: string; /** 입꼬리가 올라간 채 만들어진 얼굴: 그만큼(cm) 내린다 */ smile?: number; }
const DEF_META: HeadMeta = { face: 0.5, tone: 1, hair: [2] };
const META: Record<string, HeadMeta> = {
  ch01: { face: 0.5, tone: 1, tr: [3, 1, 1, 1, 1] }, ch02: { face: 0, tone: 1, hair: [6] }, ch08: { face: 0.9, tone: 2, hair: [1, 5], tr: [1, 2, 1, 1, 1], fr: 0, sd: 1 }, ch12: { face: 1, tone: 5, hair: [1], tr: [2, 1, 1, 2, 2], fr: 0, sd: 1 },
  ch22: { face: 0, tone: 1, hair: [6, 7] }, ch23: { face: 1.3, tone: 1, hair: [3], tr: [0, 1, 1, 1, 1], fr: 0, sd: 1 }, ch26: { face: 0, tone: 4, hair: [5, 7], fr: 1, sd: 0 }, ch28: { face: 1, tone: 5, hair: [1], tr: [1, 1, 1, 2, 2], fr: 0, sd: 1 },
  ch31: { face: 1, tone: 1, asia: 1, hair: [2], tr: [2, 1, 0, 0, 1], fr: 0, sd: 1 }, ch33: { face: 1.3, tone: 1, hair: [2, 3], tr: [3, 2, 1, 1, 1], fr: 0, sd: 0 }, ch37: { face: 0, tone: 1, hair: [6] }, ch38: { face: 1.2, tone: 1, hair: [2, 3], tr: [1, 1, 1, 1, 1], fr: 1, sd: 1 },
  ch42: { face: 1, tone: 1, asia: 0.1, hair: [4, 2], tr: [0, 1, 1, 0, 1], fr: 1, sd: 0 }, remy: { face: 0.15, tone: 0, hair: [4, 5], tr: [1, 1, 1, 1, 0], fr: 1, sd: 0 },
};
/** 생성한 머리(Tripo — 가상 인물, `dev/tripo/extract_tripo.mjs`): 민머리(머리카락은 `hair.ts`), 눈알·속눈썹 메시 없음 */
Object.assign(META, { t01: { face: 0, tone: 1, asia: 1, tr: [0, 2, 0, 1, 1] } /* 글 설명만으로 만든 것 — 눈썹·눈매가 과장돼(사용자: '관우 같다') 뺐다 */, t02: { face: 1.6, tone: 5, tr: [1, 1, 1, 2, 2] },
  /* 가상 인물 사진(Tripo의 그림 생성) → 3D: 훨씬 실제 사람 같다 */
  t03: { face: 2.4, tone: 1, asia: 1, tr: [1, 1, 0, 1, 1] }, t08: { face: 2.4, tone: 0, asia: 1, tr: [0, 0, 0, 0, 0] }, t09: { face: 2.4, tone: 1, asia: 1, tr: [3, 1, 1, 1, 1] }, t10: { face: 2.4, tone: 2, asia: 1, tr: [2, 0, 0, 2, 2] },
  /* 선수 전용: 그 선수의 널리 알려진 특징(나이대·얼굴형·눈매·코·입술)을 글로 적어 만든 가상 인물 — 실제 사진은 쓰지 않는다 */
  t11: { face: 1, tone: 1, tr: [1, 1, 1, 1, 1] }, t12: { face: 1, tone: 1, tr: [1, 1, 1, 1, 1], smile: 0.32 } /* 틀(`ONE`) — 생김새 기준값은 전부 보통. t11 = 가상 한국인(첫 틀), t12 = 어느 지역 사람으로도 보이는 평균 얼굴 */, t04: { face: 1, tone: 1, asia: 1, who: 'Son Heung-min' }, t05: { face: 1, tone: 1, asia: 1, who: 'Lee Kang-in' }, t06: { face: 1, tone: 1, asia: 1, who: 'Kim Min-jae' }, t07: { face: 1, tone: 1, asia: 1, who: 'Hwang Hee-chan' } } as Record<string, HeadMeta>);
/** 얼굴 변형·그리기가 쓰는 자리(입 3.9 · 코끝 7.6 · 눈 11.5 · 눈썹 13.4, 턱 끝 −2.3 · 정수리 22)는 기성 얼굴 기준 — 표지가 다른 얼굴은 그 높이를 기성 높이로 옮겨서 본다(구간마다 직선) */
const CANON = [-2.3, 3.9, 7.6, 11.5, 13.4, 22];
function canonY(h: HeadAsset): ((y: number) => number) | null { if (!h.lm) return null; const a = [-2.3, ...h.lm, 22]; return y => { if (y <= a[0]) return y; for (let i = 1; i < a.length; i++) if (y < a[i] || i === a.length - 1) return CANON[i - 1] + (y - a[i - 1]) / (a[i] - a[i - 1]) * (CANON[i] - CANON[i - 1]); return y; }; }
const ASIA = new Set(['KOR', 'JPN', 'CHN', 'PRK', 'VIE', 'THA', 'IDN', 'MAS', 'PHI', 'TPE', 'HKG']);

function parse(buf: ArrayBuffer) {
  const dv = new DataView(buf), jl = dv.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, jl))); let o = 4 + jl; const geo: Geos = {};
  const pad = (n: number) => (n + 3) & ~3;
  for (const p of head.meshes as { k: string; nv: number; ni: number; big: boolean }[]) {
    const g = new THREE.BufferGeometry(), nv = p.nv;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf.slice(o, o + nv * 12)), 3)); o += nv * 12;
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf.slice(o, o + nv * 3)), 3, true)); o += pad(nv * 3);
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf.slice(o, o + nv * 8)), 2)); o += nv * 8;
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(new Uint8Array(buf.slice(o, o + nv * 4))), 4)); o += nv * 4;
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(buf.slice(o, o + nv * 4)), 4, true)); o += nv * 4;
    const ib = p.ni * (p.big ? 4 : 2); g.setIndex(new THREE.BufferAttribute(p.big ? new Uint32Array(buf.slice(o, o + ib)) : new Uint16Array(buf.slice(o, o + ib)), 1)); o += pad(ib);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 90, 0), 260); geo[p.k] = g;
  }
  return { head, geo };
}
function makeBones(defs: BoneDef[]): THREE.Bone[] {
  const bs = defs.map(d => { const b = new THREE.Bone(); b.name = d.n; b.position.fromArray(d.pos); b.quaternion.fromArray(d.quat); b.scale.fromArray(d.scl); return b; });
  defs.forEach((d, i) => { if (d.p >= 0) bs[d.p].add(bs[i]); });
  return bs;
}
const tex = (url: string) => new Promise<THREE.Texture>((res, rej) => new THREE.TextureLoader().load(url, t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; res(t); }, undefined, rej));
const bin = (url: string) => fetch(url).then(r => { if (!r.ok) throw new Error(url); return r.arrayBuffer(); });

/** 우리 뼈가 움직이는 뼈(`CharRig`의 짝)와 메시를 매다는 맞춤 뼈 — 이 뼈들과 그 조상만 매 프레임 계산한다 */
const LIVE = new Set(['Hips', 'Spine', 'Head', 'HairFit', 'BeardFit', ...['Left', 'Right'].flatMap(s => ['UpLeg', 'Leg', 'Foot', 'Arm', 'ForeArm'].map(n => s + n))]);
/** 1222-D: 움직이지 않는 뼈(손·손가락·발끝 — 부모에 늘 쉬는 자세로 붙어 있다)는 가장 가까운 '살아 있는' 조상으로 접는다. 묶을 때의 자세가 쉬는 자세라(`inv` = 쉬는 자세의 역행렬) 정점을 조상 뼈에 매달아도 결과가 같다 — 뼈 67개 가운데 20개쯤만 남는다 */
function foldMap(defs: BoneDef[]): Int16Array {
  const n = defs.length, live = new Uint8Array(n), f = new Int16Array(n);
  for (let i = 0; i < n; i++) if (LIVE.has(defs[i].n)) for (let j = i; j >= 0 && !live[j]; j = defs[j].p) live[j] = 1;
  for (let i = 0; i < n; i++) { let j = i; while (!live[j] && defs[j].p >= 0) j = defs[j].p; f[i] = live[j] ? j : i; }
  return f;
}
function foldSkin(geo: Geos, f: Int16Array) { for (const g of Object.values(geo)) { const a = g.attributes.skinIndex.array as Uint16Array; for (let i = 0; i < a.length; i++) a[i] = f[a[i]]; } }
export async function loadChars(base = './chars/'): Promise<void> {
  try {
    const idx = await (await fetch(base + 'index.json')).json() as { body: string; heads: { name: string; hair: boolean; beard: boolean; beardOwn: boolean; big?: boolean; lm?: number[] }[] };
    const [bbuf, skin] = await Promise.all([bin(base + idx.body + '.bin'), tex(base + idx.body + '_skin.jpg')]);
    const { head, geo } = parse(bbuf), bones = makeBones(head.bones), tmp = new THREE.Group(); bones.forEach((b, i) => { if (head.bones[i].p < 0) tmp.add(b); }); tmp.updateMatrixWorld(true);
    const inv = bones.map(b => new THREE.Matrix4().copy(b.matrixWorld).invert()), restQ = bones.map(b => b.getWorldQuaternion(new THREE.Quaternion())); // 쉬는(T자) 자세: 뼈대 공간의 역행렬·회전
    const fold = foldMap(head.bones); foldSkin(geo, fold);
    CHARS.body = { name: head.name, avg: head.avg, height: head.height, hipY: head.hipY, bones: head.bones, geo, skin, inv, restQ, fold };
    const heads = await Promise.all(idx.heads.filter(h => !ONE.head || h.name === ONE.head).map(async h => {
      try {
        const [buf, face, hair, beard] = await Promise.all([bin(base + 'h_' + h.name + '.bin'), tex(base + 'h_' + h.name + '_face.jpg'), h.hair ? tex(base + 'h_' + h.name + '_hair.png') : null, h.beardOwn ? tex(base + 'h_' + h.name + '_beard.png') : null]);
        const q = parse(buf); foldSkin(q.geo, fold); return { name: h.name, avg: q.head.avg, hairAvg: q.head.hairAvg, beardAvg: q.head.beardAvg, geo: q.geo, face, hair, beard, hasHair: !!q.geo.hair, hasBeard: !!q.geo.beard, skull: q.head.skull, jaw: q.head.jaw, big: !!h.big, lm: h.lm, meta: META[h.name] ?? DEF_META } as HeadAsset;
      } catch { return null; }
    }));
    CHARS.heads = heads.filter((h): h is HeadAsset => !!h);
    CHARS.ready = CHARS.heads.length > 0;
  } catch { CHARS.ready = false; }
}
/** 확인용(개발): cycle을 0으로 두면 선수마다 머리를 차례로 하나씩(자기 머리카락·수염 그대로) */
/** 직접 만드는 머리카락(`hair.ts`)을 쓸지 — 끄면 기성 머리카락 메시(비교용) */
export const OWN = { hair: true };
export const DBG: { /** 확인용: 모든 선수에게 이 머리 모양(`hair.ts` `STYLES`의 열쇠)을 차례로 */ styles?: string[]; si?: number; cycle?: number; /** [얼굴, 머리카락, 수염] 이름 묶음을 차례로 */ list?: [string, string | null, string | null][] } = {};
export interface CharPick { body: BodyAsset; /** 얼굴 */ head: HeadAsset; /** 머리카락·수염을 빌려 올 머리(같은 머리일 수도) */ hair: HeadAsset | null; beard: HeadAsset | null; }
/** 이 선수의 머리: 얼굴은 피부 톤·국적에 맞는 몫으로, 머리카락은 머리 모양이 맞는 것 가운데(얼굴과 같은 머리면 더), 수염은 수염 메시가 있는 머리에서 — 씨앗으로 고른다(같은 선수는 늘 같은 얼굴).
    머리카락·수염은 다른 머리 것도 두개골·턱 치수에 맞춰 끼운다(`CharRig`의 맞춤 뼈) */
export function charFor(seed: number, want: { style: number; beard: boolean; tone: number; nat?: string; feat?: Feat; nameEn?: string }): CharPick | null {
  if (!CHARS.ready || CHARS.off || !CHARS.body) return null;
  if (ONE.head) { const h = CHARS.heads.find(x => x.name === ONE.head) ?? CHARS.heads[0]; return { body: CHARS.body, head: h, hair: null, beard: null }; }
  if (DBG.cycle !== undefined) { const by = (n: string | null) => CHARS.heads.find(h => h.name === n) ?? null; if (DBG.list) { const [a, b, c] = DBG.list[DBG.cycle++ % DBG.list.length]; return { body: CHARS.body, head: by(a) ?? CHARS.heads[0], hair: by(b), beard: by(c) }; } const h = CHARS.heads[DBG.cycle++ % CHARS.heads.length]; return { body: CHARS.body, head: h, hair: h.hasHair ? h : null, beard: h.hasBeard ? h : null }; }
  const H = CHARS.heads, asia = !!want.nat && ASIA.has(want.nat), f = want.feat, fv = f ? [f.face, f.brow, f.eyes, f.nose, f.lips] : [];
  /** 생김새가 가까운 정도: 아는 값마다 차이만큼 깎는다(얼굴형은 종류라 다르면 1, 보통(1)과는 0.5) */
  const like = (h: HeadAsset) => { const t = h.meta.tr; if (!t) return 1; let d = 0; fv.forEach((v, i) => { if (v === undefined) return; d += i === 0 ? (v === t[0] ? 0 : v === 1 || t[0] === 1 ? 0.5 : 1) * 1.4 : Math.abs(v - t[i]) * 0.8; }); return Math.exp(-(asia ? 0.4 : 0.9) * d); }; /* 동아시아 선수는 생김새 맞추기보다 동아시아 얼굴 쪽이 먼저 */
  const pick = (w: number[], salt: number): HeadAsset | null => { const tot = w.reduce((a, b) => a + b, 0); if (tot <= 0) return null; let r = lookBit(seed, salt) * tot; for (let i = 0; i < H.length; i++) { r -= w[i]; if (r < 0) return H[i]; } return H[H.length - 1]; };
  const head = (want.nameEn ? H.find(h => h.meta.who === want.nameEn) : null) ?? pick(H.map(h => (h.meta.who ? 0 : h.meta.face) * Math.exp(-0.6 * Math.abs(h.meta.tone - want.tone)) * (h.meta.tone - want.tone >= 2 ? 0.02 : 1) /* 어두운 얼굴 그림은 밝은 피부색으로 못 올린다(곱 색 한계) — 밝은 선수에겐 거의 안 뽑는다 */ * (asia ? 0.03 + 3 * (h.meta.asia ?? 0) : h.meta.asia === 1 ? 0.6 : 1) * like(h)), 21) ?? H[0];
  let hair: HeadAsset | null = null;
  if (want.style !== 0) { const fit = (h: HeadAsset, d: number) => !h.hasHair || !h.meta.hair ? 0 : (h.meta.hair.some(s => Math.abs(s - want.style) <= d) ? 1 : 0) * (h === head ? 1.3 : 1) * (f?.fringe === undefined || h.meta.fr === undefined ? 1 : f.fringe === h.meta.fr ? 2.4 : 0.4) * (f?.sides === undefined || h.meta.sd === undefined ? 1 : f.sides === h.meta.sd ? 1.8 : 0.55); hair = pick(H.map(h => fit(h, 0)), 22) ?? pick(H.map(h => fit(h, 1)), 22) ?? pick(H.map(h => h.hasHair ? 1 : 0), 22); }
  const beard = want.beard ? pick(H.map(h => h.hasBeard ? (h === head ? 3 : 1) : 0), 23) : null;
  return { body: CHARS.body, head, hair, beard };
}

const mats = new Map<string, THREE.Material>();
const cached = (key: string, make: () => THREE.Material) => { let m = mats.get(key); if (!m) { m = make(); mats.set(key, m); } return m; };
/** 우리 뼈 → Mixamo 뼈 이름. 옆(i): 0 = 우리 −Z쪽 = Mixamo 왼쪽 */
const SIDE = ['Left', 'Right'];
export interface SrcBones { hips: THREE.Object3D; torso: THREE.Object3D; head: THREE.Object3D; thigh: THREE.Object3D[]; shin: THREE.Object3D[]; foot: THREE.Object3D[]; arm: THREE.Object3D[]; fore: THREE.Object3D[]; }
export interface CharLook { skin: string; hair: string; hairOn: boolean; /** 머리 모양(`looks.ts` 0~7)·피부 톤·국적 — 직접 만드는 머리카락을 고른다 */ hairStyle?: number; tone?: number; nat?: string; nameEn?: string; beardOn: boolean; front: THREE.Material; back: THREE.Material; shorts: string; sock: string; boot: string; /** 얼굴 개성(생김새 변형·수염·눈썹)의 바탕 값 */ feat?: Feat; /** 체격(옆·앞뒤 굵기 배율) */ bulk: number; /** 우리 모델의 선 키(배율 1일 때, m)와 골반 높이 */ stand: number; hipY: number; }

const QG = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2), QGi = QG.clone().invert();
const ARM_DOWN = [new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)]; // T자 자세의 팔을 몸 옆으로 내리는 회전(모델 공간)
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _m4 = new THREE.Matrix4();
/** 그림의 평균색(0~255, sRGB)을 원하는 색으로 바꾸는 곱 색 */
const tintOf = (hex: string, avg: number[], lo: number, hi: number) => { const c = new THREE.Color(hex), a = avg.map(v => Math.pow(Math.max(8, v) / 255, 2.2)); return new THREE.Color(Math.min(hi, Math.max(lo, c.r / a[0])), Math.min(hi, Math.max(lo, c.g / a[1])), Math.min(hi, Math.max(lo, c.b / a[2]))); };

/** 피부 재질: 그림 × 피부색. 눈 흰자·이처럼 밝고 색 없는 픽셀은 피부색을 입히지 않고(어두운 피부에서 눈이 탁해졌다), 그늘에서도 얼굴이 죽지 않게 제 색의 16%를 스스로 낸다 */
function skinMat(map: THREE.Texture, tint: THREE.Color): THREE.Material {
  const lum = tint.r * 0.3 + tint.g * 0.59 + tint.b * 0.11, em = 0.16 + 0.26 * Math.max(0, Math.min(1, 1 - lum * 1.35)); /* 어두운 피부는 그늘에서 이목구비가 까맣게 묻혔다 — 어두울수록 스스로 내는 빛을 더 준다 */
  const m = new THREE.MeshLambertMaterial({ map, color: tint, emissive: tint.clone().multiplyScalar(em), emissiveMap: map });
  m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
    #ifdef USE_MAP
      vec4 tx = texture2D( map, vMapUv );
      float mx = max( tx.r, max( tx.g, tx.b ) ), mn = min( tx.r, min( tx.g, tx.b ) );
      float wh = smoothstep( 0.5, 0.72, mn ) * ( 1.0 - smoothstep( 0.1, 0.26, ( mx - mn ) / max( mx, 0.001 ) ) );
      diffuseColor.rgb = mix( diffuseColor.rgb * tx.rgb, tx.rgb * 0.94, wh );
    #endif`); };
  m.customProgramCacheKey = () => 'ko11skin';
  return m;
}
/** 단색 부위 메시(바지·스타킹·축구화 — uv.x가 부위 번호)에 색을 입힌 지오메트리: 자리·뼈 버퍼는 같이 쓰고 색만 따로 */
const flatGeos = new Map<string, THREE.BufferGeometry>();
function flatGeo(a: BodyAsset, k: string, cols: string[]): THREE.BufferGeometry {
  const key = a.name + k + cols.join(); let g = flatGeos.get(key); if (g) return g;
  const src = a.geo[k], uv = src.attributes.uv, n = uv.count, c = new Float32Array(n * 3), cs = cols.map(h => new THREE.Color(h));
  for (let i = 0; i < n; i++) { const q = cs[Math.min(2, Math.round(uv.getX(i)))]; c[i * 3] = q.r; c[i * 3 + 1] = q.g; c[i * 3 + 2] = q.b; }
  g = new THREE.BufferGeometry(); for (const nm of ['position', 'normal', 'skinIndex', 'skinWeight']) g.setAttribute(nm, src.attributes[nm]); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setIndex(src.index); g.boundingSphere = src.boundingSphere;
  flatGeos.set(key, g); return g;
}

/** 얼굴 개성(67차): 같은 머리 묶음이라도 선수마다 다르게 보이게 얼굴 뼈대를 조금씩 바꾼다. 값은 사진 참고 표(`looks.ts`의 얼굴형·코·입술·눈썹)에서, 없으면 씨앗에서 */
export interface Feat { seed: number; face?: number; brow?: number; eyes?: number; nose?: number; lips?: number; /** 앞머리 1 = 이마로 내려옴 · 옆머리 1 = 짧게 침 (머리카락 고르기) */ fringe?: number; sides?: number; /** 눈 색: 0 짙은 갈색(그림 그대로) · 1 밝은 갈색 · 2 푸른·회색 */ eyeColor?: number; /** 수염(looks.ts): 0 없음 · 1 까칠 · 2 턱수염(메시) · 3 콧수염+턱 · 4 콧수염 — 1·3·4는 얼굴 그림에 그린다 */ beard?: number; }
/** 변형 값(−1 … +1 안팎): 턱 폭·아래 얼굴 길이·볼·턱 끝·코 크기·코 폭·입술·눈썹뼈 */
interface Morph { jaw: number; len: number; cheek: number; chin: number; nose: number; noseW: number; lips: number; brow: number; /** 눈 크기(+ 크고 둥글게 · − 가늘게)·눈꼬리(+ 올라감) */ eye: number; slant: number; /** 입꼬리 내리기(cm) — 웃는 표정으로 구워진 틀을 무표정 쪽으로(`META.smile`) */ smile?: number; }
const FT = { jaw: [-0.7, 0, 0.5, 1], len: [0.9, 0, -0.8, 0.1], cheek: [-0.5, 0, 0.9, 0.25], chin: [0.2, 0, -0.3, 0.7] };
/** base = 고른 얼굴이 원래 가진 생김새(`META.tr`) — 사진 참고 값과의 차이만큼만 바꾸고, 모르는 값은 씨앗으로 조금씩 흩는다 */
function morphOf(f: Feat, base?: number[], amt = 1): Morph {
  const c = (n: number) => lookBit(f.seed, 60 + n) - 0.5, b = base ?? [1, 1, 1, 1, 1], ft = f.face ?? b[0], q = (v: number) => Math.round(Math.max(-1.1, Math.min(1.1, v * amt)) * 8) / 8, /* 한쪽 끝에서 다른 끝으로 가는 변형(길쭉한 얼굴 → 둥근 얼굴)은 얼굴을 찌그러뜨린다 — ±1.1에서 자르고, 생성한 얼굴(제 생김새가 뚜렷하다)은 절반만 */ k = f.face === undefined ? 1.1 : 0.5;
  const d3 = (v: number | undefined, i: number, n: number, up: number, dn: number) => (v === undefined ? c(n) * 1.1 : (v - b[i]) * (v > b[i] ? up : dn) + c(n) * 0.5);
  return { jaw: q(FT.jaw[ft] - FT.jaw[b[0]] + c(1) * k), len: q(FT.len[ft] - FT.len[b[0]] + c(2) * k), cheek: q(FT.cheek[ft] - FT.cheek[b[0]] + c(3) * k), chin: q(FT.chin[ft] - FT.chin[b[0]] + c(4) * k),
    nose: q(d3(f.nose, 3, 5, 0.9, 0.8)), noseW: q(d3(f.nose, 3, 6, 0.9, 0.6)), lips: q(d3(f.lips, 4, 7, 1, 0.8)), brow: q(d3(f.brow, 1, 8, 0.9, 0.6)), eye: q(d3(f.eyes, 2, 9, 0.9, 0.9)), slant: q(c(10) * 1.2) };
}
const ss = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, gs = (d: number, s: number) => Math.exp(-(d / s) * (d / s));
const morphed = new Map<string, THREE.BufferGeometry>();
/** 머리 묶음의 메시(얼굴·수염)를 변형한 지오메트리 — 자리만 새로, 나머지 버퍼는 같이 쓴다. 좌표는 머리 뼈 기준 cm(x 옆 · y 위 · z 앞): 턱 끝 y −2, 입 4, 코끝 7.5(z 16), 눈 11.5, 눈썹 13.4, 얼굴 앞면 z 12~13 */
function morphGeo(src: THREE.BufferGeometry, key: string, hp: THREE.Vector3, M: Morph, cy: ((y: number) => number) | null = null): THREE.BufferGeometry {
  const k = key + Object.values(M).join(); let g = morphed.get(k); if (g) return g;
  const P = src.attributes.position.array as Float32Array, o = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) {
    let x = P[i] - hp.x, y = P[i + 1] - hp.y, z = P[i + 2] - hp.z; if (z <= -3) { o[i] = P[i]; o[i + 1] = P[i + 1]; o[i + 2] = P[i + 2]; continue; } /* 뒤통수·목 뒤: 아래의 모든 몫이 0이다(앞면에만 건다) */ const ax = Math.abs(x), front = ss(-1, 4, z), y0 = y; if (cy) y = cy(y); /* 변형 양은 기성 자리로 본 높이에서 재고 실제 자리에 더한다 */
    const wn = gs(x, 2.1) * gs(y - 8.3, 2.5) * ss(11.6, 13.4, z); // 코
    const nx = x * M.nose * 0.2 * wn + x * M.noseW * 0.26 * gs(x, 2.0) * gs(y - 7.1, 1.4) * ss(11.8, 13.4, z), ny = (y - 8.6) * M.nose * 0.17 * wn, nz = (z - 12.6) * M.nose * 0.25 * wn;
    const wl = gs(x, 2.9) * gs(y - 3.9, 1.35) * ss(11.2, 12.8, z), lz = M.lips * 0.42 * wl, ly = (y - 3.9) * M.lips * 0.18 * wl; // 입술
    const dxJaw = x * (M.jaw * 0.11 * gs(y - 2.2, 3.2) + M.cheek * 0.08 * gs(y - 7.8, 3.0)) * front; // 턱·볼 폭
    const dyLen = -M.len * 1.25 * ss(7.5, -1.5, y) * ss(-3, 3, z); // 아래 얼굴 길이(턱이 내려가거나 올라옴)
    const dzChin = M.chin * 0.5 * gs(y - 0.1, 1.5) * gs(x, 2.7) * ss(8, 11, z) + M.brow * 0.28 * gs(y - 13.4, 0.9) * gs(Math.max(0, ax - 2.4), 2.6) * ss(9.5, 12.5, z); // 턱 끝·눈썹뼈
    const we = gs(ax - 3.2, 1.7) * gs(y - 11.5, 1.0) * ss(9, 11, z), ey = ((y - 11.5) * M.eye * 0.3 + (ax - 3.2) * M.slant * 0.09) * we, ex = Math.sign(x) * (ax - 3.2) * M.eye * 0.1 * we; // 눈: 그림이 메시에 붙어 있어 눈 둘레를 위아래로 늘리면 커지고, 바깥쪽을 올리면 눈꼬리가 올라간다
    const sm = M.smile ? -M.smile * gs(ax - 2.8, 1.0) * gs(y - 4.5, 1.2) * ss(9, 11, z) : 0; // 입꼬리·그 위 볼살을 살짝 내린다
    x += nx + dxJaw + ex; y = y0 + ny + ly + dyLen + ey + sm; z += nz + lz + dzChin - Math.abs(sm) * 0.35;
    o[i] = x + hp.x; o[i + 1] = y + hp.y; o[i + 2] = z + hp.z;
  }
  g = new THREE.BufferGeometry(); for (const nm of Object.keys(src.attributes)) if (nm !== 'position') g.setAttribute(nm, src.attributes[nm]); g.setAttribute('position', new THREE.BufferAttribute(o, 3)); g.setIndex(src.index); g.boundingSphere = src.boundingSphere;
  morphed.set(k, g); return g;
}

/** 얼굴 그림의 텍셀마다 그 자리의 3D 좌표(머리 뼈 기준 cm) — 얼굴 메시의 삼각형을 UV 공간에 칠해 만든다(머리 묶음마다 한 번) */
/** 좌표 지도의 한 변: 생성한 머리는 그림 조각이 잘게 흩어져 있어 더 촘촘하게(성기면 조각 경계에서 옆 조각의 자리를 읽어 네모난 얼룩이 생긴다) */
const pmSize = (h: HeadAsset) => (h.big ? 512 : 256);
const texPos = new Map<string, Float32Array>(), texPad = new Map<string, Int32Array>(), irisCs = new Map<string, number[] | null>(), L0s = new Map<string, number>();
const posMaps = new Map<string, Float32Array>(), eyeMaps = new Map<string, Uint8Array>(); /* eyeMaps: 그 텍셀이 눈알 메시(따로 떨어진 작은 덩어리)인가 */
function posMap(h: HeadAsset, hp: THREE.Vector3): Float32Array {
  let m = posMaps.get(h.name); if (m) return m; const PM = pmSize(h); m = new Float32Array(PM * PM * 3).fill(NaN);
  const g = h.geo.face, P = g.attributes.position, U = g.attributes.uv, I = g.index!, em = new Uint8Array(PM * PM); eyeMaps.set(h.name, em);
  // 눈알 찾기: 같은 자리의 정점을 하나로 보고 이어진 덩어리를 나눈 뒤, 눈 자리에 있는 3.4cm보다 작은 덩어리
  const par = new Int32Array(P.count).map((_, i) => i), find = (i: number): number => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; }, uni = (a: number, b: number) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
  { const seen = new Map<string, number>(); for (let i = 0; i < P.count; i++) { const k = Math.round(P.getX(i) * 40) + ',' + Math.round(P.getY(i) * 40) + ',' + Math.round(P.getZ(i) * 40), j = seen.get(k); if (j === undefined) seen.set(k, i); else uni(i, j); } for (let t = 0; t < I.count; t += 3) { uni(I.getX(t), I.getX(t + 1)); uni(I.getX(t), I.getX(t + 2)); } }
  const bb = new Map<number, number[]>(); for (let i = 0; i < P.count; i++) { const r = find(i), x = P.getX(i) - hp.x, y = P.getY(i) - hp.y, z = P.getZ(i) - hp.z; let b = bb.get(r); if (!b) bb.set(r, b = [x, x, y, y, z, z]); else { b[0] = Math.min(b[0], x); b[1] = Math.max(b[1], x); b[2] = Math.min(b[2], y); b[3] = Math.max(b[3], y); b[4] = Math.min(b[4], z); b[5] = Math.max(b[5], z); } }
  const isEye = (i: number) => { const b = bb.get(find(i))!, cx = Math.abs((b[0] + b[1]) / 2), cy = (b[2] + b[3]) / 2; return b[1] - b[0] < 3.4 && b[3] - b[2] < 3.4 && b[5] - b[4] < 3.4 && cx > 1.8 && cx < 4.6 && cy > 9.8 && cy < 13.4 && b[5] > 8; };
  for (let t = 0; t < I.count; t += 3) {
    const a = I.getX(t), b = I.getX(t + 1), c = I.getX(t + 2), eye = isEye(a), ua = U.getX(a) * PM, va = (1 - U.getY(a)) * PM, ub = U.getX(b) * PM, vb = (1 - U.getY(b)) * PM, uc = U.getX(c) * PM, vc = (1 - U.getY(c)) * PM, ar = (ub - ua) * (vc - va) - (vb - va) * (uc - ua); if (Math.abs(ar) < 1e-6) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ua, ub, uc))), x1 = Math.min(PM - 1, Math.ceil(Math.max(ua, ub, uc))), y0 = Math.max(0, Math.floor(Math.min(va, vb, vc))), y1 = Math.min(PM - 1, Math.ceil(Math.max(va, vb, vc)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const px = x + 0.5, py = y + 0.5, wb = ((px - ua) * (vc - va) - (py - va) * (uc - ua)) / ar, wc = ((ub - ua) * (py - va) - (vb - va) * (px - ua)) / ar, wa = 1 - wb - wc; if (wa < -0.03 || wb < -0.03 || wc < -0.03) continue; const o = (y * PM + x) * 3;
      if (eye) em[y * PM + x] = 1; m[o] = P.getX(a) * wa + P.getX(b) * wb + P.getX(c) * wc - hp.x; m[o + 1] = P.getY(a) * wa + P.getY(b) * wb + P.getY(c) * wc - hp.y; m[o + 2] = P.getZ(a) * wa + P.getZ(b) * wb + P.getZ(c) * wc - hp.z; }
  }
  posMaps.set(h.name, m); return m;
}
/** 그 얼굴의 원래 이마선 높이(표면을 따라 잰 높이 — `hair.ts`의 hy, 가운데 기준 18.3): 얼굴 그림에서 이마 가운데 줄을 위로 훑어 머리가 그려진(어두운) 자리가 시작되는 곳. 직접 만든 머리카락의 이마선을 여기에 맞춘다(없으면 null) */
const hairlines = new Map<string, number | null>();
function hairlineOf(h: HeadAsset, hp: THREE.Vector3): number | null {
  if (hairlines.has(h.name)) return hairlines.get(h.name)!;
  const S = pmSize(h), cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d', { willReadFrequently: true })!; g.drawImage(h.face.image as CanvasImageSource, 0, 0, S, S);
  const d = g.getImageData(0, 0, S, S).data, pm = posMap(h, hp), la = h.avg[0] * 0.3 + h.avg[1] * 0.59 + h.avg[2] * 0.11, NB = 36, dark = new Float32Array(NB), cnt = new Float32Array(NB);
  for (let i = 0; i < S * S; i++) { const x = pm[i * 3]; if (x !== x || Math.abs(x) > 2.2) continue; const y = pm[i * 3 + 1] - 12.5, z = pm[i * 3 + 2] - 3.3; if (z < 2) continue; const r = Math.hypot(x, y, z), hy = 12.5 + (Math.PI / 2 - Math.acos(y / r)) * 10, b = Math.floor((hy - 15) / 0.25); if (b < 0 || b >= NB) continue;
    const l = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11; cnt[b]++; if (l < la * 0.55) dark[b]++; }
  let res: number | null = null; for (let b = 0; b < NB - 2; b++) { if (cnt[b] < 4) continue; if (dark[b] / cnt[b] > 0.6 && (cnt[b + 1] < 4 || dark[b + 1] / cnt[b + 1] > 0.6) && (cnt[b + 2] < 4 || dark[b + 2] / cnt[b + 2] > 0.6)) { res = 15 + b * 0.25; break; } }
  hairlines.set(h.name, res); return res;
}
/** 얼굴 그림에서 머리가 그려진(어두운) 자리의 방향 지도(`hair.ts`의 칸, 0~1) — 직접 만든 머리카락이 이마 쪽에서 이 자리를 늘 덮게 한다 */
const paints = new Map<string, Float32Array>();
function paintOf(h: HeadAsset, hp: THREE.Vector3): Float32Array {
  let m = paints.get(h.name); if (m) return m; m = new Float32Array(HAIR_BINS); const cnt = new Float32Array(HAIR_BINS);
  const S = pmSize(h), cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d', { willReadFrequently: true })!; g.drawImage(h.face.image as CanvasImageSource, 0, 0, S, S);
  const d = g.getImageData(0, 0, S, S).data, pm = posMap(h, hp), la = h.avg[0] * 0.3 + h.avg[1] * 0.59 + h.avg[2] * 0.11;
  for (let i = 0; i < S * S; i++) { const x = pm[i * 3]; if (x !== x) continue; const b = hairBin(x, pm[i * 3 + 1], pm[i * 3 + 2]); if (b < 0) continue; cnt[b]++; if (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11 < la * 0.55) m[b]++; }
  for (let b = 0; b < HAIR_BINS; b++) m[b] = cnt[b] ? m[b] / cnt[b] : 0;
  paints.set(h.name, m); return m;
}
/** 선수별 얼굴 그림(67차 '개성'): 머리 묶음의 그림에서 ① 두피에 그려진 머리·눈썹을 이 선수 머리색으로(눈썹은 굵기 값만큼 진하게·옅게) ② 수염 1 까칠·3 콧수염+턱·4 콧수염을 점으로 그린다.
    재질이 그림에 피부색(tint)을 곱하므로 머리색 픽셀은 미리 tint로 나눠 둔다 */
const faceTexs = new Map<string, THREE.Texture>();
const texStat = new Map<string, TexStat>(), texBase = new Map<string, Uint8ClampedArray>();
/** 선수별 얼굴 그림의 한 변 — 틀 하나 방식은 22명이 모두 제 그림을 가져 512²로(만드는 시간·메모리) */
const faceS = (h: HeadAsset) => (h.big && !ONE.head ? 768 : 512);
interface TexStat { VI: Int32Array; FL: Uint8Array; WB: Float32Array; WS: Float32Array; IR: Float32Array | null; BD: Float32Array | null; CI: Int32Array | null; CW: Float64Array | null }
/** 텍셀마다의 자리(x, y, z)는 머리 묶음·그림 크기가 같으면 늘 같다 — 한 번만 풀어 두고 읽는다(선수 22명이 같은 틀을 쓰면 얼굴 그림 하나에 140ms → 수 ms). 머리카락 방향 칸의 각·여백 번지기 짝도 같이 */
function texPosOf(h: HeadAsset, hp: THREE.Vector3, S: number): Float32Array {
  const tk = h.name + '|' + S; let TXq = texPos.get(tk); if (TXq) return TXq; const PM = pmSize(h), KS = S / PM, pm = posMap(h, hp);
  const at0 = (px: number, py: number, c: number) => { // 좌표 지도를 부드럽게(겹선형) 읽는다 — 빈 칸이 끼면 가장 가까운 칸
    const fx = Math.min(PM - 1.001, Math.max(0, px / KS - 0.5)), fy = Math.min(PM - 1.001, Math.max(0, py / KS - 0.5)), x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, a = pm[(y0 * PM + x0) * 3 + c], b = pm[(y0 * PM + x0 + 1) * 3 + c], e = pm[((y0 + 1) * PM + x0) * 3 + c], f = pm[((y0 + 1) * PM + x0 + 1) * 3 + c];
    return a === a && b === b && e === e && f === f && Math.abs(a - f) < 1.2 && Math.abs(b - e) < 1.2 /* 그림 조각의 경계(네 칸이 서로 먼 자리)에선 섞지 않는다 */ ? (a * (1 - tx) + b * tx) * (1 - ty) + (e * (1 - tx) + f * tx) * ty : pm[(Math.min(PM - 1, (py / KS) | 0) * PM + Math.min(PM - 1, (px / KS) | 0)) * 3 + c]; };
  TXq = new Float32Array(S * S * 3); for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) { const o = (py * S + px) * 3, x = at0(px, py, 0); if (x !== x) { TXq[o] = TXq[o + 1] = TXq[o + 2] = NaN; } else { TXq[o] = x; TXq[o + 1] = at0(px, py, 1); TXq[o + 2] = at0(px, py, 2); } } texPos.set(tk, TXq); return TXq;
}
/** 텍셀마다 선수와 상관없는 값(높이·눈썹/두피 몫·눈알·눈가·홍채까지 거리·수염 자리)은 머리 묶음 × 그림 크기마다 한 번만 구해 두고(`texStat` — 자리가 있는 텍셀만 줄 세워서), 선수마다는 색만 섞는다(선수당 14ms → 3ms) */
function texStatOf(h: HeadAsset, hp: THREE.Vector3, S: number): TexStat {
  const tk = h.name + '|' + S; let ST = texStat.get(tk); if (ST) return ST; const TX = texPosOf(h, hp, S), PM = pmSize(h), KS = S / PM, cyF = canonY(h), em = eyeMaps.get(h.name)!; /* eyeMaps는 posMap(texPosOf가 부른다)이 채운다 */
  let n = 0; for (let q = 0; q < S * S; q++) if (TX[q * 3] === TX[q * 3]) n++; const VI = new Int32Array(n), FL = new Uint8Array(n), WB = new Float32Array(n), WS = new Float32Array(n); let k = 0;
    for (let q = 0; q < S * S; q++) { const x = TX[q * 3]; if (x !== x) continue; const yr = TX[q * 3 + 1], y = cyF ? cyF(yr) : yr, z = TX[q * 3 + 2], ax = Math.abs(x), px = q % S, py = (q - px) / S;
      const wBrow = ss(12.4, 12.9, y) * ss(15.5, 15.0, y) * ss(0.7, 1.1, ax) * ss(6.0, 5.5, ax) * ss(7.5, 8.5, z), ear = ax > 6.6 && y < 14.5 && z > -2 && z < 4 ? 0 : 1, wScalp = Math.max(ss(14.8, 15.6, y), ss(3.5, 2.2, z) * ss(5.5, 7, y)) * ear * (1 - wBrow);
      VI[k] = q; WB[k] = wBrow; WS[k] = wScalp; FL[k] = (em[Math.min(PM - 1, (py / KS) | 0) * PM + Math.min(PM - 1, (px / KS) | 0)] ? 1 : 0) | (ax > 1.4 && ax < 5.2 && y > 10.5 && y < 12.7 && z > 9 ? 2 : 0); k++; }
    texStat.set(tk, ST = { VI, FL, WB, WS, IR: null, BD: null, CI: null, CW: null }); return ST;
}
/** 그림 조각 바깥 여백 텍셀이 색을 받아 올 짝(받는 텍셀, 주는 텍셀) — 세 번 번지게 */
function texPadOf(h: HeadAsset, hp: THREE.Vector3, S: number): Int32Array {
  const tk = h.name + '|' + S; let PD = texPad.get(tk); if (PD) return PD; const TX = texPosOf(h, hp, S);
  { const ok = new Uint8Array(S * S), pr: number[] = []; for (let q = 0; q < S * S; q++) ok[q] = TX[q * 3] === TX[q * 3] ? 1 : 0;
    for (let it = 0; it < 3; it++) { const nx = ok.slice(); for (let py = 1; py < S - 1; py++) for (let px = 1; px < S - 1; px++) { const i = py * S + px; if (ok[i]) continue; const j = ok[i - 1] ? i - 1 : ok[i + 1] ? i + 1 : ok[i - S] ? i - S : ok[i + S] ? i + S : -1; if (j < 0) continue; pr.push(i, j); nx[i] = 1; } ok.set(nx); }
    PD = Int32Array.from(pr); texPad.set(tk, PD); } return PD;
}
function faceTexFor(h: HeadAsset, hp: THREE.Vector3, hairHex: string, tint: THREE.Color, beard: number, brow: number, eyeC: number, scalpK = 1, cover: Float32Array | null = null, coverKey = ''): THREE.Texture {
  const key = [h.name, hairHex, tint.getHexString(), beard, brow, eyeC, scalpK, coverKey].join(); let t = faceTexs.get(key); if (t) return t;
  const S = faceS(h), cyF = canonY(h), cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d', { willReadFrequently: true })!;
  let base = texBase.get(h.name + '|' + S); if (!base) { g.drawImage(h.face.image as CanvasImageSource, 0, 0, S, S); texBase.set(h.name + '|' + S, base = g.getImageData(0, 0, S, S).data); } /* 줄인 바탕 그림은 한 번만 읽어 두고 선수마다 베낀다 */
  const MOb = brow, im = new ImageData(new Uint8ClampedArray(base), S, S), d = im.data, eyeT = eyeC === 2 ? [96 / tint.r, 132 / tint.g, 172 / tint.b].map(v => Math.min(255, v)) : eyeC === 3 ? [104 / tint.r, 134 / tint.g, 100 / tint.b].map(v => Math.min(255, v)) : eyeC === 1 ? [150 / tint.r, 104 / tint.g, 58 / tint.b].map(v => Math.min(255, v)) : null, la = h.avg[0] * 0.3 + h.avg[1] * 0.59 + h.avg[2] * 0.11, hc = new THREE.Color(hairHex), toS = (v: number) => Math.pow(Math.max(0, v), 1 / 2.2) * 255;
  const hr = [toS(hc.r / Math.max(0.05, tint.r)), toS(hc.g / Math.max(0.05, tint.g)), toS(hc.b / Math.max(0.05, tint.b))];
  const tk = h.name + '|' + S, TX = texPosOf(h, hp, S), at = (px: number, py: number, c: number) => TX[(py * S + px) * 3 + c];
  /* 눈알 메시가 없는 얼굴(생성한 머리): 눈 높이 띠에서 가장 어두운 덩어리(홍채·동공)의 가운데를 좌우 따로 찾는다 — [오른쪽 |x|, y, 왼쪽 |x|, y] */
  let irisC: number[] | null = irisCs.get(tk) ?? null;
  if (eyeT && h.big && !irisCs.has(tk)) { const sx = [0, 0], sy = [0, 0], sw = [0, 0]; for (let py = 0; py < S; py += 2) for (let px = 0; px < S; px += 2) { const x = at(px, py, 0); if (x !== x) continue; const ax = Math.abs(x); if (ax < 1.8 || ax > 4.8 || at(px, py, 2) < 9.5) continue; const yr = at(px, py, 1), y = cyF ? cyF(yr) : yr; if (y < 10.7 || y > 12.2) continue; const i = (py * S + px) * 4, l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11, w = la * 0.36 - l; if (w > 0) { const k = x > 0 ? 0 : 1; sx[k] += ax * w; sy[k] += y * w; sw[k] += w; } } if (sw[0] > 0 && sw[1] > 0) irisC = [sx[0] / sw[0], sy[0] / sw[0], sx[1] / sw[1], sy[1] / sw[1]]; irisCs.set(tk, irisC); }
  // 그려진 머리의 밝기(정수리의 어두운 픽셀 가운데값) — 이 밝기가 머리색 그대로가 되게
  let L0 = L0s.get(tk) ?? 28; if (!L0s.has(tk)) { const a: number[] = []; for (let py = 0; py < S; py += 3) for (let px = 0; px < S; px += 3) { const y = at(px, py, 1); if (!(y > 17)) continue; const i = (py * S + px) * 4, l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; if (l < la * 0.45) a.push(l); } if (a.length > 20) { a.sort((p, q) => p - q); L0 = Math.max(10, a[a.length >> 1]); } L0s.set(tk, L0); }
  const ST = texStatOf(h, hp, S);
  const VI = ST.VI, FL = ST.FL, WB = ST.WB, WS = ST.WS, NV = VI.length, useIris = !!(irisC && eyeT), bOn = !!beard && beard !== 2;
  if (useIris && !ST.IR) { const IR = ST.IR = new Float32Array(NV); for (let k = 0; k < NV; k++) { const q = VI[k], x = TX[q * 3], yr = TX[q * 3 + 1], y = cyF ? cyF(yr) : yr; IR[k] = TX[q * 3 + 2] > 9.5 ? Math.hypot(Math.abs(x) - irisC![x > 0 ? 0 : 2], y - irisC![x > 0 ? 1 : 3]) : 9; } } /* 홍채 가운데까지의 거리(눈 앞면만) */
  if (bOn && !ST.BD) { const BD = ST.BD = new Float32Array(NV * 3); for (let k = 0; k < NV; k++) { const q = VI[k], x = TX[q * 3], yr = TX[q * 3 + 1], y = cyF ? cyF(yr) : yr, z = TX[q * 3 + 2], ax = Math.abs(x); if (z < 0.5 || y > 9) continue;
      BD[k * 3] = gs(y - 5.35, 0.6) * gs(Math.max(0, ax - 1.6), 1.2) * ss(10.3, 11.8, z) * (1 - gs(x, 0.3) * 0.45); BD[k * 3 + 1] = Math.max(gs(x, 1.9) * gs(y - 0.3, 1.5) * ss(7.5, 10, z), gs(ax - 2.6, 0.42) * gs(y - 3.0, 1.1) * ss(9, 11, z) * 0.85, gs(x, 0.7) * gs(y - 2.5, 0.5) * ss(10, 11.5, z));
      BD[k * 3 + 2] = Math.max(ss(4.0, 5.6, ax) * ss(8.6, 6.0, y) * ss(1, 4, z), ss(2.6, 0.6, y) * ss(4.5, 8.5, z)) * ss(-3.2, -1.2, y) * (1 - gs(x, 2.3) * gs(y - 3.7, 1.2) * ss(10, 11.5, z) * 0.9); } } /* 콧수염 · 턱수염 · 볼 옆·턱선(목은 빼고) */
  if (cover && !ST.CI) { const CI = ST.CI = new Int32Array(NV * 2), CW = ST.CW = new Float64Array(NV * 2); for (let k = 0; k < NV; k++) { const q = VI[k], dd = hairDir(TX[q * 3], TX[q * 3 + 1], TX[q * 3 + 2]); if (!dd) { CI[k * 2] = -1; continue; } const tp = hairTap(dd[0], dd[1]); CI[k * 2] = tp[0]; CI[k * 2 + 1] = tp[1]; CW[k * 2] = tp[2]; CW[k * 2 + 1] = tp[3]; } } /* 머리카락 덮임 지도를 읽을 칸·몫 */
  const IR = ST.IR, BD = ST.BD, CI = ST.CI, CW = ST.CW, NA = HAIR_NA, browK = MOb < 0 ? 1 + MOb * 0.5 : 1;
  for (let k = 0; k < NV; k++) {
    const q = VI[k], i = q * 4, r = d[i], gg = d[i + 1], b = d[i + 2], l = r * 0.3 + gg * 0.59 + b * 0.11, f = FL[k];
    if (useIris) { const rr = IR![k]; if (rr < 0.64) { // 홍채: 원래 어두웠던 픽셀만(눈꺼풀이 덮은 자리는 그대로), 가운데 동공은 두고, 바깥 테는 어둡게
        if (rr > 0.2 && l < la * 0.6) { const px = q % S, py = (q - px) / S, t = (rr - 0.2) / 0.44, ring = 1.25 - 0.6 * ss(0.62, 1, t) - 0.25 * ss(0.35, 0, t), n = 0.85 + 0.3 * ((Math.imul(px * 73856093 ^ py * 19349663, 2654435761) >>> 0) / 4294967296), w = ss(la * 0.6, la * 0.42, l) * 0.92; d[i] = r + (Math.min(255, eyeT![0] * ring * n) - r) * w; d[i + 1] = gg + (Math.min(255, eyeT![1] * ring * n) - gg) * w; d[i + 2] = b + (Math.min(255, eyeT![2] * ring * n) - b) * w; }
        continue; } }
    if (f & 1) { // 눈알: 홍채(어둡고 색이 있는 픽셀)만 눈 색으로 — 흰자·동공은 그대로
      if (eyeT && l > 20 && l < 150) { const mx = Math.max(r, gg, b), sat = mx ? (mx - Math.min(r, gg, b)) / mx : 0; if (sat > 0.2 || l < 100) { const kk = Math.max(0.45, Math.min(1.7, l / 62)), w = 0.88; d[i] = r + (eyeT[0] * kk - r) * w; d[i + 1] = gg + (eyeT[1] * kk - gg) * w; d[i + 2] = b + (eyeT[2] * kk - b) * w; } }
      continue; }
    const wBrow = WB[k], wScalp = WS[k];
    if (wBrow > 0.02 || wScalp > 0.02) { // 어두운(머리가 그려진) 만큼 머리색으로: 밝기는 원래 그림의 결을 따르고 색은 이 선수 머리색
      const w = ss(0.74, 0.36, l / la) * Math.max(wBrow * browK, wScalp); if (w > 0.01) { const kk = Math.max(0.55, Math.min(1.7, l / L0)) * (wBrow > wScalp ? 1 - MOb * 0.2 : 1);
        const sk = wBrow > wScalp ? 1 : scalpK, qq = 0.9 * (1 - sk); /* 직접 만든 머리카락을 쓰면(scalpK < 1) 두피에 그려진 원래 머리를 살색 쪽으로 — 이마선이 서로 달라 띠처럼 남았다 */
        d[i] = r + (Math.min(255, hr[0] * kk) * sk + h.avg[0] * qq - r) * w; d[i + 1] = gg + (Math.min(255, hr[1] * kk) * sk + h.avg[1] * qq - gg) * w; d[i + 2] = b + (Math.min(255, hr[2] * kk) * sk + h.avg[2] * qq - b) * w; }
      if (wBrow + wScalp > 0.6) continue; }
    if (cover) { const ca = CI![k * 2], cb = CI![k * 2 + 1], tj = CW![k * 2], ti = CW![k * 2 + 1], c = ca < 0 ? 0 : (cover[ca] * (1 - ti) + cover[cb] * ti) * (1 - tj) + (cover[ca + NA] * (1 - ti) + cover[cb + NA] * ti) * tj; if (c > 0.04) { const w = ss(0.04, 0.85, c) * 0.42, kk = 0.62; d[i] = r + (Math.min(255, hr[0] * kk) - r) * w; d[i + 1] = gg + (Math.min(255, hr[1] * kk) - gg) * w; d[i + 2] = b + (Math.min(255, hr[2] * kk) - b) * w; if (c > 0.7) continue; } } // 민머리 얼굴: 머리카락이 덮는 두피에 머리 밑동 그늘
    if ((f & 2) && r > gg * 1.55 && r > 90) { const kk = 0.7; d[i] = r + (h.avg[0] - r) * kk; d[i + 1] = gg + (h.avg[1] - gg) * kk; d[i + 2] = b + (h.avg[2] - b) * kk; continue; } // 눈가의 붉은 테를 살색 쪽으로
    if (!bOn) continue; /* 5 = 턱수염을 그림으로(틀 하나 방식엔 수염 메시가 없다) */
    const mous = BD![k * 3], goat = BD![k * 3 + 1], jaw = BD![k * 3 + 2], m = beard === 1 ? Math.max(jaw, mous * 0.9) : beard === 3 ? Math.max(goat, mous) : beard === 5 ? Math.max(jaw, goat, mous) : mous; if (m < 0.03) continue;
    const px = q % S, py = (q - px) / S, hsh = (Math.imul(px * 73856093 ^ py * 19349663, 2654435761) >>> 0) / 4294967296, a = beard === 1 ? (hsh < 0.5 ? 0.3 : 0.1) * Math.min(1, m * 1.2) : beard === 5 ? Math.min(1, m * 1.25) * (0.42 + 0.34 * hsh) : Math.min(1, m * 1.5) * (0.62 + 0.3 * hsh), dk = 0.6, sm = beard === 1 ? 0.45 : beard === 5 ? 0.15 : 0; // 까칠한 수염은 머리색과 어두운 살색의 중간(밝은 머리색이 얼룩처럼 뜨지 않게)
    d[i] = r + ((hr[0] * dk) * (1 - sm) + r * 0.45 * sm - r) * a; d[i + 1] = gg + ((hr[1] * dk) * (1 - sm) + gg * 0.45 * sm - gg) * a; d[i + 2] = b + ((hr[2] * dk) * (1 - sm) + b * 0.45 * sm - b) * a;
  }
  if (h.big) { // 그림 조각 바깥 테두리(삼각형이 덮지 않는 여백 텍셀)는 칠해지지 않아 조각 경계가 가는 선으로 보였다 — 옆의 칠한 텍셀 색을 세 번 번지게(어느 텍셀이 어느 텍셀을 받는지는 머리마다 한 번만 구한다)
    const PD = texPadOf(h, hp, S);
    for (let q = 0; q < PD.length; q += 2) { const i = PD[q] * 4, j = PD[q + 1] * 4; d[i] = d[j]; d[i + 1] = d[j + 1]; d[i + 2] = d[j + 2]; }
  }
  g.putImageData(im, 0, 0); t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; faceTexs.set(key, t); return t;
}

/** 선수 한 명의 몸을 만들기 전에 정해 두는 것: 얼굴 변형 값·직접 만드는 머리 모양(이마선 맞춘 것 `ownSt`)·빌려 올 머리카락/수염·머리 뼈 자리(뼈대 공간) — `rigSteps`의 일감과 `CharRig` 생성자가 같은 것을 쓴다 */
export interface RigPlan { MO: Morph | null; own: HairStyle | null; ownSt: HairStyle | null; hh: HeadAsset | null; bh: HeadAsset | null; hp: THREE.Vector3; }
/** 머리 뼈 자리(뼈대 공간) */
const headPos = (a: BodyAsset) => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(a.inv[Math.max(0, a.bones.findIndex(d => d.n === 'Head'))]).invert());
export function rigPlan(pk: CharPick, look: CharLook): RigPlan {
  const dbg = !!DBG.list, a = pk.body, h = pk.head, MO = look.feat && !h.meta.who ? { ...morphOf(look.feat, h.meta.tr, ONE.head ? 0.85 : h.big ? 0.5 : 1), smile: h.meta.smile ?? 0 } : null, own = DBG.styles ? STYLES[DBG.styles[(DBG.si = (DBG.si ?? 0) + 1) % DBG.styles.length]] ?? null : OWN.hair ? hairFor(look.hairOn ? look.hairStyle ?? 0 : 0, look.feat ?? { seed: 1 }, look.tone ?? 1, !!look.nat && ASIA.has(look.nat), look.nameEn) : null, hh = own ? null : look.hairOn || dbg ? pk.hair : null, bh = look.beardOn || dbg ? pk.beard : null;
  const hp = headPos(a);
  const hl = own ? hairlineOf(h, hp) : null, ownSt = !own ? null : hl === null ? (h.lm ? { ...own, line: Math.round((own.line + Math.max(-1.6, Math.min(1.2, h.lm[3] + 5.5 - 18.3))) * 20) / 20 } /* 민머리 얼굴: 눈썹 위 5.5cm를 이마선으로 */ : own) : { ...own, line: Math.round((own.line + Math.max(-1.6, Math.min(1.2, hl - 18.3 - 0.25))) * 20) / 20 }; /* 이마선은 그 얼굴에 그려진 원래 이마선에 맞춘다(조금 아래까지 덮는다) */
  return { MO, own, ownSt, hh, bh, hp };
}
/** 이 선수의 얼굴 그림(변형·개성 값이 없으면 null — 묶음의 그림 그대로) */
function faceTexOf(h: HeadAsset, look: CharLook, pl: RigPlan): THREE.Texture | null {
  const MO = pl.MO, f = look.feat, st = pl.ownSt; if (!MO || !f) return null; const ec = f.eyeColor ?? 0;
  return faceTexFor(h, pl.hp, look.hair, tintOf(look.skin, h.avg, 0, 2.4), ONE.head && f.beard === 2 ? 5 : f.beard ?? 0, Math.max(-1, Math.min(1, MO.brow)), ec === 2 && lookBit(f.seed, 77) < 0.3 ? 3 : ec, 1, st && h.big ? hairCover(ownHair(h.name, h.geo.face, pl.hp, paintOf(h, pl.hp), st, f.seed, false)) : null, st && h.big ? JSON.stringify(st) : ''); /* 눈 색 2(푸른·회색) 가운데 셋에 하나는 초록 */
}
/** 몸 만들기의 무거운 부분을 토막 낸 일감들(1222-G): 머리카락 메시(가까이용 + 덮임 지도) → 얼굴 그림 → 얼굴 변형(가까이·멀리 따로) → 머리카락 메시(멀리용). 전부 열쇠로 기억되는 함수라 차례로 돌린 뒤의 `new CharRig(…, pl)`는 찾아 쓰기만 한다 — 한 명을 한 프레임에 만들면 느린 기기에서 프레임이 0.1~0.4초씩 멈췄다 */
export function rigSteps(pk: CharPick, look: CharLook, pl: RigPlan): (() => void)[] {
  const h = pk.head, { MO, own, ownSt, bh, hp } = pl, st = ownSt ?? own, seed = look.feat?.seed ?? 1, out: (() => void)[] = [], base = (k0: string) => (k0.endsWith('L') ? k0.slice(0, -1) : k0);
  if (st) out.push(() => { const g = ownHair(h.name, h.geo.face, hp, paintOf(h, hp), st, seed, false); if (ownSt && h.big && MO && look.feat) hairCover(g); });
  if (MO && look.feat) out.push(() => { faceTexOf(h, look, pl); });
  if (MO) { for (const k0 of Object.keys(h.geo)) { const k = base(k0); if (k === 'face' || (k === 'lash' && h.hair)) out.push(() => { morphGeo(h.geo[k0], h.name + k0, hp, MO, canonY(h)); }); }
    if (bh && bh.geo !== h.geo && (bh.beard || bh.hair)) for (const k0 of Object.keys(bh.geo)) if (base(k0) === 'beard') out.push(() => { morphGeo(bh.geo[k0], bh.name + k0, hp, MO, null); }); }
  if (st) out.push(() => { ownHair(h.name, h.geo.face, hp, paintOf(h, hp), st, seed, true); });
  return out;
}
/** 틀 하나 방식: 그 머리에서 한 번만 구하면 되는 표(좌표 지도·텍셀 표·여백 짝·두피·이마선·수염/홍채/덮임 칸)를 메뉴 화면에서 미리 만들어 둔다 — 한가할 때 한 토막씩. 안 해 두면 경기 시작 때 첫 선수에서 한꺼번에 걸린다(PC 0.2초, 탭은 1초 남짓). 경기가 먼저 시작돼 얼굴 그림이 하나라도 생겼으면 그만둔다(필요한 것은 그쪽이 만든다) */
export function warmChars(): void {
  const a = CHARS.body, h = ONE.head ? CHARS.heads.find(x => x.name === ONE.head) : null; if (!a || !h || !h.big) return;
  const hp = headPos(a), S = faceS(h), st = Object.values(STYLES)[0];
  const jobs: (() => void)[] = [() => { posMap(h, hp); }, () => { texPosOf(h, hp, S); }, () => { texStatOf(h, hp, S); }, () => { texPadOf(h, hp, S); }, () => { paintOf(h, hp); hairlineOf(h, hp); }, () => { if (st) ownHair(h.name, h.geo.face, hp, paintOf(h, hp), st, 1, true); },
    () => { const t = faceTexFor(h, hp, '#3a2a20', new THREE.Color(1, 1, 1), 5, 0, 1, 1, new Float32Array(HAIR_BINS), 'warm'); for (const [k, v] of faceTexs) if (v === t) faceTexs.delete(k); t.dispose(); } /* 버리는 그림 한 장: 바탕 그림·머리 밝기·홍채 자리·수염/덮임 칸이 이때 채워진다 */];
  const w = window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }, idle = (f: () => void) => { if (w.requestIdleCallback) w.requestIdleCallback(f, { timeout: 1500 }); else setTimeout(f, 60); };
  const next = () => { const j = jobs.shift(); if (!j || faceTexs.size) return; j(); idle(next); }; idle(next);
}
export class CharRig {
  group = new THREE.Group(); /** 직접 만든 머리 모양의 열쇠(확인용) */ hairKey = ''; /** 고른 얼굴(머리 묶음)의 이름(확인용) */ headKey = '';
  private bones: THREE.Bone[]; private shadowers: THREE.Mesh[] = [];
  /** 가까이용(전체)·멀리용(줄인 메시 — 묶음의 이름 끝이 L) */ private hi: THREE.Mesh[] = []; private lo: THREE.Mesh[] = []; private near = false;
  /** 뼈마다: 매달린 우리 뼈(없으면 null)와 기준 회전(모델 공간) */
  private src: (THREE.Object3D | null)[]; private ref: THREE.Quaternion[]; private mq: THREE.Quaternion[]; private par: number[]; private restL: THREE.Quaternion[];
  private hipsI: number; private sG: number; private legK: number;
  /** 1222-D: 뼈대는 장면에 넣지 않고 `sync`가 모델 공간 행렬을 직접 쓴다 — `chain` 우리 뼈에서 root 바로 아래까지의 조상(위에서부터), `need` 모델 공간 회전이 필요한 뼈(매달린 뼈와 그 조상), `ord` 부모가 먼저 오는 순서, `fits` 맞춤 뼈를 따라가는 메시, `hipsUp` 우리 골반과 root 사이의 조상 */
  private chain: (THREE.Object3D[] | null)[] | null = null; private need: number[] = []; private ord: number[] = []; private fits: [THREE.Object3D, number][] = []; private hipsUp: THREE.Object3D[] = [];
  constructor(pk: CharPick, look: CharLook, s: SrcBones, pl: RigPlan = rigPlan(pk, look)) {
    const a = pk.body, h = pk.head, { MO, own, ownSt, hh, bh, hp } = pl;
    this.headKey = h.name;
    const bones = this.bones = makeBones(a.bones), sk = new THREE.Skeleton(bones, a.inv);
    this.sG = look.stand / a.height; this.legK = (a.hipY * this.sG) / look.hipY;
    this.group.rotation.y = Math.PI / 2; this.group.scale.set(this.sG * look.bulk, this.sG, this.sG * look.bulk);
    const byName = new Map(a.bones.map((d, i) => [d.n, i] as [string, number]));
    const pairs: [string, THREE.Object3D, THREE.Quaternion | null][] = [['Hips', s.hips, null], ['Spine', s.torso, null], ['Head', s.head, null]];
    for (let i = 0; i < 2; i++) pairs.push([SIDE[i] + 'UpLeg', s.thigh[i], null], [SIDE[i] + 'Leg', s.shin[i], null], [SIDE[i] + 'Foot', s.foot[i], null], [SIDE[i] + 'Arm', s.arm[i], ARM_DOWN[i]], [SIDE[i] + 'ForeArm', s.fore[i], ARM_DOWN[i]]);
    this.src = a.bones.map(() => null); this.ref = a.bones.map((_, i) => QG.clone().multiply(a.restQ[i])); this.mq = a.bones.map(() => new THREE.Quaternion()); this.par = a.bones.map(d => d.p); this.restL = a.bones.map(d => new THREE.Quaternion().fromArray(d.quat));
    for (const [n, o, al] of pairs) { const i = byName.get(n); if (i === undefined) continue; this.src[i] = o; if (al) this.ref[i].premultiply(al); }
    this.hipsI = byName.get('Hips') ?? 0;
    { const hi = byName.get('Neck') ?? byName.get('Head'); if (hi !== undefined && look.bulk !== 1) bones[hi].scale.set(1 / look.bulk, 1, 1 / look.bulk); } // 체격 배율이 목·머리까지 넓히지 않게
    // 재질
    const hairT = (avg: number[] | null) => tintOf(look.hair, avg ?? [107, 79, 56], 0.3, 6);
    const M: Record<string, THREE.Material | null> = {
      skin: cached('s' + a.name + look.skin, () => skinMat(a.skin, tintOf(look.skin, a.avg, 0, 2.4))), shirtF: look.front, shirtB: look.back,
      flat: cached('vc', () => new THREE.MeshLambertMaterial({ vertexColors: true })),
      face: (() => { const tint = tintOf(look.skin, h.avg, 0, 2.4), ft = faceTexOf(h, look, pl); return ft ? cached('f' + ft.uuid + look.skin, () => skinMat(ft, tint)) : cached('f' + h.name + look.skin, () => skinMat(h.face, tint)); })(),
      hair: hh && hh.hair ? cached('h' + hh.name + look.hair, () => new THREE.MeshLambertMaterial({ map: hh.hair!, color: hairT(hh.hairAvg), alphaTest: 0.32, side: THREE.DoubleSide })) : null,
      beard: bh && (bh.beard || bh.hair) ? cached('b' + bh.name + look.hair, () => new THREE.MeshLambertMaterial({ map: (bh.beard ?? bh.hair)!, color: hairT(bh.beard ? bh.beardAvg : bh.hairAvg), alphaTest: 0.32, side: THREE.DoubleSide })) : null,
      lash: h.hair ? cached('l' + h.name, () => new THREE.MeshLambertMaterial({ map: h.hair!, color: new THREE.Color(0.3, 0.3, 0.3), alphaTest: 0.32, side: THREE.DoubleSide })) : null,
    };
    const ident = new THREE.Matrix4();
    // 다른 머리에서 빌린 머리카락·수염은 맞춤 뼈(쉬는 자세에서 축이 몸과 나란한 머리 뼈의 자식)로 이 얼굴의 두개골·턱에 맞춘다
    const fit = (bone: string, sc: THREE.Vector3, t: THREE.Vector3) => { const i = byName.get(bone); if (i === undefined) return; bones[i].scale.copy(sc); bones[i].position.copy(t.applyQuaternion(bones[i].quaternion)); };
    if (hh && hh !== h) { const A = hh.skull, T = h.skull, sc = new THREE.Vector3(T.w / A.w * 1.04, T.top / A.top * 1.025, (T.zf - T.zb) / (A.zf - A.zb) * 1.04); /* 남의 머리카락은 4%쯤 부풀려 두피에 파묻히지 않게(바짝 깎은 머리가 얼룩처럼 보였다) */ fit('HairFit', sc, new THREE.Vector3(0, 0, (T.zf + T.zb) / 2 - sc.z * (A.zf + A.zb) / 2)); }
    if (bh && bh !== h) { const A = bh.jaw, T = h.jaw, sc = new THREE.Vector3(T.w / A.w * 1.06, 1.03, 1.07); fit('BeardFit', sc, new THREE.Vector3(0, T.chin - 0.25 - sc.y * A.chin, T.zf + 0.35 - sc.z * A.zf)); } /* 남의 수염은 살짝 부풀려(6~7%) 얼굴에 파묻히지 않게 */
    const parts: [Geos, string[]][] = [[a.geo, ['skin', 'shirtF', 'shirtB', 'flat']], [h.geo, ['face', 'lash']]]; if (hh) parts.push([hh.geo, ['hair']]); if (bh) parts.push([bh.geo, ['beard']]);
    for (const [geo, keys] of parts) for (const k0 of Object.keys(geo)) {
      const low = k0.endsWith('L'), k = low ? k0.slice(0, -1) : k0, m = keys.includes(k) ? M[k] : null; if (!m) continue;
      const g = k === 'flat' ? flatGeo(a, k0, [look.shorts, look.sock, look.boot]) : MO && (k === 'face' || k === 'beard' || k === 'lash') ? morphGeo(geo[k0], (geo === h.geo ? h.name : bh ? bh.name : '') + k0, hp, MO, geo === h.geo ? canonY(h) : null) : geo[k0], mesh: THREE.SkinnedMesh = new THREE.SkinnedMesh(g, m); mesh.frustumCulled = false; mesh.bind(sk, ident); mesh.bindMode = THREE.DetachedBindMode; mesh.matrixAutoUpdate = false; mesh.updateMatrixWorld = THREE.Mesh.prototype.updateMatrixWorld; /* 뼈 행렬이 모델(group) 공간이므로 메시의 월드 행렬을 되돌리지 않는다(묶음 행렬은 단위 행렬 그대로 — 매 프레임 역행렬을 구하지 않게) */ this.group.add(mesh);
      (low ? this.lo : this.hi).push(mesh); /* 멀리용이 없는 부위(속눈썹)는 가까이에서만 보인다 */
      if (k !== 'hair' && k !== 'lash' && k !== 'beard') this.shadowers.push(mesh);
    }
    if (own) { this.hairKey = own.k; // 직접 만든 머리카락: 맞춤 뼈(머리 뼈 자리, 축이 몸과 나란함)에 그대로 매단다
      const fi = byName.get('HairFit'), seed = look.feat?.seed ?? 1, st = ownSt ?? own;
      if (fi !== undefined) for (const low of [false, true]) { const mesh = new THREE.Mesh(ownHair(h.name, h.geo.face, hp, paintOf(h, hp), st, seed, low), hairMat(own.tex, look.hair)); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; this.group.add(mesh); this.fits.push([mesh, fi]); (low ? this.lo : this.hi).push(mesh); }
    }
    { const n = bones.length, par = this.par, seen = new Uint8Array(n), nd = new Uint8Array(n), put = (i: number) => { if (seen[i]) return; if (par[i] >= 0) put(par[i]); seen[i] = 1; this.ord.push(i); };
      for (let i = 0; i < n; i++) if (a.fold[i] === i) put(i); /* 접힌 뼈는 계산하지 않는다(그 뼈를 따르는 정점이 없다) */
      for (let i = 0; i < n; i++) if (this.src[i]) for (let j = i; j >= 0 && !nd[j]; j = par[j]) nd[j] = 1;
      for (const i of this.ord) if (nd[i]) this.need.push(i);
      for (const b of bones) { b.matrixAutoUpdate = false; b.updateMatrix(); } this.world();
      const ord = this.ord, inv = a.inv; sk.update = () => { const bm = sk.boneMatrices as Float32Array; /* three가 뼈 텍스처를 만들 때 이 배열을 새것으로 바꾼다 — 매번 다시 읽을 것 */ for (let k = 0; k < ord.length; k++) { const i = ord[k]; _m4.multiplyMatrices(bones[i].matrixWorld, inv[i]).toArray(bm, i * 16); } if (sk.boneTexture) sk.boneTexture.needsUpdate = true; }; } /* 쉬는 자세로 한 번(첫 `sync` 전에 그려져도 뭉개지지 않게) */
    this.near = true; this.setDetail(false);
  }
  setShadow(on: boolean) { for (const m of this.shadowers) m.castShadow = on; }
  /** 가까이(카메라 앞 — 세리머니·입장)면 전체 메시, 아니면 줄인 메시 */
  setDetail(near: boolean) { if (near === this.near) return; this.near = near; for (const m of this.hi) if (near) this.group.add(m); else this.group.remove(m); for (const m of this.lo) if (near) this.group.remove(m); else this.group.add(m); } /* 안 쓰는 쪽은 장면에서 뺀다(숨기기만 하면 three가 매 프레임 행렬을 갱신한다) */
  /** 우리 뼈의 자세를 옮긴다. root = PlayerModel.root (모델 공간의 기준) */
  /** 부모 → 자식 순서로 모델 공간 행렬(`matrixWorld`에 둔다 — three의 장면 갱신을 거치지 않는다)과 맞춤 뼈에 매단 메시 */
  private world() {
    const { bones, par, ord } = this;
    for (let k = 0; k < ord.length; k++) { const i = ord[k], p = par[i], b = bones[i]; if (p >= 0) b.matrixWorld.multiplyMatrices(bones[p].matrixWorld, b.matrix); else b.matrixWorld.copy(b.matrix); }
    for (const [m, i] of this.fits) { m.matrix.copy(bones[i].matrixWorld); m.matrixWorldNeedsUpdate = true; }
  }
  /** 우리 뼈의 자세를 이 뼈대로 옮긴다. 1222-D: 전엔 뼈마다 월드 행렬을 갱신·분해해 회전을 얻고 뼈 67개를 장면에 두어 three가 매 프레임 다시 계산했다(탭에서 선수 25명에 5.6ms + 장면 갱신) —
      지금은 우리 뼈의 로컬 회전을 root 아래부터 곱해 모델 공간 회전을 얻고(root·중간 뼈에 배율이 없다는 전제), 매달린 뼈만 로컬 행렬을 다시 짠 뒤 `world`가 한 번에 곱한다 */
  sync(root: THREE.Object3D, hips: THREE.Object3D) {
    const { bones, src, ref, mq, par, restL, need } = this;
    if (!this.chain) { this.chain = src.map(o => { if (!o) return null; const c = [o]; for (let q = o.parent; q && q !== root; q = q.parent) c.unshift(q); return c; }); for (let q = hips.parent; q && q !== root; q = q.parent) this.hipsUp.push(q); }
    const chain = this.chain;
    // 골반 자리: 우리 골반의 모델 공간 자리 → 다리 길이 비율만큼 높이를 맞춰 뼈대 공간으로
    _v.copy(hips.position); for (const u of this.hipsUp) _v.multiply(u.scale).applyQuaternion(u.quaternion).add(u.position); /* root 기준 자리(전엔 월드 자리를 구해 root의 역행렬로 되돌렸다) */
    _v.y *= this.legK; _v.applyQuaternion(QGi); const g = this.group.scale; bones[this.hipsI].position.set(_v.x / g.x, _v.y / g.y, _v.z / g.z);
    for (let k = 0; k < need.length; k++) {
      const i = need[k], p = par[i], c = chain[i];
      if (c) { _q.copy(c[0].quaternion); for (let j = 1; j < c.length; j++) _q.multiply(c[j].quaternion); mq[i].copy(_q).multiply(ref[i]); /* 모델 공간: D × 기준 회전 */
        const b = bones[i]; _q.copy(p >= 0 ? mq[p] : QG).invert().multiply(mq[i]); b.matrix.compose(b.position, _q, b.scale); }
      else mq[i].copy(p >= 0 ? mq[p] : QG).multiply(restL[i]);
    }
    this.world();
  }
}
