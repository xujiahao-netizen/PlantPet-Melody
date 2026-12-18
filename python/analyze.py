#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
本地音频特征提取器 —— 纯 Librosa / 轻量启发式，不依赖 Spotify Key 或任何联网服务。

用法:
    python analyze.py "<音频文件路径>"

输出 (stdout 一行 JSON):
{
  "bpm": 72.5,
  "energy": 0.21,            # RMS 能量，归一化 0-1
  "valence_proxy": 0.66,     # 情绪效价代理 = 大调占比 + 频谱平坦度组合
  "acousticness_proxy": 0.81,
  "instrumentalness_proxy": 0.93,
  "speechiness_proxy": 0.02,
  "spectral_centroid": 1100.0,   # Hz，越高越刺耳
  "zcr": 0.02,                    # 过零率，越高越像噪声
  "harmonic_ratio": 0.88,         # 谐波占比，越高越柔和
  "percussive_ratio": 0.12,       # 打击乐占比，越高鼓点越强
  "major_ratio": 0.72,            # 大调占比，越高越明亮
  "duration": 215.0
}

评分公式与阈值（整数项见下方 compute_comfort）全部集中在本文件，便于审阅与调参。
离线运行，首次加载 librosa 约 1-3 秒；缓存由 Node 侧 SQLite 负责，避免重复分析。
"""

import sys
import json
import warnings
import math

warnings.filterwarnings("ignore")

try:
    import numpy as np
    import librosa
except ImportError as exc:  # 依赖缺失时给出可诊断的 JSON 错误
    print(json.dumps({"error": f"缺少依赖: {exc}. 请运行 pip install -r requirements.txt"}))
    sys.exit(1)


def clamp(x, lo=0.0, hi=1.0):
    return float(max(lo, min(hi, x)))


def safe_mean(arr):
    return float(np.mean(arr)) if arr is not None and len(arr) else 0.0


def estimate_major_ratio(chroma):
    """
    用 Krumhansl 调性轮廓估计大调占比。
    将每个 pitch class 的 chroma 能量与“大调/小调模板”做相关，
    再把两者的相对优势映射到 0-1。1.0 = 强大调，0.0 = 强小调。
    """
    profile = np.mean(chroma, axis=1)
    if profile.std() < 1e-8:
        return 0.5
    major_template = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09,
                               2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
    minor_template = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53,
                               2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
    # 遍历 12 个根音，取相关系数最大的转位
    def best_corr(tpl):
        best = -1.0
        for i in range(12):
            rotated = np.roll(tpl, i)
            c = np.corrcoef(profile, rotated)[0, 1]
            if not math.isnan(c) and c > best:
                best = c
        return best
    mc, nc = best_corr(major_template), best_corr(minor_template)
    # sigmoid 映射相对优势
    return clamp(1.0 / (1.0 + math.exp(-2.2 * (mc - nc))))


def analyze(path):
    # sr=22050 足够覆盖治愈类音乐的全部有效频段，且计算量减半；mono 简化 chroma
    y, sr = librosa.load(path, sr=22050, mono=True)
    if y.size == 0:
        raise ValueError("音频为空或无法解码")

    duration = float(librosa.get_duration(y=y, sr=sr))

    # —— 谐波/打击分离：柔和度与鼓点强度的直接来源 ——
    y_harm, y_perc = librosa.effects.hpss(y)
    h_energy = float(np.sum(y_harm ** 2))
    p_energy = float(np.sum(y_perc ** 2))
    denom = h_energy + p_energy + 1e-9
    harmonic_ratio = clamp(h_energy / denom)
    percussive_ratio = clamp(p_energy / denom)

    # —— BPM / tempo：基于打击分量做节拍跟踪，更稳定 ——
    tempo, _ = librosa.beat.beat_track(y=y_perc, sr=sr)
    bpm = float(np.atleast_1d(tempo)[0])

    # —— RMS 能量：取归一化后的均值（相对峰值），消除整体响度差异 ——
    rms = librosa.feature.rms(y=y)[0]
    rms_peak = float(np.percentile(rms, 95)) + 1e-8
    energy = clamp(safe_mean(rms) / rms_peak)

    # —— 频谱质心：高频能量重心，越高越刺耳 ——
    centroid_hz = safe_mean(librosa.feature.spectral_centroid(y=y, sr=sr)[0])

    # —— 过零率：噪声感指标 ——
    zcr = clamp(safe_mean(librosa.feature.zero_crossing_rate(y)[0]) * 20)

    # —— 频谱平坦度：越高越像噪声/人声辅音，越低越像乐音 ——
    flatness = clamp(safe_mean(librosa.feature.spectral_flatness(y=y)[0]) * 12)

    # —— Chroma / 大调占比 ——
    chroma = librosa.feature.chroma_stft(y=y_harm, sr=sr)
    major_ratio = estimate_major_ratio(chroma)

    # —— 人声频段占比：300-3400Hz 能量比例，用于 instrumentalness / speechiness ——
    S = np.abs(librosa.stft(y, n_fft=2048)) ** 2
    freqs = librosa.fft_frequencies(sr=sr, n_fft=2048)
    vocal_band = (freqs >= 300) & (freqs <= 3400)
    vocal_ratio = clamp(float(S[vocal_band].sum()) / (float(S.sum()) + 1e-9) * 2.2)

    # —— 启发式代理值（全部 0-1）——
    # valence_proxy：大调占比为主 + 低频谱平坦度（乐音而非噪声）为辅
    valence_proxy = clamp(0.65 * major_ratio + 0.35 * (1.0 - flatness))
    # acousticness_proxy：高谐波占比 + 低平坦度 + 低质心（不刺耳）
    acousticness_proxy = clamp(0.5 * harmonic_ratio + 0.3 * (1.0 - flatness)
                               + 0.2 * (1.0 - clamp(centroid_hz / 6000.0)))
    # instrumentalness_proxy：低人声频段 + 高谐波 + 低过零率
    instrumentalness_proxy = clamp(0.5 * (1.0 - vocal_ratio) + 0.3 * harmonic_ratio
                                   + 0.2 * (1.0 - zcr))
    # speechiness_proxy：高人声频段 + 高平坦度 + 高过零率
    speechiness_proxy = clamp(0.45 * vocal_ratio + 0.35 * flatness + 0.2 * zcr)

    return {
        "bpm": round(bpm, 1),
        "energy": round(energy, 3),
        "valence_proxy": round(valence_proxy, 3),
        "acousticness_proxy": round(acousticness_proxy, 3),
        "instrumentalness_proxy": round(instrumentalness_proxy, 3),
        "speechiness_proxy": round(speechiness_proxy, 3),
        "spectral_centroid": round(centroid_hz, 1),
        "zcr": round(zcr, 3),
        "harmonic_ratio": round(harmonic_ratio, 3),
        "percussive_ratio": round(percussive_ratio, 3),
        "major_ratio": round(major_ratio, 3),
        "duration": round(duration, 1),
    }


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "用法: python analyze.py <音频路径>"}))
        sys.exit(1)
    path = sys.argv[1]
    try:
        print(json.dumps(analyze(path), ensure_ascii=False))
    except Exception as exc:  # noqa: BLE001 - 任何解码异常都转成结构化错误
        print(json.dumps({"error": f"{type(exc).__name__}: {exc}"}, ensure_ascii=False))
        sys.exit(1)


if __name__ == "__main__":
    main()
