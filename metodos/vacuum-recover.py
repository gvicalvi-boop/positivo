#!/usr/bin/env python3
# Recuperação pós-reboot do b108gl + retentativa de split-room.
# Uso: python3 metodos/vacuum-recover.py [--wait 600] [--split]
#   --wait N   espera até Ns pelos props de mapa voltarem (padrão 300)
#   --split    tenta o split da room 10 (linha validada mm) via canal RPC
# Contexto: o túnel home/rpc executa ações de verdade mesmo fora da LAN
# (ot_cost>0 = ida e volta ao robô). split/merge respondem -1 do firmware
# em todos os formatos tentados; testar de novo após reboot + room_attrs
# repopulado. Backup do mapa bom: storage/map-backup-1797600517.json
import json, os, pickle, sys, time

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(BASE, '..')
for line in open(os.path.join(ROOT, '.env')):
    line = line.strip()
    if line and not line.startswith('#') and '=' in line:
        k, v = line.split('=', 1)
        os.environ.setdefault(k.strip(), v.strip())
from micloud import MiCloud

DID = os.environ['VACUUM_DID']
COUNTRY = os.environ.get('MICLOUD_COUNTRY', 'us')
WAIT = int(sys.argv[sys.argv.index('--wait') + 1]) if '--wait' in sys.argv else 300
DO_SPLIT = '--split' in sys.argv

st = pickle.load(open(os.path.join(ROOT, 'storage', 'micloud-session.pkl'), 'rb'))
c = MiCloud()
c.session = st['session']; c.user_id = st['userId']; c.ssecurity = st['ssecurity']
c.cuser_id = st['cuser_id']; c.pass_token = st['pass_token']; c.service_token = st['service_token']

def rpc(method, params):
    return json.loads(c.request(
        f'https://{COUNTRY}.api.io.mi.com/app/home/rpc/{DID}',
        {'data': json.dumps({'method': method, 'params': params})}))

def props(items):
    r = rpc('get_properties', [{'did': DID, 'siid': s, 'piid': p} for s, p in items])
    return {(p['siid'], p['piid']): p.get('value')
            for p in (r.get('result') or [])}

def act(siid, aiid, inv):
    r = rpc('action', {'did': int(DID), 'siid': siid, 'aiid': aiid, 'in': inv})
    return r.get('result') or r

KEYS = [(2, 1), (6, 9), (7, 1), (7, 5), (7, 6), (6, 10), (3, 1)]
deadline = time.time() + WAIT
ok = False
while time.time() < deadline:
    v = props(KEYS)
    status = v.get((2, 1)); ext = v.get((6, 9)); bat = v.get((3, 1))
    mapobj = v.get((7, 1)); mlist = v.get((7, 5)); mid = v.get((7, 6))
    ri = v.get((6, 10)) or ''
    n_rooms = max(0, len(json.loads(ri).get('room_attrs', [[]])) - 1) if ri else 0
    print(f'status={status} ext={ext} bat={bat} mapObj={mapobj!r:.60} '
          f'mapas={mlist} activeId={mid} rooms={n_rooms}', flush=True)
    if mapobj and n_rooms > 0:
        ok = True
        break
    time.sleep(15)

if not ok:
    print('SERVIÇO DE MAPA NÃO RECUPEROU. Se o robô já foi religado e segue '
          'assim, o mapa permanente pode ter ido junto — opções: '
          're-selecionar mapa no app Xiaomi Home ou novo mapeamento (2.14).')
    sys.exit(2)

print('\nMAPA RECUPERADO. Verificando zonas/paredes...')
z = props([(2, 11), (2, 12)])
print('restricted:', (z.get((2, 11)) or '')[:200])
print('walls:', (z.get((2, 12)) or '')[:200])

if DO_SPLIT:
    # Room 10 ("Banheiro social", 394 células) — enclave INTEIRO dentro da
    # suíte. Linha vertical x=75mm atravessa a região de parede a parede.
    val = json.dumps({'split_point': [75, -550, 75, 700], 'room_id': 10})
    r = act(2, 11, [{'piid': 15, 'value': val}])
    print('\nsplit room10:', json.dumps(r))
    r = act(2, 12, [{'piid': 15, 'value': json.dumps({'merge_roomids': [4, 10]})}])
    print('merge [4,10]:', json.dumps(r))
    print('Se out=0 em qualquer um: conferir mapa novo com '
          '`node metodos/vacuum.js map` e NÃO rodar saveMap antes de validar.')
