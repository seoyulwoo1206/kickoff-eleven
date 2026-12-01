/* 해설 음성 목록(58차): 만들 클립(문구·점수·추가시간·팀별 팀 이름과 선수 이름)을 `dev/voice/list.json`으로 내보낸다.
   사용: npx tsx tools/voice-list.ts  → 이어서 `tools/voice-gen.py`가 음성을 만들고 `public/voice/`에 묶는다 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { TEAMS } from '../src/data/teams';
import { squadOf } from '../src/data/squads';
import { CAS, PUN, SCORE_MAX, ADDED_MAX, scoreText, addedText } from '../src/cmt/phrases';

const cas: { k: string; text: string; tone: string }[] = [], pun: { k: string; text: string; tone: string }[] = [];
for (const [key, p] of Object.entries(CAS)) p.v.forEach((text, i) => cas.push({ k: `${key}.${i}`, text, tone: p.t }));
for (let h = 0; h <= SCORE_MAX; h++) for (let l = 0; l <= h; l++) cas.push({ k: `sc${h}-${l}`, text: scoreText(h, l), tone: 'flat' });
for (let n = 1; n <= ADDED_MAX; n++) cas.push({ k: `ad${n}`, text: addedText(n), tone: 'flat' });
for (const [key, p] of Object.entries(PUN)) p.v.forEach((text, i) => pun.push({ k: `${key}.${i}`, text, tone: p.x ? 'punx' : 'pun' }));
const teams: Record<string, { name: string; players: string[] }> = {}; let np = 0; const uniq = new Set<string>();
for (const T of TEAMS) { const sq = squadOf(T); const players = sq ? [...new Set(sq.players.map(p => p.name))] : []; teams[T.code] = { name: T.name, players }; np += players.length; for (const n of players) uniq.add(n); }
mkdirSync('dev/voice', { recursive: true });
writeFileSync('dev/voice/list.json', JSON.stringify({ cas, pun, teams }));
console.log(`캐스터 문구 ${cas.length} · 해설위원 문구 ${pun.length} · 팀 ${Object.keys(teams).length} · 선수 이름 ${np}(서로 다른 이름 ${uniq.size})`);
