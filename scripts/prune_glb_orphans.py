"""仅剔除 GLB 中不再被任何 accessor / image 引用的孤立 bufferView，不改动任何几何与贴图数据。

用法：python scripts/prune_glb_orphans.py public/models/strawberry.glb
"""
import json
import struct
import sys
from pathlib import Path


def read_glb(path: Path):
    data = path.read_bytes()
    magic, ver, total = struct.unpack_from('<4sII', data, 0)
    assert magic == b'glTF' and ver == 2 and total == len(data)
    off = 12
    chunks = []
    while off < len(data):
        clen, ctype = struct.unpack_from('<I4s', data, off)
        off += 8
        chunks.append((ctype, data[off:off + clen]))
        off += clen
    assert off == len(data)
    return json.loads(chunks[0][1].decode('utf-8')), chunks[1][1]


def write_glb(path: Path, js: dict, binc: bytes):
    js['buffers'][0]['byteLength'] = len(binc)
    jb = json.dumps(js, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    bb = binc + b'\x00' * ((4 - len(binc) % 4) % 4)
    total = 12 + 8 + len(jb) + 8 + len(bb)
    with path.open('wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total))
        f.write(struct.pack('<I4s', len(jb), b'JSON'))
        f.write(jb)
        f.write(struct.pack('<I4s', len(bb), b'BIN\x00'))
        f.write(bb)


def main():
    p = Path(sys.argv[1])
    js, bb = read_glb(p)
    keep = sorted(
        {iv['bufferView'] for iv in js.get('images', []) if 'bufferView' in iv} |
        {a['bufferView'] for a in js['accessors'] if 'bufferView' in a}
    )
    if len(keep) == len(js['bufferViews']):
        print('no orphan bufferViews:', p)
        return
    bv_map = {old: new for new, old in enumerate(keep)}
    out = bytearray()
    defs = []
    for bi in keep:
        bv = dict(js['bufferViews'][bi])
        start = bv.get('byteOffset', 0)
        end = start + bv['byteLength']
        assert end <= len(bb), (bi, end, len(bb))
        while len(out) % 4:
            out.append(0)
        bv['byteOffset'] = len(out)
        defs.append(bv)
        out.extend(bb[start:end])
    for iv in js.get('images', []):
        if 'bufferView' in iv:
            iv['bufferView'] = bv_map[iv['bufferView']]
    for a in js['accessors']:
        if 'bufferView' in a:
            a['bufferView'] = bv_map[a['bufferView']]
    js['bufferViews'] = defs
    write_glb(p, js, bytes(out))
    print(f'pruned {len(bv_map)} -> {len(defs)} bufferViews, {p.stat().st_size / 1e6:.2f} MB')


if __name__ == '__main__':
    main()
