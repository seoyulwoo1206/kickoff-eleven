/* 처음 하는 사람용 안내(69차): ① 첫 실행 60초 연습(이동 → 패스 → 슛 → 수비 — 직접 해야 다음으로, 건너뛸 수 있다)
   ② 처음 세 경기 동안 지금 쓸 수 있는 키 3~4개를 화면에 작게 ③ 메뉴 첫 화면 접기 ④ 경기 뒤 한 줄 평가(이 기기에만 저장, 복사해서 보낸다 — 서버로 보내지 않는다).
   저장: localStorage `ko11ob` = { tut 연습을 했거나 건너뜀, n 끝낸 경기 수, open 메뉴를 펼쳐 둠, fb 평가 기록(최근 30개) } */
import type { Sim, Player } from '../sim/types';
import type { Inp } from '../input/actions';
import { gain } from '../sim/ball';
import { W, CY } from '../sim/consts';
import { d } from '../sim/util';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const KEY = 'ko11ob';
interface FbRec { at: string; ctx: string; fun: number; pain: string[]; text: string; again: string; }
interface Store { tut: number; n: number; open: number; fb: FbRec[]; }
function load(): Store {
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && typeof s === 'object') return { tut: +s.tut || 0, n: +s.n || 0, open: +s.open || 0, fb: Array.isArray(s.fb) ? s.fb : [] }; } catch { /* */ }
  let old = false; try { old = !!localStorage.getItem('ko11v2'); } catch { /* */ } // 전부터 하던 사람(옵션이 저장돼 있다)에겐 연습 권유·키 안내를 띄우지 않고 메뉴도 펼쳐 둔다
  return old ? { tut: 1, n: 3, open: 1, fb: [] } : { tut: 0, n: 0, open: 0, fb: [] };
}
const st = load();
function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* */ } }

export interface ObHooks { startTut(): void; quit(): void; touch(): boolean; key(a: 'pass' | 'shoot' | 'sprint'): string; }
let H: ObHooks;
/** 지금 연습 중인가 */
export const OB = { tut: false };
/** 처음 세 경기(연습 제외) 동안 키 안내를 띄운다 */
export const HINT_GAMES = 3;

/* ---------- 연습 ---------- */
const T = { step: 0, mv: 0, pass0: 0, passA0: 0, shot0: 0, oppT: 0, lostT: 0, liveT: 0, doneT: 0, given: false };
const STEPS = ['이동', '패스', '슛', '수비'];
function tutText(sim: Sim): [string, string] {
  const t = H.touch(), kp = H.key('pass') || 'S', ks = H.key('shoot') || 'D', far = sim.ball.x < W - 42;
  if (T.step === 0) return t ? ['화면 왼쪽을 누른 채 밀어 선수를 움직여 보세요', '살짝 밀면 걷고, 끝까지 밀면 달립니다'] : ['방향키로 선수를 움직여 보세요', '주황 세모가 내가 조종하는 선수입니다'];
  if (T.step === 1) return t ? ['패스 버튼을 눌러 동료에게 공을 주세요', '조이스틱으로 줄 동료 쪽을 향하면 그 동료에게 갑니다'] : [`${kp} 키로 동료에게 패스하세요`, '방향키로 줄 동료 쪽을 누른 채 누르면 그 동료에게 갑니다'];
  if (T.step === 2) return far ? ['오른쪽 상대 골대 쪽으로 공을 몰고 가세요', t ? '가까워지면 슛 버튼을 누릅니다' : `가까워지면 ${ks} 키로 슛`] : t ? ['슛 버튼을 꾹 눌렀다 떼세요', '길게 누를수록 세게 찹니다'] : [`${ks} 키를 꾹 눌렀다 떼면 슛`, '길게 누를수록 세게 찹니다'];
  return t ? ['상대 공입니다 — 다가가서 태클 버튼으로 뺏으세요', '전환 버튼 = 공에 가까운 선수로 바꾸기'] : [`상대 공입니다 — 다가가서 ${ks} 키(태클)로 뺏으세요`, `${kp} 키 = 공에 가까운 선수로 바꾸기`];
}
function setStep(sim: Sim, n: number) {
  T.step = n; T.mv = 0; T.oppT = 0; T.lostT = 0; T.liveT = 0; T.given = false;
  T.pass0 = sim.M.stats.passC[0]; T.passA0 = sim.M.stats.passA[0]; T.shot0 = sim.M.stats.shots[0];
  $('tutStep').innerHTML = STEPS.map((s, i) => `<i class="${i < n ? 'ok' : i === n ? 'on' : ''}">${i + 1} ${s}</i>`).join('');
  for (const id of ['bA', 'bB', 'stick']) $(id).classList.remove('tut-hl');
  if (H.touch()) $(n === 0 ? 'stick' : n === 1 ? 'bA' : 'bB').classList.add('tut-hl');
}
const mine = (sim: Sim): Player | null => { const h = sim.HU[0]; if (h?.ctrl && !h.ctrl.off) return h.ctrl; let b: Player | null = null, bd = 1e9; for (const p of sim.team[0]) { if (p.off || p.role === 'GK') continue; const q = d(p, sim.ball); if (q < bd) { bd = q; b = p; } } return b; };
/** 연습 시작: 킥오프 절차 없이 내 선수가 공을 갖고 바로 움직일 수 있게 한다 */
export function tutStart(sim: Sim) {
  OB.tut = true; document.body.classList.add('tut');
  const M = sim.M; M.dead = null; M.setTaker = null; M.spots = null; M.phase = 'live'; M.phaseT = 0; /* 킥오프 대기(1.3초)도 건너뛴다 */ const me = mine(sim) ?? sim.team[0][9]; if (sim.ball.owner !== me) gain(sim, me);
  $('tut').hidden = false; $('tutDone').hidden = true; T.doneT = 0; setStep(sim, 0);
}
export function tutStop() { if (!OB.tut) return; OB.tut = false; document.body.classList.remove('tut'); $('tut').hidden = true; for (const id of ['bA', 'bB', 'stick']) $(id).classList.remove('tut-hl'); }
function tutFinish(skipped: boolean) { st.tut = 1; save(); if (skipped) { tutStop(); H.quit(); return; } T.doneT = 1.6; $('tutDone').hidden = false; $('tutMsg').textContent = ''; $('tutSub').textContent = ''; }
/** 연습 진행(매 프레임): 그 단계의 동작을 직접 해야 다음으로 넘어간다 */
export function tutTick(sim: Sim, I: Inp, dt: number) {
  if (!OB.tut) return;
  if (T.doneT > 0) { T.doneT -= dt; if (T.doneT <= 0) { tutStop(); H.quit(); } return; }
  const M = sim.M, b = sim.ball, o = b.owner, live = M.phase === 'live';
  if (live) T.liveT += dt;
  if (T.step < 3 && live) { // 이동·패스·슛을 익히는 동안은 공을 뺏겨도 곧 돌려준다
    if (o && o.t === 1) { T.lostT += dt; if (T.lostT > 1.1) { const me = mine(sim); if (me) { M.dead = null; M.setTaker = null; M.spots = null; gain(sim, me); } T.lostT = 0; } } else T.lostT = 0;
  }
  if (T.step === 0) { if (live && Math.hypot(I.mx, I.my) > 0.3) T.mv += dt; if (T.mv >= 1.5) setStep(sim, 1); }
  else if (T.step === 1) { if (M.stats.passC[0] > T.pass0 || M.stats.passA[0] - T.passA0 >= 3) setStep(sim, 2); }
  else if (T.step === 2) { if (M.stats.shots[0] > T.shot0) setStep(sim, 3); }
  else if (live) {
    if (o && o.t === 1) T.oppT += dt;
    else if (o && o.t === 0 && T.oppT > 0.4) { tutFinish(false); return; }
    if (!T.given && T.liveT > 1.2 && T.oppT === 0 && (!o || o.t === 0)) { // 상대에게 공을 준다 (수비 연습) — 공에서 가장 가까운 상대 필드 선수
      let op: Player | null = null, bd = 1e9; for (const p of sim.team[1]) { if (p.off || p.role === 'GK') continue; const q = Math.hypot(p.x - b.x, p.y - CY) + Math.abs(p.y - b.y) * 0.3; if (q < bd) { bd = q; op = p; } }
      if (op) { M.dead = null; M.setTaker = null; M.spots = null; gain(sim, op); T.given = true; }
    }
  }
  const [m, s2] = tutText(sim); if ($('tutMsg').textContent !== m) $('tutMsg').textContent = m; if ($('tutSub').textContent !== s2) $('tutSub').textContent = s2;
}

/* ---------- 키 안내 (처음 세 경기) ---------- */
let hintKey = '';
/** 지금 쓸 수 있는 키 3~4개. show가 아니면 숨긴다 */
export function hintTick(show: boolean, attack: boolean) {
  const el = $('keyHint'), on = show && st.n < HINT_GAMES && !OB.tut;
  if (!on) { if (!el.hidden) { el.hidden = true; hintKey = ''; } return; }
  const t = H.touch(), k = (t ? 't' : 'k') + (attack ? 'a' : 'd'); if (k === hintKey) return; hintKey = k; el.hidden = false;
  const kb = (c: string, s: string) => `<span><kbd>${c}</kbd>${s}</span>`, kp = H.key('pass') || 'S', ks = H.key('shoot') || 'D', kr = H.key('sprint') || 'E';
  el.innerHTML = t
    ? (attack ? '<span>왼쪽 화면 밀기 <b>이동</b></span><span><b>패스</b> 동료에게</span><span><b>슛</b> 길게 = 세게</span><span><b>질주</b> 누른 채</span>' : '<span>왼쪽 화면 밀기 <b>이동</b></span><span><b>전환</b> 가까운 선수로</span><span><b>태클</b> 공 뺏기</span><span><b>질주</b> 누른 채</span>')
    : (attack ? kb('방향키', '이동') + kb(kp, '패스') + kb(ks, '슛 (길게 = 세게)') + kb(kr, '질주') : kb('방향키', '이동') + kb(kp, '선수 전환') + kb(ks, '태클') + kb(kr, '질주'));
}

/* ---------- 경기 뒤 한 줄 평가 ---------- */
const PAINS = ['조작이 어렵다', '뭘 눌러야 할지 모르겠다', '선수가 마음대로 안 움직인다', '너무 어렵다', '너무 쉽다', '화면이 잘 안 보인다', '끊긴다', '경기가 길다'];
const fb = { ctx: '', fun: 0, pain: new Set<string>(), again: '' };
const AGAIN: Record<string, string> = { y: '네', m: '글쎄요', n: '아니요' };
function fbLine(r: FbRec) { return `[킥오프 일레븐 평가] ${r.at} · ${r.ctx}\n재미 ${r.fun ? r.fun + '/5' : '(안 고름)'} · 답답했던 점: ${r.pain.length ? r.pain.join(', ') : '(없음)'}${r.text ? ' / ' + r.text : ''} · 다시 할지: ${AGAIN[r.again] ?? '(안 고름)'}`; }
const stamp = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; }; /* 이 기기의 시각 */
function fbNow(): FbRec { return { at: stamp(), ctx: fb.ctx, fun: fb.fun, pain: [...fb.pain], text: ($('fbText') as HTMLTextAreaElement).value.trim().slice(0, 300), again: fb.again }; }
async function copy(text: string) {
  const out = $('fbOut') as HTMLTextAreaElement; out.value = text; out.hidden = false; let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch { try { out.focus(); out.select(); ok = document.execCommand('copy'); } catch { /* */ } }
  $('fbNote').textContent = ok ? '복사했어요. 메신저에 붙여 넣어 보내 주세요.' : '자동 복사가 안 됐어요. 아래 글을 직접 복사해 주세요.';
}
/** 경기가 끝났을 때: 끝낸 경기 수를 올리고 평가 칸을 비운다. ctx = 빌드·기기·방식·점수 한 줄 */
export function fbOpen(ctx: string) {
  st.n++; save();
  fb.ctx = ctx; fb.fun = 0; fb.pain.clear(); fb.again = ''; ($('fbText') as HTMLTextAreaElement).value = ''; ($('fbOut') as HTMLTextAreaElement).hidden = true; $('fbNote').textContent = '';
  for (const id of ['fbFun', 'fbAgain', 'fbPain']) $(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', 'false'));
  ($('fbBox') as HTMLDetailsElement).open = st.n <= HINT_GAMES; ($('fbAll') as HTMLButtonElement).hidden = st.fb.length === 0;
}

/* ---------- 메뉴 ---------- */
/** 메뉴를 보일 때: 첫 실행이면 연습 권유를 띄운다 */
export function obMenu() { $('obFirst').hidden = st.tut === 1; }
export function obInit(h: ObHooks) {
  H = h;
  $('obStart').addEventListener('click', () => h.startTut()); $('tutBtn').addEventListener('click', () => h.startTut());
  $('obSkip').addEventListener('click', () => { st.tut = 1; save(); obMenu(); });
  $('tutSkip').addEventListener('click', () => tutFinish(true));
  const all = $('menuAll') as HTMLDetailsElement; all.open = st.open === 1; all.addEventListener('toggle', () => { st.open = all.open ? 1 : 0; save(); });
  $('fbPain').innerHTML = PAINS.map(p => `<button class="chipb" data-v="${p}" aria-pressed="false">${p}</button>`).join('');
  $('fbFun').querySelectorAll('button').forEach(b => b.addEventListener('click', () => { fb.fun = +b.dataset.v!; $('fbFun').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); }));
  $('fbAgain').querySelectorAll('button').forEach(b => b.addEventListener('click', () => { fb.again = b.dataset.v!; $('fbAgain').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); }));
  $('fbPain').querySelectorAll('button').forEach(b => b.addEventListener('click', () => { const v = b.dataset.v!; if (fb.pain.has(v)) fb.pain.delete(v); else fb.pain.add(v); b.setAttribute('aria-pressed', String(fb.pain.has(v))); }));
  $('fbCopy').addEventListener('click', () => { const r = fbNow(); st.fb = st.fb.filter(x => !(x.at === r.at && x.ctx === r.ctx)); st.fb.push(r); if (st.fb.length > 30) st.fb.splice(0, st.fb.length - 30); save(); ($('fbAll') as HTMLButtonElement).hidden = false; void copy(fbLine(r)); });
  $('fbAll').addEventListener('click', () => void copy(st.fb.map(fbLine).join('\n\n')));
  obMenu();
}
/** 메뉴를 펼친다 (AI 대전이 아닌 방식으로 저장돼 있을 때 — 온라인 방 만들기 등이 접힌 안에 있다) */
export function openMenuAll() { ($('menuAll') as HTMLDetailsElement).open = true; }
