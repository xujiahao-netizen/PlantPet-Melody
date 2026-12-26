#!/usr/bin/env python3
"""
模型贴图瘦身：把 public/models/*.glb 里 4096×4096 的 PBR 贴图降到 1024（baseColor）/ 512（normal / metallicRoughness），
其余数据（几何体、accessor、材质、蒙皮、节点）逐字节保持不变，仅重建 BIN 里图片 bufferView 的偏移。

原因：8 只 GLB 约 50MB/只、每只 3 张 4096² PNG，桌面漫游 / 草坪花园同时加载 8 只时需要同时解码 24 张 4K 贴图
（RGBA 约 1.6GB），在内存偏紧时 blob 贴图解码会失败，模型退化成白色无贴图；降采样后总量不到原来的 1/10，
贴图解码稳定、启动更快、内存占用明显下降。

用法：python scripts/optimize_models.py [models_dir]
"""
import io
import json
import os
import shutil
import struct
import sys

from PIL import Image

GLB_MAGIC = 0x46546C67
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942


def read_glb(path: str):
    data = open(path, "rb").read()
    magic, version, length = struct.unpack_from("<III", data, 0)
    assert magic == GLB_MAGIC and version == 2, f"not a glb2: {path}"
    off = 12
    jlen, jtype = struct.unpack_from("<II", data, off)
    assert jtype == CHUNK_JSON
    js = json.loads(data[off + 8 : off + 8 + jlen].decode("utf-8"))
    off += 8 + jlen
    bin_data = b""
    if off < length:
        blen, btype = struct.unpack_from("<II", data, off)
        assert btype == CHUNK_BIN
        bin_data = data[off + 8 : off + 8 + blen]
    return js, bin_data


def write_glb(path: str, js: dict, bin_data: bytes):
    bb = bytes(bin_data) + b"\x00" * ((4 - len(bin_data) % 4) % 4)
    if js.get("buffers"):
        js["buffers"][0]["byteLength"] = len(bb)
    jb = json.dumps(js, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    jb += b" " * ((4 - len(jb) % 4) % 4)
    total = 12 + 8 + len(jb) + 8 + len(bb)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", GLB_MAGIC, 2, total))
        f.write(struct.pack("<II", len(jb), CHUNK_JSON))
        f.write(jb)
        f.write(struct.pack("<II", len(bb), CHUNK_BIN))
        f.write(bb)


def image_roles(js: dict) -> dict:
    """image source 索引 -> 用途（决定目标分辨率）"""
    roles = {}
    texs = js.get("textures", [])

    def mark(tex_info, role):
        if not isinstance(tex_info, dict):
            return
        ti = tex_info.get("index")
        if isinstance(ti, int) and 0 <= ti < len(texs):
            src = texs[ti].get("source")
            if isinstance(src, int):
                roles.setdefault(src, role)

    for m in js.get("materials", []):
        pbr = m.get("pbrMetallicRoughness", {})
        mark(pbr.get("baseColorTexture"), "base")
        mark(pbr.get("metallicRoughnessTexture"), "mr")
        mark(m.get("normalTexture"), "normal")
        mark(m.get("occlusionTexture"), "ao")
        mark(m.get("emissiveTexture"), "emissive")
    return roles


def target_size(role: str) -> int:
    return 1024 if role == "base" else 512


def resize_png(raw: bytes, max_side: int):
    im = Image.open(io.BytesIO(raw))
    w, h = im.size
    scale = min(1.0, max_side / max(w, h))
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
    im2 = im.convert("RGBA" if has_alpha else "RGB")
    if (nw, nh) != (w, h):
        im2 = im2.resize((nw, nh), Image.LANCZOS)
    out = io.BytesIO()
    im2.save(out, format="PNG", optimize=True)
    return out.getvalue(), (w, h), (nw, nh)


def optimize_one(src: str, dst: str):
    js, bin_data = read_glb(src)
    roles = image_roles(js)
    images = js.get("images", [])
    bvs = js.get("bufferViews", [])
    # image bufferView 索引 -> 新字节
    new_img_bytes = {}
    report = []
    for idx, img in enumerate(images):
        bvi = img.get("bufferView")
        if not isinstance(bvi, int):
            report.append(f"img{idx}: 无 bufferView，跳过")
            continue
        bv = bvs[bvi]
        off = bv.get("byteOffset", 0)
        raw = bin_data[off : off + bv["byteLength"]]
        role = roles.get(idx, "other")
        max_side = target_size(role)
        mime = img.get("mimeType", "image/png")
        if mime != "image/png":
            report.append(f"img{idx}({role}): {mime} 暂不处理")
            continue
        try:
            data, old, new = resize_png(raw, max_side)
        except Exception as e:  # noqa: BLE001
            report.append(f"img{idx}({role}): 解码失败 {e}，保持原图")
            continue
        new_img_bytes[bvi] = data
        report.append(f"img{idx}({role}) {old[0]}x{old[1]}→{new[0]}x{new[1]} {len(raw)//1024}KB→{len(data)//1024}KB")

    if not new_img_bytes:
        shutil.copyfile(src, dst)
        return report, os.path.getsize(src), os.path.getsize(dst)

    # 重建 BIN：按原顺序复制所有 bufferView（图片用新数据），4 字节对齐
    out = bytearray()
    for bvi, bv in enumerate(bvs):
        if "byteOffset" not in bv and "byteLength" in bv and bvi == 0:
            pass
        off = bv.get("byteOffset", 0)
        ln = bv["byteLength"]
        chunk = new_img_bytes.get(bvi)
        if chunk is None:
            chunk = bin_data[off : off + ln]
        pad = (4 - len(out) % 4) % 4
        if pad:
            out.extend(b"\x00" * pad)
        bv["byteOffset"] = len(out)
        bv["byteLength"] = len(chunk)
        out.extend(chunk)
    if js.get("buffers"):
        js["buffers"][0]["byteLength"] = len(out)
    write_glb(dst, js, bytes(out))
    return report, os.path.getsize(src), os.path.getsize(dst)


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    src_dir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, "public", "models")
    backup_dir = os.path.join(root, "_models_original")
    os.makedirs(backup_dir, exist_ok=True)
    total_in = total_out = 0
    for name in sorted(os.listdir(src_dir)):
        if not name.lower().endswith(".glb"):
            continue
        src = os.path.join(src_dir, name)
        bak = os.path.join(backup_dir, name)
        if not os.path.exists(bak):
            shutil.copyfile(src, bak)
        tmp = src + ".opt.tmp"
        rep, a, b = optimize_one(bak, tmp)
        os.replace(tmp, src)
        total_in += a
        total_out += b
        print(f"{name}: {a/1048576:.1f}MB → {b/1048576:.1f}MB | " + " ; ".join(rep))
    print(f"TOTAL: {total_in/1048576:.1f}MB → {total_out/1048576:.1f}MB")


if __name__ == "__main__":
    main()
