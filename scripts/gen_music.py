#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
植语 · 内置治愈曲单生成器
--------------------------
纯 numpy 程序化编曲 + 物理建模/加法合成 + FFT 卷积混响，输出 36 首
原创免版税治愈纯音乐（MP3 96kbps 44.1kHz 立体声）与 manifest.json。

用法：
    python scripts/gen_music.py            # 生成全部 36 首
    python scripts/gen_music.py --only 1   # 只生成第 1 首（调试）
输出目录：seed/music/ 与 seed/manifest.json

依赖：numpy、lameenc
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from dataclasses import dataclass, field

import numpy as np

try:
    import lameenc
except ImportError:  # pragma: no cover
    lameenc = None

SR = 44100
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "seed", "music")
MANIFEST = os.path.join(ROOT, "seed", "manifest.json")

# ---------------------------------------------------------------------------
# 基础音乐工具
# ---------------------------------------------------------------------------

# 音阶（半音间隔）
SCALES = {
    "major":        [0, 2, 4, 5, 7, 9, 11],
    "minor":        [0, 2, 3, 5, 7, 8, 10],
    "major_pent":   [0, 2, 4, 7, 9],
    "minor_pent":   [0, 3, 5, 7, 10],
    "lydian":       [0, 2, 4, 6, 7, 9, 11],
    "dorian":       [0, 2, 3, 5, 7, 9, 10],
}
# 伴奏和声始终用七声音阶（五声音阶只用于旋律）
HARMONY_OF = {
    "major": "major", "minor": "minor", "master": "major",
    "major_pent": "major", "minor_pent": "minor",
    "lydian": "lydian", "dorian": "dorian",
}

# 和弦进行（以七声音阶的“音级序号”表示：0=I, 1=ii, ...）
PROGRESSIONS = {
    "P1": [0, 4, 5, 3],  # I  V  vi IV
    "P2": [0, 5, 3, 4],  # I  vi IV V
    "P3": [0, 3, 5, 4],  # I  IV vi V
    "P4": [3, 0, 4, 5],  # IV I  V  vi
    "P5": [0, 2, 5, 3],  # I  iii vi IV
    "P6": [0, 5, 1, 4],  # I  vi ii V
    "P7": [5, 3, 0, 4],  # vi IV I  V
    "P8": [0, 3, 0, 4],  # I  IV I  V
    "P9": [0, 5, 2, 4],  # I  vi iii V
    "Pw": [0, 3, 4, 0],  # 圆舞曲感 I IV V I
}


def midi_to_hz(m: float) -> float:
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))


def scale_degree_to_midi(root: int, scale_name: str, deg: int) -> int:
    """把任意整数音级映射到 MIDI（支持负数和跨八度）。"""
    sc = SCALES[scale_name]
    L = len(sc)
    o, i = divmod(deg, L)
    return root + 12 * o + sc[i]


def harmony_chord_midis(root: int, scale_name: str, deg: int, octave_shift: int = 0) -> list[int]:
    """在七声音阶上叠三度构造三和弦（含可选的七音色彩由调用方决定）。"""
    out = []
    for k in (0, 2, 4):
        out.append(scale_degree_to_midi(root, scale_name, deg + k) + 12 * octave_shift)
    return out


def chord_pitch_classes(root: int, harmony_name: str, deg: int) -> set[int]:
    return {m % 12 for m in harmony_chord_midis(root, harmony_name, deg)}


# ---------------------------------------------------------------------------
# 合成音色（单音渲染，返回 float32 mono 数组）
# ---------------------------------------------------------------------------

def _fade_tail(out: np.ndarray, release_s: float) -> np.ndarray:
    nr = min(int(release_s * SR), len(out))
    if nr > 1:
        out[-nr:] *= np.linspace(1.0, 0.0, nr) ** 1.6
    return out


def _attack(out: np.ndarray, attack_s: float) -> np.ndarray:
    na = min(int(attack_s * SR), len(out))
    if na > 1:
        out[:na] *= np.linspace(0.0, 1.0, na) ** 1.2
    return out


def voice_piano(freq: float, dur: float, vel: float, rng: np.random.Generator, bright: float = 0.85) -> np.ndarray:
    """毛毡钢琴：柔和泛音 + 较快高次衰减 + 少量击弦噪声。"""
    total = min(max(dur + 0.9, 0.5), dur + 2.5)
    n = int(total * SR)
    t = np.arange(n) / SR
    out = np.zeros(n, dtype=np.float64)
    base_tau = 2.0 * (261.0 / max(freq, 60.0)) ** 0.35
    for k in range(1, 12):
        fk = freq * k * (1.0 + 0.00033 * k * k)
        if fk > 8500:
            break
        a = (1.0 / (k ** (2.1 - 0.55 * bright))) * (0.55 + 0.45 * vel)
        tau = base_tau / (1.0 + 0.5 * (k - 1))
        ph = rng.uniform(0, 0.25)
        out += a * np.sin(2 * np.pi * fk * t + ph) * np.exp(-t / tau)
    out = _attack(out, 0.007)
    nn = min(n, int(0.02 * SR))
    if nn > 1:
        out[:nn] += 0.028 * vel * rng.standard_normal(nn) * np.exp(-np.arange(nn) / (0.004 * SR))
    # 轻微琴体共鸣（低八度暖声）
    out += 0.12 * np.sin(2 * np.pi * freq * t) * np.exp(-t / (base_tau * 1.1))
    out = _fade_tail(out, 0.38)
    return (out * vel * 0.62).astype(np.float32)


def voice_musicbox(freq: float, dur: float, vel: float, rng: np.random.Generator, bright: float = 0.9) -> np.ndarray:
    """八音盒：明亮金属梳齿泛音，高次分音衰减更快。"""
    total = min(max(dur + 0.5, 0.4), 3.2)
    n = int(total * SR)
    t = np.arange(n) / SR
    out = np.zeros(n, dtype=np.float64)
    partials = [(1.0, 1.0, 1.0), (2.0, 0.34, 1.7), (3.01, 0.16, 2.3), (4.12, 0.10, 3.0),
                (5.43, 0.055, 3.8), (6.8, 0.03, 4.6), (8.2, 0.015, 5.4)]
    base_tau = 0.9 * (523.0 / max(freq, 200.0)) ** 0.28
    for k, a, d in partials:
        fk = freq * k
        if fk > 12000:
            break
        out += (a * (0.55 + 0.45 * bright)) * np.sin(2 * np.pi * fk * t + rng.uniform(0, 0.2)) * np.exp(-t * d / base_tau)
    # 极轻的钢丝“叮”声
    ping = min(n, int(0.03 * SR))
    if ping > 1:
        out[:ping] += 0.03 * vel * np.sin(2 * np.pi * freq * 4 * np.arange(ping) / SR) * np.exp(-np.arange(ping) / (0.005 * SR))
    out = _attack(out, 0.0025)
    out = _fade_tail(out, 0.25)
    return (out * vel * 0.52).astype(np.float32)


def voice_guitar(freq: float, dur: float, vel: float, rng: np.random.Generator, bright: float = 0.8) -> np.ndarray:
    """尼龙吉他拨弦：递减泛音 + 拨片噪声。"""
    total = min(max(dur + 1.4, 0.6), dur + 3.5)
    n = int(total * SR)
    t = np.arange(n) / SR
    out = np.zeros(n, dtype=np.float64)
    base_tau = 1.55 * (196.0 / max(freq, 80.0)) ** 0.3
    for k in range(1, 13):
        fk = freq * k * (1.0 + 0.00012 * k * k)
        if fk > 9000:
            break
        a = (1.0 / (k ** (1.45 - 0.25 * bright))) * (0.6 + 0.4 * vel)
        tau = base_tau / (1.0 + 0.38 * (k - 1))
        out += a * np.sin(2 * np.pi * fk * t + 0.05 * k) * np.exp(-t / tau)
    out = _attack(out, 0.003)
    nn = min(n, int(0.018 * SR))
    if nn > 1:
        out[:nn] += 0.05 * vel * rng.standard_normal(nn) * np.exp(-np.arange(nn) / (0.003 * SR))
    out = _fade_tail(out, 0.5)
    return (out * vel * 0.42).astype(np.float32)


def voice_guzheng(freq: float, dur: float, vel: float, rng: np.random.Generator, bright: float = 0.9) -> np.ndarray:
    """古筝：明亮拨弦 + 按音揉弦（频率调制）。"""
    total = min(max(dur + 1.2, 0.6), dur + 3.0)
    n = int(total * SR)
    t = np.arange(n) / SR
    # 频率轨迹：起音略微偏高 + 延迟出现的揉弦
    vib_env = np.clip((t - 0.22) / 0.5, 0.0, 1.0) * np.exp(-t / 2.2)
    f_t = freq * (1.0 + 0.003 * np.exp(-t / 0.04) + 0.0042 * vib_env * np.sin(2 * np.pi * 5.6 * t))
    phase = 2 * np.pi * np.cumsum(f_t) / SR
    out = np.zeros(n, dtype=np.float64)
    base_tau = 1.9 * (330.0 / max(freq, 120.0)) ** 0.3
    for k in range(1, 15):
        fk = freq * k
        if fk > 11000:
            break
        a = (1.0 / (k ** (1.15 - 0.2 * bright)))
        tau = base_tau / (1.0 + 0.24 * (k - 1))
        out += a * np.sin(k * phase + 0.07 * k) * np.exp(-t / tau)
    out = _attack(out, 0.002)
    nn = min(n, int(0.015 * SR))
    if nn > 1:
        out[:nn] += 0.045 * vel * rng.standard_normal(nn) * np.exp(-np.arange(nn) / (0.0025 * SR))
    out = _fade_tail(out, 0.4)
    return (out * vel * 0.34).astype(np.float32)


def _fft_band_noise(n: int, center: float, bw: float, rng: np.random.Generator) -> np.ndarray:
    """频域高斯带通白噪声（长度 n，能量归一）。"""
    white = rng.standard_normal(n)
    spec = np.fft.rfft(white)
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    mask = np.exp(-0.5 * ((freqs - center) / max(bw, 20.0)) ** 2)
    mask += 0.25 * np.exp(-0.5 * ((freqs - center * 2.1) / max(bw * 1.8, 40.0)) ** 2)
    out = np.fft.irfft(spec * mask, n=n)
    m = np.max(np.abs(out)) or 1.0
    return out / m


def voice_flute(freq: float, dur: float, vel: float, rng: np.random.Generator, bright: float = 0.8) -> np.ndarray:
    """竹笛/长笛：正弦为主 + 气声 + 延迟颤音。"""
    total = max(dur, 0.25) + 0.22
    n = int(total * SR)
    t = np.arange(n) / SR
    vib_env = np.clip((t - 0.16) / 0.45, 0.0, 1.0)
    f_t = freq * (1.0 + 0.0028 * vib_env * np.sin(2 * np.pi * 4.8 * t + 0.3))
    phase = 2 * np.pi * np.cumsum(f_t) / SR
    tone = np.sin(phase) + 0.24 * (0.5 + 0.5 * bright) * np.sin(2 * phase + 0.4) + 0.07 * np.sin(3 * phase + 0.9)
    breath = _fft_band_noise(n, freq * 2.0, freq * 0.75, rng)
    env = np.ones(n)
    env = _attack_curve(env, 0.085)
    env = _fade_curve(env, 0.18)
    # 起音瞬间的气息“吹拂”
    chiff = np.exp(-t / 0.045) * 0.18
    out = tone * env + breath * (0.085 * env + chiff * 0.5)
    return (out * vel * 0.5).astype(np.float32)


def _attack_curve(env: np.ndarray, attack_s: float) -> np.ndarray:
    na = min(int(attack_s * SR), len(env))
    if na > 1:
        env[:na] *= (0.5 - 0.5 * np.cos(np.linspace(0, np.pi, na)))
    return env


def _fade_curve(env: np.ndarray, release_s: float) -> np.ndarray:
    nr = min(int(release_s * SR), len(env))
    if nr > 1:
        env[-nr:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, nr)))
    return env


def voice_violin(freq: float, dur: float, vel: float, rng: np.random.Generator, bright: float = 0.85) -> np.ndarray:
    """小提琴（柔弦乐）：锯齿泛音 + 共振峰 + 延迟颤音。"""
    total = max(dur, 0.3) + 0.3
    n = int(total * SR)
    t = np.arange(n) / SR
    vib_env = np.clip((t - 0.18) / 0.5, 0.0, 1.0)
    f_t = freq * (1.0 + 0.0052 * vib_env * np.sin(2 * np.pi * 5.3 * t + rng.uniform(0, 1)))
    phase = 2 * np.pi * np.cumsum(f_t) / SR
    out = np.zeros(n, dtype=np.float64)
    for k in range(1, 16):
        fk = freq * k
        if fk > 10000:
            break
        a = 1.0 / (k ** (1.55 - 0.35 * bright))
        # 琴体共振峰（约 1.8k 与 3k）
        a *= 1.0 + 0.6 * np.exp(-((fk - 1900.0) / 1000.0) ** 2) + 0.3 * np.exp(-((fk - 3200.0) / 1300.0) ** 2)
        out += a * np.sin(k * phase + 0.13 * k)
    env = np.ones(n)
    env = _attack_curve(env, 0.15)
    env = _fade_curve(env, 0.25)
    bow = _fft_band_noise(n, 2600.0, 1400.0, rng) * 0.018
    out = (out + bow) * env
    return (out * vel * 0.26).astype(np.float32)


def voice_erhu(freq: float, dur: float, vel: float, rng: np.random.Generator, bright: float = 0.9) -> np.ndarray:
    """二胡：鼻音感强的弓弦音色，颤音更明显、带轻微滑音。"""
    total = max(dur, 0.3) + 0.28
    n = int(total * SR)
    t = np.arange(n) / SR
    vib_env = np.clip((t - 0.12) / 0.35, 0.0, 1.0)
    slide = 1.0 - 0.018 * np.exp(-t / 0.05)  # 起音由低半音滑上
    f_t = freq * slide * (1.0 + 0.007 * vib_env * np.sin(2 * np.pi * 6.0 * t))
    phase = 2 * np.pi * np.cumsum(f_t) / SR
    out = np.zeros(n, dtype=np.float64)
    for k in range(1, 14):
        fk = freq * k
        if fk > 9500:
            break
        a = 1.0 / (k ** (1.25 - 0.25 * bright))
        # 二胡特有的鼻音共振（约 1.2k / 2.6k）
        a *= 1.0 + 1.1 * np.exp(-((fk - 1250.0) / 520.0) ** 2) + 0.55 * np.exp(-((fk - 2700.0) / 800.0) ** 2)
        out += a * np.sin(k * phase + 0.21 * k)
    env = np.ones(n)
    env = _attack_curve(env, 0.09)
    env = _fade_curve(env, 0.22)
    bow = _fft_band_noise(n, 2000.0, 1000.0, rng) * 0.022
    out = (out + bow) * env
    return (out * vel * 0.2).astype(np.float32)


def voice_pad(freq: float, dur: float, vel: float, rng: np.random.Generator, bright: float = 0.4) -> np.ndarray:
    """氛围铺底：多 perseg 失谐柔和泛音 + 慢起慢落。"""
    total = dur + 1.9
    n = int(total * SR)
    t = np.arange(n) / SR
    out = np.zeros(n, dtype=np.float64)
    for det in (-0.0025, 0.0, 0.0028):
        f = freq * (1.0 + det)
        ph = 2 * np.pi * f * t + rng.uniform(0, 2)
        out += np.sin(ph) + 0.22 * np.sin(2 * ph + 0.7) + (0.10 + 0.16 * bright) * np.sin(3 * ph + 1.4)
        if bright > 0.5:
            out += 0.05 * np.sin(4 * ph + 2.1)
    out /= 3.0
    env = np.ones(n)
    env = _attack_curve(env, min(1.1, max(0.35, dur * 0.35)))
    env = _fade_curve(env, 1.5)
    return (out * env * vel * 0.38).astype(np.float32)


# 音色名 -> 函数/响度说明（voice 直接返回接近成品电平的样本）
VOICES = {
    "piano": voice_piano,
    "musicbox": voice_musicbox,
    "guitar": voice_guitar,
    "guzheng": voice_guzheng,
    "flute": voice_flute,
    "violin": voice_violin,
    "erhu": voice_erhu,
    "pad": voice_pad,
}

# 轨道响度微调（各音色自然电平不同）
VOICE_GAIN = {
    "piano": 1.0, "musicbox": 1.0, "guitar": 1.0, "guzheng": 1.0,
    "flute": 1.0, "violin": 1.0, "erhu": 1.0, "pad": 1.0,
}


# ---------------------------------------------------------------------------
# 混响（FFT 卷积）+ 织体噪声
# ---------------------------------------------------------------------------

def _lowpass_spectrum(x: np.ndarray, cutoff: float) -> np.ndarray:
    spec = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(len(x), 1.0 / SR)
    mask = 1.0 / (1.0 + (freqs / cutoff) ** 2.0)
    return np.fft.irfft(spec * mask, n=len(x))


def make_ir(rng: np.random.Generator, rt60: float = 2.2, damp: float = 3200.0) -> np.ndarray:
    n = int(rt60 * 1.15 * SR)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    noise = _lowpass_spectrum(noise, damp)
    env = np.exp(-6.9078 * t / rt60)
    ir = noise * env
    pre = int(0.022 * SR)
    ir[:pre] = 0.0
    # 额外的高频滚降（空气感）
    ir = _lowpass_spectrum(ir, damp * 0.9)
    power = np.sqrt(np.sum(ir ** 2)) or 1.0
    return (ir / power).astype(np.float32)


def fft_convolve(x: np.ndarray, h: np.ndarray, out_len: int) -> np.ndarray:
    n = len(x) + len(h) - 1
    nfft = 1 << (n - 1).bit_length()
    X = np.fft.rfft(x, nfft)
    H = np.fft.rfft(h, nfft)
    y = np.fft.irfft(X * H, nfft)[:out_len]
    return y.astype(np.float32)


def make_texture(kind: str, n: int, rng: np.random.Generator) -> np.ndarray:
    """环境织体（立体声，低电平）：rain / ocean / wind / fire? 返回 (n,2)。"""
    t = np.arange(n) / SR
    if kind == "rain":
        out = np.zeros((n, 2), dtype=np.float32)
        for ch in range(2):
            w = rng.standard_normal(n)
            w = _lowpass_spectrum(w, 3800.0)
            w2 = _lowpass_spectrum(rng.standard_normal(n), 700.0)
            amp = 0.55 + 0.25 * np.sin(2 * np.pi * 0.11 * t + ch) + 0.2 * np.sin(2 * np.pi * 0.037 * t + 1 + ch)
            out[:, ch] = (w * 0.65 + w2 * 1.0) * amp
        out /= (np.max(np.abs(out)) or 1.0)
        return out * 0.05
    if kind == "ocean":
        out = np.zeros((n, 2), dtype=np.float32)
        for ch in range(2):
            w = _lowpass_spectrum(rng.standard_normal(n), 480.0)
            w = _lowpass_spectrum(w, 420.0)
            swell = 0.35 + 0.65 * (0.5 + 0.5 * np.sin(2 * np.pi * 0.075 * t + 0.4 * ch - 0.6)) ** 1.6
            out[:, ch] = w * swell
        out /= (np.max(np.abs(out)) or 1.0)
        return out * 0.085
    if kind == "wind":
        out = np.zeros((n, 2), dtype=np.float32)
        for ch in range(2):
            w = _lowpass_spectrum(rng.standard_normal(n), 650.0)
            w = _lowpass_spectrum(w, 380.0)
            amp = 0.5 + 0.5 * (0.5 + 0.5 * np.sin(2 * np.pi * 0.052 * t + ch * 1.3)) * (0.7 + 0.3 * np.sin(2 * np.pi * 0.021 * t))
            out[:, ch] = w * amp
        out /= (np.max(np.abs(out)) or 1.0)
        return out * 0.07
    if kind == "fire":
        out = np.zeros((n, 2), dtype=np.float32)
        base = _lowpass_spectrum(rng.standard_normal(n), 320.0)
        base /= (np.max(np.abs(base)) or 1.0)
        for ch in range(2):
            crack = np.zeros(n)
            for _ in range(max(3, n // (SR * 2))):
                pos = rng.integers(0, max(1, n - 400))
                ln = rng.integers(60, 400)
                crack[pos:pos + ln] += rng.standard_normal(ln) * np.exp(-np.arange(ln) / (ln * 0.18))
            crack = _lowpass_spectrum(crack, 5200.0)
            crack /= (np.max(np.abs(crack)) or 1.0)
            out[:, ch] = base * 0.75 + crack * 0.3
        out /= (np.max(np.abs(out)) or 1.0)
        return out * 0.055
    return np.zeros((n, 2), dtype=np.float32)


# ---------------------------------------------------------------------------
# 编曲事件结构
# ---------------------------------------------------------------------------

@dataclass
class Note:
    t: float          # 起始秒
    dur: float        # 持续秒
    midi: int
    vel: float
    voice: str
    pan: float = 0.0  # -1 ~ 1


@dataclass
class TrackSpec:
    slug: str
    title: str
    subtitle: str
    instrument: str       # 应用内的 Instrument 枚举
    style: str            # 编曲风格：piano / musicbox / waltz / guitar / guzheng / flute / violin / erhu / ambient
    mode: str             # 旋律音阶模式（SCALES key）
    root: int             # 主音 MIDI（C4=60）
    bpm: float
    beats_per_bar: int = 4
    bars: int = 12
    prog: str = "P1"
    texture: str = ""     # rain / ocean / wind / fire
    bright: float = 0.82
    wet: float = 0.26
    octave: int = 0       # 旋律八度偏移（相对根音）
    mood: list[str] = field(default_factory=list)
    scenes: list[str] = field(default_factory=list)
    reasons: list[str] = field(default_factory=list)
    total: float = 8.8
    energy: float = 0.32
    valence: float = 0.68
    seed: int = 0


def human(rng: np.random.Generator, sigma: float = 0.011) -> float:
    return float(rng.normal(0.0, sigma))


def vel_human(rng: np.random.Generator, v: float, amt: float = 0.08) -> float:
    return float(np.clip(v * (1.0 + rng.normal(0, amt)), 0.08, 0.95))


def rhythm_for_bar(rng: np.random.Generator, beats: int, final: bool = False) -> list[tuple[float, float]]:
    """返回一小节的节奏 [(offset_beats, dur_beats)]。"""
    if beats == 3:
        pool = [
            [(0, 1), (1, 1), (2, 1)],
            [(0, 1.5), (1.5, 1.5)],
            [(0, 1), (1, 0.5), (1.5, 0.5), (2, 1)],
            [(0, 2), (2, 1)],
            [(0, 0.5), (0.5, 0.5), (1, 1), (2, 1)],
        ]
        pat = pool[int(rng.integers(0, len(pool)))]
    else:
        pool = [
            [(0, 1), (1, 1), (2, 2)],
            [(0, 1), (1, 0.5), (1.5, 0.5), (2, 1), (3, 1)],
            [(0, 2), (2, 1), (3, 1)],
            [(0, 1), (1, 1), (2, 1), (3, 1)],
            [(0, 0.5), (0.5, 0.5), (1, 1), (2, 1.5), (3.5, 0.5)],
            [(0, 1.5), (1.5, 0.5), (2, 2)],
            [(0, 1), (1, 0.5), (1.5, 0.5), (2, 0.5), (2.5, 0.5), (3, 1)],
            [(0, 0.75), (0.75, 0.75), (1.5, 0.5), (2, 1), (3, 1)],
            [(0, 2.5), (2.5, 0.5), (3, 1)],
        ]
        pat = pool[int(rng.integers(0, len(pool)))]
    if final:
        # 结尾小节：最后一音拉长，落回主和弦音
        pat = pat[:-1] + [(pat[-1][0], max(pat[-1][1], beats - pat[-1][0]))]
    return pat


def compose_melody(
    rng: np.random.Generator,
    spec: TrackSpec,
    harmony_scale: str,
    prog: list[int],
    bars: int,
    beats_per_bar: int,
    start_deg: int,
    voice: str,
    base_vel: float,
    base_t: float,
    pan: float = 0.1,
    octave_semitones: int = 12,
    allow_leap: bool = True,
    final_bar: bool = True,
) -> list[Note]:
    """生成一条 4 小节左右的旋律乐句并返回音符（秒）。"""
    out: list[Note] = []
    sec_per_beat = 60.0 / spec.bpm
    mel_scale = spec.mode
    deg = start_deg
    deg_min, deg_max = -2, len(SCALES[mel_scale]) * 2 + 1
    for b in range(bars):
        chord_deg = prog[b % len(prog)]
        chord_pcs = chord_pitch_classes(spec.root, harmony_scale, chord_deg)
        pat = rhythm_for_bar(rng, beats_per_bar, final=(final_bar and b == bars - 1))
        for idx, (off, durb) in enumerate(pat):
            abs_beat_in_bar = off
            strong = (abs(0.5 + abs_beat_in_bar) % 2 == 0) or (beats_per_bar == 3 and abs_beat_in_bar == 0) or (beats_per_bar == 4 and abs_beat_in_bar in (0, 2))
            frac = (0.5 + abs_beat_in_bar) % 1.0 < 0.06 or abs((0.5 + abs_beat_in_bar) % 1.0 - 0.5) < 0.06
            strong = strong or not frac
            is_last = (b == bars - 1 and idx == len(pat) - 1)
            if is_last:
                # 收束到主音或五音（就近）
                target_deg = chord_deg
                candidates = [deg + d for d in range(-4, 5)]
                def fits(d):
                    m = scale_degree_to_midi(spec.root, mel_scale, d)
                    return (m % 12) in chord_pcs or chord_deg == 0 and d % len(SCALES[mel_scale]) == 0
                good = [d for d in candidates if fits(d)]
                if good:
                    deg = min(good, key=lambda d: (abs(d - deg), abs(d - start_deg)))
                else:
                    deg = start_deg
            else:
                if strong:
                    near_chord = [deg + d for d in range(-2, 3)]
                    good = [d for d in near_chord if (scale_degree_to_midi(spec.root, mel_scale, d) % 12) in chord_pcs]
                    if good and rng.random() < 0.72:
                        deg = int(good[int(rng.integers(0, len(good)))])
                    else:
                        deg = deg + int(rng.choice([-2, -1, 0, 1, 2], p=[0.08, 0.22, 0.24, 0.34, 0.12]))
                else:
                    step = int(rng.choice([-2, -1, 0, 1, 2], p=[0.10, 0.30, 0.20, 0.30, 0.10]))
                    if not allow_leap and abs(step) == 2:
                        step = int(np.sign(step))
                    deg = deg + step
                # 音域回卷
                while deg < deg_min:
                    deg += len(SCALES[mel_scale])
                while deg > deg_max:
                    deg -= len(SCALES[mel_scale])
            midi = scale_degree_to_midi(spec.root, mel_scale, deg) + octave_semitones
            dur_s = max(0.16, durb * sec_per_beat * 0.98)
            t_start = base_t + (b * beats_per_bar + off) * sec_per_beat + human(rng, 0.009)
            out.append(Note(t=max(0.0, t_start), dur=dur_s, midi=midi, vel=vel_human(rng, base_vel), voice=voice, pan=pan))
    return out


def _vary_phrase(rng: np.random.Generator, notes: list[Note], step_beats: float, t_off: float,
                 vel_mul: float = 0.95, pitch_var: int = 2) -> list[Note]:
    out = []
    for n in notes:
        midi = n.midi + int(rng.choice([-pitch_var, pitch_var, 0, 0, 0, 0]))
        out.append(Note(n.t + t_off, n.dur, midi, n.vel * vel_mul * float(rng.uniform(0.94, 1.03)),
                        n.voice, n.pan))
    return out


def melody_block(spec: TrackSpec, rng: np.random.Generator, harmony_scale: str, prog_len: int, bars: int, beats_per_bar: int,
                 start_deg: int, voice: str, vel: float, base_t: float, pan: float, octave_semitones: int,
                 repeat: bool = True, allow_leap: bool = True) -> tuple[list[Note], float]:
    """生成 A A' B A'' 结构的乐句组（每段 4 小节；支持 12 / 16 小节）。"""
    beat_s = 60.0 / spec.bpm
    notes: list[Note] = []
    sec = min(4, bars)

    def gen_phrase(t0: float, deg0: int, v_mul: float, bar0: int, sec_bars: int, cadence: bool = True) -> list[Note]:
        prog_list = [prog_pick(spec.prog, bar0 + i, sec_bars) for i in range(sec_bars)]
        return compose_melody(rng, spec, harmony_scale, prog_list, sec_bars, beats_per_bar, deg0,
                              voice, vel * v_mul, t0, pan, octave_semitones, allow_leap,
                              final_bar=cadence)

    off = sec * beats_per_bar * beat_s
    a_notes = gen_phrase(base_t, start_deg, 1.0, 0, sec)
    notes += a_notes
    bar = sec
    section_idx = 1
    while bar < bars:
        rem = min(sec, bars - bar)
        t0 = base_t + bar * beats_per_bar * beat_s
        if section_idx == 1 and repeat:
            notes += _vary_phrase(rng, [n for n in a_notes if n.t < base_t + rem * beats_per_bar * beat_s], sec, bar * beats_per_bar * beat_s)
        elif section_idx == 2:
            notes += gen_phrase(t0, start_deg + 2, 1.03, bar, rem)
        elif section_idx == 3 and repeat:
            notes += _vary_phrase(rng, [n for n in a_notes if n.t < base_t + rem * beats_per_bar * beat_s], sec, bar * beats_per_bar * beat_s, vel_mul=0.98, pitch_var=0)
        else:
            notes += gen_phrase(t0, start_deg + (1 if section_idx % 2 else 0), 0.95, bar, rem)
        bar += rem
        section_idx += 1
    end_t = base_t + bars * beats_per_bar * beat_s
    return notes, end_t


def prog_pick(prog_key: str, bar: int, _phrase_bars: int) -> int:
    prog = PROGRESSIONS[prog_key]
    return prog[bar % len(prog)]


# ---------------------------------------------------------------------------
# 各风格编曲
# ---------------------------------------------------------------------------

def comp_pad_chords(spec: TrackSpec, rng: np.random.Generator, harmony: str, bars: int, beats_per_bar: int,
                    octave_shift: int = -1, vel: float = 0.2) -> list[Note]:
    """整段铺底 pad：每小节一个和弦，慢起慢落。"""
    beat_s = 60.0 / spec.bpm
    notes = []
    for b in range(bars):
        chord_deg = prog_pick(spec.prog, b, bars)
        midis = harmony_chord_midis(spec.root, harmony, chord_deg, octave_shift)
        for m in midis:
            notes.append(Note(t=b * beats_per_bar * beat_s - 0.25, dur=beats_per_bar * beat_s + 0.35,
                              midi=m, vel=vel * rng.uniform(0.9, 1.08), voice="pad", pan=float(rng.uniform(-0.2, 0.2))))
    return notes


def comp_arpeggio(spec: TrackSpec, rng: np.random.Generator, harmony: str, bars: int, beats_per_bar: int,
                  voice: str, pattern: list[int], step: float, vel: float, octave_shift: int = -1,
                  pan_spread: float = 0.25) -> list[Note]:
    """分解和弦伴奏：pattern 为和弦音索引循环（0=根音,1=三音,2=五音,3=高根音,4=高三音,5=高五音）。"""
    beat_s = 60.0 / spec.bpm
    notes: list[Note] = []
    step_idx = 0
    steps_per_bar = int(round(beats_per_bar / step))
    for b in range(bars):
        chord_deg = prog_pick(spec.prog, b, bars)
        triad = harmony_chord_midis(spec.root, harmony, chord_deg, octave_shift)
        ext = triad + [triad[0] + 12, triad[1] + 12, triad[2] + 12]
        for s in range(steps_per_bar):
            idx = pattern[step_idx % len(pattern)]
            step_idx += 1
            midi = ext[idx % len(ext)]
            t = (b * beats_per_bar + s * step) * beat_s + human(rng, 0.013)
            if t < 0:
                t = 0.0
            notes.append(Note(t=t, dur=step * beat_s * 2.2, midi=midi,
                              vel=vel_human(rng, vel, 0.12), voice=voice,
                              pan=float(rng.uniform(-pan_spread, pan_spread))))
    return notes


def comp_bass_roots(spec: TrackSpec, rng: np.random.Generator, harmony: str, bars: int, beats_per_bar: int,
                    voice: str, vel: float, octave_shift: int = -1, hits=(0, 2)) -> list[Note]:
    beat_s = 60.0 / spec.bpm
    notes = []
    for b in range(bars):
        chord_deg = prog_pick(spec.prog, b, bars)
        root_m = harmony_chord_midis(spec.root, harmony, chord_deg, octave_shift)[0]
        for h in hits:
            if h >= beats_per_bar:
                continue
            notes.append(Note(t=b * beats_per_bar * beat_s + h * beat_s + human(rng, 0.008),
                              dur=1.9 * beat_s, midi=root_m, vel=vel_human(rng, vel), voice=voice, pan=0.0))
    return notes


def glissando(spec: TrackSpec, rng: np.random.Generator, start_beat: float, beats_per_bar: int, direction: int = 1,
              count: int = 8, base_deg: int = 0, octave_semitones: int = 12, vel: float = 0.24) -> list[Note]:
    """古筝刮奏：快速五声音阶上下行。"""
    beat_s = 60.0 / spec.bpm
    out = []
    for i in range(count):
        deg = base_deg + (i * direction if direction > 0 else -(count - i))
        midi = scale_degree_to_midi(spec.root, spec.mode, deg) + octave_semitones
        frac = i * (0.45 / max(1, count))  # 总长约 0.45 拍
        out.append(Note(t=start_beat * beat_s + frac * beat_s, dur=1.4, midi=midi,
                        vel=vel * (0.7 + 0.5 * i / max(1, count - 1) * (1 if direction > 0 else -1) + 0.3),
                        voice="guzheng", pan=float(0.35 * direction - 0.2)))
    return out


def arrange(spec: TrackSpec, rng: np.random.Generator) -> tuple[list[Note], int]:
    """根据风格生成全部事件，返回 (notes, 总时长秒)。"""
    harmony = HARMONY_OF[spec.mode]
    beat_s = 60.0 / spec.bpm
    bpb = spec.beats_per_bar
    bars = spec.bars
    total_s = bars * bpb * beat_s
    notes: list[Note] = []
    style = spec.style
    bright = spec.bright

    def mel(start_deg: int, voice: str, vel: float, pan: float, octave: int, allow_leap: bool = True) -> None:
        ns, _ = melody_block(spec, rng, harmony, len(PROGRESSIONS[spec.prog]), bars, bpb,
                             start_deg, voice, vel, 0.15, pan, octave, allow_leap=True)
        notes.extend(ns)

    mel_oct = spec.octave * 12

    if style == "piano":
        # 左手分解和弦 + 右手主旋律 + 轻柔 pad
        notes += comp_arpeggio(spec, rng, harmony, bars, bpb, "piano",
                               pattern=[0, 2, 1, 2, 3, 2, 1, 2] if bpb == 4 else [0, 1, 2, 3, 2, 1],
                               step=0.5, vel=0.26, octave_shift=-1, pan_spread=0.18)
        notes += comp_bass_roots(spec, rng, harmony, bars, bpb, "piano", vel=0.24, octave_shift=-2, hits=(0,))
        notes += comp_pad_chords(spec, rng, harmony, bars, bpb, octave_shift=-1, vel=0.12)
        mel(start_deg=4, voice="piano", vel=0.56, pan=0.08, octave=mel_oct + 12)

    elif style == "musicbox":
        notes += comp_pad_chords(spec, rng, harmony, bars, bpb, octave_shift=-1, vel=0.17)
        # 低音八音盒分解
        notes += comp_arpeggio(spec, rng, harmony, bars, bpb, "musicbox",
                               pattern=[0, 2, 1, 2] if bpb == 4 else [0, 1, 2, 1, 2, 1],
                               step=0.5 if bpb == 4 else 0.5, vel=0.22, octave_shift=-1, pan_spread=0.2)
        notes += comp_bass_roots(spec, rng, harmony, bars, bpb, "piano", vel=0.2, octave_shift=-2, hits=(0,))
        mel(start_deg=4, voice="musicbox", vel=0.52, pan=0.12, octave=mel_oct + 12)
        # 高八度轻点缀，像星光
        ns = [n for n in notes if n.voice == "musicbox" and n.midi >= spec.root + 24]
        # (不额外叠加，保持干净)

    elif style == "waltz":
        # 3/4 拍八音盒/钢琴圆舞曲
        notes += comp_pad_chords(spec, rng, harmony, bars, bpb, octave_shift=-1, vel=0.16)
        # 蓬-恰-恰：低音 + 两次分解和弦
        for b in range(bars):
            chord_deg = prog_pick(spec.prog, b, bars)
            triad = harmony_chord_midis(spec.root, harmony, chord_deg, -1)
            ext = triad + [triad[0] + 12, triad[1] + 12]
            b0 = b * bpb * beat_s
            notes.append(Note(t=b0 + human(rng), dur=2.6 * beat_s, midi=triad[0] - 12, vel=vel_human(rng, 0.28), voice="piano", pan=-0.05))
            for i, beat_off in enumerate((1, 2)):
                for j, idx in enumerate((0, 1, 2) if i == 0 else (1, 2, 0)):
                    notes.append(Note(t=b0 + (beat_off + j * 0.16) * beat_s + human(rng), dur=1.6 * beat_s,
                                      midi=ext[idx], vel=vel_human(rng, 0.20), voice="piano",
                                      pan=float(rng.uniform(-0.3, 0.3))))
        mel(start_deg=4, voice="musicbox", vel=0.52, pan=0.08, octave=mel_oct + 12)

    elif style == "guitar":
        # 指弹吉他：拇指低音 + 高音弦分解 + 主旋律
        notes += comp_pad_chords(spec, rng, harmony, bars, bpb, octave_shift=-1, vel=0.13)
        for b in range(bars):
            chord_deg = prog_pick(spec.prog, b, bars)
            triad = harmony_chord_midis(spec.root, harmony, chord_deg, -1)
            ext = triad + [triad[0] + 12, triad[1] + 12, triad[2] + 12, triad[0] + 24]
            b0 = b * bpb * beat_s
            # 低音：1、3 拍
            for hb, idx in ((0, 0), (2, 0)):
                notes.append(Note(t=b0 + hb * beat_s + human(rng, 0.01), dur=2.2 * beat_s,
                                  midi=ext[idx], vel=vel_human(rng, 0.34), voice="guitar", pan=-0.1))
            # 手指分解：八分音符
            for i in range(8):
                if i in (0, 4):
                    continue
                idx = [2, 1, 2, 3, 4, 2, 1, 5][i]
                notes.append(Note(t=b0 + i * 0.5 * beat_s + human(rng, 0.012), dur=1.8 * beat_s,
                                  midi=ext[idx % len(ext)], vel=vel_human(rng, 0.21), voice="guitar",
                                  pan=float(rng.uniform(-0.25, 0.25))))
        mel(start_deg=4, voice="guitar", vel=0.5, pan=0.12, octave=mel_oct + 12)

    elif style == "guzheng":
        notes += comp_pad_chords(spec, rng, harmony, bars, bpb, octave_shift=-1, vel=0.15)
        # 古筝低音单音支撑
        notes += comp_bass_roots(spec, rng, harmony, bars, bpb, "guzheng", vel=0.26, octave_shift=-1, hits=(0, 2))
        # 刮奏：开头与中间、结尾
        notes += glissando(spec, rng, start_beat=0.0, beats_per_bar=bpb, direction=1, count=9,
                           base_deg=-2, octave_semitones=mel_oct + 12, vel=0.22)
        notes += glissando(spec, rng, start_beat=4 * bpb, beats_per_bar=bpb, direction=-1, count=7,
                           base_deg=7, octave_semitones=mel_oct + 12, vel=0.2)
        if bars >= 12:
            notes += glissando(spec, rng, start_beat=8 * bpb, beats_per_bar=bpb, direction=1, count=9,
                               base_deg=-1, octave_semitones=mel_oct + 12, vel=0.22)
        mel(start_deg=4, voice="guzheng", vel=0.52, pan=0.06, octave=mel_oct + 12)
        # 句尾加两三个琶音点缀
        for b in range(3, bars, 4):
            chord_deg = prog_pick(spec.prog, b, bars)
            triad = harmony_chord_midis(spec.root, harmony, chord_deg, 0)
            for i in range(3):
                notes.append(Note(t=b * bpb * beat_s - 0.35 + i * 0.07, dur=2.0, midi=triad[i] + mel_oct + 12,
                                  vel=0.24, voice="guzheng", pan=-0.2 + 0.2 * i))

    elif style == "flute":
        notes += comp_pad_chords(spec, rng, harmony, bars, bpb, octave_shift=-1, vel=0.19)
        notes += comp_arpeggio(spec, rng, harmony, bars, bpb, "piano",
                               pattern=[0, 2, 1, 2, 3, 2, 1, 2], step=0.5, vel=0.2, octave_shift=-1, pan_spread=0.25)
        # 笛声延音更长（legato）：把相邻同句音稍微拉长
        ns, _ = melody_block(spec, rng, harmony, len(PROGRESSIONS[spec.prog]), bars, bpb,
                             start_deg=4, voice="flute", vel=0.5, base_t=0.12, pan=0.1, octave_semitones=mel_oct + 12, allow_leap=True)
        for n in ns:
            n.dur = max(n.dur, 0.45)
        notes += ns
        if spec.texture:
            pass  # 织体在混音阶段处理

    elif style == "violin":
        notes += comp_pad_chords(spec, rng, harmony, bars, bpb, octave_shift=-1, vel=0.17)
        notes += comp_arpeggio(spec, rng, harmony, bars, bpb, "piano",
                               pattern=[0, 2, 1, 2, 3, 2, 1, 2], step=0.5, vel=0.23, octave_shift=-1, pan_spread=0.25)
        notes += comp_bass_roots(spec, rng, harmony, bars, bpb, "piano", vel=0.2, octave_shift=-2, hits=(0,))
        ns, _ = melody_block(spec, rng, harmony, len(PROGRESSIONS[spec.prog]), bars, bpb,
                             start_deg=4, voice="violin", vel=0.5, base_t=0.14, pan=0.06, octave_semitones=mel_oct + 12, allow_leap=True)
        for n in ns:
            n.dur = max(n.dur * 1.05, 0.5)
        notes += ns

    elif style == "erhu":
        notes += comp_pad_chords(spec, rng, harmony, bars, bpb, octave_shift=-1, vel=0.18)
        notes += comp_arpeggio(spec, rng, harmony, bars, bpb, "guzheng",
                               pattern=[0, 2, 1, 2, 3, 2, 1, 2], step=0.5, vel=0.2, octave_shift=-1, pan_spread=0.28)
        notes += comp_bass_roots(spec, rng, harmony, bars, bpb, "piano", vel=0.18, octave_shift=-2, hits=(0,))
        ns, _ = melody_block(spec, rng, harmony, len(PROGRESSIONS[spec.prog]), bars, bpb,
                             start_deg=4, voice="erhu", vel=0.52, base_t=0.14, pan=0.08, octave_semitones=mel_oct + 12, allow_leap=True)
        for n in ns:
            n.dur = max(n.dur, 0.5)
        notes += ns

    elif style == "ambient":
        # 氛围：长 pad + 稀疏钟琴/八音盒动机 + 织体
        for b in range(0, bars, 2):
            chord_deg = prog_pick(spec.prog, b, bars)
            for m in harmony_chord_midis(spec.root, harmony, chord_deg, -1):
                notes.append(Note(t=b * bpb * beat_s - 0.3, dur=2 * bpb * beat_s + 0.6, midi=m,
                                  vel=float(rng.uniform(0.18, 0.24)), voice="pad", pan=float(rng.uniform(-0.3, 0.3))))
            # 高八度泛音垫
            top = harmony_chord_midis(spec.root, harmony, chord_deg, 0)[2]
            notes.append(Note(t=b * bpb * beat_s + 0.2, dur=2 * bpb * beat_s, midi=top + 12,
                              vel=0.11, voice="pad", pan=float(rng.uniform(-0.3, 0.3))))
        # 稀疏的动机音：每两小节 3-5 个音（五声或调内）
        deg = 4
        for b in range(bars):
            if rng.random() < 0.25:
                continue
            for _ in range(int(rng.integers(1, 4))):
                deg += int(rng.choice([-2, -1, 1, 2, 1, -1]))
                deg = int(np.clip(deg, 0, len(SCALES[spec.mode]) + 2))
                midi = scale_degree_to_midi(spec.root, spec.mode, deg) + 24 + mel_oct
                t = (b * bpb + rng.uniform(0, bpb)) * beat_s
                voice = "musicbox" if rng.random() < 0.65 else "piano"
                notes.append(Note(t=t, dur=2.4, midi=midi, vel=float(rng.uniform(0.28, 0.44)), voice=voice,
                                  pan=float(rng.uniform(-0.45, 0.45))))
    else:
        raise ValueError(f"unknown style {style}")

    # 统一过滤：时间<0 修正
    for n in notes:
        if n.t < 0:
            n.t = 0.0
    return notes, total_s


# ---------------------------------------------------------------------------
# 渲染单首
# ---------------------------------------------------------------------------

def render_track(spec: TrackSpec) -> tuple[np.ndarray, dict]:
    rng = np.random.default_rng(spec.seed)
    notes, total_s = arrange(spec, rng)

    tail = 3.2
    total_n = int((total_s + tail) * SR)
    dry = np.zeros((total_n, 2), dtype=np.float32)
    wet_send = np.zeros((total_n, 2), dtype=np.float32)

    for nt in notes:
        fn = VOICES[nt.voice]
        sig = fn(midi_to_hz(nt.midi), nt.dur, nt.vel, rng, spec.bright)
        i0 = int(nt.t * SR)
        if i0 >= total_n:
            continue
        seg = sig[: total_n - i0]
        if len(seg) <= 0:
            continue
        # 等功率声像
        ang = (nt.pan + 1.0) * 0.25 * np.pi
        gl, gr = float(np.cos(ang)), float(np.sin(ang))
        dry[i0:i0 + len(seg), 0] += seg * gl
        dry[i0:i0 + len(seg), 1] += seg * gr
        wet_send[i0:i0 + len(seg), 0] += seg * (gl * 0.75 + 0.25)
        wet_send[i0:i0 + len(seg), 1] += seg * (gr * 0.75 + 0.25)

    # 卷积混响：左右声道独立 IR
    wet = np.zeros((total_n, 2), dtype=np.float32)
    for ch in range(2):
        ir = make_ir(rng, rt60=2.4 if spec.style in ("ambient", "flute", "violin") else 2.0, damp=3100.0)
        wet[:, ch] = fft_convolve(wet_send[:, ch], ir, total_n)

    mix = dry + wet * spec.wet

    # 环境织体
    if spec.texture:
        tex = make_texture(spec.texture, total_n, rng) * np.float32(0.7)
        mix += tex

    # 简单再做一次柔化（一阶低通，避免刺耳高频）
    # 频域低通整体 8.5kHz 轻微衰减
    for ch in range(2):
        mix[:, ch] = _lowpass_spectrum(mix[:, ch], 7800.0).astype(np.float32)

    # 去除直流 + 归一化到统一响度（RMS 目标），再软限幅
    mix -= mix.mean(axis=0, keepdims=True)
    core = mix[int(0.5 * SR): max(int(0.5 * SR) + 1, total_n - int(tail * SR))]
    rms = float(np.sqrt(np.mean(core.astype(np.float64) ** 2))) or 1e-6
    target_rms = 0.11
    mix *= np.float32(target_rms / rms)
    # 软限幅
    peak = float(np.max(np.abs(mix)))
    if peak > 0.92:
        mix = np.tanh(mix * 1.15) / np.tanh(1.15)
        mix *= np.float32(0.92 / max(1e-6, float(np.max(np.abs(mix)))))

    # 淡入淡出：避免切头切尾
    fi = int(0.25 * SR)
    fo = int(2.2 * SR)
    mix[:fi] *= np.linspace(0, 1, fi, dtype=np.float32)[:, None] ** 1.5
    mix[-fo:] *= np.linspace(1, 0, fo, dtype=np.float32)[:, None] ** 1.5

    meta = {
        "duration": round(total_s, 2),
        "rms": round(float(np.sqrt(np.mean(mix.astype(np.float64) ** 2))), 4),
        "peak": round(float(np.max(np.abs(mix))), 4),
    }
    return mix, meta


def encode_mp3(audio: np.ndarray, path: str, bitrate: int = 96) -> int:
    if lameenc is None:
        raise RuntimeError("lameenc 未安装：pip install lameenc")
    enc = lameenc.Encoder()
    enc.set_bit_rate(bitrate)
    enc.set_in_sample_rate(SR)
    enc.set_channels(2)
    enc.set_quality(2)
    pcm = np.clip(audio * 32767.0, -32768, 32767).astype("<i2")
    data = enc.encode(pcm.tobytes()) + enc.flush()
    with open(path, "wb") as f:
        f.write(data)
    return len(data)


# ---------------------------------------------------------------------------
# 36 首曲目表
# ---------------------------------------------------------------------------

def build_specs() -> list[TrackSpec]:
    S: list[TrackSpec] = []

    def add(**kw):
        idx = len(S) + 1
        kw.setdefault("seed", 20261219 + idx * 7919)
        S.append(TrackSpec(**kw))

    # ---- 钢琴 8 首 ----
    add(slug="morning-dew", title="晨露微光", subtitle="Morning Dew", instrument="piano", style="piano",
        mode="major_pent", root=60, bpm=66, bars=12, prog="P1", wet=0.27, bright=0.8,
        mood=["治愈", "清亮"], scenes=["清晨", "独处"], reasons=["大调五声音阶，明亮而不刺耳", "中慢速 66 BPM 分解和弦", "内置原创 · 毛毡钢琴音色"],
        total=9.3, energy=0.28, valence=0.78)
    add(slug="wind-on-leaves", title="叶尖的风", subtitle="Wind on Leaves", instrument="piano", style="piano",
        mode="lydian", root=65, bpm=72, bars=12, prog="P5", wet=0.28, bright=0.82,
        mood=["治愈", "空灵"], scenes=["午后", "阅读"], reasons=["利底亚调式带来微光般的色彩", "72 BPM 呼吸感节奏", "内置原创 · 毛毡钢琴音色"],
        total=9.2, energy=0.3, valence=0.76)
    add(slug="after-the-rain", title="雨后窗台", subtitle="After the Rain", instrument="piano", style="piano",
        mode="major", root=62, bpm=60, bars=12, prog="P4", texture="rain", wet=0.3, bright=0.78,
        mood=["宁静", "治愈"], scenes=["雨天", "窗边"], reasons=["60 BPM 慢板与细雨织体", "大调进行温暖稳定", "内置原创 · 毛毡钢琴 + 雨声"],
        total=9.4, energy=0.24, valence=0.74)
    add(slug="cloud-nap", title="云端小憩", subtitle="Cloud Nap", instrument="piano", style="piano",
        mode="major_pent", root=67, bpm=58, bars=12, prog="P2", wet=0.3, bright=0.76,
        mood=["安心", "甜梦"], scenes=["午后", "小憩"], reasons=["58 BPM 慢速律动", "柔和五声旋律易入眠", "内置原创 · 毛毡钢琴音色"],
        total=9.5, energy=0.22, valence=0.8)
    add(slug="garden-path", title="小径漫步", subtitle="Garden Path", instrument="piano", style="piano",
        mode="major", root=58, bpm=70, bars=12, prog="P3", wet=0.25, bright=0.82,
        mood=["温暖", "轻快"], scenes=["午后", "散步"], reasons=["70 BPM 轻快而不急促", "大调进行带来暖意", "内置原创 · 毛毡钢琴音色"],
        total=9.0, energy=0.34, valence=0.8)
    add(slug="afternoon-pages", title="午后书页", subtitle="Afternoon Pages", instrument="piano", style="piano",
        mode="major", root=69, bpm=64, bars=12, prog="P6", wet=0.28, bright=0.8,
        mood=["宁静", "专注"], scenes=["阅读", "学习"], reasons=["64 BPM 平稳节奏适合阅读", "和声走向柔和少跳进", "内置原创 · 毛毡钢琴音色"],
        total=9.1, energy=0.26, valence=0.74)
    add(slug="moonlight-lullaby", title="月光摇篮", subtitle="Moonlight Lullaby", instrument="piano", style="piano",
        mode="major_pent", root=68, bpm=56, bars=12, prog="P8", wet=0.32, bright=0.75,
        mood=["甜梦", "安心"], scenes=["睡前", "夜晚"], reasons=["56 BPM 摇篮曲速度", "低亮度音色与长混响", "内置原创 · 睡前陪伴"],
        total=9.6, energy=0.2, valence=0.78)
    add(slug="goodnight-grove", title="晚安小森林", subtitle="Goodnight Grove", instrument="piano", style="piano",
        mode="major", root=64, bpm=54, bars=12, prog="P7", texture="wind", wet=0.33, bright=0.74,
        mood=["安心", "治愈"], scenes=["睡前", "冥想"], reasons=["54 BPM 极慢板", "微风织体与暖钢琴", "内置原创 · 夜间安抚"],
        total=9.5, energy=0.18, valence=0.72)

    # ---- 八音盒 6 首（含 3 首圆舞曲）----
    add(slug="stars-in-musicbox", title="八音盒里的星星", subtitle="Stars in a Music Box", instrument="musicbox", style="musicbox",
        mode="major_pent", root=72, bpm=76, bars=12, prog="P1", wet=0.3, bright=0.9,
        mood=["甜梦", "治愈"], scenes=["睡前", "独处"], reasons=["八音盒清亮泛音", "大调五声音阶童趣旋律", "内置原创 · 星光感点缀"],
        total=9.2, energy=0.32, valence=0.84)
    add(slug="firefly-waltz", title="萤火虫圆舞", subtitle="Firefly Waltz", instrument="musicbox", style="waltz",
        mode="major", root=67, bpm=78, beats_per_bar=3, bars=16, prog="Pw", wet=0.28, bright=0.88,
        mood=["温暖", "轻快"], scenes=["夜晚", "独处"], reasons=["3/4 拍圆舞曲律动", "蓬-恰-恰轻柔伴奏", "内置原创 · 八音盒主奏"],
        total=9.1, energy=0.34, valence=0.82)
    add(slug="candy-dream", title="糖果色的梦", subtitle="Candy Dream", instrument="musicbox", style="musicbox",
        mode="major", root=62, bpm=72, bars=12, prog="P5", wet=0.28, bright=0.9,
        mood=["甜梦", "轻快"], scenes=["小憩", "独处"], reasons=["轻快八音盒旋律", "中速 72 BPM", "内置原创 · 甜美音色"],
        total=9.0, energy=0.36, valence=0.85)
    add(slug="moon-boat", title="月亮船", subtitle="Moon Boat", instrument="musicbox", style="waltz",
        mode="major_pent", root=65, bpm=68, beats_per_bar=3, bars=16, prog="Pw", wet=0.32, bright=0.85,
        mood=["甜梦", "安心"], scenes=["睡前", "夜晚"], reasons=["3/4 拍轻轻摇晃感", "68 BPM 摇篮节奏", "内置原创 · 八音盒圆舞曲"],
        total=9.4, energy=0.24, valence=0.8)
    add(slug="pixie-afternoon", title="小精灵的午后", subtitle="Pixie Afternoon", instrument="musicbox", style="musicbox",
        mode="major", root=69, bpm=74, bars=12, prog="P3", wet=0.27, bright=0.9,
        mood=["轻快", "治愈"], scenes=["午后", "独处"], reasons=["跳跃的高音八音盒", "74 BPM 活泼不吵", "内置原创 · 午后小曲"],
        total=9.0, energy=0.37, valence=0.84)
    add(slug="rock-a-bye-sprout", title="摇啊摇，小芽苞", subtitle="Rock-a-bye Sprout", instrument="musicbox", style="waltz",
        mode="major_pent", root=60, bpm=64, beats_per_bar=3, bars=16, prog="Pw", wet=0.33, bright=0.84,
        mood=["甜梦", "安心"], scenes=["睡前", "摇篮"], reasons=["64 BPM 摇篮速度", "五声旋律温柔收束", "内置原创 · 八音盒圆舞曲"],
        total=9.5, energy=0.22, valence=0.8)

    # ---- 吉他 5 首 ----
    add(slug="lakeside-noon", title="湖边的午后", subtitle="Lakeside Noon", instrument="guitar", style="guitar",
        mode="major", root=67, bpm=72, bars=12, prog="P1", wet=0.24, bright=0.8,
        mood=["温暖", "放松"], scenes=["午后", "阅读"], reasons=["尼龙吉他指弹分解", "大调进行温暖舒展", "内置原创 · 原声吉他"],
        total=9.1, energy=0.32, valence=0.8)
    add(slug="sun-on-shoulder", title="阳光落在肩上", subtitle="Sun on Your Shoulder", instrument="guitar", style="guitar",
        mode="major", root=62, bpm=78, bars=12, prog="P3", wet=0.23, bright=0.82,
        mood=["温暖", "轻快"], scenes=["清晨", "散步"], reasons=["78 BPM 轻快指弹", "明亮大调旋律", "内置原创 · 原声吉他"],
        total=9.0, energy=0.38, valence=0.84)
    add(slug="slow-little-town", title="慢悠悠的小镇", subtitle="Slow Little Town", instrument="guitar", style="guitar",
        mode="major_pent", root=60, bpm=70, bars=12, prog="P2", wet=0.25, bright=0.78,
        mood=["治愈", "宁静"], scenes=["独处", "午后"], reasons=["五声音阶更显松弛", "70 BPM 不疾不徐", "内置原创 · 原声吉他"],
        total=9.2, energy=0.3, valence=0.78)
    add(slug="wheatfield-stroll", title="麦田散步", subtitle="Wheatfield Stroll", instrument="guitar", style="guitar",
        mode="major", root=69, bpm=74, bars=12, prog="P6", wet=0.24, bright=0.82,
        mood=["轻快", "温暖"], scenes=["午后", "散步"], reasons=["指弹低音稳健", "74 BPM 自在步频", "内置原创 · 原声吉他"],
        total=8.9, energy=0.38, valence=0.82)
    add(slug="song-by-window", title="木窗边的歌", subtitle="Song by the Wooden Window", instrument="guitar", style="guitar",
        mode="major", root=64, bpm=66, bars=12, prog="P4", texture="wind", wet=0.27, bright=0.78,
        mood=["温暖", "怀旧"], scenes=["窗边", "阅读"], reasons=["66 BPM 慢速指弹", "轻风织体", "内置原创 · 原声吉他"],
        total=9.1, energy=0.26, valence=0.74)

    # ---- 古筝 4 首 ----
    add(slug="bamboo-breeze", title="竹林清风", subtitle="Bamboo Breeze", instrument="guzheng", style="guzheng",
        mode="major_pent", root=62, bpm=66, bars=12, prog="P1", wet=0.28, bright=0.88,
        mood=["宁静", "治愈"], scenes=["阅读", "冥想"], reasons=["五声音阶古筝旋律", "刮奏带出竹叶沙沙感", "内置原创 · 古筝拨弦合成"],
        total=9.3, energy=0.28, valence=0.78)
    add(slug="cloud-water-ballad", title="云水谣", subtitle="Cloud & Water Ballad", instrument="guzheng", style="guzheng",
        mode="major_pent", root=67, bpm=60, bars=12, prog="P2", wet=0.32, bright=0.86,
        mood=["空灵", "宁静"], scenes=["冥想", "瑜伽"], reasons=["60 BPM 慢速古筝", "长混响留白", "内置原创 · 古筝拨弦合成"],
        total=9.4, energy=0.22, valence=0.74)
    add(slug="lotus-pond-moon", title="荷塘月色", subtitle="Lotus Pond Moon", instrument="guzheng", style="guzheng",
        mode="minor_pent", root=69, bpm=62, bars=12, prog="P7", wet=0.32, bright=0.86,
        mood=["宁静", "空灵"], scenes=["夜晚", "冥想"], reasons=["羽调式五声旋律", "62 BPM 从容节律", "内置原创 · 古筝拨弦合成"],
        total=9.2, energy=0.22, valence=0.6)
    add(slug="mountain-mist", title="山居晨雾", subtitle="Mountain Morning Mist", instrument="guzheng", style="guzheng",
        mode="major_pent", root=65, bpm=58, bars=12, prog="P4", texture="wind", wet=0.33, bright=0.85,
        mood=["空灵", "宁静"], scenes=["清晨", "冥想"], reasons=["58 BPM 极慢古筝", "山风织体", "内置原创 · 古筝拨弦合成"],
        total=9.5, energy=0.2, valence=0.72)

    # ---- 笛子 4 首 ----
    add(slug="windbell-grass", title="风铃草", subtitle="Windbell Grass", instrument="flute", style="flute",
        mode="major", root=60, bpm=68, bars=12, prog="P1", wet=0.3, bright=0.82,
        mood=["清亮", "治愈"], scenes=["清晨", "独处"], reasons=["竹笛气声与颤音", "68 BPM 悠扬旋律", "内置原创 · 竹笛合成"],
        total=9.2, energy=0.28, valence=0.8)
    add(slug="valley-echo", title="山谷回声", subtitle="Valley Echo", instrument="flute", style="flute",
        mode="major_pent", root=67, bpm=62, bars=12, prog="P5", wet=0.34, bright=0.8,
        mood=["空灵", "宁静"], scenes=["冥想", "清晨"], reasons=["五声笛声如回声", "长混响空谷感", "内置原创 · 竹笛合成"],
        total=9.4, energy=0.22, valence=0.76)
    add(slug="morning-haze", title="清晨的雾", subtitle="Morning Haze", instrument="flute", style="flute",
        mode="major", root=65, bpm=66, bars=12, prog="P3", texture="wind", wet=0.32, bright=0.8,
        mood=["宁静", "治愈"], scenes=["清晨", "学习"], reasons=["66 BPM 舒缓笛声", "晨风织体", "内置原创 · 竹笛合成"],
        total=9.3, energy=0.24, valence=0.76)
    add(slug="paper-plane", title="纸飞机", subtitle="Paper Plane", instrument="flute", style="flute",
        mode="major", root=62, bpm=72, bars=12, prog="P6", wet=0.28, bright=0.84,
        mood=["轻快", "治愈"], scenes=["午后", "学习"], reasons=["72 BPM 轻盈竹笛", "旋律上扬有飞翔感", "内置原创 · 竹笛合成"],
        total=9.0, energy=0.34, valence=0.82)

    # ---- 小提琴 3 首 ----
    add(slug="dandelion-journey", title="蒲公英的旅行", subtitle="Dandelion Journey", instrument="violin", style="violin",
        mode="major", root=67, bpm=64, bars=12, prog="P1", wet=0.3, bright=0.84,
        mood=["温暖", "治愈"], scenes=["午后", "独处"], reasons=["柔弦小提琴主旋律", "钢琴分解和弦衬托", "内置原创 · 弦乐合成"],
        total=9.2, energy=0.28, valence=0.78)
    add(slug="stars-in-teacup", title="星星落进茶杯", subtitle="Stars in a Teacup", instrument="violin", style="violin",
        mode="major", root=65, bpm=60, bars=12, prog="P5", wet=0.32, bright=0.82,
        mood=["温暖", "甜梦"], scenes=["夜晚", "阅读"], reasons=["60 BPM 慢弦乐", "梦幻和声进行", "内置原创 · 弦乐合成"],
        total=9.4, energy=0.24, valence=0.76)
    add(slug="gentle-wind", title="温柔的风", subtitle="Gentle Wind", instrument="violin", style="violin",
        mode="major", root=62, bpm=58, bars=12, prog="P2", texture="wind", wet=0.33, bright=0.8,
        mood=["温柔", "安心"], scenes=["睡前", "冥想"], reasons=["58 BPM 慢板弦乐", "轻风织体与钢琴", "内置原创 · 弦乐合成"],
        total=9.5, energy=0.2, valence=0.74)

    # ---- 二胡 2 首 ----
    add(slug="cloud-of-home", title="故乡的云", subtitle="Cloud of Home", instrument="erhu", style="erhu",
        mode="minor_pent", root=69, bpm=60, bars=12, prog="P7", wet=0.32, bright=0.86,
        mood=["怀旧", "温柔"], scenes=["夜晚", "独处"], reasons=["羽调五声二胡旋律", "60 BPM 娓娓道来", "内置原创 · 二胡合成"],
        total=9.1, energy=0.24, valence=0.56)
    add(slug="osmanthus-courtyard", title="小院桂花", subtitle="Osmanthus Courtyard", instrument="erhu", style="erhu",
        mode="major_pent", root=67, bpm=64, bars=12, prog="P4", wet=0.3, bright=0.88,
        mood=["温暖", "怀旧"], scenes=["午后", "独处"], reasons=["宫调五声二胡", "古筝分解和弦伴奏", "内置原创 · 二胡合成"],
        total=9.2, energy=0.28, valence=0.72)

    # ---- 氛围/其他 4 首 ----
    add(slug="forest-breathing", title="森林呼吸", subtitle="Forest Breathing", instrument="other", style="ambient",
        mode="major_pent", root=60, bpm=54, bars=10, prog="P5", texture="wind", wet=0.36, bright=0.7,
        mood=["空灵", "宁静"], scenes=["冥想", "睡前"], reasons=["54 BPM 长音铺底", "稀疏八音盒点缀", "内置原创 · 氛围音乐"],
        total=9.4, energy=0.16, valence=0.72)
    add(slug="hot-spring-mist", title="温泉雾气", subtitle="Hot Spring Mist", instrument="other", style="ambient",
        mode="lydian", root=62, bpm=52, bars=10, prog="P2", texture="ocean", wet=0.36, bright=0.7,
        mood=["空灵", "安心"], scenes=["冥想", "睡前"], reasons=["52 BPM 极慢氛围", "温水般海浪织体", "内置原创 · 氛围音乐"],
        total=9.5, energy=0.15, valence=0.7)
    add(slug="rainy-night-blanket", title="雨夜毛毯", subtitle="Rainy Night Blanket", instrument="piano", style="piano",
        mode="major_pent", root=65, bpm=58, bars=12, prog="P8", texture="rain", wet=0.34, bright=0.74,
        mood=["安心", "甜梦"], scenes=["雨天", "睡前"], reasons=["58 BPM 雨夜钢琴", "稳定雨声织体", "内置原创 · 毛毡钢琴 + 雨声"],
        total=9.5, energy=0.2, valence=0.74)
    add(slug="cotton-candy-clouds", title="云朵棉花糖", subtitle="Cotton Candy Clouds", instrument="musicbox", style="ambient",
        mode="major", root=67, bpm=70, bars=10, prog="P9", texture="wind", wet=0.34, bright=0.85,
        mood=["甜梦", "空灵"], scenes=["小憩", "午后"], reasons=["轻柔八音盒与铺底", "70 BPM 漂浮感", "内置原创 · 氛围音乐"],
        total=9.2, energy=0.2, valence=0.82)

    return S


# ---------------------------------------------------------------------------
# 主流程
# ---------------------------------------------------------------------------

def file_name(idx: int, slug: str) -> str:
    return f"{idx:02d}-{slug}.mp3"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", type=str, default="", help="只生成指定序号（逗号分隔）")
    ap.add_argument("--keep-existing", action="store_true")
    args = ap.parse_args()

    os.makedirs(OUT_DIR, exist_ok=True)
    specs = build_specs()
    print(f"共 {len(specs)} 首曲目")
    only = set()
    if args.only:
        for part in args.only.split(","):
            part = part.strip()
            if part:
                only.add(int(part))

    items = []
    t_all = time.time()
    for i, spec in enumerate(specs, start=1):
        fname = file_name(i, spec.slug)
        out_path = os.path.join(OUT_DIR, fname)
        manifest_score = {
            "total": spec.total,
            "tier": "featured",
            "mood": spec.mood,
            "instruments": [spec.instrument],
            "scenes": spec.scenes,
            "reasons": spec.reasons + ["内置原创曲目，已随应用预装"],
            "features": {
                "bpm": spec.bpm,
                "energy": spec.energy,
                "valence": spec.valence,
                "acousticness": 0.93,
                "instrumentalness": 0.98,
                "speechiness": 0.01,
            },
        }
        entry = {
            "slug": spec.slug,
            "file": fname,
            "title": spec.title,
            "subtitle": spec.subtitle,
            "artist": "植语小乐队",
            "instrument": spec.instrument,
            "license": "原创免版税 · 内置曲目",
            "score": manifest_score,
        }
        if only and i not in only:
            # 仅调试：保留 manifest 条目但跳过渲染；检查已有文件
            items.append(entry)
            continue
        t0 = time.time()
        audio, meta = render_track(spec)
        size = encode_mp3(audio, out_path)
        entry["duration"] = meta["duration"]
        items.append(entry)
        print(f"[{i:02d}/{len(specs)}] {spec.title} ({spec.subtitle})  {meta['duration']}s  "
              f"{size/1024:.0f}KB  rms={meta['rms']} peak={meta['peak']}  {time.time()-t0:.1f}s")

    manifest = {
        "version": "1.0.0",
        "album": "植语 · 内置治愈曲单",
        "artist": "植语小乐队",
        "description": "36 首原创程序化编曲治愈纯音乐，随应用预装，无需联网。",
        "tracks": items,
    }
    # 只有全量生成（未指定 --only）才重写完整 manifest，避免调试时丢失时长字段
    if not only:
        with open(MANIFEST, "w", encoding="utf-8") as f:
            json.dump(manifest, f, ensure_ascii=False, indent=2)
        print(f"manifest 已写入 {MANIFEST}")
    else:
        # 更新已有 manifest 中对应条目的 duration
        if os.path.exists(MANIFEST):
            with open(MANIFEST, "r", encoding="utf-8") as f:
                cur = json.load(f)
            by_file = {t["file"]: t for t in cur.get("tracks", [])}
            for e in items:
                if e["file"] in by_file and "duration" in e:
                    by_file[e["file"]]["duration"] = e["duration"]
            with open(MANIFEST, "w", encoding="utf-8") as f:
                json.dump(cur, f, ensure_ascii=False, indent=2)
    print(f"全部完成，用时 {time.time()-t_all:.1f}s")


if __name__ == "__main__":
    main()
