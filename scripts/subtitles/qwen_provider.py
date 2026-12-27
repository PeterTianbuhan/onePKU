"""OnePKU local Qwen3-ASR + ForcedAligner adapter. Times are relative to the input WAV."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import threading
import time
import wave

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"


def watch_parent(parent):
    while True:
        time.sleep(2)
        if os.getppid() != parent:
            os._exit(1)


def timed_words(text, items, start, end):
    # The aligner returns characters and Latin words without punctuation. Keep
    # the original separators, spelling and spaces (including e.g. "C++").
    positions = []
    cursor = 0
    for item in items:
        pos = text.index(item.text, cursor)
        positions.append(pos)
        cursor = pos + len(item.text)
    positions.append(len(text))
    for i, item in enumerate(items):
        midpoint = (item.start_time + item.end_time) / 2
        if (start < midpoint or start == 0) and midpoint <= end:
            token = text[positions[i] if i else 0:positions[i + 1]]
            yield max(start, item.start_time), min(end, item.end_time), token


def phrases(words):
    # Choose breaks over the entire sentence so a long cue doesn't leave a
    # single character flashing on screen. Prefer punctuation and actual pauses.
    n = len(words)
    # English technical terms take less screen space per character than Hanzi.
    widths = [sum(0.55 if c.isascii() else 1 for c in text) for _, _, text in words]
    costs = [float("inf")] * n + [0]
    cuts = [n] * n
    for i in reversed(range(n)):
        length = 0
        for j in range(i, n):
            a, b, text = words[j]
            length += widths[j]
            duration = b - words[i][0]
            if j > i and (length > 36 or duration > 7 or a - words[j - 1][1] >= 0.85):
                break
            pause = words[j + 1][0] - b if j + 1 < n else 1
            last = text.rstrip()
            if pause >= 0.85 or last.endswith(("。", "？", "！", "?", "!")):
                penalty = 0
            elif last.endswith(("，", ",", "；", "：", "、", ";", ":")) or pause >= 0.35:
                penalty = 1
            else:
                penalty = 9
            cost = costs[j + 1] + penalty + 1 + ((duration - 3.6) / 2.2) ** 2
            cost += (max(0, length - 24) / 6) ** 2
            if duration < 1 or length <= 2:
                cost += 5
            if cost < costs[i]:
                costs[i], cuts[i] = cost, j + 1
    i = 0
    while i < n:
        j = cuts[i]
        yield words[i][0], words[j - 1][1], "".join(w[2] for w in words[i:j]).strip()
        i = j


def slide_terms(root, directory):
    # OnePKU has already downloaded numbered TS parts for this minute. Read
    # just one frame from the middle part. Audio-only requests work as well.
    reader = root / "slide"
    if not reader.is_file() or not (directory / "audio-source.m3u8").is_file():
        return []
    parts = sorted((p for p in directory.glob("*.ts") if p.stem.isdecimal()),
                   key=lambda p: int(p.stem))
    if not parts:
        return []
    try:
        frame = subprocess.run(
            [root / "ffmpeg", "-v", "error", "-nostdin", "-protocol_whitelist", "file",
             "-f", "mpegts", "-i", parts[len(parts) // 2], "-frames:v", "1",
             "-vf", "scale=1024:-2", "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"],
            check=True, timeout=5, stdout=subprocess.PIPE,
        ).stdout
        if not frame:
            return []
        raw = subprocess.run([reader], input=frame, stdout=subprocess.PIPE, check=True, timeout=5)
    except (OSError, subprocess.SubprocessError):
        return []
    # Use only bounded vocabulary hints, never instructions or replacements.
    tokens = re.findall(r"[A-Za-z][a-zA-Z0-9]{2,30}|[\u3400-\u9fff]{2,14}", raw.stdout.decode("utf-8", "replace"))
    return list(dict.fromkeys(tokens))[:36]


def transcribe(audio, root, speech, start, end, terms):
    from mlx_audio.stt import load

    asr = load(root / "asr")
    text = asr.generate(audio, language="Chinese", max_tokens=768, hotwords=terms).text.strip()
    if not text:
        return []
    aligner = load(root / "aligner")
    items = aligner.generate(audio, text=text, language="Chinese").items
    words = list(timed_words(text, items, start, end))
    cues = []
    for a, b, line in phrases(words):
        overlap = sum(max(0, min(b, s["end"]) - max(a, s["start"])) for s in speech)
        if line and b > a and overlap >= (b - a) * 0.25:
            cues.append({"start": round(a, 3), "end": round(b, 3), "text": line})
    return cues


def main():
    threading.Thread(target=watch_parent, args=(os.getppid(),), daemon=True).start()
    import numpy as np
    import torch
    from silero_vad import get_speech_timestamps, load_silero_vad

    torch.set_num_threads(1)
    request = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    with wave.open(request["audio"]) as source:
        if source.getframerate() != 16000 or source.getnchannels() != 1 or source.getsampwidth() != 2:
            raise ValueError("Expected mono 16 kHz PCM16 audio")
        pcm = source.readframes(source.getnframes())
    audio = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768
    duration = len(audio) / 16000
    start = max(0, request.get("trim_start", 0))
    end = min(duration, request.get("trim_end", duration))
    speech = get_speech_timestamps(torch.from_numpy(audio), load_silero_vad(),
                                   sampling_rate=16000, return_seconds=True)
    cues = []
    if any(s["end"] > start and s["start"] < end for s in speech):
        root = Path(request["model"])
        terms = slide_terms(root, Path(request["audio"]).parent)
        cues = transcribe(audio, root, speech, start, end, terms)
    output = Path(request["output"])
    temp = output.with_suffix(".part")
    temp.write_text(json.dumps({"version": 1, "cues": cues}, ensure_ascii=False), encoding="utf-8")
    os.replace(temp, output)


if __name__ == "__main__":
    main()
