from edit import (
    cv,
    np,
    read,
    plate,
    mark,
    text,
    white,
    amber,
    mix,
    C,
    lut,
    smooth,
    tracking,
)
from voice import stamp, cues
import soundfile as sf
from scipy.signal import resample_poly


def soundtrack(seconds, lines, dest):
    music, rate = sf.read(C / "score.wav")
    fx, _ = sf.read(C / "foley.wav")
    mix = (music + 0.72 * fx)[rate * 20 : rate * (20 + seconds)] * 0.83
    mix[:12000] *= np.linspace(0, 1, 12000)[:, None]
    a = np.linspace(0, 1, rate)[:, None]
    mix[-rate * 6 : -rate * 5] = (
        mix[-rate * 6 : -rate * 5] * (1 - a) + music[-rate * 6 : -rate * 5] * a
    )
    mix[-rate * 5 :] = music[-rate * 5 :] * 0.83
    caps = []
    for j, (start, idx) in enumerate(lines):
        x, _ = sf.read(C / f"audio/am_michael-{idx}.wav")
        x *= 0.14 / np.sqrt(np.mean(x * x))
        n = int(start * rate)
        m = n + len(x)
        mix[n:m] = mix[n:m] * 0.54 + 0.68 * np.tanh(x[:, None] / 0.68)
        k = round(0.25 * rate)
        mix[n - k : n] *= np.linspace(1, 0.54, k)[:, None]
        mix[m : m + k] *= np.linspace(0.54, 1, k)[:, None]
        caps.append(f"{j+1}\n{stamp(start)} --> {stamp(m/rate+.18)}\n{cues[idx][-1]}\n")
    mix[-rate:] *= np.linspace(1, 0, rate)[:, None]
    sf.write(
        C / f"{seconds}.wav",
        resample_poly(0.84 * np.tanh(1.18 * mix), 2, 1, axis=0),
        48000,
    )
    sub = dest / f"SHERP-AI-{seconds}s.srt"
    sub.write_text("\n".join(caps))
    return sub


def portrait(s, t):
    p = "o" if s < 7 else "d" if s < 86 else "g"
    if s > 114:
        a = read("g", round(24 * (64 + 0.72 * (s - 115))))
    else:
        a = read(p, round(24 * s))
    center = 1190 if s < 7 else 938
    if 22 <= s < 26:
        center = round(968 - 134 * np.sin((s - 22) * 1.2))
    if 29 <= s < 32:
        center = 945
    if 78 <= s < 86:
        a = tracking(round(s * 24), a)
    a = cv.resize(
        a[:, center - 304 : center + 304], (1080, 1920), interpolation=cv.INTER_LANCZOS4
    )
    a = cv.LUT(a, lut)
    if 2 < t < 5:

        def hero(d):
            d.rounded_rectangle((134, 235, 946, 444), 40, (17, 29, 44))
            text(d, 540, 310, "SHERP-AI", 43, amber, 10, 6, True)
            text(d, 540, 399, "Driving World", 85, white, 10, -1, True)

        plate(a, hero, min(1, (t - 2) * 3, (5 - t) * 3), (0, 0, 1080, 1920))
    if 8 <= t < 10:

        def tag(d):
            d.rounded_rectangle((138, 262, 942, 402), 26, (16, 29, 44))
            text(d, 540, 323, "GeoVideo preview", 45, white, 10, 1, True)
            text(d, 540, 371, "SIMULATED DASHCAM", 28, amber, 10, 4, True)

        plate(a, tag, min(1, (t - 8) * 5, (10 - t) * 5), (0, 0, 1080, 1920))
    if t >= 10:
        a = mix(a, np.full_like(a, (27, 19, 13)), 0.88 * smooth(t - 10))

        def end(d):
            mark(d, 446, 582, 188)
            text(d, 540, 969, "SHERP-AI", 157, white, 1, -3, True)
            text(d, 540, 1103, "INTELLIGENCE FOR", 41, white, 10, 7, True)
            text(d, 540, 1178, "THE PHYSICAL WORLD", 41, white, 10, 7, True)

        plate(a, end, smooth((t - 10.25) * 1.6), (0, 0, 1080, 1920))
    return cv.convertScaleAbs(a, alpha=smooth(t / 0.28) * smooth((15 - t) / 0.5))


def stills(dest):
    a = read("d", 576)
    b = read("o", 22)
    x = np.arange(1920, dtype="f")[None, :]
    y = np.arange(1080, dtype="f")[:, None]
    u = np.clip((x - y * 0.6 - 340) / 730, 0, 1)
    u = u * u * (3 - 2 * u)
    car = cv.warpAffine(
        a,
        np.float32([[1, 0, 484], [0, 1, 0]]),
        (1920, 1080),
        borderMode=cv.BORDER_REPLICATE,
    )
    planet = cv.warpAffine(
        b,
        np.float32([[1, 0, -450], [0, 1, 15]]),
        (1920, 1080),
        borderMode=cv.BORDER_REPLICATE,
    )
    a = cv.blendLinear(car, planet, u, 1 - u)
    a = cv.convertScaleAbs(a, alpha=0.92)
    ramp = np.clip(0.17 + y * 0.00108, 0, 1) * np.clip(0.09 + x * 0.00088, 0.3, 1)
    a = cv.blendLinear(a, np.full_like(a, (28, 17, 9)), ramp, 1 - ramp)

    def title(d):
        mark(d, 104, 107, 106)
        text(d, 245, 206, "SHERP-AI", 117, white, 1, -2)
        text(d, 107, 304, "INTELLIGENCE FOR THE PHYSICAL WORLD", 32, white, 10, 4)

    plate(a, title)
    cv.imwrite(str(dest / "Poster.jpg"), a, [1, 98])
    a = read("d", 583)
    v = np.clip(0.09 + y * 0.0019, 0, 1) + x * 0
    a = cv.blendLinear(a, np.full_like(a, (25, 14, 8)), v, 1 - v)

    def thumb(d):
        mark(d, 100, 84, 120)
        text(d, 266, 192, "SHERP-AI", 125, white, 1, -3)
        text(d, 104, 308, "Driving World", 69, white, 10)

    plate(a, thumb)
    cv.imwrite(
        str(dest / "Thumbnail.jpg"),
        cv.resize(a, (1280, 720), interpolation=cv.INTER_AREA),
        [1, 96],
    )


def cuts(encode, dest):
    stills(dest)
    for n, spans, lines in [
        (
            30,
            [
                (0, 3),
                (14, 17),
                (22, 26),
                (29, 32),
                (36, 41),
                (47, 49),
                (73, 75),
                (81, 83),
                (96, 97),
                (115, 120),
            ],
            [(0.53, 0), (6.64, 4), (10.96, 6), (14.6, 7), (25.47, 18)],
        ),
        (
            15,
            [(2, 4), (22, 25), (29, 32), (81, 83), (115, 120)],
            [(2.42, 4), (10.54, 18)],
        ),
    ]:
        folder = C / f"cut{n}"
        folder.mkdir(exist_ok=True)
        index = 0
        for start, end in spans:
            for i in range(start * 24, end * 24):
                file = folder / f"{index:04}.jpg"
                if n == 30:
                    import shutil

                    shutil.copyfile(C / f"edit/{i:04}.jpg", file)
                else:
                    cv.imwrite(str(file), portrait(i / 24, index / 24), [1, 97])
                index += 1
        assert index == 24 * n
        sub = soundtrack(n, lines, dest)
        encode(
            str(n) + "s",
            n,
            folder / "%04d.jpg",
            C / f"{n}.wav",
            sub,
            [
                "-preset",
                "veryfast",
                "-b:v",
                "7600k",
                "-maxrate",
                "13M",
                "-bufsize",
                "16M",
            ],
        )
