#!/usr/bin/env python3
# Ponte python-miio + micloud <-> Node pro aspirador Xiaomi (miot, ex.: S20 = xiaomi.vacuum.b108gl).
# Uso: vacuum-bridge.py <comando> [args...]
#   status                              -> status/bateria/modo/sucção/etc
#   action <siid> <aiid> [params-json]  -> acao miot (2 1=start, 2 6=pause, 3 1=dock, 2 2=stop)
#   set <siid> <piid> <valor:int>       -> escreve propriedade (2 8=suction 2 16=mode 2 9=water 2 3=sweep-mop)
#   get <siid> <piid>                   -> lê propriedade
#   zones                               -> {restricted, walls}
#   setzones <restricted-json> <walls-json>
#   rooms                               -> lista de comodos (room-info)
#   map <out.png>                       -> baixa mapa da nuvem, decodifica AES->zlib->grid, gera PNG e JSON
# Env: VACUUM_IP, VACUUM_TOKEN, VACUUM_DID, VACUUM_MODEL, MICLOUD_SESSION (pickle da sessao)
# Saida: JSON em stdout.

import sys, os, json, warnings, pickle, base64, zlib, hashlib, urllib.request
warnings.filterwarnings('ignore')
from miio.miot_device import MiotDevice
from Crypto.Cipher import AES
from Crypto.Util.Padding import pad, unpad

IP = os.environ.get('VACUUM_IP')
TOKEN = os.environ.get('VACUUM_TOKEN')
DID = os.environ.get('VACUUM_DID', '')
MODEL = os.environ.get('VACUUM_MODEL', 'xiaomi.vacuum.b108gl')
SESSION_PATH = os.environ.get('MICLOUD_SESSION', os.path.join(os.path.dirname(__file__), '..', 'storage', 'micloud-session.pkl'))
COUNTRY = os.environ.get('MICLOUD_COUNTRY', 'us')

STATUS_LABELS = {1:'parado',2:'carregando',3:'carga pausada',4:'limpando',5:'pausado',
                 6:'voltando à base',7:'controle remoto',8:'carregado',9:'mapeando',10:'atualizando'}
CHARGE_LABELS = {1:'carregando',2:'fora da base',3:'não carrega'}
SUCTION_LABELS = {1:'silenciosa',2:'normal',3:'forte',4:'máxima'}
MODE_LABELS = {1:'silencioso',2:'normal',3:'forte',4:'turbo'}
SWEEP_MOP_LABELS = {1:'varrer',2:'passar pano',3:'varrer e passar pano',4:'varrer antes de passar pano'}
SWEEP_TYPE_LABELS = {1:'global',4:'área',5:'mapeamento',6:'voltar à base',7:'controle remoto',8:'cômodo selecionado',9:'limpeza personalizada'}
CLEAN_TIMES_LABELS = {1:'1 passada',2:'2 passadas'}
EDGE_FREQ_LABELS = {1:'a cada 7 varreduras',2:'sempre'}
CARPET_METHOD_LABELS = {0:'adaptativo',1:'evitar',2:'ignorar'}
STATUS_EXTEND_LABELS = {0:'nulo',1:'dormindo',2:'relocalizando'}

def dev():
    # timeout curto: robo fora da LAN (dormindo/docked) falharia em ~5s por prop;
    # com 35+ props serializados isso estourava o timeout do endpoint (90s)
    return MiotDevice(IP, TOKEN, timeout=3)

def get_props(device, items):
    out = []
    for it in items:
        try:
            out += device.get_property_by(it['siid'], it['piid'])
        except Exception:
            out.append({'did': it['did'], 'siid': it['siid'], 'piid': it['piid'], 'code': -1})
    return out

def cloud():
    from micloud import MiCloud
    st = pickle.load(open(SESSION_PATH, 'rb'))
    c = MiCloud()
    c.session = st['session']; c.user_id = st['userId']; c.ssecurity = st['ssecurity']
    c.cuser_id = st['cuser_id']; c.pass_token = st['pass_token']; c.service_token = st['service_token']
    return c

# Props bool no spec (o firmware rejeita int nessas)
BOOL_PROPS = {(2, 17), (2, 21), (4, 1), (5, 1), (6, 3), (6, 6), (6, 7), (6, 11), (7, 9)}

def cloud_prop_set(siid, piid, value):
    api = f'https://{COUNTRY}.api.io.mi.com/app/miotspec/prop/set'
    r = json.loads(cloud().request(api, {'data': json.dumps(
        {'params': [{'did': DID, 'siid': siid, 'piid': piid, 'value': value}]})}))
    return r['result'][0].get('code')

def cloud_prop_get(items):
    api = f'https://{COUNTRY}.api.io.mi.com/app/miotspec/prop/get'
    params = [{'did': DID, 'siid': s, 'piid': p} for _, s, p in items]
    r = json.loads(cloud().request(api, {'data': json.dumps({'params': params})}))
    return r.get('result') or []

def cloud_action(siid, aiid, params):
    api = f'https://{COUNTRY}.api.io.mi.com/app/miotspec/action'
    r = json.loads(cloud().request(api, {'data': json.dumps(
        {'params': {'did': int(DID), 'siid': siid, 'aiid': aiid, 'in': params or []}})}))
    res = r.get('result') or {}
    return {'code': res.get('code', r.get('code')), 'exe_time': res.get('exe_time')}

def map_bytes(obj_name):
    api = f'https://{COUNTRY}.api.io.mi.com/app/v2/home/get_interim_file_url_pro'
    resp = json.loads(cloud().request(api, {'data': json.dumps({'obj_name': obj_name})}))
    url = (resp.get('result') or {}).get('url')
    if not url:
        raise RuntimeError('get_interim_file_url_pro falhou: ' + json.dumps(resp)[:200])
    return urllib.request.urlopen(url).read()

def decrypt_map(raw):
    mk = MODEL[-16:].encode(); iv = b'ABCDEF1234123412'
    enc = AES.new(mk, AES.MODE_CBC, iv).encrypt(pad((mk.decode() + DID).encode(), 16))
    key = hashlib.md5(enc).digest()
    j = json.loads(raw)
    if j.get('version') != 2:
        raise RuntimeError('formato de mapa inesperado: ' + str(j)[:80])
    b64 = j['data'].replace('_', '/').replace('-', '+')
    b64 += '=' * (-len(b64) % 4)
    pt = unpad(AES.new(key, AES.MODE_CBC, iv).decrypt(base64.b64decode(b64)), 16)
    return json.loads(zlib.decompress(pt))

def render_png(m, path):
    from PIL import Image, ImageDraw
    grid = zlib.decompress(base64.b64decode(m['map_data']))
    w, h = m['width'], m['height']
    pal = {0:(24,24,28), 1:(60,60,66), 3:(70,130,180), 4:(220,120,60), 5:(90,170,110), 6:(170,110,200)}
    img = Image.new('RGB', (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            v = grid[y*w + x]
            px[x, y] = pal.get(v, (200,180,90) if 2 < v < 100 else (120,80,80))
    res = m['resolution']; ox, oy = m['origin_x'], m['origin_y']
    def to_px(x, y):
        return ((x - ox) / res, (y - oy) / res)
    # dock
    dx, dy = to_px(m['pile_x'], m['pile_y'])
    for a in range(-2,3):
        for b in range(-2,3):
            if 0 <= int(dx)+a < w and 0 <= int(dy)+b < h: px[int(dx)+a, int(dy)+b] = (255,255,255)
    # áreas restritas (vermelho translúcido) + paredes virtuais (linha vermelha)
    overlay = Image.new('RGBA', (w, h), (0,0,0,0))
    d = ImageDraw.Draw(overlay)
    for r in m.get('fb_regions') or []:
        fp = r.get('fb_point') or []
        pts = [to_px(fp[i], fp[i+1]) for i in range(0, len(fp)-1, 2)]
        if len(pts) >= 3: d.polygon(pts, fill=(255,60,60,90), outline=(255,60,60,220))
    for wl in m.get('fb_walls') or []:
        wp = wl.get('wall_points') or []
        if len(wp) == 4: d.line([to_px(wp[0], wp[1]), to_px(wp[2], wp[3])], fill=(255,60,60,255), width=2)
    img = Image.alpha_composite(img.convert('RGBA'), overlay).convert('RGB')
    img.save(path)

def cmd_status(d):
    props = [('status',2,1),('fault',2,2),('sweepMopType',2,3),('sweepType',2,4),
             ('cleaningArea',2,5),('cleaningTime',2,6),('cleanTimes',2,7),
             ('suction',2,8),('waterLevel',2,9),('mode',2,16),
             ('edgeSwing',2,17),('edgeSweepFreq',2,18),
             ('carpetMethod',2,20),('carpetDiscriminate',2,21),
             ('battery',3,1),('charging',3,2),('volume',4,2),
             ('mopStatus',6,1),('dndTime',6,4),('carpetBoost',6,6),
             ('carpetAvoidance',6,7),('statusExtend',6,9),
             ('sweepBreakSwitch',6,11),('faultIndex',6,13),
             ('vacuumPosition',7,4),('cleanRecord',7,3),
             ('mainBrushLeft',8,1),('mainBrushLife',8,2),
             ('sideBrushLeft',9,1),('sideBrushLife',9,2),
             ('filterLeft',10,1),('filterLife',10,2),
             ('mopPadLeft',11,1),('mopPadLife',11,2)]
    # Probe rápido: se nem o 1o prop responde, a LAN tá morta — vai direto
    # pra nuvem em vez de serializar ~35 timeouts.
    probe = get_props(d, [{'did': props[0][0], 'siid': props[0][1], 'piid': props[0][2]}])
    if probe[0].get('code') == 0:
        res = probe + get_props(d, [{'did': n, 'siid': s, 'piid': p} for n, s, p in props[1:]])
    else:
        res = [{'code': -1} for _ in props]
    # Robô dormindo: LAN não responde (tudo -1). Refaz a leitura via nuvem.
    if all(r.get('code') != 0 for r in res):
        try:
            cres = cloud_prop_get(props)
            res = cres if cres else res
            out_src = 'cloud'
        except Exception:
            out_src = 'local'
    else:
        out_src = 'local'
    out = {n: (r.get('value') if r.get('code')==0 else None) for (n,_,_), r in zip(props, res)}
    out['src'] = out_src
    out['statusLabel'] = STATUS_LABELS.get(out.get('status'))
    # Prop 3.2 (charging) fica presa em 1 neste firmware — até varrendo ela
    # reporta "Charging". O estado real de carga sai do status (2.1):
    # 2 Charging, 3 BreakCharging, 8 Charged.
    out['docked'] = out.get('status') in (2, 3, 8)
    if out.get('status') == 8:
        out['chargingLabel'] = 'carregado'
    elif out.get('status') in (2, 3):
        out['chargingLabel'] = 'carregando'
    else:
        out['chargingLabel'] = 'fora da base'
    out['suctionLabel'] = SUCTION_LABELS.get(out.get('suction'))
    out['modeLabel'] = MODE_LABELS.get(out.get('mode'))
    out['sweepMopTypeLabel'] = SWEEP_MOP_LABELS.get(out.get('sweepMopType'))
    out['sweepTypeLabel'] = SWEEP_TYPE_LABELS.get(out.get('sweepType'))
    out['cleanTimesLabel'] = CLEAN_TIMES_LABELS.get(out.get('cleanTimes'))
    out['edgeSweepFreqLabel'] = EDGE_FREQ_LABELS.get(out.get('edgeSweepFreq'))
    out['carpetMethodLabel'] = CARPET_METHOD_LABELS.get(out.get('carpetMethod'))
    out['statusExtendLabel'] = STATUS_EXTEND_LABELS.get(out.get('statusExtend'))
    # Campos aninhados (strings JSON dentro das props)
    try:
        fi = json.loads(out.get('faultIndex') or '{}')
        out['faultIndex'] = fi.get('fault')
        out['faultAt'] = fi.get('index')
    except Exception:
        pass
    try:
        pos = json.loads(out.get('vacuumPosition') or '{}')['position']
        out['position'] = {'x': pos[0], 'y': pos[1], 'yawDeg': round((pos[2] / 1000) * 57.2957795) % 360}
    except Exception:
        out['position'] = None
    try:
        cr = json.loads(out.get('cleanRecord') or '{}')
        out['lifetime'] = {
            'cleans': cr.get('total_count'),
            'timeMin': round((cr.get('total_time') or 0) / 60),
            'areaM2': round((cr.get('total_area') or 0) / 100),
        }
        # label "<dur_s>_<area_dm2>_<flag>"; stime = epoch s
        out['history'] = [
            {'durationMin': round(int(h['label'].split('_')[0]) / 60),
             'areaM2': round(int(h['label'].split('_')[1]) / 100),
             'at': h.get('stime')}
            for h in (cr.get('history_list') or [])[:10]
        ]
    except Exception:
        out['lifetime'] = None; out['history'] = []
    out.pop('vacuumPosition', None); out.pop('cleanRecord', None)
    print(json.dumps(out))

def get_prop_any(d, siid, piid):
    try:
        r = d.get_property_by(siid, piid)[0]
        if r.get('code') == 0:
            return r['value']
    except Exception:
        pass
    r = cloud_prop_get([('x', siid, piid)])
    return r[0]['value'] if r and r[0].get('code') == 0 else None

def cmd_map(d, png_path):
    obj = json.loads(get_prop_any(d, 7, 1))
    m = decrypt_map(map_bytes(obj['obj_name']))
    grid = zlib.decompress(base64.b64decode(m['map_data']))
    rooms = [{'id': r['room_id'], 'gridId': r['grid_id']} for r in m.get('map_room_info', [])]
    names = {}
    try:
        ri = json.loads(get_prop_any(d, 6, 10))
        hdr = ri['room_attrs'][0]
        for row in ri['room_attrs'][1:]:
            rec = dict(zip(hdr, row))
            names[rec['id']] = rec.get('room_name') or ''
    except Exception:
        pass
    for r in rooms: r['name'] = names.get(r['id'], '')
    if png_path: render_png(m, png_path)
    # Cache do grid p/ resolver posição->cômodo offline (mapa não baixa durante faxina)
    try:
        cache_path = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                  '..', 'storage', 'vacuum-map-grid.json')
        sub_rooms, name_ovr = [], {}
        try:
            old = json.load(open(cache_path))
            sub_rooms = old.get('subRooms') or []
            name_ovr = old.get('nameOverrides') or {}
        except Exception:
            pass
        json.dump({'mapId': m['map_id'], 'width': m['width'], 'height': m['height'],
                   'resolution': m['resolution'], 'origin': [m['origin_x'], m['origin_y']],
                   'dock': [m['pile_x'], m['pile_y']], 'rooms': rooms,
                   'subRooms': sub_rooms, 'nameOverrides': name_ovr,
                   'grid': base64.b64encode(grid).decode()},
                  open(cache_path, 'w'))
    except Exception:
        pass
    print(json.dumps({'mapId': m['map_id'], 'width': m['width'], 'height': m['height'],
                      'resolution': m['resolution'], 'origin': [m['origin_x'], m['origin_y']],
                      'dock': [m['pile_x'], m['pile_y']], 'rooms': rooms,
                      'restricted': m.get('fb_regions') or [],
                      'walls': m.get('fb_walls') or [],
                      'png': png_path or None}))

def main():
    cmd = sys.argv[1]
    d = dev()
    if cmd == 'status': cmd_status(d)
    elif cmd == 'get':
        print(json.dumps(d.get_property_by(int(sys.argv[2]), int(sys.argv[3]))))
    elif cmd == 'getany':
        # Leitura com fallback nuvem (LAN às vezes devolve binário corrompido)
        print(json.dumps(get_prop_any(d, int(sys.argv[2]), int(sys.argv[3]))))
    elif cmd == 'set':
        siid, piid = int(sys.argv[2]), int(sys.argv[3])
        raw = sys.argv[4]
        val = raw.lower() in ('1', 'true') if (siid, piid) in BOOL_PROPS else int(raw)
        try:
            res = d.set_property_by(siid, piid, val)
            # Firmware pode ACKar (code 0) e não aplicar — confere readback,
            # e se não colou repete via nuvem (mesmo caminho das zonas).
            try:
                got = d.get_property_by(siid, piid)[0].get('value')
            except Exception:
                got = None
            out = {'local': res, 'applied': got == val, 'value': got}
        except Exception as e:
            # Robô dormindo não responde LAN — vai direto pra nuvem.
            out = {'localError': str(e)[:120], 'applied': False}
        if not out['applied']:
            try:
                out['cloud'] = cloud_prop_set(siid, piid, val)
                try:
                    got2 = d.get_property_by(siid, piid)[0].get('value')
                except Exception:
                    got2 = None
                out['applied'] = got2 == val
                out['value'] = got2
            except Exception as e:
                out['cloudError'] = str(e)[:120]
        print(json.dumps(out))
    elif cmd == 'action':
        siid, aiid = int(sys.argv[2]), int(sys.argv[3])
        params = json.loads(sys.argv[4]) if len(sys.argv) > 4 else []
        try:
            print(json.dumps({'src': 'local', 'result': d.call_action_by(siid, aiid, params)}))
        except Exception:
            # Robô dormindo não responde LAN — despacha pela nuvem (acorda o robô).
            print(json.dumps({'src': 'cloud', 'result': cloud_action(siid, aiid, params)}))
    elif cmd == 'action-cloud':
        # Força a nuvem: neste firmware, action local com `in` não-vazio dá
        # timeout/-9999 e não executa. A nuvem exige in=[{piid,value}] —
        # string crua posicional é ACKada (code 0) mas ignorada.
        siid, aiid = int(sys.argv[2]), int(sys.argv[3])
        params = json.loads(sys.argv[4]) if len(sys.argv) > 4 else []
        print(json.dumps({'src': 'cloud', 'result': cloud_action(siid, aiid, params)}))
    elif cmd == 'action-rpc':
        # Canal que EXECUTA de verdade fora da LAN: túnel miio via nuvem
        # (app/home/rpc/<did>, mesmo formato do pacote local). O endpoint
        # miotspec/action só ACKa; aqui `ot_cost`>0 prova ida e volta ao robô.
        # split/merge mesmo assim respondem -1 (recusa do firmware).
        siid, aiid = int(sys.argv[2]), int(sys.argv[3])
        params = json.loads(sys.argv[4]) if len(sys.argv) > 4 else []
        api = f'https://{COUNTRY}.api.io.mi.com/app/home/rpc/{DID}'
        r = json.loads(cloud().request(api, {'data': json.dumps(
            {'method': 'action',
             'params': {'did': int(DID), 'siid': siid, 'aiid': aiid, 'in': params}})}))
        res = r.get('result') or r
        print(json.dumps({'src': 'rpc', 'result': res, 'ot_cost': r.get('ot_cost')}))
    elif cmd == 'zones':
        out = {}
        for k, piid in [('restricted', 11), ('walls', 12)]:
            v = get_prop_any(d, 2, piid)
            out[k] = json.loads(v) if v else None
        print(json.dumps(out))
    elif cmd == 'setzones':
        # Escrita local (miio set_properties) sempre dá timeout neste modelo;
        # o caminho que funciona é prop/set via nuvem Xiaomi.
        res = []
        c = cloud()
        api = f'https://{COUNTRY}.api.io.mi.com/app/miotspec/prop/set'
        for piid, val in [(11, sys.argv[2]), (12, sys.argv[3])]:
            if val in ('null', 'None', ''):
                continue
            try:
                r = json.loads(c.request(api, {'data': json.dumps(
                    {'params': [{'did': DID, 'siid': 2, 'piid': piid, 'value': val}]})}))
                res.append({'piid': piid, 'code': r['result'][0].get('code')})
            except Exception as e:
                res.append({'piid': piid, 'error': str(e)[:100]})
        print(json.dumps(res))
    elif cmd == 'rooms':
        ri = json.loads(get_prop_any(d, 6, 10) or '{}')
        hdr = ri.get('room_attrs', [[]])[0]
        print(json.dumps([dict(zip(hdr, row)) for row in ri.get('room_attrs', [[]])[1:]]))
    elif cmd == 'map':
        cmd_map(d, sys.argv[2] if len(sys.argv) > 2 else None)
    else:
        print(json.dumps({'error': 'comando desconhecido: ' + cmd})); sys.exit(1)

main()
