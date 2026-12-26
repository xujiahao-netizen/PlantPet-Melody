"""
离线增强 8 只宠物 GLB 的立体体积感（保持轮廓、比例、配色、UV、贴图与风格不变）。

做法：
- 仅沿模型局部 Y（= 渲染后的前后深度轴）做对称柔和穹顶外推；
  正面 X/Z 轮廓完全不动，外边缘与中缝位移为 0，避免破面与穿模。
- 按原法线坡度轻微调制外推量，让五官/花瓣/衣褶等既有结构起伏更明显。
- 按三角形重算面积加权法线，并按重合位置合并，消除 UV 接缝处的法线裂痕。
- 只改写 POSITION / NORMAL 两个 bufferView 与 POSITION accessor 的 min/max；
  索引、UV、贴图、材质字节保持原样，严格保持 glTF 2.0 4 字节对齐。

用法：python scripts/enhance_model_volume.py [--dir public/models] [--amp 0.055]
"""
import argparse
import json
import math
import struct
from pathlib import Path

import numpy as np

COMP_FMT = {5126: '<f4', 5123: '<u2', 5125: '<u4'}
COMP_SIZE = {5126: 4, 5123: 2, 5125: 4}
TYPE_LEN = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def read_accessor(bin_data: bytes, js: dict, ai: int) -> np.ndarray:
    a = js['accessors'][ai]
    bv = js['bufferViews'][a['bufferView']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    fmt = COMP_FMT[a['componentType']]
    n = TYPE_LEN[a['type']]
    size = COMP_SIZE[a['componentType']]
    stride = bv.get('byteStride', size * n)
    count = a['count']
    if stride == size * n:
        return np.frombuffer(bin_data, dtype=fmt, count=count * n, offset=off).reshape(count, n).astype(np.float64)
    raw = np.frombuffer(bin_data, dtype=np.uint8, count=stride * count, offset=off).reshape(count, stride)
    return np.frombuffer(raw[:, :size * n].tobytes(), dtype=fmt).reshape(count, n).astype(np.float64)


def recompute_normals(pos: np.ndarray, idx: np.ndarray, orig: np.ndarray) -> tuple[np.ndarray, float]:
    p0, p1, p2 = pos[idx[:, 0]], pos[idx[:, 1]], pos[idx[:, 2]]
    fn = np.cross(p1 - p0, p2 - p0)
    acc = np.zeros_like(pos)
    for c in range(3):
        np.add.at(acc, idx[:, c], fn)
    # 重合位置合并（UV 接缝会拆出多份同坐标顶点，合并后法线才连续）
    key = np.round(pos * 10000).astype(np.int64)
    order = np.lexsort((key[:, 2], key[:, 1], key[:, 0]))
    sk = key[order]
    change = np.any(sk[1:] != sk[:-1], axis=1)
    starts = np.concatenate(([0], np.flatnonzero(change) + 1))
    gid = np.zeros(len(pos), dtype=np.int64)
    gid[order] = np.repeat(np.arange(len(starts)), np.diff(np.append(starts, len(pos))))
    merged = np.zeros((len(starts), 3), dtype=np.float64)
    np.add.at(merged, gid, acc)
    norm = np.linalg.norm(merged, axis=1, keepdims=True)
    merged = np.divide(merged, np.where(norm > 1e-12, norm, 1.0))
    out = merged[gid]
    dot = float(np.mean(np.sum(out * orig, axis=1)))
    return out, dot


def process(path: Path, amp: float, relief: float) -> dict:
    raw = path.read_bytes()
    assert raw[:4] == b'glTF' and struct.unpack_from('<I', raw, 4)[0] == 2
    jlen = struct.unpack_from('<I', raw, 12)[0]
    blen = struct.unpack_from('<I', raw, 20 + jlen)[0]
    js = json.loads(raw[20:20 + jlen].decode('utf-8'))
    bin_data = bytearray(raw[28 + jlen:28 + jlen + blen])
    assert len(bin_data) == blen

    prim = js['meshes'][0]['primitives'][0]
    ai_pos = prim['attributes']['POSITION']
    ai_nrm = prim['attributes']['NORMAL']
    a_pos = js['accessors'][ai_pos]
    a_nrm = js['accessors'][ai_nrm]
    bv_pos = js['bufferViews'][a_pos['bufferView']]
    bv_nrm = js['bufferViews'][a_nrm['bufferView']]
    assert a_pos['componentType'] == 5126 and a_nrm['componentType'] == 5126
    assert bv_pos.get('byteStride', 12) == 12 and bv_nrm.get('byteStride', 12) == 12

    pos = read_accessor(bin_data, js, ai_pos)
    nrm = read_accessor(bin_data, js, ai_nrm)
    idx = read_accessor(bin_data, js, prim['indices']).reshape(-1, 3).astype(np.int64)
    assert len(pos) == len(nrm) and np.all(np.isfinite(pos)) and np.all(np.isfinite(nrm))

    xmin, xmax = float(pos[:, 0].min()), float(pos[:, 0].max())
    ymin, ymax = float(pos[:, 1].min()), float(pos[:, 1].max())
    zmin, zmax = float(pos[:, 2].min()), float(pos[:, 2].max())
    cx, cz = (xmin + xmax) / 2, (zmin + zmax) / 2
    half_w = max(1e-6, (xmax - xmin) / 2)
    half_h = max(1e-6, (zmax - zmin) / 2)
    mid_y = (ymin + ymax) / 2
    half_d = max(1e-6, (ymax - ymin) / 2)

    # 归一化到正面轮廓椭圆：外轮廓 r≈1 → 位移 0，中心 r≈0 → 位移最大
    rx = (pos[:, 0] - cx) / half_w
    rz = (pos[:, 2] - cz) / half_h
    r = np.clip(np.sqrt(rx * rx + rz * rz), 0.0, 1.0)
    dome = np.power(np.maximum(0.0, 1.0 - r * r), 1.35)

    y_side = np.clip((pos[:, 1] - mid_y) / half_d, -1.0, 1.0)
    # 中缝附近不动，越靠前/后表面推得越充分，保证不撕裂
    side_weight = np.sign(y_side) * np.minimum(1.0, np.abs(y_side) / 0.38)
    # 法线越倾斜（五官边缘、花瓣/衣褶起伏处）额外给一点起伏增强
    slope = np.clip(1.0 - np.abs(nrm[:, 1]), 0.0, 1.0)
    mod = 1.0 + relief * slope
    delta = amp * dome * side_weight * mod
    delta = np.clip(delta, -amp * 1.15, amp * 1.15)

    new_pos = pos.copy()
    new_pos[:, 1] += delta
    assert np.all(np.isfinite(new_pos))
    assert np.allclose(new_pos[:, 0], pos[:, 0]) and np.allclose(new_pos[:, 2], pos[:, 2]), '正面轮廓必须完全不变'

    new_nrm, dot = recompute_normals(new_pos, idx, nrm)
    if dot < 0.90:
        print(f'  [warn] {path.name}: 重算法线与原始法线平均点积 {dot:.3f} < 0.90，保留原法线')
        new_nrm = nrm

    p_off = bv_pos.get('byteOffset', 0) + a_pos.get('byteOffset', 0)
    n_off = bv_nrm.get('byteOffset', 0) + a_nrm.get('byteOffset', 0)
    bin_data[p_off:p_off + len(pos) * 12] = np.ascontiguousarray(new_pos, dtype='<f4').tobytes()
    bin_data[n_off:n_off + len(nrm) * 12] = np.ascontiguousarray(new_nrm, dtype='<f4').tobytes()
    a_pos['min'] = [float(v) for v in new_pos.min(axis=0)]
    a_pos['max'] = [float(v) for v in new_pos.max(axis=0)]

    new_blen = len(bin_data)
    pad = (-new_blen) % 4
    bin_data.extend(b'\0' * pad)
    js['buffers'][0]['byteLength'] = new_blen
    json_bytes = json.dumps(js, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
    json_pad = (-len(json_bytes)) % 4
    json_bytes += b' ' * json_pad
    total_len = 20 + len(json_bytes) + 8 + len(bin_data)
    out = bytearray()
    out.extend(b'glTF')
    out.extend(struct.pack('<II', 2, total_len))
    out.extend(struct.pack('<II', len(json_bytes), 0x4E4F534A))
    out.extend(json_bytes)
    out.extend(struct.pack('<II', len(bin_data), 0x004E4942))
    out.extend(bin_data)

    assert struct.unpack_from('<I', out, 8)[0] == len(out)
    return {
        'name': path.name,
        'depth_before': round(ymax - ymin, 4),
        'depth_after': round(float(new_pos[:, 1].max() - new_pos[:, 1].min()), 4),
        'width': round(xmax - xmin, 4),
        'height': round(zmax - zmin, 4),
        'verts': len(pos),
        'tris': len(idx),
        'normal_dot': round(dot, 3),
        'bytes_before': len(raw),
        'bytes_after': len(out),
        'data': bytes(out),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dir', default='public/models')
    ap.add_argument('--amp', type=float, default=0.055)
    ap.add_argument('--relief', type=float, default=0.12)
    ap.add_argument('--write', action='store_true', help='实际回写（默认只做干跑分析）')
    args = ap.parse_args()
    d = Path(args.dir)
    for p in sorted(d.glob('*.glb')):
        r = process(p, args.amp, args.relief)
        pct = 100 * (r['depth_after'] / r['depth_before'] - 1)
        print(f"{r['name']:14s} depth {r['depth_before']:.3f} -> {r['depth_after']:.3f} (+{pct:.1f}%) "
              f"W/H {r['width']:.3f}/{r['height']:.3f} unchanged, verts {r['verts']}, tris {r['tris']}, "
              f"normal_dot={r['normal_dot']}, bytes {r['bytes_before']} -> {r['bytes_after']}")
        if args.write:
            p.write_bytes(r['data'])
    print('WRITE_MODE =', args.write)


if __name__ == '__main__':
    main()
