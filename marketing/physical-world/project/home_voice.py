"""Performance directions for the two-minute homepage edit. Times in seconds."""

import os
from pathlib import Path

import textwrap
import soundfile as sf

C = Path(os.environ["CACHE"])
TAKES = C / "home-audio"
# Start on the picture, delivery rate, mic level in dB, lines heard together.
# A new line here marks a caption boundary, not a fresh model invocation.
script = [
    (
        1.25,
        0.88,
        -1,
        "You know that little blue line on the map?\nThe one that tells you how to get from here to there?",
    ),
    (7.58, 0.89, -0.5, "It makes a drive look so simple."),
    (
        10.96,
        0.91,
        0,
        "This is Ann Arbor, Michigan.\nWe're going from Munger to Hadley, just under a mile.",
    ),
    (18.38, 0.86, -0.5, "But what does that line leave out?"),
    (21.94, 0.89, -0.4, "Well, for starters, there's us.\nWe're in the blue car."),
    (28.27, 0.90, -0.3, "See that orange car up ahead?"),
    (32.28, 0.89, 0, "Right now, we're thirty meters apart."),
    (35.65, 0.88, -0.6, "Watch what happens when they brake."),
    (40.50, 0.81, -1.2, "And just like that... we're down to nine."),
    (45.75, 0.88, -0.4, "Now, from the driver's seat, how far away does that look?"),
    (
        51.38,
        0.91,
        0,
        "In SHERP-AI, we can take that same drive\nand see it from just about any angle.",
    ),
    (63.70, 0.86, -0.7, "And there's our little blue line again."),
    (
        68.98,
        0.94,
        0,
        "Remember those buildings we drove past?\nSHERP-AI can pick out rooftops like these from a single photo.",
    ),
    (
        78.18,
        0.93,
        -0.5,
        "There's that orange car!\nThis time, we're following it through a video of the drive.",
    ),
    (
        86.05,
        0.93,
        0.2,
        "Zoom out, and you can see where Michigan's greenhouse gas emissions come from.",
    ),
    (
        92.43,
        0.94,
        0,
        "Or, take that same photo of Ann Arbor.\nWhich blocks do you think get the hottest?",
    ),
    (100.31, 0.86, -0.2, "You can pick a house on the map, and take a look inside."),
    (
        105.93,
        0.94,
        0,
        "This map started with ninety-six records.\nFive of them were duplicates.",
    ),
    (112.03, 0.86, -0.7, "Funny how much a little blue line leaves out."),
    (116.45, 0.82, -0.6, "SHERP-AI."),
]
blend = {"af_bella": 0.49, "af_heart": 0.255, "af_nicole": 0.20, "af_sarah": 0.055}


# Measured pauses inside the selected takes. Let captions change on the
# thought rather than forcing a separate speech take per subtitle.
splits = {0: 2.64, 2: 2.18, 4: 1.95, 10: 3.20, 12: 2.74, 13: 1.67, 15: 2.74, 17: 2.79}


def captions():
    def stamp(t, vtt):
        ms = round(t * 1000)
        return f"00:{ms//60000:02}:{ms//1000%60:02}{'.' if vtt else ','}{ms%1000:03}"

    # Keep short phrases intact where line breaks affect meaning.
    breaks = {
        "The one that tells you how": "to get from here to there?",
        "We're going from Munger to Hadley,": "just under a mile.",
        "Now, from the driver's seat,": "how far away does that look?",
        "SHERP-AI can pick out rooftops": "like these from a single photo.",
        "This time, we're following it": "through a video of the drive.",
        "Zoom out, and you can see where": "Michigan's greenhouse gas emissions come from.",
        "You can pick a house on the map,": "and take a look inside.",
    }
    wrapped = {a + " " + b: a + "\n" + b for a, b in breaks.items()}
    cues = []
    for i, (t, _, _, line) in enumerate(script):
        info = sf.info(TAKES / f"{i:02}.wav")
        start = t - 0.08
        end = t + info.frames / info.samplerate + 0.34
        times = [start] + ([t + splits[i]] if i in splits else []) + [end]
        for a, b, phrase in zip(times[:-1], times[1:], line.splitlines(), strict=True):
            assert b - a > 1 and b <= 120 and (not cues or a >= cues[-1][1])
            words = wrapped.get(
                phrase, textwrap.fill(phrase, width=46, break_on_hyphens=False)
            )
            assert len(words.splitlines()) <= 2
            cues.append((a, b, words))
    for vtt in [False, True]:
        entries = []
        for j, (a, b, words) in enumerate(cues, 1):
            entry = f"{stamp(a,vtt)} --> {stamp(b,vtt)}\n{words}"
            entries.append(entry if vtt else f"{j}\n{entry}")
        (C / ("home.vtt" if vtt else "home.srt")).write_text(
            ("WEBVTT\n\n" if vtt else "") + "\n\n".join(entries) + "\n"
        )


def render(indices):
    from kokoro_onnx import Kokoro

    k = Kokoro(str(C / "kokoro.onnx"), str(C / "voices.bin"))
    style = sum(w * k.get_voice_style(key) for key, w in blend.items())
    TAKES.mkdir(exist_ok=True)
    for i in indices:
        t, speed, _, line = script[i]
        sentence = line.replace("\n", " ")
        phonemes = k.tokenizer.phonemize(sentence, "en-us")
        for word, sound in [("SHERP-AI", "ʃˈɜːɹp ˈeɪ ˈaɪ"), ("Munger", "mˈʌŋɡɚ")]:
            if word in sentence:
                phonemes = phonemes.replace(k.tokenizer.phonemize(word, "en-us"), sound)
        audio, sr = k.create(phonemes, voice=style, speed=speed, is_phonemes=True)
        assert sr == 24000
        sf.write(TAKES / f"{i:02}.wav", audio, sr, subtype="FLOAT")
        print(i, round(t + len(audio) / sr, 2), phonemes, flush=True)


if __name__ == "__main__":
    import sys

    if sys.argv[1:] != ["captions"]:
        render(map(int, sys.argv[1:]) if sys.argv[1:] else range(len(script)))
    captions()
