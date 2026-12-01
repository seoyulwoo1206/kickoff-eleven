/* 해설 음성 클립(58차): 미리 만들어 둔 목소리(`public/voice/` — 만드는 법은 `tools/voice-gen.py`)를 이어 붙여 재생한다.
   묶음: `cas`(캐스터 문구)·`pun`(해설위원 문구)·`t/<팀 코드>`(그 팀의 팀 이름·선수 이름). 묶음 = 'KOV1' + 색인 길이 + 색인 JSON({열쇠: [자리, 길이]}) + mp3 조각.
   묶음은 압축된 채로 들고 있다가 말할 때 그 조각만 푼다(다 풀면 수십 MB). 열쇠 형식(`commentary.ts`가 만든다):
   `c:<문구>` 캐스터 · `u:<문구>` 해설위원 · `n:<선수 이름>:<h|c>` 선수 이름(들뜬/차분, 두 팀 묶음에서 찾는다) · `t<0|1>:<h|c|p>` 팀 이름 · `_` 쉼.
   없는 클립(이니셜 표시·새로 들어온 선수·10점 넘는 점수)은 그 토막만 건너뛴다 */
import { audioCtx } from './audio';

interface Pack { buf: ArrayBuffer; idx: Record<string, [number, number]>; base: number }
const BASE = './voice/', GAP = 0.05, PAUSE = 0.34, GAIN = 0.95;
/** 음성 묶음이 배포본에 있는가. 59차: Edge 음성으로 만든 묶음은 '글 읽어 주는 AI 같다'는 피드백으로 뺐다 — false면 받으러 가지 않고 failed(기기 목소리)로 둔다.
    더 나은 목소리로 `public/voice/`를 다시 만들면 true로 */
const PACKS = false;
const packs = new Map<string, Pack | null>(), loading = new Map<string, Promise<Pack | null>>();
let state: 'idle' | 'loading' | 'ready' | 'failed' = PACKS ? 'idle' : 'failed', teams: [string, string] = ['', ''];
/** 준비 상태: ready면 클립으로 말한다. failed면 받지 못한 것(오프라인 등) — 기기 목소리로 대신한다 */
export const voiceState = () => state;

function fetchPack(name: string): Promise<Pack | null> {
  const hit = packs.get(name); if (hit) return Promise.resolve(hit);
  let p = loading.get(name); if (p) return p;
  p = fetch(BASE + name + '.bin').then(r => (r.ok ? r.arrayBuffer() : null)).then(buf => {
    if (!buf || buf.byteLength < 12) return null; const dv = new DataView(buf); if (dv.getUint32(0) !== 0x4b4f5631) return null; // 'KOV1'
    const n = dv.getUint32(4, true), idx = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))) as Pack['idx']; return { buf, idx, base: 8 + n };
  }).catch(() => null).then(pk => { loading.delete(name); packs.set(name, pk); return pk; });
  loading.set(name, p); return p;
}
/** 경기를 시작할 때: 문구 묶음(처음 한 번)과 두 팀의 이름 묶음을 받는다. 실패했던 묶음은 다시 받아 본다 */
export function voiceLoad(codes: [string, string]) {
  teams = codes; if (!PACKS) return;
  for (const k of [...packs.keys()]) if (packs.get(k) === null || (k.startsWith('t/') && k !== 't/' + codes[0] && k !== 't/' + codes[1])) packs.delete(k); // 지난 경기의 팀 묶음은 버린다
  if (state !== 'ready') { state = 'loading'; void Promise.all([fetchPack('cas'), fetchPack('pun')]).then(([a, b]) => { state = a && b ? 'ready' : 'failed'; }); }
  for (const c of codes) if (c) void fetchPack('t/' + c);
}
function find(key: string): { pack: string; at: [number, number] } | null {
  const hit = (pack: string, k: string) => { const p = packs.get(pack), at = p ? p.idx[k] : undefined; return at ? { pack, at } : null; };
  if (key[1] === ':') { if (key[0] === 'c') return hit('cas', key.slice(2)); if (key[0] === 'u') return hit('pun', key.slice(2)); if (key[0] === 'n') { const k = 'p:' + key.slice(2); return hit('t/' + teams[0], k) ?? hit('t/' + teams[1], k); } }
  if (key[0] === 't' && key[2] === ':') return hit('t/' + teams[+key[1]], 't:' + key.slice(3));
  return null;
}
/** 그 클립이 있는가 (자막만 띄울지 정할 때) */
export const voiceHas = (key: string) => key === '_' || !!find(key);

// 푼 소리는 조금만 기억한다(자주 나오는 '슛!'·이름 등) — 한 클립이 0.1~0.4MB
const decoded = new Map<string, AudioBuffer>();
function decode(ac: AudioContext, f: { pack: string; at: [number, number] }): Promise<AudioBuffer | null> {
  const id = f.pack + '|' + f.at[0], hit = decoded.get(id); if (hit) { decoded.delete(id); decoded.set(id, hit); return Promise.resolve(hit); }
  const p = packs.get(f.pack); if (!p) return Promise.resolve(null);
  const bytes = p.buf.slice(p.base + f.at[0], p.base + f.at[0] + f.at[1]); // 복사본(decodeAudioData가 버퍼를 가져간다)
  return ac.decodeAudioData(bytes).then(b => { decoded.set(id, b); if (decoded.size > 40) decoded.delete(decoded.keys().next().value as string); return b; }).catch(() => null);
}

let tok = 0, endAt = 0, pending = false, out: GainNode | null = null; const live = new Set<AudioBufferSourceNode>();
/** 말하는 중인가 (소리를 푸는 중 포함) */
export function voiceBusy() { const ac = audioCtx(); return pending || (!!ac && ac.currentTime < endAt); }
/** 클립들을 차례로 말한다. 앞말은 끊지 않는다 — 끊으려면 먼저 `voiceStop` */
export function voicePlay(keys: string[]) {
  const ac = audioCtx(); if (!ac || state !== 'ready') return;
  const my = ++tok; pending = true;
  const items = keys.map(k => (k === '_' ? 0 : find(k))).filter(x => x !== null) as (0 | { pack: string; at: [number, number] })[];
  void Promise.all(items.map(it => (it === 0 ? null : decode(ac, it)))).then(bufs => {
    if (my !== tok) return; pending = false;
    if (!out || out.context !== ac) { out = ac.createGain(); out.connect(ac.destination); }
    out.gain.cancelScheduledValues(ac.currentTime); out.gain.setValueAtTime(GAIN, ac.currentTime);
    let t = Math.max(ac.currentTime + 0.03, endAt);
    items.forEach((it, i) => {
      const b = bufs[i]; if (it === 0) { t += PAUSE; return; } if (!b) return;
      const s = ac.createBufferSource(); s.buffer = b; s.connect(out!); s.start(t); live.add(s); s.onended = () => live.delete(s); t += b.duration + GAP;
    });
    endAt = t;
  }).catch(() => { if (my === tok) pending = false; });
}
/** 하던 말을 멈춘다 (짧게 줄이며 — 뚝 끊기는 소리 없이) */
export function voiceStop() {
  tok++; pending = false; endAt = 0; const ac = audioCtx(); if (!ac || !live.size) { live.clear(); return; }
  const old = out; out = null; // 다음 말은 새 출구로(줄어드는 중인 출구에 섞이지 않게)
  try { if (old) { old.gain.cancelScheduledValues(ac.currentTime); old.gain.setValueAtTime(old.gain.value, ac.currentTime); old.gain.linearRampToValueAtTime(0.0001, ac.currentTime + 0.07); } } catch { /* */ }
  for (const s of live) { try { s.stop(ac.currentTime + 0.08); } catch { /* 아직 시작 전 */ } } live.clear();
}
