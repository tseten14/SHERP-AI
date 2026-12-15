from pathlib import Path
import os
import sys
import time
import soundfile as sf
from kokoro_onnx import Kokoro
import numpy as np

c = Path(os.environ["CACHE"])
# Seconds, next cut, subtitle. Keep the voice and caption timelines together.
cues = [
    (1.0, 5.7, "From up here, the world looks still."),
    (6.4, 9.9, "Come a little closer."),
    (10.65, 15.4, "In Ann Arbor, Michigan, explore the city in three dimensions."),
    (16.1, 21.5, "Pick a street. Follow it all the way down to the pavement."),
    (22.9, 26.9, "Welcome to Driving World."),
    (28.0, 32.2, "This route follows real streets, from Munger to Hadley."),
    (33, 36.35, "Now watch the car ahead."),
    (37.0, 40.5, "It brakes. The gap closes."),
    (41.45, 44.7, "Our car comes to a stop."),
    (46.8, 50.5, "Change your point of view."),
    (51.7, 57.4, "See where the vehicles are, and how their paths cross."),
    (60.6, 67.9, "Pull back, and one trip becomes part of a much bigger network."),
    (
        69.65,
        76.85,
        "From the air, computer vision traces rooftops, turning imagery into building outlines you can review.",
    ),
    (78.6, 85.2, "At street level, follow the same vehicle from frame to frame."),
    (86.5, 91.35, "Across Michigan, map estimates of greenhouse gas emissions."),
    (
        92.35,
        98.65,
        "Back in Ann Arbor, predict relative heat patterns from an aerial image.",
    ),
    (99.5, 105.7, "Select a property. Walk through a simulated interior."),
    (
        106.45,
        111.85,
        "Even a duplicate record matters. Clean the data before it reaches the map.",
    ),
    (114.5, 119.65, "SHERP-AI. Intelligence for the physical world."),
]


def stamp(t):
    n = round(t * 1000)
    return f"00:{n//60000:02}:{n//1000%60:02},{n%1000:03}"


if __name__ == "__main__":
    t = time.time()
    k = Kokoro(str(c / "kokoro.onnx"), str(c / "voices.bin"))
    (c / "audio").mkdir(exist_ok=True)
    print(k.get_voices(), flush=True)
    for voice in sys.argv[1:]:
        subs = []
        for i, (start, end, text) in enumerate(cues):
            speed = 0.94 if i not in [2, 5, 17] else 1.02
            spoken = k.tokenizer.phonemize(text, "en-us")
            if i == 18:
                spoken = "ʃˈɜːɹp ˈeɪ ˈaɪ. " + k.tokenizer.phonemize(
                    "Intelligence for the physical world.", "en-us"
                )
            if i == 5:
                spoken = (
                    k.tokenizer.phonemize(
                        "This route follows real streets, from", "en-us"
                    )
                    + " mˈʌŋɡɚ "
                    + k.tokenizer.phonemize("to Hadley.", "en-us")
                )
            for attempt in range(3):
                x, sr = k.create(
                    spoken, voice=voice, speed=speed, lang="en-us", is_phonemes=True
                )
                ii = np.flatnonzero(np.abs(x) > 0.003)
                x = x[max(0, ii[0] - 500) : ii[-1] + 1200]
                if len(x) / sr < end - start:
                    break
                speed *= len(x) / sr / (end - start) * 1.02
            print(i, round(len(x) / sr, 2), round(speed, 2), flush=True)
            sf.write(c / f"audio/{voice}-{i}.wav", x, sr)
            duration = min(end - start, len(x) / sr + 0.3)
            words = text.split()
            parts = [words]
            if len(text) > 48:
                j = min(
                    range(1, len(words)),
                    key=lambda j: abs(len(" ".join(words[:j])) - len(text) / 2),
                )
                parts = [words[:j], words[j:]]
            subs.append(
                f"{i+1}\n{stamp(start)} --> {stamp(start+duration)}\n"
                + "\n".join(" ".join(p) for p in parts)
                + "\n"
            )
        (c / f"{voice}.srt").write_text("\n".join(subs))
    print("elapsed", time.time() - t)
