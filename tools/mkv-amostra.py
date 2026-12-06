#!/usr/bin/env python3
"""Monta um MKV de teste (H.264 + AAC opcional) a partir de MP4/M4A, sem dependências: usado pelo autoteste do Taliesin
para conferir o remux MKV → MP4 (decisão #114). Uso: mkv-amostra.py video.mp4 [audio.m4a] saida.mkv

Lê do MP4 só o necessário (stsd/avcC/esds, stsz, stco/co64, stsc, stts, ctts, stss, mdhd) e escreve o Matroska mínimo:
EBML, Segment, Info, Tracks e Clusters de SimpleBlocks com o tempo de apresentação em ms (como o mkvmerge faz).
"""
import struct
import sys


def caixas(b, i, fim):
    while i + 8 <= fim:
        tam, tipo = struct.unpack('>I4s', b[i:i + 8])
        cab = 8
        if tam == 1:
            tam = struct.unpack('>Q', b[i + 8:i + 16])[0]
            cab = 16
        elif tam == 0:
            tam = fim - i
        yield tipo.decode('latin1'), i + cab, i + tam
        i += tam


def achar(b, i, fim, caminho):
    for t, a, z in caixas(b, i, fim):
        if t == caminho[0]:
            return (a, z) if len(caminho) == 1 else achar(b, a, z, caminho[1:])
    return None


def faixas(b):
    moov = achar(b, 0, len(b), ['moov'])
    out = []
    for t, a, z in caixas(b, *moov):
        if t != 'trak':
            continue
        mdia = achar(b, a, z, ['mdia'])
        hd = achar(b, *mdia, ['hdlr'])
        tipo = b[hd[0] + 8:hd[0] + 12].decode()
        md = achar(b, *mdia, ['mdhd'])
        ts = struct.unpack('>I', b[md[0] + 12:md[0] + 16])[0] if b[md[0]] == 0 else struct.unpack('>I', b[md[0] + 20:md[0] + 24])[0]
        stbl = achar(b, *mdia, ['minf', 'stbl'])
        sa, sz = achar(b, *stbl, ['stsd'])
        ent = list(caixas(b, sa + 8, sz))[0]
        f = {'tipo': tipo, 'ts': ts, 'codec': ent[0]}
        if ent[0] == 'avc1':
            f['w'], f['h'] = struct.unpack('>HH', b[ent[1] + 24:ent[1] + 28])
            c = achar(b, ent[1] + 78, ent[2], ['avcC'])
            f['priv'] = b[c[0]:c[1]]
        elif ent[0] == 'mp4a':
            f['canais'], = struct.unpack('>H', b[ent[1] + 16:ent[1] + 18])
            f['taxa'] = struct.unpack('>I', b[ent[1] + 24:ent[1] + 28])[0] >> 16
            e = achar(b, ent[1] + 28, ent[2], ['esds'])
            d = b[e[0] + 4:e[1]]
            k = d.find(b'\x05')  # DecSpecificInfo
            while k >= 0:
                j = k + 1
                n = 0
                while True:
                    n = (n << 7) | (d[j] & 0x7F)
                    j += 1
                    if not d[j - 1] & 0x80:
                        break
                if 2 <= n <= 8:
                    f['priv'] = d[j:j + n]
                    break
                k = d.find(b'\x05', k + 1)
        else:
            continue
        g = lambda nome: achar(b, *stbl, [nome])
        a, _ = g('stsz')
        tam_fixo, n = struct.unpack('>II', b[a + 4:a + 12])
        tams = [tam_fixo] * n if tam_fixo else list(struct.unpack(f'>{n}I', b[a + 12:a + 12 + 4 * n]))
        co = g('stco') or g('co64')
        larg = 4 if g('stco') else 8
        nc, = struct.unpack('>I', b[co[0] + 4:co[0] + 8])
        offs = [int.from_bytes(b[co[0] + 8 + larg * k:co[0] + 8 + larg * (k + 1)], 'big') for k in range(nc)]
        a, _ = g('stsc')
        ns, = struct.unpack('>I', b[a + 4:a + 8])
        stsc = [struct.unpack('>III', b[a + 8 + 12 * k:a + 20 + 12 * k]) for k in range(ns)]
        pos = []
        s = 0
        for c in range(nc):
            por = [e[1] for e in stsc if e[0] <= c + 1][-1]
            o = offs[c]
            for _ in range(por):
                if s < n:
                    pos.append((o, tams[s]))
                    o += tams[s]
                    s += 1
        a, _ = g('stts')
        ne, = struct.unpack('>I', b[a + 4:a + 8])
        dts = []
        t = 0
        for k in range(ne):
            c, d = struct.unpack('>II', b[a + 8 + 8 * k:a + 16 + 8 * k])
            for _ in range(c):
                dts.append(t)
                t += d
        cts = [0] * n
        ct = g('ctts')
        if ct:
            ne, = struct.unpack('>I', b[ct[0] + 4:ct[0] + 8])
            k = 0
            for e in range(ne):
                c, o = struct.unpack('>Ii', b[ct[0] + 8 + 8 * e:ct[0] + 16 + 8 * e])
                for _ in range(c):
                    cts[k] = o
                    k += 1
        ss = g('stss')
        chave = set(range(n))
        if ss:
            ne, = struct.unpack('>I', b[ss[0] + 4:ss[0] + 8])
            chave = {struct.unpack('>I', b[ss[0] + 8 + 4 * k:ss[0] + 12 + 4 * k])[0] - 1 for k in range(ne)}
        f['amostras'] = [(b[o:o + tm], round((dts[k] + cts[k]) * 1000 / ts), k in chave) for k, (o, tm) in enumerate(pos)]
        out.append(f)
    return out


def tam_ebml(n):
    for k in range(1, 9):
        if n < (1 << (7 * k)) - 1:
            return ((1 << (7 * k)) | n).to_bytes(k, 'big')
    raise ValueError(n)


def el(id_, dados):
    return id_ + tam_ebml(len(dados)) + dados


def uint(id_, v):
    return el(id_, v.to_bytes(max(1, (v.bit_length() + 7) // 8), 'big'))


def main():
    args = sys.argv[1:]
    saida = args[-1]
    fx = []
    for arq in args[:-1]:
        with open(arq, 'rb') as h:
            fx += [f for f in faixas(h.read()) if f['tipo'] in ('vide', 'soun')]
    trilhas = b''
    for i, f in enumerate(fx, 1):
        corpo = uint(b'\xD7', i) + uint(b'\x73\xC5', 1000 + i) + uint(b'\x9C', 0)
        if f['tipo'] == 'vide':
            corpo += uint(b'\x83', 1) + el(b'\x86', b'V_MPEG4/ISO/AVC') + el(b'\x63\xA2', f['priv'])
            corpo += el(b'\xE0', uint(b'\xB0', f['w']) + uint(b'\xBA', f['h']))
        else:
            corpo += uint(b'\x83', 2) + el(b'\x86', b'A_AAC') + el(b'\x63\xA2', f['priv'])
            corpo += el(b'\xE1', el(b'\xB5', struct.pack('>d', float(f['taxa']))) + uint(b'\x9F', f['canais']))
        trilhas += el(b'\xAE', corpo)
    blocos = sorted(((t, i, d, k) for i, f in enumerate(fx, 1) for (d, t, k) in f['amostras']), key=lambda x: (x[0], x[1]))
    # ordem de decodificação dentro de cada faixa: mantém a sequência original do MP4 por faixa, intercalando pelo DTS
    por_faixa = {i: list(f['amostras']) for i, f in enumerate(fx, 1)}
    seq = []
    idx = {i: 0 for i in por_faixa}
    while any(idx[i] < len(por_faixa[i]) for i in idx):
        i = min((i for i in idx if idx[i] < len(por_faixa[i])), key=lambda i: idx[i] / len(por_faixa[i]))
        d, t, k = por_faixa[i][idx[i]]
        seq.append((t, i, d, k))
        idx[i] += 1
    dur = max(t for t, *_ in blocos) if blocos else 0
    clusters = b''
    k = 0
    while k < len(seq):
        base = seq[k][0]
        corpo = uint(b'\xE7', max(0, base - 1000))
        base = max(0, base - 1000)
        while k < len(seq) and seq[k][0] - base < 30000:
            t, i, d, chave = seq[k]
            corpo += el(b'\xA3', tam_ebml(i) + struct.pack('>h', t - base) + bytes([0x80 if chave else 0]) + d)
            k += 1
        clusters += el(b'\x1F\x43\xB6\x75', corpo)
    info = uint(b'\x2A\xD7\xB1', 1_000_000) + el(b'\x44\x89', struct.pack('>d', float(dur))) + el(b'\x4D\x80', b'mkv-amostra') + el(b'\x57\x41', b'mkv-amostra')
    seg = el(b'\x15\x49\xA9\x66', info) + el(b'\x16\x54\xAE\x6B', trilhas) + clusters
    ebml = el(b'\x1A\x45\xDF\xA3', uint(b'\x42\x86', 1) + uint(b'\x42\xF7', 1) + uint(b'\x42\xF2', 4) + uint(b'\x42\xF3', 8) + el(b'\x42\x82', b'matroska') + uint(b'\x42\x87', 4) + uint(b'\x42\x85', 2))
    with open(saida, 'wb') as h:
        h.write(ebml + el(b'\x18\x53\x80\x67', seg))


if __name__ == '__main__':
    main()
