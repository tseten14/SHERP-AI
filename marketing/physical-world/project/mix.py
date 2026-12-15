"""Original stereo score in D, 96 bpm. All instruments and foley synthesized here."""

from voice import cues
import numpy as np
import soundfile as sf
import os
from scipy.signal import sosfilt, butter, fftconvolve, resample_poly
from pathlib import Path

C = Path(os.environ["CACHE"])
sr = 24000
n = sr * 120
rng = np.random.default_rng(243)
bed = np.zeros((n, 2), np.float32)
fx = bed.copy()
dry = bed.copy()


def filt(x, hz, order=2):
    return sosfilt(
        butter(
            order,
            hz,
            btype="bandpass" if isinstance(hz, list) else "lowpass",
            fs=sr,
            output="sos",
        ),
        x,
    ).astype("f")


def place(buf, x, start, vol, pan=0):
    a = int(start * sr)
    b = min(n, a + len(x))
    buf[a:b] += x[: b - a, None] * (np.float32([1 - pan, 1 + pan]) ** 0.5) * vol


def times(seconds):
    return np.arange(round(sr * seconds)) / sr


def hz(m):
    return 440 * 2 ** ((m - 69) / 12)


def wave(a):
    return np.sin(2 * np.pi * a)


def wind(seconds, band):
    a = filt(rng.normal(0, 1, int(seconds * sr)), band)
    return a / (a.std() + 1e-10)


def note(m, start, length, vol, kind="pad", pan=0):
    t = times(length)
    f = hz(m)
    p = t * f
    env = np.minimum(1, (length - t) * 12)
    if kind == "pad":
        bend = 0.023 * wave(t * 0.37)
        x = (
            sum(
                wave(p * b + bend + rng.random())
                for b in (1, 0.997, 1.002, 2.004, 3.001)
            )
            * 0.34
        )
        x *= np.sin(np.pi * t / length) ** 1.45
    elif kind == "glass":
        x = sum(
            wave(p * b) * np.exp(-t * (1.25 + i * 1.7)) / (1 + i * 0.6)
            for i, b in enumerate([1, 2.002, 3.012, 4.038, 5.41])
        )
        x *= 1 - np.exp(-t * 145)
    elif kind == "plucked":
        x = (
            (
                wave(p + 0.046 * wave(p * 2) * np.exp(-t * 6))
                + 0.31 * wave(2.002 * p)
                + 0.14 * wave(3 * p)
            )
            * np.exp(-t * 5)
            * np.minimum(t * 60, 1)
        )
    else:
        x = wave(p) * np.minimum(t * 13, 1) * np.exp(-t * 1.05)
    place(bed, x * env, start, vol, pan)


# Pedal tones link neighboring voicings. Leave space as the car stops.
chords = [
    [38, 45, 52, 53, 60],
    [34, 41, 48, 53, 57],
    [41, 48, 55, 57, 60],
    [36, 43, 50, 52, 55],
    [38, 45, 50, 53, 57],
    [34, 41, 48, 50, 57],
    [31, 38, 45, 50, 53],
    [36, 43, 48, 52, 55],
]
for bar in range(24):
    at = bar * 5
    ch = chords[bar % 8] if bar < 22 else chords[0]
    for j, m in enumerate(ch):
        note(m, at + 0.06 * j, 7.4, 0.047 if j < 3 else 0.031, "pad", (-1) ** j * 0.6)
    if bar == 23:
        break
    for j in range(8):
        start = at + j * 0.625
        vol = np.interp(
            start,
            [0, 9, 20, 22, 35, 40, 44, 48, 65, 69, 85, 90, 105, 112, 115],
            [0, 0.2, 0.7, 1, 1, 0.26, 0.08, 0.89, 1, 0.5, 0.68, 0.24, 0.78, 1, 0.3],
        )
        if j in [0, 3, 4, 6]:
            note(ch[0] - 12, start, 1.48, 0.14 * vol, "bass")
        if j in [0, 2, 4, 6]:
            t = times(0.54)
            kick = (
                wave(48 * t + 2.45 * (1 - np.exp(-t * 35)))
                * np.exp(-t * 10)
                * np.minimum(1, t * 160)
            )
            place(bed, kick, start, 0.175 * vol)
        if start > 12:
            for h in range(2):
                t = times(0.23)
                place(
                    bed,
                    wind(0.23, [4800, 9500]) * np.exp(-t * (28 if h else 48)),
                    start + h * 0.3125,
                    vol * 0.010,
                    (-1) ** j * 0.39,
                )
                idx = [0, 2, 1, 4, 2, 1, 3, 1][(j * 2 + h) % 8]
                note(
                    ch[idx] + 12,
                    start + h * 0.3125,
                    1.7,
                    vol * (0.034 if h else 0.048),
                    "plucked",
                    0.55 * wave(start * 0.21 + h),
                )
        if j in [2, 6]:
            t = times(0.4)
            place(
                bed,
                (wind(0.4, [170, 1600]) + 0.36 * wind(0.4, [2300, 6400]))
                * np.exp(-t * 18)
                * np.minimum(1, t * 350),
                start,
                0.045 * vol,
            )
    if bar % 2 == 0:
        for i, m in enumerate([ch[4] + 12, ch[3] + 12, ch[2] + 12, ch[1] + 12]):
            note(
                m, at + [0.04, 1.88, 3.15, 4.39][i], 3, 0.04, "glass", (-1) ** i * 0.48
            )
for t, m in [
    (114.6, 62),
    (115.25, 69),
    (115.85, 76),
    (116.5, 74),
    (116.5, 50),
    (116.5, 38),
]:
    note(m, t, 3.5, 0.103, "glass", 0.18 * wave(t))
# Spatial tail with a 30 ms pre-delay
for channel in range(2):
    t = times(3)
    ir = wind(3, [240, 4900]) * np.exp(-t * 2.2) * np.minimum(t * 13, 1)
    ir[:730] = 0
    ir *= 0.34 / np.linalg.norm(ir)
    bed[:, channel] += fftconvolve(bed[:, channel], ir, mode="full")[:n]
    bed[11250:, channel] += 0.143 * bed[:-11250, 1 - channel]
    for start, seconds, band, vol in [
        (0, 23, [34, 380], 0.021),
        (18, 47, [280, 1300], 0.007),
        (69, 36, [150, 630], 0.006),
        (76, 12, [1100, 5000], 0.006),
    ]:
        t = times(seconds)
        fx[int(start * sr) : int((start + seconds) * sr), channel] += (
            wind(seconds, band) * vol * np.sin(t * np.pi / seconds) ** 0.8
        )
for at in [
    6.9,
    9.9,
    18.35,
    22,
    32,
    45,
    48.7,
    51,
    55,
    58,
    64,
    69,
    73,
    78,
    86,
    92,
    95.2,
    99,
    103,
    106,
    112,
    115.6,
]:
    t = times(2.5)
    env = np.exp(-(((t - 1) / 0.45) ** 2))
    for channel in range(2):
        sweep = wind(2.5, [94, 970]) * env + wind(2.5, [750, 6400]) * 0.24 * env**3
        fx[int((at - 1) * sr) : int((at + 1.5) * sr), channel] += (
            sweep * 0.022 * (0.7 + 0.3 * wave(0.3 * t + channel * 0.5))
        )
    if at in (6.9, 22, 45, 64, 78, 99, 112, 115.6):
        t = times(3)
        place(
            fx, wave(t * 36 + 1.5 * (1 - np.exp(-t * 28))) * np.exp(-t * 2.4), at, 0.17
        )
for start, seconds in [(20, 44), (78, 8)]:
    t = times(seconds)
    s = t + start
    speed = np.interp(
        s,
        [20, 26, 29, 37.8, 40.8, 44, 47.8, 51, 58, 64, 78, 83, 86],
        [0.2, 0.6, 1, 0.88, 0, 0, 1, 0.76, 0.8, 0, 0.92, 0.73, 0.2],
    )
    phase = np.cumsum(38 + 50 * speed + 3 * wave(0.45 * t)) / sr
    eng = wave(phase) + 0.44 * wave(phase * 2.01) + 0.18 * wave(phase * 3)
    x = (
        0.027 * eng
        + 0.019 * wind(seconds, [85, 620])
        + 0.006 * wind(seconds, [1600, 5600])
    ) * (0.3 + speed)
    place(fx, x * np.minimum(1, t / 2) * np.minimum(1, seconds - t), start, 1)
for at in [24.2, 31.2, 51.9, 56.3, 83.2]:
    t = times(2)
    w = wind(2, [130, 2900]) * 0.025 * np.exp(-(((t - 1) / 0.42) ** 2))
    for channel in range(2):
        fx[int(at * sr) : int((at + 2) * sr), channel] += w * (t if channel else 2 - t)
duck = np.ones(n, "f")
for i, (start, end, text) in enumerate(cues):
    x, rate = sf.read(C / f"audio/am_michael-{i}.wav")
    assert rate == sr and len(x) / sr < end - start + 0.03
    x = filt(x, [64, 10500])
    x *= 0.148 / np.sqrt(np.mean(x * x))
    x = 0.68 * np.tanh(x / 0.68)
    place(dry, x, start, 1)
    a = int(sr * start)
    b = a + len(x)
    duck[a:b] = 0.49
    duck[a - 8400 : a] = np.minimum(duck[a - 8400 : a], np.linspace(1, 0.49, 8400))
    duck[b : b + 15600] = np.minimum(duck[b : b + 15600], np.linspace(0.49, 1, 15600))
for name, x in [("score", bed), ("foley", fx), ("narration", dry)]:
    sf.write(C / (name + ".wav"), x, sr, subtype="FLOAT")
mix = (bed * 0.8 + fx) * duck[:, None] + dry
mix[:sr] *= np.linspace(0, 1, sr)[:, None]
mix[-sr * 2 :] *= np.linspace(1, 0, sr * 2)[:, None]
sf.write(
    C / "mix.wav",
    resample_poly(0.87 * np.tanh(1.13 * mix), 2, 1, axis=0),
    48000,
    subtype="PCM_24",
)
