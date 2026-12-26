"""
清除 strawberry.glb 左侧混入的另一只模型的残片（扫描/切图留下的竖切边）。

做法（可复现，只改几何、不改贴图与材质）：
  1. 把顶点投影到 (x, h=-z) 平面，做 0.002 网格的 8 连通域标记：
     上半部分（h > 0.60）的外来残片与草莓本体之间有明显空白，
     直接用连通域掩码整体剔除，不会误伤头发/花朵。
  2. 下半部分（裙摆/手/袖子）外来残片与草莓的手在正投影上相接，
     用逐高度段的密度低谷折线 xcut(h) 切开（每段都落在空白或极稀疏带），
     保证草莓自己的左手、裙摆和配饰完整。
  3. 删除三个顶点都在剔除区的三角形，紧凑化顶点并重建 GLB（BIN 4 字节对齐）。

用法：python scripts/clean_strawberry.py [glb 路径]
默认处理 public/models/strawberry.glb；重复运行幂等。
"""
import json
import struct
import sys
from collections import deque
from pathlib import Path

import numpy as np

GRID = 0.002
X0, X1 = -0.26, -0.06
H0, H1 = 0.18, 1.03

# 下半部（h <= 0.60）逐高度的分界线：来自 (x, h) 密度低谷实测
LOWER_CUT = [
    (0.18, -0.128), (0.22, -0.122), (0.24, -0.120), (0.26, -0.113),
    (0.28, -0.115), (0.30, -0.121), (0.32, -0.132), (0.34, -0.133),
    (0.36, -0.133), (0.38, -0.160), (0.40, -0.160), (0.42, -0.150),
    (0.44, -0.141), (0.46, -0.137), (0.48, -0.133), (0.50, -0.135),
    (0.52, -0.137), (0.54, -0.139), (0.56, -0.130), (0.60, -0.130),
    (0.63, -0.130)
]


def read_glb(path: Path):
    data = path.read_bytes()
    magic, ver, total = struct.unpack_from('<III', data, 0)
    assert magic == 0x46546C67 and ver == 2, 'not a glTF 2.0 GLB'
    off = 12
    js = None
    bin_chunk = None
    while off < total:
        ln, typ = struct.unpack_from('<II', data, off)
        off += 8
        chunk = data[off:off + ln]
        off += ln
        if typ == 0x4E4F534A:
            js = json.loads(chunk.decode('utf-8'))
        elif typ == 0x004E4942:
            bin_chunk = chunk
    assert js is not None and bin_chunk is not None
    return js, bin_chunk


def write_glb(path: Path, js: dict, bin_chunk: bytes):
    js_bytes = json.dumps(js, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
    js_bytes += b' ' * ((4 - len(js_bytes) % 4) % 4)
    bin_bytes = bin_chunk + b'\x00' * ((4 - len(bin_chunk) % 4) % 4)
    total = 12 + 8 + len(js_bytes) + 8 + len(bin_bytes)
    out = struct.pack('<III', 0x46546C67, 2, total)
    out += struct.pack('<II', len(js_bytes), 0x4E4F534A) + js_bytes
    out += struct.pack('<II', len(bin_bytes), 0x004E4942) + bin_bytes
    path.write_bytes(out)


def acc_view(js, bb, ai, dtype, comps):
    a = js['accessors'][ai]
    bv = js['bufferViews'][a['bufferView']]
    start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    assert not bv.get('byteStride'), 'interleaved bufferView unsupported'
    return np.frombuffer(bb, dtype=dtype, count=a['count'] * comps, offset=start).reshape(-1, comps)


def upper_stray_mask(x, h):
    """在 (x, h) 投影上找上半部外来残片的连通域，返回其膨胀 1 格后的布尔掩码。"""
    W = int(round((X1 - X0) / GRID))
    Hh = int(round((H1 - H0) / GRID))
    ix = np.round((x - X0) / GRID).astype(int)
    iy = np.round((h - H0) / GRID).astype(int)
    inside = (ix >= 0) & (ix < W) & (iy >= 0) & (iy < Hh)
    grid = np.zeros((Hh, W), bool)
    grid[iy[inside], ix[inside]] = True
    lab = np.zeros((Hh, W), np.int32)
    cur = 0
    comps = []
    for sy in range(Hh):
        for sx in np.nonzero(grid[sy] & (lab[sy] == 0))[0]:
            cur += 1
            q = deque([(sy, sx)])
            lab[sy, sx] = cur
            cells = []
            while q:
                cy, cx = q.popleft()
                cells.append((cy, cx))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < Hh and 0 <= nx < W and grid[ny, nx] and lab[ny, nx] == 0:
                            lab[ny, nx] = cur
                            q.append((ny, nx))
            ys = [c[0] for c in cells]
            xs = [c[1] for c in cells]
            comps.append((len(cells), cur, X0 + min(xs) * GRID, X0 + max(xs) * GRID,
                          H0 + min(ys) * GRID, H0 + max(ys) * GRID))
    # 上半部外来残片：位于左侧（xmin < -0.22, xmax < -0.115）、跨越高处（hmax > 0.9）
    stray = [c for c in comps if c[0] > 500 and c[2] < -0.22 and c[3] < -0.115 and c[5] > 0.9]
    if not stray:
        raise RuntimeError('未定位到上半部外来残片，已中止以免误删')
    mask = np.zeros((Hh, W), bool)
    for c in stray:
        mask |= (lab == c[1])
    # 膨胀 1 格（0.002）覆盖边缘抗锯齿点，残片与头发间距远大于此
    dil = mask.copy()
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            dil |= np.roll(np.roll(mask, dy, 0), dx, 1)
    print(f'  上半残片连通域 {len(stray)} 个: ' + ', '.join(
        f'cells={c[0]} x[{c[2]:.3f},{c[3]:.3f}] h[{c[4]:.3f},{c[5]:.3f}]' for c in stray))
    return dil, ix, iy


def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('public/models/strawberry.glb')
    js, bb = read_glb(path)
    prim = js['meshes'][0]['primitives'][0]
    pos_ai = prim['attributes']['POSITION']
    uv_ai = prim['attributes']['TEXCOORD_0']
    idx_ai = prim['indices']
    pos = acc_view(js, bb, pos_ai, '<f4', 3)
    uv = acc_view(js, bb, uv_ai, '<f4', 2)
    idx = acc_view(js, bb, idx_ai, '<u4' if js['accessors'][idx_ai]['componentType'] == 5125 else '<u2', 1).ravel()
    x = pos[:, 0]
    h = -pos[:, 2]
    ks = np.array([p[0] for p in LOWER_CUT])
    vs = np.array([p[1] for p in LOWER_CUT])
    xcut = np.interp(h, ks, vs)
    upper, ix, iy = upper_stray_mask(x, h)
    upper_hit = np.zeros(len(pos), bool)
    inside = (ix >= 0) & (ix < upper.shape[1]) & (iy >= 0) & (iy < upper.shape[0])
    upper_hit[inside] = upper[iy[inside], ix[inside]]
    remove = ((h <= 0.60) & (x < xcut)) | ((h > 0.60) & upper_hit)
    print(f'  待删顶点 {remove.sum()} / {len(pos)} ({remove.mean() * 100:.1f}%)')

    keep_tri = ~remove[idx.reshape(-1, 3)].any(axis=1)
    new_idx = idx.reshape(-1, 3)[keep_tri].ravel()
    used = np.unique(new_idx)
    remap = np.full(len(pos), -1, dtype=np.int32)
    remap[used] = np.arange(len(used), dtype=np.int32)
    new_pos = pos[used]
    new_uv = uv[used]
    new_idx = remap[new_idx]
    print(f'  保留三角形 {len(new_idx) // 3}，紧凑化顶点 {len(new_pos)}')

    # 重建 BIN：只保留仍被贴图 / 其它 accessor 引用的 bufferView，剔除孤立旧段，
    # 再追加新的 POSITION / NORMAL / TEXCOORD_0 / indices 四个 bufferView。
    nrm = acc_view(js, bb, prim['attributes']['NORMAL'], '<f4', 3)[used]
    mesh_ais = {pos_ai, prim['attributes']['NORMAL'], uv_ai, idx_ai}
    keep_bvs = sorted(
        {iv['bufferView'] for iv in js.get('images', []) if 'bufferView' in iv} |
        {a['bufferView'] for ai, a in enumerate(js['accessors']) if ai not in mesh_ais and 'bufferView' in a}
    )
    bv_map = {old: new for new, old in enumerate(keep_bvs)}
    new_bv_defs = []
    out = bytearray()
    for bi in keep_bvs:
        bv = js['bufferViews'][bi]
        start = bv.get('byteOffset', 0)
        end = start + bv['byteLength']
        while len(out) % 4:
            out.append(0)
        desc = dict(bv)
        desc['byteOffset'] = len(out)
        new_bv_defs.append(desc)
        out.extend(bb[start:end])
    for iv in js.get('images', []):
        if 'bufferView' in iv:
            iv['bufferView'] = bv_map[iv['bufferView']]
    for ai, a in enumerate(js['accessors']):
        if ai not in mesh_ais and 'bufferView' in a:
            a['bufferView'] = bv_map[a['bufferView']]
    arrays = [
        (pos_ai, new_pos, '<f4'),
        (prim['attributes']['NORMAL'], nrm, '<f4'),
        (uv_ai, new_uv, '<f4'),
        (idx_ai, new_idx, '<u4' if js['accessors'][idx_ai]['componentType'] == 5125 else '<u2')
    ]
    new_buffers = {}
    for ai, arr, dtype in arrays:
        raw = np.ascontiguousarray(arr, dtype=dtype).tobytes()
        while len(out) % 4:
            out.append(0)
        bv_idx = len(new_bv_defs)
        new_bv_defs.append({'buffer': 0, 'byteOffset': len(out), 'byteLength': len(raw), 'target':
                            34963 if ai == idx_ai else 34962})
        out.extend(raw)
        new_buffers[ai] = (bv_idx, len(out) - len(raw), len(arr))
    js['bufferViews'] = new_bv_defs
    for ai, (bv_idx, byte_off, count) in new_buffers.items():
        js['accessors'][ai]['bufferView'] = bv_idx
        js['accessors'][ai]['byteOffset'] = 0  # 绝对偏移已写在 bufferView.byteOffset
        js['accessors'][ai]['count'] = count
        if ai == pos_ai:
            js['accessors'][ai]['min'] = [float(v) for v in new_pos.min(axis=0)]
            js['accessors'][ai]['max'] = [float(v) for v in new_pos.max(axis=0)]
    js['buffers'][0]['byteLength'] = len(out)
    write_glb(path, js, bytes(out))
    print(f'  写出 {path} ({path.stat().st_size / 1e6:.2f} MB)')


if __name__ == '__main__':
    main()
