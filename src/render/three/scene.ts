/* Three.js 렌더러. 시뮬 좌표 (x, y, z높이) → 월드 (x, z높이→Y, y→Z).
   중계 카메라(tv)는 가까운 터치라인 쪽(+Z) 위에서 공을 따라간다. pro = 조작 선수 뒤, top = 위에서 */
import { miniPos, miniScale, miniFrame } from '../minimap';
import * as THREE from 'three';
import { W, H, CX, CY } from '../../sim/consts';
import { clamp } from '../../sim/util';
import type { Sim, Player } from '../../sim/types';
import type { IRenderer, Quality, CamMode } from '../types';
import { buildStadium, updateNets, tintCrowd, type Stadium } from './stadium';
import { PlayerModel, type PoseState } from './player';
import { ballTexture, puffTexture, ringTexture } from './textures';
import { opts } from '../../options';
import { displayName, shirtName } from '../../data/squads';
import { lookOf } from '../../data/looks';
import type { Kit } from '../../data/teams';
import { backTarget } from '../../sim/human';
import { setPreview, landSpot, SHOT_NAME } from '../../sim/ball';
import { AIM, holdPick, fadePick } from '../aim';
import { XT, drawMap } from '../../xt/view';

interface Puff { sp: THREE.Sprite; vx: number; vz: number; life: number; t: number; }
const SUN_L = Math.hypot(30, 95, 45); // 해 방향 벡터 길이
const REF_KIT = { pat: 'solid', c1: '#17191c', c2: '#e8d21d', sh: '#17191c', gk: '#17191c' } as const;
interface Ref { m: PlayerModel; st: PoseState; kind: number; item: THREE.Object3D; } // kind 0 주심, 1 먼 쪽 부심(오른쪽 절반), 2 가까운 쪽 부심(왼쪽 절반)
const PF = 17, BF = 6; // 리플레이 프레임: 선수당 17값, 공 6값
const PORTRAIT_UP = 0.4; // 세로 화면에서 중계 카메라 각을 더 세우는 양(rad)
const VIEW_UP = 0.08; // 가로 폰에서 그림을 위로 올리는 양(화면 높이 비율, 61차)
const CELE_T = 2.7; // 골 뒤 세리머니 클로즈업 길이(초). 그 뒤 리플레이 — match.ts goal()의 phaseT와 맞출 것
interface Frame { t: number; P: Float32Array; B: Float32Array; }
export class ThreeRenderer implements IRenderer {
  cam = { x: CX, y: CY, shake: 0, z: 1 };
  cw = 0; ch = 0; fps = 60;
  private dpr = 1; private scale = 1; private ins = { t: 0, r: 0, b: 0, l: 0 };
  private gl: THREE.WebGLRenderer; private scene = new THREE.Scene(); private camera: THREE.PerspectiveCamera;
  private sun: THREE.DirectionalLight; private stadium!: Stadium; private quality: Quality = 'mid'; private mode: CamMode = 'tv';
  private models = new Map<Player, PlayerModel>(); private modelSim: Sim | null = null; private namesMode = opts.names;
  private ball: THREE.Mesh; private ballShadow: THREE.Mesh; private rings: THREE.Mesh[] = [];
  private puffs: Puff[] = []; private puffTex: THREE.Texture; private blobTex: THREE.Texture;
  private ov: CanvasRenderingContext2D; private view = 1.35; private lead = 0; private wide = 0; private spB = 0; private lastPhase = ''; private camPos = new THREE.Vector3(); private camLook = new THREE.Vector3(CX, 0, CY);
  private tmpV = new THREE.Vector3(); private shk = { x: 0, y: 0 }; private crowdT = 0;
  // 골 리플레이: 최근 4초를 링버퍼에 담아두고 골 1.3초 뒤부터 0.55배속으로 보여준다
  private celeCam = false; // 세리머니 클로즈업 중
  private elev = 0.5; // 중계 카메라가 내려다보는 각 (rad) — `setElev`, opts.camH
  private refs: Ref[] = []; private refCard = { t: 0, who: null as Player | null, x: 0, y: 0 }; /* 카드: 남은 시간·받는 선수·그 자리(퇴장이면 선수가 바로 빠지므로 마지막으로 그린 자리) */ private refFlag = [0, 0]; private cardMat = new THREE.MeshBasicMaterial({ color: 0xffd400, side: THREE.DoubleSide });
  private airB = 0; /* 띄운 공: 카메라를 떨어질 자리 쪽으로 옮기는 정도 */ private pvN = [0, 0]; private pvAt = 0; /* 받을 선수 미리보기 (`AIM.pick`, 팀별로 2프레임마다 다시 고른다) */
  private drib = { x: 0, y: 0 }; /* 드리블 터치로 공을 그릴 때 더하는 어긋남(m) */ private frames: Frame[] = []; private goalAt = -1; private replay = false; private replayT = 0; private pose: PoseState[] = []; private rBall = { x: 0, y: 0, z: 0, vx: 0, vy: 0, owner: null as Player | null };
  constructor(public cv: HTMLCanvasElement, private insetEl: HTMLElement, private ovCv: HTMLCanvasElement, quality: Quality) {
    this.gl = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
    this.gl.outputColorSpace = THREE.SRGBColorSpace; this.gl.toneMapping = THREE.ACESFilmicToneMapping; this.gl.toneMappingExposure = 1.05;
    this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.5, 1500);
    this.scene.fog = new THREE.Fog(0x1b3352, 160, 520);
    const hemi = new THREE.HemisphereLight(0xb9cbe6, 0x25351f, 0.75); this.scene.add(hemi);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 1.9); this.sun.castShadow = true;
    const sc = this.sun.shadow.camera; sc.left = -42; sc.right = 42; sc.top = 30; sc.bottom = -30; sc.near = 20; sc.far = 220; this.sun.shadow.bias = -0.0008; this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);
    this.ov = ovCv.getContext('2d')!;
    this.puffTex = puffTexture(); this.blobTex = puffTexture(); this.buildRefs();
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 18, 12), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.55 })); this.ball.castShadow = true; this.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, opacity: 0.45, depthWrite: false })); this.scene.add(this.ballShadow);
    const ringTex = ringTexture();
    for (const col of ['#ffb627', '#4fd3ff']) { const r = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: ringTex, color: col, transparent: true, depthWrite: false })); r.position.y = 0.02; r.visible = false; this.scene.add(r); this.rings.push(r); }
    for (let i = 0; i < 70; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.puffTex, transparent: true, depthWrite: false })); sp.visible = false; this.scene.add(sp); this.puffs.push({ sp, vx: 0, vz: 0, life: 1, t: 2 }); }
    this.setQuality(quality);
  }
  setQuality(q: Quality) {
    this.quality = q;
    // 61차: 중 1.5 → 2·저 1 → 1.5 — 화면 배율 3인 폰에서 가로세로 절반~1/3로만 그려 뿌옇게 보였다. 화질 단계는 그림자·관중만 가르고 해상도는 따로
    this.dpr = Math.min(window.devicePixelRatio || 1, q === 'low' ? 1.5 : 2); this.scale = 1; this.gl.setPixelRatio(this.dpr); if (this.cw) this.sizeOverlay();
    const shadows = q !== 'low'; this.gl.shadowMap.enabled = shadows; this.sun.castShadow = shadows;
    const sz = q === 'high' ? 2048 : 1024; if (this.sun.shadow.mapSize.width !== sz) { this.sun.shadow.mapSize.set(sz, sz); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    if (this.stadium) { this.scene.remove(this.stadium.group); }
    this.stadium = buildStadium(q); this.stadium.group.updateMatrixWorld(true); this.stadium.group.traverse(o => { o.matrixAutoUpdate = false; }); /* 1222-D: 경기장 물체(180여 개)는 자리가 안 바뀐다(관중·그물은 인스턴스 행렬·정점만 바뀜) — 매 프레임 행렬을 다시 짜지 않게 */ this.scene.add(this.stadium.group); if (this.modelSim) tintCrowd(this.stadium, this.modelSim.M.kit[0].c1, this.modelSim.M.kit[1].c1);
    for (const m of this.models.values()) m.lod(q);
    this.scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; });
  }
  /** 해상도 배율(56차, 자동 화질 조절용): 그리는 픽셀 수만 줄인다(화면 크기·글자 오버레이는 그대로). 화질을 바꾸면 1로 돌아간다 */
  setScale(k: number) { this.scale = clamp(k, 0.5, 1); this.gl.setPixelRatio(this.dpr * this.scale); }
  private vOff = -1; // 지금 걸린 화면 올림(`VIEW_UP`) — 크기가 바뀌면 다시 건다
  setView(v: number) { this.view = clamp(v, 1, 2.4); }
  setElev(v: number) { this.elev = clamp(v, 0.3, 1.0); }
  setCamMode(m: CamMode) { this.mode = m; if (m === 'intro') { this.camPos.set(CX + 40, 36, CY + 88); this.camLook.set(CX, 1, CY); } }
  /** 오버레이 캔버스(이름표·화살표·미니맵) 크기. 1222-E: '저'는 배율을 2/3로(1 아래로는 안 내린다) — 갤럭시 탭에서 재 보니 화면을 덮는 투명 2D 캔버스를 매 프레임 올리는 값이 커서, 2000×948 → 1333×632로만 줄여도 36 → 45fps였다 */
  private sizeOverlay() { const d = Math.min(window.devicePixelRatio || 1, 2), od = this.quality === 'low' ? Math.max(1, d * 2 / 3) : d, w = Math.round(this.cw * od), h = Math.round(this.ch * od); if (this.ovCv.width !== w || this.ovCv.height !== h) { this.ovCv.width = w; this.ovCv.height = h; } this.ov.setTransform(od, 0, 0, od, 0, 0); }
  resize() {
    const r = this.cv.getBoundingClientRect(); this.cw = r.width; this.ch = r.height;
    this.gl.setSize(this.cw, this.ch, false); this.camera.aspect = this.cw / this.ch; this.camera.updateProjectionMatrix();
    this.vOff = -1; this.sizeOverlay();
    const cs = getComputedStyle(this.insetEl);
    this.ins = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
  }
  reset() { for (const q of this.puffs) { q.sp.visible = false; q.t = 2; } this.cam.x = CX; this.cam.y = CY; this.cam.z = 1; this.lead = 0; this.spB = 0; this.lastPhase = ''; this.frames.length = 0; this.goalAt = -1; this.replay = false; }
  private pushFrame(sim: Sim, perf: number) {
    const n = sim.players.length; let f = this.frames.length > 260 ? this.frames.shift()! : { t: 0, P: new Float32Array(n * PF), B: new Float32Array(BF) };
    if (f.P.length !== n * PF) f = { t: 0, P: new Float32Array(n * PF), B: new Float32Array(BF) };
    f.t = perf; sim.players.forEach((p, i) => { const k = i * PF; f.P[k] = p.x; f.P[k + 1] = p.y; f.P[k + 2] = p.dir; f.P[k + 3] = p.vx; f.P[k + 4] = p.vy; f.P[k + 5] = p.run; f.P[k + 6] = p.kickCD; f.P[k + 7] = p.slide; f.P[k + 8] = p.dive; f.P[k + 9] = p.diveDir; f.P[k + 10] = p.stun; f.P[k + 11] = p.cele ? 1 : 0; f.P[k + 12] = p.kickWind; f.P[k + 13] = p.spin; f.P[k + 14] = p.feint; f.P[k + 15] = p.lunge; f.P[k + 16] = p.head; });
    const b = sim.ball; f.B[0] = b.x; f.B[1] = b.y; f.B[2] = b.z; f.B[3] = b.vx; f.B[4] = b.vy; f.B[5] = b.owner ? sim.players.indexOf(b.owner) : -1;
    this.frames.push(f);
  }
  /** 버퍼에서 시각 t의 상태를 pose/rBall에 채운다 (두 프레임 사이 보간) */
  private loadFrame(sim: Sim, t: number) {
    const fr = this.frames; if (!fr.length) return false;
    let j = fr.length - 1; while (j > 0 && fr[j - 1].t > t) j--; const b = fr[j], a = fr[Math.max(0, j - 1)];
    const f = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 1;
    if (this.pose.length !== sim.players.length) this.pose = sim.players.map(p => ({ x: 0, y: 0, dir: 0, vx: 0, vy: 0, run: 0, kickCD: 0, slide: 0, dive: 0, diveDir: 0, stun: 0, cele: false, role: p.role, i: p.i, kickWind: 0, spin: 0, feint: 0, lunge: 0, head: 0 }));
    const L = (i: number) => a.P[i] + (b.P[i] - a.P[i]) * f;
    this.pose.forEach((q, i) => { const k = i * PF; q.x = L(k); q.y = L(k + 1); let da = b.P[k + 2] - a.P[k + 2]; da = ((da % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI; q.dir = a.P[k + 2] + da * f; q.vx = b.P[k + 3]; q.vy = b.P[k + 4]; q.run = L(k + 5); q.kickCD = b.P[k + 6]; q.slide = b.P[k + 7]; q.dive = b.P[k + 8]; q.diveDir = b.P[k + 9]; q.stun = b.P[k + 10]; q.cele = b.P[k + 11] > 0; q.kickWind = b.P[k + 12]; q.spin = b.P[k + 13]; q.feint = b.P[k + 14]; q.lunge = b.P[k + 15]; q.head = b.P[k + 16]; });
    const rb = this.rBall; rb.x = a.B[0] + (b.B[0] - a.B[0]) * f; rb.y = a.B[1] + (b.B[1] - a.B[1]) * f; rb.z = a.B[2] + (b.B[2] - a.B[2]) * f; rb.vx = b.B[3]; rb.vy = b.B[4]; rb.owner = b.B[5] >= 0 ? sim.players[b.B[5]] : null;
    return true;
  }
  puff(x: number, y: number, n: number, sp: number) {
    for (let i = 0; i < n; i++) {
      const q = this.puffs.find(q => !q.sp.visible); if (!q) return;
      const a = Math.random() * Math.PI * 2, v = Math.random() * sp;
      q.sp.position.set(x, 0.15, y); q.vx = Math.cos(a) * v; q.vz = Math.sin(a) * v; q.life = 0.45 + Math.random() * 0.4; q.t = 0; q.sp.visible = true;
    }
  }
  /** 심판 셋(주심 + 부심 둘): 시뮬과 무관한 그림 — 위치는 공·수비 라인에서 매 프레임 정한다 */
  private buildRefs() {
    for (let k = 0; k < 3; k++) {
      const lk = lookOf('REF', 'Referee ' + k, k + 3), fake = { role: 'MF', skin: lk.skin, hair: lk.hair, look: lk.seed, tone: lk.tone, i: 30 + k, t: 0, num: 0, foot: 'R', nameEn: 'ref' + k } as unknown as Player;
      const m = new PlayerModel(fake, REF_KIT as unknown as Kit, this.blobTex); m.root.visible = false; this.scene.add(m.root);
      let item: THREE.Object3D;
      if (k === 0) { item = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.27), this.cardMat); item.position.y = -0.14; const g = new THREE.Group(); g.add(item); item = g; } // 카드 (실제보다 크게 — 중계 화면에서 보이도록)
      else { const g = new THREE.Group(), stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.55, 5), new THREE.MeshLambertMaterial({ color: 0x222222 })); stick.position.y = -0.27; const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.26), new THREE.MeshBasicMaterial({ color: k === 1 ? 0xffd400 : 0xff5a1f, side: THREE.DoubleSide })); fl.position.set(0.17, -0.41, 0); g.add(stick, fl); item = g; }
      item.visible = k !== 0; m.hold(item, 1);
      const st: PoseState = { x: k === 0 ? CX - 6 : k === 1 ? CX + 20 : CX - 20, y: k === 0 ? CY - 8 : k === 1 ? -1.4 : H + 1.4, dir: k === 2 ? -Math.PI / 2 : Math.PI / 2, vx: 0, vy: 0, run: k * 3, kickCD: 0, slide: 0, dive: 0, diveDir: 0, stun: 0, cele: false, role: 'MF', i: 30 + k, kickWind: 0, spin: 0, feint: 0, lunge: 0, head: 0, raise: 0 };
      this.refs.push({ m, st, kind: k, item });
    }
  }
  refEvent(k: 'card' | 'offside', t = 0, num = 0, kind: 'Y' | 'R' = 'Y') {
    const sim = this.modelSim; if (!sim) return;
    if (k === 'card') {
      const w = sim.team[t]?.find(p => p.num === num) ?? null, mp = w ? this.models.get(w)?.root.position : null, cd = this.refCard; if (!w || !mp) return;
      cd.who = w; cd.x = clamp(mp.x, 1, W - 1); cd.y = clamp(mp.z, 1, H - 1); cd.t = 3.2; this.cardMat.color.setHex(kind === 'R' ? 0xe11d2a : 0xffd400);
      const r = this.refs[0]?.st; if (r) { const q = Math.hypot(r.x - cd.x, r.y - cd.y); if (q > 11) { r.x = cd.x + (r.x - cd.x) / q * 9; r.y = cd.y + (r.y - cd.y) / q * 9; } } // 너무 멀리 있었으면 9m 앞에서부터 뛰어온다 (1.2초 안에 닿게)
    }
    else this.refFlag[sim.ball.x > CX ? 0 : 1] = 2.0;
  }
  /** 주심은 공 뒤 9m·안쪽 대각선에서 따라가고(카드를 줄 땐 그 선수 앞 2.2m까지 뛰어가 오른팔로 든다), 부심은 터치라인 밖에서 뒤에서 둘째 수비수(또는 공) 줄에 선다 */
  private updateRefs(sim: Sim | null, dt: number, perf: number, paused: boolean) {
    const show = !!sim && !this.replay && !this.celeCam;
    for (const r of this.refs) r.m.root.visible = show; if (!sim || !show) return;
    const b = sim.ball, step = paused ? 0 : Math.min(dt, 0.05); this.refCard.t = Math.max(0, this.refCard.t - step); this.refFlag[0] = Math.max(0, this.refFlag[0] - step); this.refFlag[1] = Math.max(0, this.refFlag[1] - step);
    const xs = [0, 1].map(t => sim.team[t].filter(p => !p.off).map(p => p.x).sort((a, c) => t === 0 ? a - c : c - a)); // 팀별 자기 골에 가까운 순
    for (const r of this.refs) {
      const s = r.st; let tx = s.x, ty = s.y, vmax = 6.6, face: number | null = null, hold = false;
      if (r.kind === 0) {
        const cd = this.refCard; if (cd.who && !cd.who.off && (s.raise ?? 0) < 0.05) { cd.x = cd.who.x; cd.y = cd.who.y; } // 카드를 들기 시작하면 그 자리를 향해 든다 (선수가 걸어가도 따라가지 않는다)
        if (cd.t > 0 && cd.who) { const w = cd, a = Math.atan2(CY - w.y, CX - w.x); tx = w.x + Math.cos(a) * 2.2; ty = w.y + Math.sin(a) * 2.2; vmax = 8.6; face = Math.atan2(w.y - s.y, w.x - s.x); const near = Math.hypot(tx - s.x, ty - s.y) < 2.2 || cd.t < 2.0 || (s.raise ?? 0) > 0; s.raise = near ? clamp((2.0 - Math.min(cd.t, 2.0)) / 0.3 + (cd.t > 2.0 ? 0.01 : 0), 0, 1) * clamp(cd.t / 0.35, 0, 1) : 0; hold = s.raise! > 0.15; }
        else { s.raise = 0; const ax = b.lastTouch === 0 ? 1 : -1; tx = clamp(b.x - ax * 9, 4, W - 4); ty = clamp(b.y - clamp((b.y - CY) / 8, -1, 1) * 7, 4, H - 4); const q = Math.hypot(tx - b.x, ty - b.y); if (q < 6.5) { const ux = q > 0.1 ? (tx - b.x) / q : -ax, uy = q > 0.1 ? (ty - b.y) / q : 0; tx = b.x + ux * 6.5; ty = b.y + uy * 6.5; } face = Math.atan2(b.y - s.y, b.x - s.x); }
        r.item.visible = (s.raise ?? 0) > 0.05;
      } else {
        const i = r.kind - 1; ty = i === 0 ? -1.4 : H + 1.4; tx = i === 0 ? clamp(Math.max(xs[1][1] ?? CX, b.x), CX, W) : clamp(Math.min(xs[0][1] ?? CX, b.x), 0, CX); vmax = 7.4; face = i === 0 ? Math.PI / 2 : -Math.PI / 2;
        s.raise = this.refFlag[i] > 0 ? clamp((2.0 - this.refFlag[i]) / 0.25, 0, 1) * clamp(this.refFlag[i] / 0.3, 0, 1) : 0; hold = s.raise > 0.15;
      }
      if (step > 0) {
        let dx = tx - s.x, dy = ty - s.y; const q = Math.hypot(dx, dy), want = hold || q < 0.6 ? 0 : Math.min(vmax, q * 1.7); if (q > 0.01) { dx /= q; dy /= q; }
        const ax2 = dx * want - s.vx, ay2 = dy * want - s.vy, al = Math.hypot(ax2, ay2), lim = 9 * step, k = al > lim ? lim / al : 1; s.vx += ax2 * k; s.vy += ay2 * k;
        if (r.kind === 0) for (const p of sim.players) { if (p.off) continue; const ex = s.x - p.x, ey = s.y - p.y, e = Math.hypot(ex, ey); if (e < 1.5 && e > 0.01) { s.x += ex / e * (1.5 - e) * 0.3; s.y += ey / e * (1.5 - e) * 0.3; } } // 선수와 겹치지 않게 비켜 선다
        s.x += s.vx * step; s.y += s.vy * step; const sp = Math.hypot(s.vx, s.vy); s.run += sp * step;
        const fd = sp > 2 && !hold ? Math.atan2(s.vy, s.vx) : face ?? s.dir; let dd = fd - s.dir; dd = ((dd % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI; s.dir += clamp(dd, -8 * step, 8 * step);
      }
      r.m.lod(this.quality); r.m.update(s, b, perf);
    }
  }
  private syncModels(sim: Sim) {
    if (this.modelSim === sim) { let n = 0; const t0 = performance.now(); for (const m of this.models.values()) if (m.rigJob) { m.rigJob(); if (++n >= 3 || performance.now() - t0 > 9) break; } } /* 미뤄 둔 몸 만들기: 프레임마다 9ms 안에서(적어도 한 명) */
    if (this.modelSim === sim && this.namesMode === opts.names) { // 교체로 선수가 바뀌었으면 그 모델만 다시 만든다 (전엔 나간 선수의 등번호·모습 그대로였다)
      for (const p of sim.players) { const m = this.models.get(p); if (m && m.key !== PlayerModel.keyOf(p)) { this.scene.remove(m.root); const n = new PlayerModel(p, sim.M.kit[p.t], this.blobTex, shirtName(p, opts.names), p.def?.nat ?? sim.M.teams[p.t].code); n.lod(this.quality); this.scene.add(n.root); this.models.set(p, n); } }
      return; }
    for (const m of this.models.values()) this.scene.remove(m.root); this.models.clear();
    PlayerModel.defer = true; for (const p of sim.players) { const m = new PlayerModel(p, sim.M.kit[p.t], this.blobTex, shirtName(p, opts.names), p.def?.nat ?? sim.M.teams[p.t].code); m.lod(this.quality); this.scene.add(m.root); this.models.set(p, m); } PlayerModel.defer = false;
    this.modelSim = sim; this.namesMode = opts.names; tintCrowd(this.stadium, sim.M.kit[0].c1, sim.M.kit[1].c1);
  }
  /** 월드 → 화면 좌표 (오버레이용) */
  private toScreen(x: number, y: number, z = 0) { // 시뮬 (x, y, 높이) → 화면. 월드는 (x, 높이, y)
    const v = this.tmpV.set(x, z, y).project(this.camera);
    return { x: (v.x + 1) / 2 * this.cw + this.shk.x, y: (1 - v.y) / 2 * this.ch + this.shk.y, on: v.z < 1 && v.z > -1 };
  }
  private updateCamera(sim: Sim | null, dtR: number, perf: number) {
    const cam = this.cam, ball = sim?.ball;
    const zt = sim && sim.M.phase === 'goal' ? 1.3 : sim && ball && ball.isShot && !ball.owner ? 1.08 : 1;
    cam.z += (zt - cam.z) * (1 - Math.pow(zt > cam.z ? 0.03 : 0.3, dtR));
    const aspect = Math.max(0.25, this.cw / Math.max(1, this.ch)); // 57차: 캔버스 크기가 0인 프레임(창을 접거나 돌리는 순간)이 한 번 끼면 aspect 0 → 거리 무한대 → cam.y가 NaN으로 굳어 화면이 계속 까맸다
    // 시야: 기본 폭 × 시야 배율(view). 공이 중원에 있을 땐 10% 더 넓게(전개를 본다), 골 앞에선 원래대로
    const midT = sim && ball && sim.M.phase !== 'goal' ? 1 - clamp((Math.abs(ball.x - CX) - 18) / 22, 0, 1) : 0; this.wide += (midT - this.wide) * (1 - Math.pow(0.35, dtR));
    // 코너킥: 차기 전엔 코너와 박스가 한 화면에 들어오게 넓히고 박스 쪽을 본다 (전엔 공만 비춰 박스 안 동료가 안 보였다). 차고 나면 1초쯤에 걸쳐 원래대로
    const corner = !!sim && !!ball && sim.M.spType === 'corner' && !!ball.owner && (sim.M.phase === 'setpiece' || sim.M.phase === 'live') && (ball.x < 3 || ball.x > W - 3) && (ball.y < 3 || ball.y > H - 3);
    this.spB += ((corner ? 1 : 0) - this.spB) * (1 - Math.pow(corner ? 0.01 : 0.25, dtR));
    const VW = (this.cw < 600 ? 30 : aspect > 1.9 ? 34 : 38) * Math.max(this.view, 1.35 * this.spB) * (1 + 0.1 * this.wide) * (1 + 0.2 * this.spB) / cam.z; // 화면에 보이는 가로 폭 (m)
    const L = VW / (2 * Math.tan(this.camera.fov * Math.PI / 360) * aspect); // 그 폭이 보이는 거리
    let tx: number, ty: number;
    if (!sim || !ball) { tx = CX + Math.sin(perf * 0.07) * 22; ty = CY + Math.cos(perf * 0.05) * 8; } else {
      // 공만 따라가지 않고 공을 가진 팀이 공격하는 쪽을 미리 보여 준다 (앞에 선 동료·수비 라인이 보이게)
      const pt = ball.owner ? ball.owner.t : ball.knock ? ball.knock.t : ball.lastTouch, tl = sim.M.phase === 'live' && (pt === 0 || pt === 1) ? (pt === 0 ? 1 : -1) * VW * 0.11 : 0;
      this.lead += (tl - this.lead) * (1 - Math.pow(0.3, dtR));
      tx = ball.x + ball.vx * 0.22 + this.lead; ty = ball.y + ball.vy * 0.18;
      if (this.spB > 0.01) { const bx = ball.x > CX || this.spB < 1 && cam.x > CX ? W - 14 : 14, by = CY + (ball.y - CY) * 0.4; tx += (bx - tx) * this.spB; ty += (by - ty) * this.spB; }
      // 띄운 공(51차): 떨어질 자리가 화면에 먼저 들어오게 조준점을 공과 낙하지점의 가운데로 — 전엔 공만 따라가 크로스가 다 내려올 때에야 받을 자리가 보였다
      const ls = sim.M.phase === 'live' ? landSpot(ball) : null; this.airB += ((ls && ls.t > 0.25 ? 1 : 0) - this.airB) * (1 - Math.pow(0.02, dtR));
      if (ls && this.airB > 0.01) { const f = 0.5 * this.airB * (1 - this.spB); tx += (ls.hx + this.lead - tx) * f; ty += (ls.hy - ty) * f; }
    }
    const vh = VW / aspect * 1.5;
    // 카메라는 비스듬히 내려다보므로 화면 아래쪽(가까운 터치라인)은 조준점에서 가까운 거리까지만 보인다 → 아래 여유를 따로 계산
    // 가로 폰(61차): 아래쪽 양옆을 조이스틱·버튼이 덮으므로 그림을 화면 높이의 `VIEW_UP`만큼 위로 올려 공 높이의 선수가 버튼 위로 오게 한다 (투영만 옮김 — 원근은 그대로)
    const el = this.mode === 'tv' && this.ch > this.cw * 1.15 ? Math.min(1.0, this.elev + PORTRAIT_UP) : this.elev; /* 세로 화면(67차): 더 위에서 내려다봐 경기장이 화면 위아래를 채우게 — 낮은 각도면 경기장이 화면의 3분의 1 띠로만 보이고 위는 관중석·아래는 빈 땅이었다 */
    const up = sim && this.mode === 'tv' && this.cw > this.ch && document.body.classList.contains('touch') ? VIEW_UP : 0; let vo = 0;
    const hf = this.camera.fov * Math.PI / 360, hc = Math.sin(el) * L + 2, dh = Math.cos(el) * L, near = Math.max(4, dh - hc / Math.tan(el + Math.atan(Math.tan(hf) * (1 + 2 * up))));
    if (sim && ball && sim.M.setTaker && sim.M.setAim && ball.owner === sim.M.setTaker) { // 세트피스 조준: 조준점이 화면 안에 들어오게 조준점 쪽으로 옮긴다 (공이 화면 밖으로 나가지는 않게)
      const ax = sim.M.aimX, ay = sim.M.aimY, hw = VW / 2 - 6, up = vh / 2 - 8, dn = near - 4;
      if (ay > ty + dn) ty = ay - dn; if (ay < ty - up) ty = ay + up; if (ball.y < ty - up) ty = ball.y + up; if (ball.y > ty + dn) ty = ball.y - dn;
      if (ax > tx + hw) tx = ax - hw; if (ax < tx - hw) tx = ax + hw; if (ball.x > tx + hw) tx = ball.x - hw; if (ball.x < tx - hw) tx = ball.x + hw;
    }
    const farOf = (a: number) => hc / Math.tan(Math.max(0.05, el - a)) - dh, dFar = up ? farOf(hf) - farOf(Math.atan(Math.tan(hf) * (1 - 2 * up))) : 0; // 그림을 올린 만큼 화면 위쪽(먼 터치라인 쪽)이 덜 보인다 → 조준점이 그만큼 더 올라가게
    tx = clamp(tx, VW / 2 - 9, W - VW / 2 + 9); ty = clamp(ty, vh / 2 - 12 - dFar, H - near + 1.5);
    const k = 1 - Math.pow(0.004, dtR); cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k; if (!Number.isFinite(cam.x)) cam.x = CX; if (!Number.isFinite(cam.y)) cam.y = CY;
    let px: number, py: number, pz: number, lx = cam.x, ly = 0, lz = cam.y;
    const h = sim?.HU[0]?.ctrl ?? null;
    const sc = sim && !sim.M.so ? sim.M.scorer : null;
    this.celeCam = !!sim && !!sc && sim.M.phase === 'goal' && !this.replay && this.goalAt >= 0 && perf - this.goalAt > 0.45 && perf - this.goalAt < CELE_T;
    if (this.celeCam && sc) { // 세리머니 클로즈업: 득점자 앞 4.8m, 눈높이에서 천천히 돌며 따라간다
      const a = sc.dir + 0.5 + (perf - this.goalAt) * 0.22, lx2 = sc.x + sc.vx * 0.12, ly2 = sc.y + sc.vy * 0.12, pos = new THREE.Vector3(clamp(lx2 + Math.cos(a) * 4.8, -6, W + 6), 1.55, clamp(ly2 + Math.sin(a) * 4.8, -6, H + 6));
      this.camPos.lerp(pos, 1 - Math.pow(1e-4, dtR)); this.camLook.set(lx2, 1.15, ly2); // 조준점은 바로 따라간다 (늦게 따라가면 달리는 득점자가 화면 구석으로 밀린다)
    } else if (this.replay) { // 리플레이 카메라: 공 옆 낮은 곳에서
      const rb = this.rBall, gx = rb.x > CX ? W : 0, side = rb.y < CY ? -1 : 1;
      const tgt = new THREE.Vector3(rb.x, 0.9, rb.y), pos = new THREE.Vector3(rb.x + (gx > CX ? -12 : 12), 4.2, rb.y + side * 16);
      this.camPos.lerp(pos, 1 - Math.pow(0.05, dtR)); this.camLook.lerp(tgt, 1 - Math.pow(0.02, dtR));
    } else if (this.mode === 'pro' && sim && h) { // 조작 선수 뒤
      const dx = Math.cos(h.dir), dy = Math.sin(h.dir); px = h.x - dx * 9; py = 5.5; pz = h.y - dy * 9; lx = h.x + dx * 8; lz = h.y + dy * 8; ly = 1;
      this.camPos.lerp(new THREE.Vector3(px, py, pz), 1 - Math.pow(0.02, dtR)); this.camLook.lerp(new THREE.Vector3(lx, ly, lz), 1 - Math.pow(0.01, dtR));
    } else if (this.mode === 'intro') { // 입장: 관중석 높은 곳에서 천천히 내려온다
      const k = (Math.sin(perf * 0.5) + 1) / 2; px = CX + Math.cos(perf * 0.25) * 40; py = 28 + k * 10; pz = CY + 70 + Math.sin(perf * 0.25) * 20; this.camPos.lerp(new THREE.Vector3(px, py, pz), 1 - Math.pow(0.1, dtR)); this.camLook.set(CX, 1, CY);
    } else if (this.mode === 'top') {
      px = cam.x; py = L * 1.7; pz = cam.y + 10; this.camPos.set(px, py, pz); this.camLook.set(lx, 0, lz);
    } else {
      px = cam.x; py = Math.sin(el) * L + 2; pz = cam.y + Math.cos(el) * L; this.camPos.set(px, py, pz); this.camLook.set(lx, 0.6, lz); vo = up;
    }
    if (vo !== this.vOff && this.cw > 0 && this.ch > 0) { this.vOff = vo; if (vo) this.camera.setViewOffset(this.cw, this.ch, 0, vo * this.ch, this.cw, this.ch); else this.camera.clearViewOffset(); }
    cam.shake = Math.max(0, cam.shake - dtR); const sh = cam.shake;
    this.shk.x = sh > 0 ? (Math.random() - 0.5) * sh * 14 : 0; this.shk.y = sh > 0 ? (Math.random() - 0.5) * sh * 10 : 0;
    this.camera.position.copy(this.camPos); if (sh > 0) { this.camera.position.x += this.shk.x * 0.02; this.camera.position.y += this.shk.y * 0.02; }
    this.camera.lookAt(this.camLook);
    // 햇빛은 카메라 조준점을 따라가며 그림자 범위를 유지
    { const sc = this.sun.shadow.camera, sw = Math.max(42, VW * 0.8); if (Math.abs(sc.right - sw) > 1) { sc.left = -sw; sc.right = sw; sc.top = sw * 0.72; sc.bottom = -sw * 0.72; sc.updateProjectionMatrix(); } } // 넓은 시야에선 그림자 범위도 넓힌다
    { const sc = this.sun.shadow.camera, ms = this.sun.shadow.mapSize, tx = (sc.right - sc.left) / ms.x, ty = (sc.top - sc.bottom) / ms.y;
      const zx = -30 / SUN_L, zy = 95 / SUN_L, zz = 45 / SUN_L, rl = Math.hypot(zz, zx), rx = zz / rl, rz = -zx / rl, ux = zy * rz, uy = zz * rx - zx * rz, uz = -zy * rx; // 그림자 카메라의 오른쪽(r)·위(u) 축
      const u = cam.x * rx + cam.y * rz, v = cam.x * ux + cam.y * uz, du = Math.round(u / tx) * tx - u, dv = Math.round(v / ty) * ty - v, px = cam.x + rx * du + ux * dv, py = uy * dv, pz = cam.y + rz * du + uz * dv;
      this.sun.position.set(px - 30, py + 95, pz + 45); this.sun.target.position.set(px, py, pz); this.sun.target.updateMatrixWorld(); }
  }
  private updatePuffs(dt: number) {
    for (const q of this.puffs) { if (!q.sp.visible) continue; q.t += dt; if (q.t >= q.life) { q.sp.visible = false; continue; } const f = q.t / q.life; q.sp.position.x += q.vx * dt; q.sp.position.z += q.vz * dt; q.vx *= 1 - 4 * dt; q.vz *= 1 - 4 * dt; const s = 0.4 + f * 1.1; q.sp.scale.set(s, s * 0.7, 1); (q.sp.material as THREE.SpriteMaterial).opacity = (1 - f) * 0.6; }
  }
  private updateCrowd(sim: Sim | null, dt: number) {
    const goal = !!sim && sim.M.phase === 'goal';
    if (!goal && this.crowdT <= 0) return;
    this.crowdT = goal ? this.crowdT + dt : 0;
    const mtx = new THREE.Matrix4(), t = this.crowdT;
    this.stadium.crowd.forEach((inst, si) => {
      const base = this.stadium.crowdBase[si], n = inst.count, step = this.quality === 'high' ? 1 : 1;
      for (let i = 0; i < n; i += step) { const j = goal ? Math.max(0, Math.sin(t * 9 + i * 0.37)) * 0.35 : 0; mtx.makeTranslation(base[i * 3], base[i * 3 + 1] + j, base[i * 3 + 2]); inst.setMatrixAt(i, mtx); }
      inst.instanceMatrix.needsUpdate = true;
    });
  }
  render(sim: Sim | null, dtR: number, perf: number, paused: boolean) {
    this.fps += (1 / Math.max(1e-3, dtR) - this.fps) * 0.05;
    if (sim) this.syncModels(sim); else if (this.modelSim) { for (const m of this.models.values()) this.scene.remove(m.root); this.models.clear(); this.modelSim = null; }
    this.updateCamera(sim, dtR, perf);
    { const hide = !this.replay && !this.celeCam && (this.mode === 'tv' || this.mode === 'top' || this.mode === 'intro'); for (const o of this.stadium.near) o.visible = !hide; } // 입장 카메라도 가까운 쪽 관중석 자리(지붕 높이)에 있다 // 중계 카메라는 가까운 쪽 관중석 자리까지 내려가므로 그 관중석을 그리지 않는다
    { // 관중: 카메라에서 먼 면(60m 밖, 다시 가까워지는 건 50m)은 그림, 가까운 면은 메시 — 먼 메시 관중은 픽셀이 튄다
      const cp = this.camera.position;
      for (const sd of this.stadium.stands) { const dx = cp.x - sd.cx, dz = cp.z - sd.cz, c = Math.cos(sd.rot), s = Math.sin(sd.rot), xl = dx * c - dz * s, zl = dx * s + dz * c, dist = Math.hypot(Math.max(0, Math.abs(xl) - sd.L / 2), zl, Math.max(0, cp.y - 14)); sd.far = sd.far ? dist > 50 : dist > 60; for (const o of sd.inst) o.visible = !sd.far; for (const o of sd.imp) o.visible = sd.far; }
    }
    if (!paused) { this.updatePuffs(dtR); updateNets(this.stadium.nets, dtR); this.updateCrowd(sim, dtR); this.stadium.wind.value = perf % 3600; }
    if (sim) {
      const { HU, M } = sim;
      if (M.phase === 'goal' && this.lastPhase !== 'goal') { const n = this.stadium.nets[sim.ball.x > CX ? 1 : 0]; n.shake = 1.4; this.goalAt = perf; }
      this.lastPhase = M.phase;
      // 리플레이 진행: 세리머니 클로즈업(CELE_T초) 뒤 시작, 골 2.6초 전부터 0.4초 후까지를 0.55배속으로
      if (M.phase !== 'goal') { this.replay = false; this.goalAt = -1; }
      else if (this.goalAt >= 0 && perf - this.goalAt > CELE_T) { this.replayT = this.goalAt - 2.6 + (perf - this.goalAt - CELE_T) * 0.55; this.replay = this.replayT < this.goalAt + 0.4 && this.frames.length > 10; }
      if (!this.replay && !paused) this.pushFrame(sim, perf);
      let ball: { x: number; y: number; z: number; vx: number; vy: number; owner: Player | null };
      if (this.replay && this.loadFrame(sim, this.replayT)) { ball = this.rBall; sim.players.forEach((p, i) => this.models.get(p)!.update(this.pose[i], ball, perf)); }
      else { ball = sim.ball; for (const m of this.models.values()) { /* 세리머니 클로즈업: 카메라 바로 앞(3.2m 안)에 선 다른 선수는 화면을 가리므로 안 그린다 (64차) */ m.root.visible = !m.p.off && !(this.celeCam && m.p !== sim.M.scorer && Math.hypot(m.p.x - this.camPos.x, m.p.y - this.camPos.z) < 3.2); if (!m.p.off) m.update(m.p, ball, perf); } }
      { /* 67차: 사실적인 몸(`chars.ts`)은 카메라 20m 안에서만 전체 메시(세리머니·입장·리플레이), 그 밖은 줄인 메시 */ const cp = this.camera.position, hiOk = this.quality !== 'low'; for (const m of this.models.values()) { const r = m.root.position; m.detail(hiOk && (r.x - cp.x) ** 2 + (r.z - cp.z) ** 2 + cp.y * cp.y < 400); } }
      { // 드리블 터치(그림만 — 시뮬의 공은 몸 앞 0.75m에 붙어 있다): 차는 발이 앞으로 넘어올 때 공을 밀어 0.9m까지 굴러갔다가 따라잡혀 0.47m로 — 걸음에 맞춘 포물선. 평균 위치는 시뮬과 같다
        const D = this.drib, o = this.replay ? null : sim.ball.owner; let tx = 0, ty = 0;
        if (o && !o.off && o.spin <= 0 && o.kickWind <= 0 && o.slide <= 0 && o.stun <= 0 && sim.ball.z < 0.05 && M.setTaker !== o && M.dead !== o && Math.hypot(sim.ball.sx, sim.ball.sy) < 0.12) {
          const m = this.models.get(o), sp = Math.hypot(o.vx, o.vy);
          if (m && sp > 1.2) { const A = clamp((sp - 1.2) / 4.6, 0, 1.15) * 0.42, tau = (((m.stepPh + m.kickFoot * Math.PI - 1.1) / (Math.PI * 2)) % 1 + 1) % 1, f = A * (4 * tau * (1 - tau) - 2 / 3), lat = 0.1 * (m.kickFoot ? 1 : -1) * Math.min(1, sp / 4), c = Math.cos(o.dir), s = Math.sin(o.dir); tx = c * f - s * lat; ty = s * f + c * lat; }
        }
        if (this.replay) { D.x = 0; D.y = 0; } else { const k = 1 - Math.exp(-dtR * (o ? 30 : 22)); D.x += (tx - D.x) * k; D.y += (ty - D.y) * k; }
        this.ball.position.set(ball.x + D.x, 0.11 + ball.z, ball.y + D.y);
      }
      this.updateRefs(sim, dtR, perf, paused);
      if (!paused) { const sp = Math.hypot(ball.vx, ball.vy); if (sp > 0.05) { const axis = this.tmpV.set(-ball.vy, 0, ball.vx).normalize(); this.ball.rotateOnWorldAxis(axis, -sp * dtR * (this.replay ? 0.55 : 1) / 0.11); } }
      this.ballShadow.position.set(ball.x + ball.z * 0.12, 0.012, ball.y); const ss = 1 / (1 + ball.z * 0.35); this.ballShadow.scale.set(ss, ss, ss); this.ballShadow.visible = this.quality === 'low' || ball.z > 0.3;
      HU.forEach((h, i) => { const r = this.rings[i]; if (h && h.ctrl && !this.replay && !this.celeCam) { r.visible = true; r.position.x = h.ctrl.x; r.position.z = h.ctrl.y; } else r.visible = false; });
      this.ball.visible = true;
    } else { this.ball.visible = false; this.ballShadow.visible = false; for (const r of this.rings) r.visible = false; }
    this.gl.render(this.scene, this.camera);
    this.drawOverlay(sim);
  }
  private drawOverlay(sim: Sim | null) {
    const ctx = this.ov, { cw, ch, ins } = this; ctx.clearRect(0, 0, cw, ch);
    if (!sim) return;
    if (this.replay) { // 레터박스 + REPLAY
      const bh = Math.round(ch * 0.09); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cw, bh); ctx.fillRect(0, ch - bh, cw, bh);
      ctx.font = '800 16px "Barlow Condensed","Arial Narrow",sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffb627'; ctx.fillText('● REPLAY', cw - Math.max(16, ins.r), ch - bh / 2);
      return;
    }
    if (this.celeCam) return; /* 세리머니 클로즈업엔 이름표·화살표·미니맵을 안 그린다 (64차 — 전 선수 이름표와 침투 화살표가 얼굴 위로 지나갔다) */
    const { players, HU, M, ball } = sim;
    for (const h of HU) { // 수비 중: Shift(뒤쪽 수비 전환)를 누르면 넘어갈 선수를 작은 빈 화살표로 미리 보여 준다
      if (!h || !h.ctrl || M.phase !== 'live' || M.so) continue; const bt = ball.owner ? ball.owner.t : ball.lastTouch; if (bt === h.t) continue;
      const g = backTarget(sim, h); if (!g) continue; const gp = this.toScreen(g.x, g.y, 2.05); if (!gp.on) continue;
      const gy = gp.y - 8; ctx.globalAlpha = 0.75; ctx.strokeStyle = h.col; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(gp.x, gy + 7); ctx.lineTo(gp.x - 5, gy); ctx.lineTo(gp.x + 5, gy); ctx.closePath(); ctx.stroke(); ctx.globalAlpha = 1;
    }
    for (const h of HU) {
      if (!h || !h.ctrl) continue; const c = h.ctrl, pp = this.toScreen(c.x, c.y, 2.05), px = pp.x, py = pp.y, on = pp.on && px > 8 && px < cw - 8 && py > 8 && py < ch - 8;
      if (on) {
        const ty2 = py - 10; ctx.fillStyle = h.col; ctx.beginPath(); ctx.moveTo(px, ty2 + 9); ctx.lineTo(px - 6, ty2); ctx.lineTo(px + 6, ty2); ctx.fill();
        ctx.font = '800 13px "Barlow Condensed","Arial Narrow",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillStyle = '#ffffff'; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 3; ctx.fillText((M.twoP ? h.tag + ' · ' : '') + displayName(c, opts.names), px, ty2 - 1); ctx.shadowBlur = 0;
        { const fp = this.toScreen(c.x, c.y, 0), bw = 30, bh = 3, bx = fp.x - bw / 2, by = fp.y + 4; ctx.fillStyle = 'rgba(9,17,27,.7)'; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2); ctx.fillStyle = c.sta > 0.4 ? '#8fe3a3' : '#ff8a5c'; ctx.fillRect(bx, by, bw * c.sta, bh); } // 체력
        if (h.charging) { const fp = this.toScreen(c.x, c.y, 0), bw = 44, bh = 6, bx = fp.x - bw / 2, by = fp.y + 10; ctx.fillStyle = 'rgba(9,17,27,.85)'; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2); ctx.fillStyle = h.charge > 0.8 ? '#ff5a4e' : h.col; ctx.fillRect(bx, by, bw * h.charge, bh); ctx.fillStyle = '#fff'; ctx.fillRect(bx + bw * 0.8, by - 2, 1.5, bh + 4); if (h.mod) shotTag(ctx, fp.x, by + bh + 4, h.mod, 1); }
        else if (h.shotK && h.shotAt !== undefined && M.tick - h.shotAt < 54 && M.tick >= h.shotAt) { const fp = this.toScreen(c.x, c.y, 0); shotTag(ctx, fp.x, fp.y + 12, h.shotK, 1 - (M.tick - h.shotAt) / 54); } /* 66차: 고른 슛 기술을 발밑에 잠깐 — 조합을 익히게 */
      } else { const cx2 = clamp(px, 24, cw - 24), cy2 = clamp(py, 24 + ins.t, ch - 24 - ins.b), a = Math.atan2(py - cy2, px - cx2); ctx.save(); ctx.translate(cx2, cy2); ctx.rotate(a); ctx.fillStyle = h.col; ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-6, -8); ctx.lineTo(-6, 8); ctx.fill(); ctx.restore(); }
    }
    // 받을 선수 표시(51차): 지금 패스를 누르면 받을 동료 머리 위에 빈 세모(청록 — 패스 키를 누르는 동안 채워짐), 스루패스가 닿을 자리에 땅 위 고리(노랑 — 스루 키를 누르는 동안 굵게, 누른 만큼 멀어진다).
    // 실제 킥과 같은 식(`passPreview`)이고 온라인 게스트는 자기 화면 기준 — 그 선수를 호스트에 같이 보낸다
    const ring = (x: number, y: number, r: number) => { ctx.beginPath(); for (let k = 0; k <= 18; k++) { const an = k / 18 * Math.PI * 2, a = this.toScreen(x + Math.cos(an) * r, y + Math.sin(an) * r, 0.03); if (k) ctx.lineTo(a.x, a.y); else ctx.moveTo(a.x, a.y); } };
    const pvNow = performance.now() / 1000, pvDt = clamp(pvNow - this.pvAt, 0, 0.1); this.pvAt = pvNow;
    if (M.phase !== 'live' || M.so) AIM.pick[0] = AIM.pick[1] = null;
    else for (const h of HU) {
      const I = h ? AIM.of(h.t) : null, o = ball.owner ?? (h && h.ctrl && ball.passTarget === h.ctrl ? h.ctrl : null); /* 52차: 나한테 오는 패스 동안에도 — 미리 누른 패스(원터치)가 누구에게 갈지 */ if (!h || !I || !o || o.t !== h.t || h.ctrl !== o || o.off || M.setTaker === o || M.throwIn === o || M.dead === o) { if (h) AIM.pick[h.t] = null; continue; }
      // 57차: 2프레임마다 새로 고른 대로 그리면 비슷한 두 동료 사이에서 표시가 초에 몇 번씩 오갔다 — `holdPick`이 붙잡고(바뀐 답이 0.3초 이어져야 바꿈) `fadePick`이 0.3초에 걸쳐 진하게 한다. 키를 떼면 여기 표시된 동료에게 간다(`main.ts` `localHint`)
      let pv = AIM.pick[h.t]; if (!pv || pv.o !== o || pvNow - pv.at > 0.3 || ++this.pvN[h.t] >= 2) { pv = AIM.pick[h.t] = holdPick(pv, sim, o, I, pvNow); this.pvN[h.t] = 0; }
      fadePick(pv, pvDt, I);
      if (pv.tA > 0.02) { const hold = I.down.through, th = { x: pv.rx, y: pv.ry }, c = this.toScreen(th.x, th.y, 0.03); if (c.on) { ctx.globalAlpha = (hold ? 0.95 : 0.5) * pv.tA; ctx.strokeStyle = 'rgba(9,17,27,.55)'; ctx.lineWidth = hold ? 5 : 3.5; ring(th.x, th.y, 1.05); ctx.stroke(); ctx.strokeStyle = '#ffd166'; ctx.lineWidth = hold ? 3 : 1.8; ring(th.x, th.y, 1.05); ctx.stroke();
        if (hold && pv.thru) { const b = this.toScreen(ball.x, ball.y, 0.03); ctx.setLineDash([4, 6]); ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.stroke(); ctx.setLineDash([]); } ctx.globalAlpha = 1; } }
      const sm = pv.short;
      if (sm && !sm.off && pv.sA > 0.02) { const a = this.toScreen(sm.x, sm.y, 2.05); if (a.on) { const on = I.down.pass, hpx = this.toScreen(sm.x, sm.y, 0).y - a.y, k = (on ? 1.25 : 1) * clamp(hpx / 26, 0.6, 1), y0 = a.y - (hpx >= 26 ? 18 : 5); /* 이름표(머리 위 15px, 선수가 화면에서 26px보다 클 때만 나온다) 바로 위 — 60차: 선수가 작게 보이는 화면(세로 폰은 12px)에선 세모를 선수 크기에 맞춰 줄이고 머리 바로 위에 붙인다(전엔 크기·높이가 고정이라 세모가 선수 키의 74%, 머리에서 선수 키 1.5배 위에 떠 있었다) */ ctx.globalAlpha = (on ? 1 : 0.9) * pv.sA; ctx.beginPath(); ctx.moveTo(a.x, y0); ctx.lineTo(a.x - 6 * k, y0 - 9 * k); ctx.lineTo(a.x + 6 * k, y0 - 9 * k); ctx.closePath(); ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(9,17,27,.8)'; ctx.lineWidth = hpx >= 26 ? 3.5 : 2.5; ctx.stroke(); ctx.fillStyle = on ? '#ffffff' : '#5fd8ff'; ctx.fill(); ctx.strokeStyle = '#5fd8ff'; ctx.lineWidth = hpx >= 26 ? 1.5 : 1; ctx.stroke(); ctx.globalAlpha = 1; } }
    }
    // 낙하지점(51차): 띄운 공(슛 제외)이 머리 높이로 내려오는 자리에 고리 — 공이 다가올수록 좁아진다. 가운데 점은 땅에 닿는 자리
    { const ls = M.phase === 'live' || M.phase === 'setpiece' ? landSpot(ball) : null;
      if (ls && ls.t > 0.1) { const r = 0.75 + Math.min(ls.ht, 1.5) * 1.0, c = this.toScreen(ls.hx, ls.hy, 0.03); if (c.on) { ctx.globalAlpha = 0.9; ctx.strokeStyle = 'rgba(9,17,27,.6)'; ctx.lineWidth = 4.5; ring(ls.hx, ls.hy, r); ctx.stroke(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.2; ring(ls.hx, ls.hy, r); ctx.stroke(); ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(c.x, c.y, 2.2, 0, 7); ctx.fill(); ctx.globalAlpha = 1; } } }
    // 세트피스 조준: 지금 차면 날아갈 궤적(점)과 땅 그림자 선, 떨어질 자리(원)·골문을 지나는 자리(십자)
    { const pv = setPreview(sim), hh = pv && M.setTaker ? HU[M.setTaker.t] : null;
      if (pv && hh) {
        const n = pv.pts.length, e = pv.pts[n - 1]; ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(9,17,27,.5)'; ctx.lineWidth = 2; ctx.setLineDash([5, 5]); ctx.beginPath(); pv.pts.forEach((q, i) => { const a = this.toScreen(q.x, q.y, 0.02); if (i) ctx.lineTo(a.x, a.y); else ctx.moveTo(a.x, a.y); }); ctx.stroke(); ctx.setLineDash([]);
        for (let i = 1; i < n; i++) { const q = pv.pts[i], a = this.toScreen(q.x, q.y, q.z); if (!a.on) continue; ctx.globalAlpha = 0.95 - 0.35 * i / n; ctx.fillStyle = i % 2 ? '#ffffff' : hh.col; ctx.beginPath(); ctx.arc(a.x, a.y, 2.8, 0, 7); ctx.fill(); }
        ctx.globalAlpha = 1; ctx.strokeStyle = hh.col; ctx.lineWidth = 2.5; ctx.beginPath(); let lx = 0, ly = 0;
        if (pv.shot) { const a = this.toScreen(e.x, e.y, e.z); lx = a.x; ly = a.y - 14; ctx.arc(a.x, a.y, 8, 0, 7); ctx.moveTo(a.x - 13, a.y); ctx.lineTo(a.x + 13, a.y); ctx.moveTo(a.x, a.y - 13); ctx.lineTo(a.x, a.y + 13); }
        else { for (let k = 0; k <= 20; k++) { const an = k / 20 * Math.PI * 2, a = this.toScreen(M.aimX + Math.cos(an) * 1.5, M.aimY + Math.sin(an) * 1.5, 0.02); if (k) ctx.lineTo(a.x, a.y); else ctx.moveTo(a.x, a.y); } const c = this.toScreen(M.aimX, M.aimY, 0.02); lx = c.x; ly = c.y - 16; }
        ctx.stroke();
        ctx.font = '800 12px "Barlow Condensed","Arial Narrow",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(9,17,27,.8)'; const tx = pv.kind === 'shot' ? '직접 슛' : pv.kind === 'drive' ? '낮고 빠르게' : '띄우기'; ctx.strokeText(tx, lx, ly); ctx.fillStyle = '#fff'; ctx.fillText(tx, lx, ly);
      }
    }
    // 침투 지시 화살표: 뛰는 동료 발 밑에서 지시 방향으로
    for (const p of players) {
      if (p.runT <= 0 || p.off) continue;
      /* 64차: 내가 조작하는 선수·공을 뺏긴 뒤·경기가 멈춘 동안엔 안 그린다 (녹화에서 화살표가 커서 선수 이름을 가리고, 뺏긴 뒤와 골 세리머니·킥오프까지 남아 있었다) */
      if (M.phase !== 'live' || HU.some(h => h && h.ctrl === p) || (ball.owner ? ball.owner.t : ball.lastTouch) !== p.t) continue;
      const a = this.toScreen(p.x, p.y, 0.05), b = this.toScreen(p.x + Math.cos(p.runDir) * 4.5, p.y + Math.sin(p.runDir) * 4.5, 0.05); if (!a.on) continue;
      const ang = Math.atan2(b.y - a.y, b.x - a.x), len = Math.hypot(b.x - a.x, b.y - a.y);
      ctx.save(); ctx.globalAlpha = clamp(p.runT / 0.4, 0, 1) * 0.95; ctx.translate(a.x, a.y); ctx.rotate(ang);
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(len - 8, 0); ctx.stroke();
      ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.moveTo(len + 2, 0); ctx.lineTo(len - 12, -7); ctx.lineTo(len - 12, 7); ctx.fill(); ctx.restore();
    }
    // 동료 호출 화살표(49차): 부른 동료 발밑에서 공 가진 선수 쪽으로 (청록)
    for (const p of players) {
      const o = ball.owner; if (!(p.callT > 0) || p.off || !o || o.t !== p.t || o === p) continue;
      const q = Math.hypot(o.x - p.x, o.y - p.y) || 1, L = Math.min(4.5, Math.max(0, q - 1.5)); if (L < 1) continue;
      const a = this.toScreen(p.x, p.y, 0.05), b = this.toScreen(p.x + (o.x - p.x) / q * L, p.y + (o.y - p.y) / q * L, 0.05); if (!a.on) continue;
      const ang = Math.atan2(b.y - a.y, b.x - a.x), len = Math.hypot(b.x - a.x, b.y - a.y);
      ctx.save(); ctx.globalAlpha = clamp(p.callT / 0.4, 0, 1) * 0.95; ctx.translate(a.x, a.y); ctx.rotate(ang);
      ctx.strokeStyle = '#5fd8ff'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(len - 8, 0); ctx.stroke();
      ctx.fillStyle = '#5fd8ff'; ctx.beginPath(); ctx.moveTo(len + 2, 0); ctx.lineTo(len - 12, -7); ctx.lineTo(len - 12, 7); ctx.fill(); ctx.restore();
    }
    // 압박 지원 화살표: 가장 가까운 AI 동료 → 공 가진 상대
    for (const h of HU) {
      if (!h || h.pressT <= 0 || !ball.owner || ball.owner.t === h.t) continue; const o = ball.owner;
      let best: Player | null = null, bd = 1e9; for (const p of players) { if (p.t !== h.t || p === h.ctrl || p.role === 'GK' || p.off) continue; const q = Math.hypot(p.x - o.x, p.y - o.y); if (q < bd) { bd = q; best = p; } }
      if (!best) continue; const a = this.toScreen(best.x, best.y, 0.05), b = this.toScreen(o.x, o.y, 0.05); if (!a.on || !b.on) continue;
      const ang = Math.atan2(b.y - a.y, b.x - a.x), len = Math.max(0, Math.hypot(b.x - a.x, b.y - a.y) - 14);
      ctx.save(); ctx.globalAlpha = clamp(h.pressT / 0.4, 0, 1) * 0.9; ctx.translate(a.x, a.y); ctx.rotate(ang);
      ctx.strokeStyle = '#ff5a4e'; ctx.lineWidth = 2.5; ctx.setLineDash([6, 5]); ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(len - 6, 0); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#ff5a4e'; ctx.beginPath(); ctx.moveTo(len + 2, 0); ctx.lineTo(len - 10, -6); ctx.lineTo(len - 10, 6); ctx.fill(); ctx.restore();
    }
    // 선수 이름표: 등번호 + 이름 (가까울수록 선명, 멀면 숨김). 62차: 경기가 흐르는 동안엔 공을 가진 선수·패스를 받을 선수만 — 전엔 화면의 모든 선수에 떠서 서로 겹치고 경기를 가렸다. 세트피스·킥오프처럼 멈춘 동안엔 전부
    const tagAll = M.phase !== 'live' || !!M.dead, tagRecv = ball.owner ? null : ball.passTarget;
    ctx.font = '700 11px "Noto Sans KR","Barlow Condensed",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    for (const p of players) {
      if (p.off || HU.some(h => h && h.ctrl === p) || !(tagAll || p === ball.owner || p === tagRecv)) continue;
      const hp = this.toScreen(p.x, p.y, 2.0), fp = this.toScreen(p.x, p.y, 0); if (!hp.on) continue;
      const hpx = fp.y - hp.y; if (hpx < 26 || hp.x < -20 || hp.x > cw + 20 || hp.y < 0 || hp.y > ch) continue;
      /* 64차: 내 커서 선수의 이름과 겹치는 이름표(맞붙은 상대)는 뺀다 — 둘이 포개져 둘 다 못 읽었다 */
      if (!tagAll && HU.some(h => { if (!h || !h.ctrl) return false; const c = this.toScreen(h.ctrl.x, h.ctrl.y, 2.0); return Math.abs(c.x - hp.x) < 90 && Math.abs(c.y - hp.y) < 26; })) continue;
      const a = clamp((hpx - 26) / 30, 0.35, 0.85), kit = M.kit[p.t];
      ctx.globalAlpha = tagAll ? a : Math.max(a, 0.8); ctx.fillStyle = 'rgba(9,17,27,.6)'; const txt = `${p.num} ${displayName(p, opts.names)}`, w = ctx.measureText(txt).width + 12, x0 = hp.x - w / 2, y0 = hp.y - 16;
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x0, y0, w, 15, 4); else ctx.rect(x0, y0, w, 15); ctx.fill(); ctx.fillStyle = p.role === 'GK' ? kit.gk : kit.c1; ctx.fillRect(x0 + 4, y0 + 13, w - 8, 1.5); // 팀 색 밑줄
      ctx.fillStyle = '#fff'; ctx.fillText(txt, hp.x, hp.y - 3); ctx.globalAlpha = 1;
    }
    // xT: 방금 한 패스·드리블이 만든 ΔxT(%p)를 그 자리 위에 잠깐 띄운다 (패널을 열고 '하나' 보기일 때)
    if (XT.on && XT.pops.length) {
      const now = performance.now() / 1000; ctx.font = '800 14px "Barlow Condensed","Arial Narrow",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      for (const q of XT.pops) { const a = now - q.at; if (a < 0 || a > 1.4) continue; const sp = this.toScreen(q.x, q.y, 2.3 + a * 0.9); if (!sp.on) continue; ctx.globalAlpha = Math.min(1, (1.4 - a) / 0.4); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(9,17,27,.85)'; const tx = (q.v >= 0 ? '+' : '−') + (Math.abs(q.v) * 100).toFixed(1); ctx.strokeText(tx, sp.x, sp.y); ctx.fillStyle = q.v >= 0 ? '#8fe3a3' : '#ff8a5c'; ctx.fillText(tx, sp.x, sp.y); }
      ctx.globalAlpha = 1;
    }
    // 미니맵 (코너킥 시점에선 박스가 다 보이므로 숨긴다 — 먼 쪽 코너의 키커를 가린다)
    if (this.spB > 0.5) return;
    const mk = miniScale(cw, ch, 0.22, 0.8, 1.6), ds = Math.min(1, mk / 1.3), mw = W * mk, mh = H * mk, mp = miniPos(cw, ch, mw, mh, ins), mx0 = mp.x, my0 = mp.y;
    // 62차: 둥근 바탕 + 경기장 선(박스·센터서클), 점엔 어두운 테두리. 경기장 위에 놓이므로(가로 화면은 아래쪽) 바탕은 옅게 — 폰 .36·PC .5
    miniFrame(ctx, mx0, my0, mw, mh, mk, cw > ch ? (document.body.classList.contains('touch') ? 0.36 : 0.5) : 0.6, () => { if (XT.on && !XT.all && XT.map) drawMap(ctx, mx0, my0, mw, mh, XT.mapTeam, 0.85); /* xT 구역 지도 (공 가진 팀의 공격 방향) */ });
    ctx.lineWidth = 1;
    for (const p of players) { if (p.off) continue; const kit = M.kit[p.t]; ctx.fillStyle = p.role === 'GK' ? kit.gk : kit.c1; const hh = HU.find(h => h && h.ctrl === p); ctx.beginPath(); ctx.arc(mx0 + p.x * mk, my0 + p.y * mk, (hh ? 3.4 : 2.5) * ds, 0, 7); ctx.fill(); ctx.strokeStyle = hh ? hh.col : 'rgba(6,12,10,.55)'; ctx.lineWidth = hh ? 1.6 : 0.8; ctx.stroke(); }
    ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(6,12,10,.7)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(mx0 + ball.x * mk, my0 + ball.y * mk, 2.2 * ds, 0, 7); ctx.fill(); ctx.stroke();
  }
}

/** 슛 종류 글자(66차): 모으는 동안 파워바 아래, 찬 뒤 0.9초 동안 발밑에 */
function shotTag(ctx: CanvasRenderingContext2D, x: number, y: number, kind: number, a: number) {
  const txt = SHOT_NAME[kind]; if (!txt) return; ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, a * 1.6)); ctx.font = '800 12px "Noto Sans KR","Barlow Condensed",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const w = ctx.measureText(txt).width + 12; ctx.fillStyle = 'rgba(9,17,27,.78)'; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x - w / 2, y, w, 17, 5); else ctx.rect(x - w / 2, y, w, 17); ctx.fill(); ctx.fillStyle = kind === 4 ? '#ff8a5c' : kind === 3 ? '#8fe3a3' : '#ffd166'; ctx.fillText(txt, x, y + 2.5); ctx.restore();
}
