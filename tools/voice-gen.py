"""해설 음성 만들기(58차): `dev/voice/list.json`(tools/voice-list.ts가 만든다)의 문구·이름을 Microsoft Edge 신경망 목소리(edge-tts)로 읽혀
`dev/voice/cache/`에 받아 두고(이미 있으면 건너뜀), 앞뒤 무음을 잘라 `public/voice/`의 묶음 파일로 만든다.

  cas.bin · pun.bin   캐스터·해설위원 문구
  t/<팀 코드>.bin     그 팀의 팀 이름(캐스터 들뜬/차분 `t:h`·`t:c`, 해설위원 `t:p`)과 선수 이름(`p:<이름>:h`·`p:<이름>:c`)

묶음 형식: 'KOV1' + 색인 길이(uint32 LE) + 색인 JSON({열쇠: [자리, 길이]}) + mp3 조각들.
준비: python -m venv <폴더> 뒤 pip install edge-tts, ffmpeg가 PATH에 있어야 한다. 문구 텍스트만 Microsoft 서버로 보낸다.
사용: python tools/voice-gen.py [--only cas,pun,KOR,...] [--jobs 4] [--pack-only]"""
import asyncio, hashlib, json, os, struct, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

sys.stdout.reconfigure(encoding='utf-8')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEV = os.path.join(ROOT, 'dev', 'voice'); CACHE = os.path.join(DEV, 'cache'); TRIM = os.path.join(DEV, 'trim'); OUT = os.path.join(ROOT, 'public', 'voice')
CASTER, PUNDIT = 'ko-KR-InJoonNeural', 'ko-KR-HyunsuMultilingualNeural'
# 톤: (빠르기, 높낮이, 크기)
TONE = {
    'shout': ('+8%', '+34Hz', '+30%'), 'hot': ('+24%', '+16Hz', '+20%'), 'up': ('+12%', '+8Hz', '+10%'), 'flat': ('+4%', '+0Hz', '+0%'),
    'nameh': ('+20%', '+16Hz', '+20%'), 'namec': ('+6%', '+2Hz', '+0%'),
    'pun': ('-2%', '-6Hz', '+0%'), 'punx': ('+6%', '+4Hz', '+10%'),
}
args = sys.argv[1:]
def opt(name, default=None): return args[args.index(name) + 1] if name in args else default
ONLY = set(opt('--only', '').split(',')) - {''}; JOBS = int(opt('--jobs', '4')); PACK_ONLY = '--pack-only' in args

def cid(voice, tone, text): return hashlib.sha1(f'{voice}|{"|".join(TONE[tone])}|{text}'.encode('utf-8')).hexdigest()[:20]

L = json.load(open(os.path.join(DEV, 'list.json'), encoding='utf-8'))
# 묶음별 [(열쇠, 목소리, 톤, 글)]
packs = {}
if not ONLY or 'cas' in ONLY: packs['cas'] = [(c['k'], CASTER, c['tone'], c['text']) for c in L['cas']]
if not ONLY or 'pun' in ONLY: packs['pun'] = [(c['k'], PUNDIT, c['tone'], c['text']) for c in L['pun']]
for code, T in L['teams'].items():
    if ONLY and code not in ONLY: continue
    it = [('t:h', CASTER, 'nameh', T['name'] + '!'), ('t:c', CASTER, 'namec', T['name'] + ','), ('t:p', PUNDIT, 'pun', T['name'] + ',')]
    for n in T['players']: it += [(f'p:{n}:h', CASTER, 'nameh', n + '!'), (f'p:{n}:c', CASTER, 'namec', n + ',')]
    packs['t/' + code] = it
todo = {}
for items in packs.values():
    for _, v, tone, text in items: todo[cid(v, tone, text)] = (v, tone, text)
os.makedirs(CACHE, exist_ok=True); os.makedirs(TRIM, exist_ok=True)
need = [(h, x) for h, x in todo.items() if not os.path.exists(os.path.join(CACHE, h + '.mp3'))]
print(f'클립 {len(todo)}개 · 새로 받을 것 {len(need)}개', flush=True)

async def fetch_all():
    import edge_tts
    sem = asyncio.Semaphore(JOBS); done = [0]; fail = []
    async def one(h, v, tone, text):
        r, p, vol = TONE[tone]; f = os.path.join(CACHE, h + '.mp3'); tmp = f + '.part'
        async with sem:
            for attempt in range(5):
                try:
                    await edge_tts.Communicate(text, v, rate=r, pitch=p, volume=vol).save(tmp)
                    if os.path.getsize(tmp) < 600: raise RuntimeError('빈 소리')
                    os.replace(tmp, f); break
                except Exception as e:  # 서버가 끊거나 느릴 때: 잠깐 쉬고 다시
                    if attempt == 4: fail.append((text, repr(e)))
                    await asyncio.sleep(1.5 * (attempt + 1))
            done[0] += 1
            if done[0] % 200 == 0: print(f'  받는 중 {done[0]}/{len(need)}', flush=True)
    await asyncio.gather(*(one(h, *x) for h, x in need))
    if fail: print(f'실패 {len(fail)}개:', fail[:8], flush=True)
if need and not PACK_ONLY: asyncio.run(fetch_all())

def trim(h):
    src = os.path.join(CACHE, h + '.mp3'); dst = os.path.join(TRIM, h + '.mp3')
    if not os.path.exists(src): return False
    if os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(src): return True
    cut = 'silenceremove=start_periods=1:start_threshold=-50dB'  # 앞 무음 — 뒤집어서 한 번 더 하면 뒤 무음(말 가운데 쉼은 그대로 둔다)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', src, '-af', f'{cut},areverse,{cut},areverse,apad=pad_dur=0.03', '-ar', '24000', '-ac', '1',
                    '-c:a', 'libmp3lame', '-b:a', '32k', '-map_metadata', '-1', '-id3v2_version', '0', dst], check=True)
    return True
with ThreadPoolExecutor(8) as ex: ok = list(ex.map(trim, todo.keys()))
print(f'다듬기 {sum(ok)}/{len(todo)}', flush=True)

total = 0; missing = 0
for name, items in packs.items():
    idx = {}; blobs = []; pos = 0
    for k, v, tone, text in items:
        f = os.path.join(TRIM, cid(v, tone, text) + '.mp3')
        if not os.path.exists(f): missing += 1; continue
        b = open(f, 'rb').read(); idx[k] = [pos, len(b)]; blobs.append(b); pos += len(b)
    head = json.dumps(idx, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    path = os.path.join(OUT, name + '.bin'); os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f: f.write(b'KOV1' + struct.pack('<I', len(head)) + head + b''.join(blobs))
    total += os.path.getsize(path)
print(f'묶음 {len(packs)}개 · {total / 1e6:.1f}MB · 빠진 클립 {missing}', flush=True)
