/* 해설 (32차에 다시 씀, 58차에 목소리를 클립 방식으로): 캐스터(중계)와 해설위원 두 사람이 말한다. 화면 위 자막(#cmt) + 미리 만들어 둔 음성 클립(`voice.ts`).
   시뮬과 무관(사건을 듣기만 한다). 한마디 = 토막(`Seg`)들: 문구 클립(`cmt/phrases.ts`의 표 — `P` 캐스터·`U` 해설위원), 선수 이름(`N`), 팀 이름(`T`), 점수(`SC`), 쉼.
   토막을 이어 붙인 것이 그대로 자막이고("손흥민! 선제골입니다!"), 감정은 문구마다 만들 때 넣어 둔 톤(외침·흥분·평소)에서 나온다 — 전의 브라우저 음성 합성은 빠르기밖에 못 바꿔 딱딱했다.
   클립을 못 받았으면(오프라인 등) 기기의 한국어 목소리로 자막을 읽는다(전 방식).
   경기 상황(점수·시간·슈팅·점유율·선방 수·코너킥 수·누가 몇 골)을 기억해 같은 사건도 다르게 말한다: 선제골/동점골/역전골/쐐기골/추격골·극장골·멀티골·해트트릭,
   슛 → 선방/골대/빗나감, 역습, 볼 돌리기, 조용한 시간의 한마디, 카드·교체·추가시간.
   중요도 pri: 1 흐름 · 2 장면 · 3 골·휘슬 — 덜 중요한 말은 앞말이 끝날 때까지 참고, 더 큰 장면만 앞말을 끊는다. 해설위원의 뒷말은 `later`에 넣어 2~5초 뒤에 */
import { CAS, PUN, SCORE_MAX, ADDED_MAX, scoreText, addedText } from './cmt/phrases';
import { voiceState, voiceBusy, voicePlay, voiceStop, voiceLoad } from './voice';
export type CmtMode = 'voice' | 'text' | 'off';
export const CMT = { mode: 'voice' as CmtMode, sound: true, /** 화면을 나가 있다 (말하지 않는다) */ away: false, /** (클립을 못 받았을 때만) 고른 기기 목소리 `순번|voiceURI` ('' = 알아서) */ voice: '' };
export const CMT_NAME: Record<CmtMode, string> = { voice: '음성', text: '자막', off: '끄기' };
export interface CmtCtx { teams: [string, string]; score: [number, number]; /** 경기 시계(분) */ min: number; half: number; shots: [number, number]; /** 팀 0 점유율 % */ poss: number; /** 팀별 간판 선수 */ stars: [string, string]; }

const now = () => performance.now();
const lastPick = new Map<string, number>();
/** 문구 고르기: 같은 묶음에서 바로 앞에 쓴 것은 피한다 */
function pickI(key: string, n: number) { let i = Math.floor(Math.random() * n); if (n > 1 && i === lastPick.get(key)) i = (i + 1 + Math.floor(Math.random() * (n - 1))) % n; lastPick.set(key, i); return i; }
const chance = (p: number) => Math.random() < p;

let ctx: CmtCtx = { teams: ['', ''], score: [0, 0], min: 0, half: 1, shots: [0, 0], poss: 50, stars: ['', ''] };
interface Booth { goals: Map<string, number>; saves: [number, number]; corners: [number, number]; trailed: [boolean, boolean]; shot: { at: number; t: number; n: string } | null; lineAt: number; idleAt: number; lateSaid: boolean; spellAt: number; lastScorer: string; ep: number; }
const fresh = (): Booth => ({ goals: new Map(), saves: [0, 0], corners: [0, 0], trailed: [false, false], shot: null, lineAt: -1e9, idleAt: now(), lateSaid: false, spellAt: -1e9, lastScorer: '', ep: 0 });
let B = fresh();
const later: { at: number; ep: number; fn: () => void }[] = [];
/** 해설위원의 뒷말: ms 뒤에, 그사이 큰 장면(골·휘슬)이 없었으면 */
const after = (ms: number, fn: () => void) => { later.push({ at: now() + ms, ep: B.ep, fn }); };
export function cmtCtx(c: CmtCtx) { ctx = c; for (const t of [0, 1]) if (c.score[t] < c.score[1 - t]) B.trailed[t] = true; }
export function cmtReset() { B = fresh(); later.length = 0; lastPri = 0; lastAt = -1e9; wait = null; }
/** 경기를 시작할 때: 두 팀의 코드 — 그 팀들의 이름 클립을 받는다 */
let codes: [string, string] = ['', ''];
export function cmtTeams(c: [string, string]) { codes = c; if (CMT.mode === 'voice' && CMT.sound) voiceLoad(c); }

/* ── 토막 ── k = 클립 열쇠('' = 소리 없음, '_' = 쉼), s = 자막 글자 */
interface Seg { k: string; s: string }
/** 캐스터 문구 */
const P = (key: string): Seg => { const v = CAS[key].v, i = pickI('c' + key, v.length); return { k: `c:${key}.${i}`, s: v[i] }; };
/** 해설위원 문구 */
const U = (key: string): Seg => { const v = PUN[key].v, i = pickI('u' + key, v.length); return { k: `u:${key}.${i}`, s: v[i] }; };
/** 선수 이름: hot = 들뜬 "손흥민!" / 차분한 "손흥민," */
const N = (n: string, hot = true): Seg => ({ k: `n:${n}:${hot ? 'h' : 'c'}`, s: n + (hot ? '!' : ',') });
/** 팀 이름: h 들뜬 · c 차분 · p 해설위원 */
const T = (ti: number, f: 'h' | 'c' | 'p' = 'c'): Seg => ({ k: `t${ti}:${f}`, s: ctx.teams[ti] + (f === 'h' ? '!' : ',') });
const SC = (a: number, b: number): Seg => { const hi = Math.max(a, b), lo = Math.min(a, b); return { k: hi <= SCORE_MAX ? `c:sc${hi}-${lo}` : '', s: scoreText(hi, lo) }; };
const REST: Seg = { k: '_', s: '' };
/** 지금 점수: 앞선 팀과 점수("브라질, 2 대 1.") 또는 동점 */
const score = (): Seg[] => { const [s0, s1] = ctx.score; return s0 === s1 ? [P('tie'), SC(s0, s1)] : [T(s0 > s1 ? 0 : 1), SC(s0, s1)]; };
const tix = (team: string) => Math.max(0, ctx.teams.indexOf(team));

/* ── 말하기 ── 같은 급의 말은 끊지 않고 앞말이 끝나기를 기다린다(35차). 클립이 준비됐으면 클립으로, 못 받았으면 기기 목소리로 */
let hideAt = 0, lastAt = -1e9, lastPri = 0, spTok = 0, curPri = 0, holdUntil = 0, busyUntil = 0;
interface Job { keys: string[]; text: string; ex: number; who: 0 | 1; pri: number; at: number }
/** 앞말이 끝나기를 기다리는 한마디 (하나만 — 새 말이 오면 바뀐다) */
let wait: Job | null = null;
const box = () => document.getElementById('cmt');
const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
/** 클립으로 말하는가: 준비됨. 받는 중이면 이번 말은 자막만(null), 못 받았으면 기기 목소리(false) */
const clip = () => { const s = voiceState(); return s === 'ready' ? true : s === 'failed' ? false : null; };
const talking = () => (clip() ? voiceBusy() : canSpeak() && (window.speechSynthesis.speaking || window.speechSynthesis.pending));
/** 기기의 한국어 목소리, 좋은 순서 (클립을 못 받았을 때만 쓴다) */
function koVoices(): SpeechSynthesisVoice[] {
  if (!canSpeak()) return [];
  const sc = (v: SpeechSynthesisVoice) => (/Natural|Neural/i.test(v.name) ? 5 : 0) + (/Online/i.test(v.name) ? 1 : 0) + (/InJoon|Hyunsu|BongJin|GookMin|Male|남성/i.test(v.name) ? 3 : 0) + (v.localService ? 2 : 0) + (/Google/i.test(v.name) ? 1 : 0);
  return window.speechSynthesis.getVoices().filter(v => /^ko/i.test(v.lang)).sort((a, b) => sc(b) - sc(a));
}
function voiceIdx(l: SpeechSynthesisVoice[]) { if (!CMT.voice) return 0; const k = CMT.voice.indexOf('|'), n = +CMT.voice.slice(0, k), uri = CMT.voice.slice(k + 1); return l[n] && l[n].voiceURI === uri ? n : Math.max(0, l.findIndex(v => v.voiceURI === uri)); }
function pickVoices(): [SpeechSynthesisVoice | null, SpeechSynthesisVoice | null] { const l = koVoices(); if (!l.length) return [null, null]; const i = voiceIdx(l); return [l[i], l.length > 1 ? l[i === 0 ? 1 : 0] : null]; }
/** 고를 수 있는 기기 목소리 수와 지금 순번 — 클립으로 말하는 동안은 하나(고를 것 없음) */
export function cmtVoiceInfo() { if (voiceState() !== 'failed') return { n: 1, i: 0 }; const l = koVoices(); return { n: l.length, i: l.length ? voiceIdx(l) : 0 }; }
export function cmtVoiceSet(i: number) { const l = koVoices(); CMT.voice = l[i] ? i + '|' + l[i].voiceURI : ''; return CMT.voice; }
function ttsUtter(j: Job) {
  const [va, vb] = pickVoices(), v = j.who === 1 && vb ? vb : va; if (!v) return;
  const u = new SpeechSynthesisUtterance(j.text); u.voice = v; u.lang = v.lang;
  if (j.who === 0) { u.rate = 1 + j.ex * 0.2; u.pitch = 1; u.volume = 0.86 + j.ex * 0.14; } else { u.rate = vb ? 0.98 : 0.94; u.pitch = 1; u.volume = 0.9; }
  try { window.speechSynthesis.speak(u); } catch { /* 일부 브라우저는 사용자 입력 전엔 막는다 */ }
  busyUntil = now() + 2500 + j.text.length * 260; // 이보다 오래 '말하는 중'이면 멈춘 것으로 본다 (크롬의 온라인 목소리가 가끔 그런다)
}
function utter(j: Job) { curPri = j.pri; if (clip()) voicePlay(j.keys); else ttsUtter(j); }
/** 앞말을 끊고 말한다 */
function cutIn(j: Job) {
  wait = null;
  if (clip()) { voiceStop(); utter(j); return; }
  curPri = j.pri; window.speechSynthesis.cancel(); holdUntil = now() + 400; const tk = ++spTok; // cancel 직후 바로 speak하면 삼켜지는 브라우저가 있어 70ms 뒤에. holdUntil: 그사이 온 말이 먼저 나가지 않게
  window.setTimeout(() => { if (tk !== spTok) return; holdUntil = 0; if (!CMT.away && CMT.sound && CMT.mode === 'voice') ttsUtter(j); }, 70);
}
function speak(j: Job) {
  if (CMT.mode !== 'voice' || !CMT.sound || CMT.away) return;
  const c = clip(); if (c === null || (!c && !canSpeak())) return; // 클립을 아직 받는 중: 이번 말은 자막만
  const t = now(), on = talking();
  if (!on && t >= holdUntil) { wait = null; utter(j); }
  else if (j.pri > curPri || (!c && on && t > busyUntil)) cutIn(j); // 더 큰 장면만 앞말을 끊는다 (골이 흐름 이야기를, 슛이 한담을)
  else if (j.pri >= 2) wait = j; // 같은 급의 장면은 앞말이 끝나는 대로 (`cmtTick`). 흐름 이야기(pri 1)는 버린다
}
/** 목소리 들어 보기 (기기 목소리를 바꿨을 때) */
export function cmtSample() { if (canSpeak() && CMT.sound && !CMT.away && voiceState() === 'failed') cutIn({ keys: [], text: '이 목소리로 중계합니다. 슛! 골입니다!', ex: 0.6, who: 0, pri: 3, at: now() }); }
interface Line { segs: Seg[]; /** 자막을 따로 쓸 때 (없으면 토막을 이은 글) */ text?: string; pri?: number; ex?: number; who?: 0 | 1; }
/** 한마디: 자막을 띄우고 말한다. 앞말보다 덜 중요하면 참는다(false) */
function line(l: Line): boolean {
  const pri = l.pri ?? 1, ex = l.ex ?? 0.3, who = l.who ?? 0, text = l.text ?? l.segs.map(q => q.s).filter(Boolean).join(' ');
  if (CMT.mode === 'off' || !text) return false; const t = now(), el = box(); if (!el) return false;
  if (pri <= lastPri && t - lastAt < (pri >= 3 ? 300 : pri === 2 ? 1300 : 2800)) return false;
  if (pri < lastPri && t < hideAt) return false;
  lastAt = t; lastPri = pri; B.lineAt = t; B.idleAt = t; if (pri >= 3) B.ep++;
  el.textContent = text; el.hidden = false; el.classList.toggle('hot', pri >= 3); el.classList.toggle('pundit', who === 1); hideAt = t + 1900 + text.length * 62;
  speak({ keys: l.segs.map(q => q.k).filter(Boolean), text, ex, who, pri, at: t });
  return true;
}
/** 조용한 시간의 한마디: 14초 넘게 말이 없으면 흐름·기록을 짚는다 */
function idle() {
  const [s0, s1] = ctx.score, lead: number = s0 === s1 ? -1 : s0 > s1 ? 0 : 1, diff = Math.abs(s0 - s1), opts: (() => Line)[] = [];
  opts.push(() => ({ segs: [P('id0')], ex: 0.15 }));
  if (ctx.min >= 15) opts.push(() => ({ segs: [P(ctx.half <= 1 ? (ctx.min < 30 ? 'tm1' : 'tm2') : ctx.min < 75 ? 'tm3' : 'tm4'), ...score()], ex: 0.2 }));
  if (Math.abs(ctx.poss - 50) >= 7) { const t = ctx.poss > 50 ? 0 : 1; opts.push(() => ({ who: 1, segs: [T(t, 'p'), U('id1')] })); }
  if (ctx.shots[0] + ctx.shots[1] >= 3 && ctx.shots[0] !== ctx.shots[1]) { const t = ctx.shots[0] > ctx.shots[1] ? 0 : 1; opts.push(() => ({ who: 1, segs: [T(t, 'p'), U('id2')] })); }
  if (ctx.min >= 55 && s0 + s1 === 0) opts.push(() => ({ who: 1, segs: [U('id3')] }));
  if (lead >= 0 && diff === 1 && ctx.min >= 60) opts.push(() => ({ who: 1, segs: chance(0.5) ? [T(1 - lead, 'p'), U('id4')] : [U('id5')] }));
  if (chance(0.3)) opts.push(() => ({ who: 1, segs: [U('id6')] }));
  line({ pri: 1, ex: 0.15, ...opts[Math.floor(Math.random() * opts.length)]() });
}
/** 매 프레임: 자막 지우기, 미뤄 둔 뒷말, 조용할 때 한마디. playing = 경기가 흐르는 중 */
export function cmtTick(playing = false) {
  const t = now(), el = box(); if (el && !el.hidden && t > hideAt) { el.hidden = true; lastPri = 0; }
  if (playing && CMT.mode === 'voice' && CMT.sound && codes[0] && voiceState() === 'idle') voiceLoad(codes); // 경기 중에 음성 해설을 켰다
  if (wait && t >= holdUntil && !talking()) { // 앞말이 끝났다: 기다리던 말을 (2.6초 넘게 묵었으면 버린다)
    const w = wait; wait = null; if (t - w.at < 2600 && CMT.mode === 'voice' && CMT.sound && !CMT.away && clip() !== null) utter(w);
  }
  for (let i = later.length - 1; i >= 0; i--) if (t >= later[i].at) { const q = later.splice(i, 1)[0]; if (q.ep === B.ep && playing) q.fn(); }
  if (B.shot && t - B.shot.at > 4000) B.shot = null;
  if (!playing || CMT.mode === 'off') { B.idleAt = t; return; }
  if (!B.lateSaid && ctx.half === 2 && ctx.min >= 85 && Math.abs(ctx.score[0] - ctx.score[1]) <= 1 && t - B.lineAt > 2500) { // 막판 한 골 차·동점: 한 번만
    B.lateSaid = true; const d = ctx.score[0] - ctx.score[1];
    line({ pri: 2, ex: 0.6, segs: d === 0 ? [P('lt0')] : [P('lt1'), T(d > 0 ? 1 : 0, 'h'), P('lt2')] });
  } else if (t - B.idleAt > 14000 && chance(0.02)) idle();
}
export function cmtStop() { const el = box(); if (el) el.hidden = true; lastPri = 0; lastAt = -1e9; later.length = 0; wait = null; spTok++; voiceStop(); if (canSpeak()) window.speechSynthesis.cancel(); }

const GOAL: Record<string, string> = { 선제골: 'g1', 동점골: 'g2', 역전골: 'g3', '다시 앞서가는 골': 'g4', 추가골: 'g5', 쐐기골: 'g6', 추격골: 'g7' };
export const cmt = {
  start() {
    line({ pri: 3, ex: 0.75, segs: [T(0), T(1), P('st')] });
    after(4600, () => line({ who: 1, pri: 1, segs: [U('st2')] }));
  },
  second() {
    const d = ctx.score[0] - ctx.score[1];
    line({ pri: 3, ex: 0.6, segs: d === 0 ? [P('se'), P('se0')] : [P('se'), T(d > 0 ? 0 : 1), P('se1')] });
  },
  half() {
    const [s0, s1] = ctx.score, [h0, h1] = ctx.shots;
    line({ pri: 3, ex: 0.4, segs: [P('hf'), ...score()] });
    after(3600, () => line({ who: 1, pri: 2, segs: s0 + s1 === 0 ? [U('hf0')] : h0 !== h1 ? [T(h0 > h1 ? 0 : 1, 'p'), U('hf1')] : [U('hf2')] }));
  },
  full() {
    const [s0, s1] = ctx.score, w: number = s0 === s1 ? -1 : s0 > s1 ? 0 : 1, hi = Math.max(s0, s1), lo = Math.min(s0, s1);
    line({ pri: 3, ex: w < 0 ? 0.5 : 0.85, segs: w < 0 ? [P('ft'), P('ft0'), SC(s0, s1)] : [P('ft'), T(w, 'h'), P(B.trailed[w] ? 'ftc' : hi - lo >= 3 ? 'ftb' : 'ft1'), SC(hi, lo)] });
    after(5200, () => line({ who: 1, pri: 2, segs: w < 0 ? [U('ft4')] : B.lastScorer && chance(0.5) ? [U('ft3')] : [T(w, 'p'), U('ft2')] }));
  },
  extra() { line({ pri: 3, ex: 0.7, segs: [P('ex')] }); },
  shootout() { line({ pri: 3, ex: 0.8, segs: [P('so')] }); },
  /** dist: 골까지 거리(m) */
  shot(n: string, t: number, dist: number) {
    B.shot = { at: now(), t, n };
    line({ pri: 2, ex: dist < 11 ? 0.9 : 0.75, segs: [N(n), P(dist > 24 ? 'sh0' : dist < 11 ? 'sh1' : 'sh2')] });
  },
  save(gk: string, t: number) {
    B.shot = null; const k = ++B.saves[t];
    line({ pri: 2, ex: 0.8, segs: chance(0.5) ? [P('sv1'), N(gk)] : [N(gk), P('sv2')] });
    if (k >= 3 || chance(0.4)) after(2400, () => line({ who: 1, pri: 1, segs: [U(k >= 3 ? 'sv' + Math.min(k, 6) : 'sv')] }));
  },
  /** 골대를 맞았다 (슛 직후에만) */
  post() {
    if (!B.shot || now() - B.shot.at > 3000) return; B.shot = null;
    line({ pri: 2, ex: 1, segs: [P('po')] });
    after(3200, () => line({ who: 1, pri: 1, segs: [U('po')] }));
  },
  /** 공이 나갔다: 방금 슛이 막히지도 들어가지도 않았으면 빗나간 것 */
  out() {
    if (!B.shot || now() - B.shot.at > 3200) return; const n = B.shot.n; B.shot = null;
    line({ pri: 2, ex: 0.5, segs: chance(0.2) ? [N(n, false), P('ms2')] : [P('ms')] });
  },
  /** n: 득점자(자책골이면 null), t: 득점한 팀. ctx.score는 이미 올라간 점수 */
  goal(n: string | null, t: number) {
    B.shot = null; const [a, b] = ctx.teams, s = ctx.score, me = s[t], op = s[1 - t], prevMe = me - 1;
    if (!n) { line({ pri: 3, ex: 0.7, segs: [P('og'), REST, ...score()] }); return; }
    const k = (B.goals.get(n) ?? 0) + 1; B.goals.set(n, k); B.lastScorer = n;
    const late = ctx.min >= 85 && me - op <= 1 && me >= op;
    const kind = me + op === 1 ? '선제골' : me === op ? '동점골' : prevMe === op ? (B.trailed[t] ? '역전골' : '다시 앞서가는 골') : me - op === 2 ? '추가골' : me - op >= 3 ? '쐐기골' : '추격골';
    const tag = k >= 3 ? '해트트릭' : k === 2 ? '멀티골' : late ? '극장골' : kind;
    // 외침 → 득점자 → 어떤 골인가 → (쉼) → 점수. 자막은 한 줄로 따로
    line({ pri: 3, ex: 1, text: `골! ${n}의 ${tag}! ${a} ${s[0]} : ${s[1]} ${b}`, segs: [P('gl'), N(n), P(k >= 3 ? 'g9' : k === 2 ? 'g8' : late ? 'gx' : GOAL[kind]), REST, ...score()] });
    after(6200, () => line({ who: 1, pri: 2, segs:
      k >= 3 ? [U('gah')] : late ? [U('gal')]
      : kind === '선제골' ? [U('ga0')]
      : kind === '동점골' ? (chance(0.5) ? [U('ga1')] : [T(t, 'p'), U('ga1t')])
      : kind === '역전골' ? (chance(0.5) ? [U('ga2')] : [T(1 - t, 'p'), U('ga2t')])
      : kind === '추격골' ? (chance(0.5) ? [U('ga3')] : [T(t, 'p'), U('ga3t')])
      : chance(0.67) ? [U('ga4')] : [T(1 - t, 'p'), U('ga4t')] }));
  },
  win(n: string) { line({ ex: 0.35, segs: [N(n, false), P('wn')] }); },
  clear(n: string) { line({ ex: 0.3, segs: [N(n, false), P('cl')] }); },
  chance(team: string) { line({ ex: 0.6, segs: chance(0.25) ? [P('ch0')] : [T(tix(team)), P('ch')] }); },
  counter(team: string) { line({ pri: 2, ex: 0.75, segs: [T(tix(team), 'h'), P('ct')] }); },
  /** 한 팀이 오래 공을 돌린다 (30초에 한 번까지) */
  spell(team: string) { if (now() - B.spellAt < 30000) return; if (line({ ex: 0.15, segs: [T(tix(team)), P('sp')] })) B.spellAt = now(); },
  /** near: 골문 가까운 프리킥 */
  set(type: string, team: string, t: number, near = false) {
    const ti = tix(team);
    if (type === 'corner') { const k = ++B.corners[t]; line({ pri: 2, ex: 0.5, segs: [T(ti), P('co')] }); if (k >= 3 && chance(0.5)) after(2600, () => line({ who: 1, segs: [T(ti, 'p'), U('co')] })); }
    else if (type === 'freekick') { if (near) line({ pri: 2, ex: 0.6, segs: [T(ti), P('fk')] }); else if (chance(0.5)) line({ ex: 0.25, segs: [T(ti), P('fk2')] }); }
    else if (type === 'penalty') line({ pri: 3, ex: 1, segs: [P('pk')] });
    else if (type === 'goalkick' && chance(0.15)) line({ ex: 0.15, segs: [P('gk')] });
    else if (type === 'throw' && chance(0.1)) line({ ex: 0.15, segs: [T(ti), P('th')] });
  },
  offside() { line({ pri: 2, ex: 0.45, segs: [P('of')] }); },
  card(n: string, team: string, red: boolean) {
    const ti = tix(team);
    if (red) { line({ pri: 3, ex: 0.95, segs: [P('rd0'), N(n), P('rd1')] }); after(3600, () => line({ who: 1, pri: 2, segs: [T(ti, 'p'), U('rd')] })); }
    else { line({ pri: 2, ex: 0.55, segs: [P('yl0'), N(n, false), P('yl1')] }); if (chance(0.45)) after(3000, () => line({ who: 1, segs: [U('yl')] })); }
  },
  sub(n: string) { line({ pri: 2, ex: 0.3, segs: [P('sb0'), N(n, false), P('sb1')] }); if (chance(0.35)) after(3000, () => line({ who: 1, segs: [U('sb')] })); },
  added(min: number) { line({ pri: 2, ex: 0.35, segs: [{ k: min <= ADDED_MAX ? `c:ad${min}` : '', s: addedText(min) }] }); },
};
