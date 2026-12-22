import { TEAMS } from './data/teams';
import type { DiffKey } from './data/teams';
import { TEMPO, type TempoKey } from './sim/consts';

export type Mode = 'ai' | '2p' | 'net' | 'cup' | 'ccup' | 'pk';
export type Gfx = 'low' | 'mid' | 'high';
export type Names = 'real' | 'alias';
export interface Options { sel: [number, number]; len: number; diff: DiffKey; mode: Mode; tempo: TempoKey; cursor: 'manual' | 'auto'; sound: boolean; gfx: Gfx; names: Names;
  /** 터치: 스틱 끝까지 밀면 질주, 진동, 버튼 크기·투명도 */
  stickSprint: boolean; vibrate: boolean; btnSize: 'small' | 'normal' | 'large'; btnAlpha: 'light' | 'normal' | 'solid';
  /** 시야 배율 (1 가깝게 ~ 2.4 전체) */
  view: number;
  /** 중계 카메라가 내려다보는 각(rad): 0.36 낮게 ~ 0.92 아주 높게 */
  camH: number;
  /** xT 패널에서 고른 격자·모델·T (패널을 열었는지는 저장하지 않는다) */
  xt: { part: string; model: string; T: string };
  /** 해설: 음성(자막 포함) · 자막만 · 끄기 */
  cmt: 'voice' | 'text' | 'off';
  /** 고른 해설 목소리 (`commentary.ts` `CMT.voice`, '' = 알아서) */
  voice: string;
  /** 세리머니: -1 자동(선수마다 다르게) · 0 두 팔 번쩍 · 1 비행기 · 2 주먹 불끈 · 3 귀에 손 */
  cele: number;
  /** 선수 모델: 사실적인 몸·머리(`chars.ts`) / 기본 — 폰은 기본이 '기본'(성능 미측정) */
  chars: 'on' | 'off'; }
/** '선수 모델' 기본값: PC는 사실적. 폰은 성능이 넉넉해 보이는 기기만(메모리 6GB·코어 6개 이상 — 값을 안 알려 주는 기기(아이폰의 메모리)는 넉넉한 것으로 본다). 실제 폰에서 재 본 숫자가 아니라 어림이다 */
function charsDefault(): 'on' | 'off' {
  if (!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)) return 'on';
  const n = navigator as Navigator & { deviceMemory?: number }; return (n.deviceMemory ?? 8) >= 4 && (n.hardwareConcurrency ?? 8) >= 6 ? 'on' : 'off'; /* 1222-D: 4GB·8코어 탭(갤럭시 탭 S6 Lite)에서 재 보니 경기 중 프레임은 기본 모델과 같다 — 기준을 6GB에서 4GB로 */
}
export const opts: Options = { sel: [0, 2], len: 300, diff: 'normal', mode: 'ai', tempo: 'normal', cursor: 'manual', sound: true, gfx: (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ? 'mid' : 'high', names: 'real', stickSprint: true, vibrate: true, btnSize: 'normal', btnAlpha: 'normal', view: 1.35, camH: 0.5, xt: { part: 'tree', model: 'dtmc', T: '10' }, cmt: 'text', voice: '', cele: -1, chars: charsDefault() }; // 해설 기본값은 자막(59차 — 음성은 일시정지 '해설' 버튼으로 켠다)
const KEY = 'ko11v2';
export function loadOpts() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (Array.isArray(s.sel)) { opts.sel = [s.sel[0] | 0, s.sel[1] | 0]; }
    if (s.len) opts.len = +s.len; if (s.diff) opts.diff = s.diff; if (s.mode && s.mode !== 'net') opts.mode = s.mode; if (s.snd === false) opts.sound = false;
    if (s.view >= 1 && s.view <= 2.4) opts.view = +s.view; if (s.cmt === 'text' || s.cmt === 'off' || (s.cmt === 'voice' && s.cv === 2)) opts.cmt = s.cmt; /* 59차: 전에 저장된 '음성'(그때의 기본값)은 자막으로 — 이번 빌드부터 직접 켠 것(cv 2)만 음성 */ if (typeof s.voice === 'string') opts.voice = s.voice; if (s.cele === 0 || s.cele === 1 || s.cele === 2 || s.cele === 3) opts.cele = s.cele;
    if (s.xt && typeof s.xt === 'object') { for (const k of ['part', 'model', 'T'] as const) if (typeof s.xt[k] === 'string') opts.xt[k] = s.xt[k]; }
    if ((s.tempo as string) in TEMPO) opts.tempo = s.tempo; opts.cursor = (s.v2 && s.cursor === 'auto') ? 'auto' : 'manual'; if (s.gfx === 'low' || s.gfx === 'mid' || s.gfx === 'high') opts.gfx = s.gfx; if (s.gfx === 'low' && !s.g2 && window.matchMedia && window.matchMedia('(pointer: coarse)').matches) opts.gfx = 'mid'; /* 61차: 전 빌드의 자동 조절이 '저'(그땐 화면 배율 1 — 뿌옇다)로 내려 저장해 둔 폰은 한 번 '중'에서 다시 시작 */ if (s.names === 'alias') opts.names = 'alias'; if (s.stickSprint === false) opts.stickSprint = false; if (s.vibrate === false) opts.vibrate = false; if (['small', 'normal', 'large'].includes(s.btnSize)) opts.btnSize = s.btnSize; if (['light', 'normal', 'solid'].includes(s.btnAlpha)) opts.btnAlpha = s.btnAlpha;
    if (s.c3 && (s.chars === 'on' || s.chars === 'off')) opts.chars = s.chars; /* c3 없는 저장값은 전 빌드가 그때의 기본값을 그대로 적은 것 — 새 기본값을 따른다(c2는 1222-C까지) */
  } catch { /* 저장값 없음 */ }
  for (const i of [0, 1]) if (!(opts.sel[i] >= 0 && opts.sel[i] < TEAMS.length)) opts.sel[i] = i * 2;
  if (opts.sel[0] === opts.sel[1]) opts.sel[1] = (opts.sel[0] + 1) % TEAMS.length;
}
export function saveOpts() {
  try { localStorage.setItem(KEY, JSON.stringify({ sel: opts.sel, len: opts.len, diff: opts.diff, mode: opts.mode, snd: opts.sound, tempo: opts.tempo, cursor: opts.cursor, gfx: opts.gfx, names: opts.names, stickSprint: opts.stickSprint, vibrate: opts.vibrate, btnSize: opts.btnSize, btnAlpha: opts.btnAlpha, view: opts.view, camH: opts.camH, xt: opts.xt, cmt: opts.cmt, cv: 2, g2: true, voice: opts.voice, cele: opts.cele, chars: opts.chars, c3: true, v2: true })); } catch { /* */ }
}
