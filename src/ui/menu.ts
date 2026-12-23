import { TEAMS, NATIONS, kitCss } from '../data/teams';
import { LEAGUES } from '../data/clubs';
import { opts } from '../options';
import { NET, LOCAL } from '../net/peer';
import { squadOf, strengthOf, topPlayers, overall, aliasOf } from '../data/squads';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
export interface MenuHooks { onSelChange(): void; }
let hooks: MenuHooks;
export function initMenu(h: MenuHooks) { hooks = h; }
/** 팀 종류(55차): 국가대표('NAT') 또는 클럽의 리그 열쇠. 쪽마다 지금 보고 있는 종류 `cat` — 격자엔 그 종류의 팀만 뜬다(고른 팀의 순번 `opts.sel`은 전체 `TEAMS` 기준 그대로) */
const catOf = (i: number) => TEAMS[i].lg ?? 'NAT', cat: [string, string] = ['', ''];
const cats = (): [string, string][] => [['NAT', '국가대표'], ...LEAGUES.filter(([k]) => TEAMS.some(T => T.lg === k))];
export function renderMenu() {
  const net = opts.mode === 'net', mySide = LOCAL(), locked = net && NET.ready, C = cats();
  if (opts.mode === 'cup' && TEAMS[opts.sel[0]].lg) opts.sel[0] = opts.sel[1] === 0 ? 1 : 0; // 월드컵은 국가대표로만: 클럽을 고른 채 들어오면 국가대표로 바꾼다
  if (opts.mode === 'ccup' && !TEAMS[opts.sel[0]].lg && TEAMS.length > NATIONS) opts.sel[0] = opts.sel[1] === NATIONS ? NATIONS + 1 : NATIONS; // 클럽 컵은 클럽으로만
  for (const s of [0, 1] as const) {
    const g = $('grid' + s), cb = $('cat' + s), fixed = opts.mode === 'cup' && s === 0, Cs = opts.mode === 'ccup' && s === 0 ? C.filter(c => c[0] !== 'NAT') : C; // 월드컵의 내 팀은 국가대표만, 클럽 컵의 내 팀은 클럽만
    if (!cat[s] || fixed || (locked && s !== mySide) || !Cs.some(c => c[0] === cat[s])) cat[s] = fixed ? 'NAT' : catOf(opts.sel[s]);
    cb.hidden = Cs.length < 2 || fixed; cb.innerHTML = Cs.map(([k, n]) => `<button data-v="${k}" aria-pressed="${cat[s] === k}">${n}</button>`).join('');
    cb.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.addEventListener('click', () => { if (locked && s !== mySide) return; cat[s] = b.dataset.v!; renderMenu(); }));
    g.innerHTML = TEAMS.map((T, i) => catOf(i) !== cat[s] ? '' : `<button class="chip" data-i="${i}" aria-pressed="${opts.sel[s] === i}" ${opts.sel[1 - s] === i ? 'disabled' : ''} aria-label="${T.name}"><div class="shirt" style="background:${kitCss(T)}"></div><span>${T.code}</span></button>`).join('');
    g.querySelectorAll<HTMLButtonElement>('.chip').forEach(b => b.addEventListener('click', () => { if (locked && s !== mySide) return; opts.sel[s] = +b.dataset.i!; renderMenu(); hooks.onSelChange(); }));
    const T = TEAMS[opts.sel[s]]; $('ch' + s).innerHTML = `${T.name}<small>${T.code}</small>`;
    const sq = squadOf(T);
    $('st' + s).innerHTML = (sq ? `<span>종합<b>${strengthOf(sq).ovr}</b></span>` : '') + `<span>공격<b>${T.atk}</b></span><span>수비<b>${T.def}</b></span><span>속도<b>${T.spd}</b></span>`;
    $('sq' + s).innerHTML = sq ? `<span class="form">${sq.formation}</span>` + topPlayers(sq, 3).map(p => `<span>${opts.names === 'real' ? p.name : aliasOf(p)}<b>${overall(p)}</b></span>`).join('') + `<span class="asof">${sq.asOf} 기준</span>` : '<span class="asof">선수단 데이터 없음</span>';
    g.parentElement!.classList.toggle('locked', locked && s !== mySide);
  }
  const two = opts.mode === '2p', cupMode = opts.mode === 'cup' || opts.mode === 'ccup';
  const labs = net ? (NET.role === 'guest' ? ['상대 팀 (호스트)', '내 팀 (게스트)'] : ['내 팀 (호스트)', '상대 팀 (게스트)']) : two ? ['P1 팀', 'P2 팀'] : ['내 팀', '상대 팀 (AI)'];
  $('lab0').textContent = labs[0]; $('lab1').textContent = labs[1];
  $('help2').hidden = !two; $('helpNet').hidden = !net; $('optDiff').hidden = !(opts.mode === 'ai' || cupMode || opts.mode === 'pk'); $('netPanel').hidden = !net; $('optLen').hidden = opts.mode === 'pk';
  $('optLen').classList.toggle('locked', net && NET.role === 'guest'); $('optTempo').classList.toggle('locked', net && NET.role === 'guest');
  $('codeBox').hidden = !(net && NET.role === 'host' && NET.code); if (NET.code) $('codeTxt').textContent = NET.code;
  const sb = $('startBtn') as HTMLButtonElement, sb2 = $('startBtn2') as HTMLButtonElement, note = $('startNote'); let lab: string; // 69차: 맨 위 큰 버튼(바로 시작)과 펼친 안의 버튼(킥오프)이 같은 일을 한다
  if (net && NET.role === 'guest') { sb.disabled = true; lab = '호스트 대기 중'; note.textContent = NET.ready ? '호스트가 킥오프하면 시작돼요.' : ''; }
  else if (net && !NET.ready) { sb.disabled = true; lab = '킥오프'; note.textContent = '상대가 들어오면 킥오프할 수 있어요.'; }
  else { sb.disabled = false; lab = cupMode ? '대회로' : opts.mode === 'pk' ? '승부차기 시작' : '킥오프'; note.textContent = cupMode ? '내 팀으로 대회를 치릅니다. 상대는 대진표가 정합니다.' : ''; }
  sb2.disabled = sb.disabled; sb2.textContent = lab; sb.textContent = lab === '킥오프' && !sb.disabled ? '바로 시작' : lab;
  const MODE: Record<string, string> = { ai: 'AI 대전', '2p': '2인 대전', net: '온라인 대전', cup: '월드컵', ccup: '클럽 컵', pk: '승부차기' }, DIFFN: Record<string, string> = { easy: '쉬움', normal: '보통', hard: '어려움' };
  $('quickLine').textContent = (cupMode ? TEAMS[opts.sel[0]].name : `${TEAMS[opts.sel[0]].name} vs ${TEAMS[opts.sel[1]].name}`) + ' · ' + (MODE[opts.mode] ?? '') + (opts.mode === 'pk' ? '' : ` · ${Math.round(opts.len / 60)}분`) + (opts.mode === 'ai' || cupMode || opts.mode === 'pk' ? ` · ${DIFFN[opts.diff] ?? ''}` : '');
}
export function setSeg(id: string, cur: string | number) { $(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === String(cur)))); }
export function bindSeg(id: string, cur: string | number, fn: (v: string) => void) {
  const el = $(id);
  el.querySelectorAll('button').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.v === String(cur))); b.addEventListener('click', () => { el.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', 'true'); fn(b.dataset.v!); }); });
}
export function netStatus(msg: string, ok?: boolean) { const el = $('netStat'); el.textContent = msg; el.classList.toggle('ok', !!ok); }
export const NET_IDLE_MSG = '인터넷만 되면 어디서든 연결됩니다. 방을 만들면 코드가 나오고, 친구가 그 코드를 넣고 참가하면 바로 로비가 열립니다. 호스트가 왼쪽 팀, 게스트가 오른쪽 팀입니다.';
