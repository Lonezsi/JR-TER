"""Makes web/daw/sounds/: the DAW's default instruments as small public-domain recordings.

Run it again whenever the list below changes (Python standard library only, no ffmpeg, no numpy):

    python tools/daw_sounds.py

It downloads the source recordings (CC0 1.0, pinned to one commit each) into a temp folder
(never into the repo), turns each into a short mono 16-bit WAV (22050 Hz for the pitched
instruments, 44100 Hz for drums: trimmed, faded, levelled, the pad crossfaded into a loop),
and writes web/daw/sounds/*.wav, kits.json (how the DAW maps notes to them) and LICENSES.txt.
The pitch of every pitched recording is measured, so a wrong octave in a file name can't
put a zone an octave off.
"""
import array
import json
import math
import os
import struct
import sys
import tempfile
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(HERE, "web", "daw", "sounds")
CACHE = os.path.join(tempfile.gettempdir(), "daw-sounds-src")

REPOS = {
    "VCSL": ("sgossner/VCSL", "c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e"),
    "VSCO": ("sgossner/VSCO-2-CE", "440300901dfe9275fd84e0b7763af1f8443ae62e"),
}
PIANO = "Chordophones/Zithers/Upright Piano, Yamaha/Sustains/Upright1_Sus_%s_vl2_rr1.wav"
BASS = "Strings/Solo Contrabass/Pizz/BKCtbss_Pizz_%s_v3_rr1.wav"
PAD = "Strings/Violin Section/susVib/VlnEns_susVib_%s_v1.wav"
HARP = "Strings/Harp/KSHarp_%s_mf.wav"
PERC = "Idiophones/Struck Idiophones/"
MEMB = "Membranophones/Struck Membranophones/"

# (instrument, repo, path, note name or None, rate, longest seconds)
PITCHED = (
    [("piano", "VCSL", PIANO % n, n, 22050, 2.0) for n in ("C1", "G1", "C2", "G2", "C3", "G3", "C4", "G4", "C5", "G5", "C6")]
    + [("bass", "VSCO", BASS % n, n, 22050, 1.2) for n in ("E0", "A#0", "C1", "E1")]
    + [("pad", "VSCO", PAD % n, n, 22050, 2.0) for n in ("G2", "D3", "A3", "E4", "B4")]
    + [("pluck", "VSCO", HARP % n, n, 22050, 1.5) for n in ("F2", "C3", "G3", "D4", "A4", "E5", "B5")]
)
# (file, repo, path, longest seconds, level)
DRUMS = [
    ("kick.wav", "VSCO", "VSCO 1 Percussion/drums/bass/bdrum_muted_ff_1.wav", 0.6, 1.0),
    ("snare.wav", "VCSL", MEMB + "Snare Drum, Modern 1/Snare2_HitSN_v5_rr1_Mid.wav", 0.6, 1.0),
    ("hat-closed.wav", "VCSL", PERC + "Hi-Hat Cymbal/HiHat_HitC_v3_rr1_Mid.wav", 0.6, 0.6),
    ("hat-open.wav", "VCSL", PERC + "Hi-Hat Cymbal/HiHat_HitO_rr1_Mid.wav", 1.0, 0.6),
    ("clap.wav", "VCSL", PERC + "Claps/Clap_rr1.wav", 0.6, 0.85),
    ("tom-high.wav", "VCSL", MEMB + "Tom 1/Mallet/TomH_HitM_v3_rr1_Mid.wav", 0.6, 0.95),
    ("tom-low.wav", "VCSL", MEMB + "Tom 2/Mallet/TomL_HitM_v3_rr1_Mid.wav", 0.6, 0.95),
]
# How loud each plays against the others (the recordings are levelled alone; the old synth was louder).
GAIN = {"piano": 1.5, "pad": 1.4, "bass": 1.8, "pluck": 1.0}
PEAK = 0.891  # -1 dBFS
NAMES = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def fetch(repo, path):
    name, sha = REPOS[repo]
    dest = os.path.join(CACHE, repo, path.replace("/", "__"))
    if not os.path.isfile(dest):
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        url = "https://raw.githubusercontent.com/%s/%s/%s" % (name, sha, urllib.parse.quote(path, safe="/"))
        print("downloading", path)
        with urllib.request.urlopen(url, timeout=60) as r, open(dest, "wb") as f:
            f.write(r.read())
    return dest


def read_wav(path):
    """Mono floats and the sample rate from a PCM or float RIFF/WAVE file."""
    data = open(path, "rb").read()
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise ValueError("not a wav: " + path)
    pos, fmt, pcm = 12, None, b""
    while pos + 8 <= len(data):
        tag, size = data[pos:pos + 4], struct.unpack("<I", data[pos + 4:pos + 8])[0]
        body = data[pos + 8:pos + 8 + size]
        if tag == b"fmt ":
            fmt = struct.unpack("<HHIIHH", body[:16])
        elif tag == b"data":
            pcm = body
        pos += 8 + size + (size & 1)
    tag, ch, sr, _, _, bits = fmt
    n = len(pcm) // (bits // 8)
    if bits == 16:
        s = array.array("h"); s.frombytes(pcm[:n * 2]); v = [x / 32768.0 for x in s]
    elif bits == 24:
        v = []
        for i in range(n):
            x = pcm[i * 3] | pcm[i * 3 + 1] << 8 | pcm[i * 3 + 2] << 16
            v.append((x - (1 << 24) if x >= 1 << 23 else x) / 8388608.0)
    elif bits == 32 and tag == 3:
        s = array.array("f"); s.frombytes(pcm[:n * 4]); v = list(s)
    elif bits == 32:
        s = array.array("i"); s.frombytes(pcm[:n * 4]); v = [x / 2147483648.0 for x in s]
    else:
        raise ValueError("unsupported bit depth %d" % bits)
    return [sum(v[i:i + ch]) / ch for i in range(0, len(v) - ch + 1, ch)], sr


def resample(x, a, b):
    if a == b:
        return list(x)
    ratio = a / b
    cut = min(1.0, b / a) * 0.45  # of the source rate
    half = 16 * max(1.0, ratio)
    out = []
    for j in range(int(len(x) / ratio)):
        c = j * ratio
        i0, i1 = max(0, int(c - half) + 1), min(len(x) - 1, int(c + half))
        acc = 0.0
        for i in range(i0, i1 + 1):
            d = i - c
            w = 0.5 + 0.5 * math.cos(math.pi * d / half)
            t = 2 * cut * d
            acc += x[i] * w * (2 * cut if d == 0 else 2 * cut * math.sin(math.pi * t) / (math.pi * t))
        out.append(acc)
    return out


def trim(x, sr, longest):
    thr = 10 ** (-40 / 20)
    start = next((i for i, v in enumerate(x) if abs(v) > thr), 0)
    start = max(0, start - int(0.002 * sr))
    return x[start:start + int(longest * sr)]


def f0(x, sr):
    """Fundamental in Hz by autocorrelation on a 4x decimated 0.05-0.4 s window."""
    d = 4
    y = [sum(x[i:i + d]) / d for i in range(int(0.05 * sr), min(len(x), int(0.4 * sr)) - d, d)]
    r = sr / d
    lo, hi = int(r / 2000), min(len(y) // 2, int(r / 25))
    sc = []
    for lag in range(lo, hi):
        sc.append(sum(y[i] * y[i + lag] for i in range(len(y) - lag)) / (len(y) - lag))
    best = max(sc)
    for k in range(1, len(sc) - 1):  # the first strong peak, so a sub-octave is not picked
        if sc[k] >= 0.9 * best and sc[k] >= sc[k - 1] and sc[k] >= sc[k + 1]:
            return r / (lo + k)
    return r / (lo + sc.index(best))


# Octave numbering differs by source: the MIDI note of "C3" is 60 in the piano's and the double
# bass's file names, but "C4" is 60 in the harp ones (and C2 in the violin). Worked out from the measured pitch.
OCTAVE_C0 = {"piano": 24, "bass": 24, "pad": 24, "pluck": 12}


def root_of(inst, name, x, sr):
    """The zone's MIDI root from its file name; the measured pitch is printed to catch a wrong octave."""
    pc = NAMES[name[0]] + (1 if "#" in name else 0)
    root = OCTAVE_C0[inst] + 12 * int(name.lstrip("ABCDEFG#")) + pc
    hz = f0(x, sr)
    midi = 69 + 12 * math.log2(hz / 440.0)
    off = (midi - root) * 100
    # Autocorrelation is unreliable above about 800 Hz and for the lowest notes: only warn in between.
    flag = "" if abs(off) < 60 or not 45 < root < 80 else "   <-- CHECK THE OCTAVE"
    print("  %-5s %-4s measured %.1f Hz = midi %.2f, root %d (%+.0f cents)%s" % (inst, name, hz, midi, root, off, flag))
    return root


def fade(x, sr, secs=0.06):
    n = min(len(x), int(secs * sr))
    for i in range(n):
        x[len(x) - n + i] *= 1 - (i + 1) / n
    return x


def loopify(x, sr, a=0.7, b=1.8, xf=0.15):
    x = list(x)
    a, b, n = int(a * sr), min(int(b * sr), len(x) - 1), int(xf * sr)
    for i in range(n):
        w = i / n
        x[b - n + i] = x[b - n + i] * (1 - w) + x[a - n + i] * w
    return x, [round(a / sr, 4), round(b / sr, 4)]


def write_wav(path, x, sr, gain):
    s = array.array("h", (max(-32768, min(32767, int(round(v * gain * 32767)))) for v in x))
    if sys.byteorder == "big":
        s.byteswap()
    pcm = s.tobytes()
    with open(path, "wb") as f:
        f.write(b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVE" + b"fmt "
                + struct.pack("<IHHIIHH", 16, 1, 1, sr, sr * 2, 2, 16) + b"data" + struct.pack("<I", len(pcm)) + pcm)


def peak(x):
    return max(abs(v) for v in x) or 1.0


def main():
    os.makedirs(OUT, exist_ok=True)
    kits, lic, made = {}, [], {}
    for inst, repo, path, note, sr, longest in PITCHED:
        raw, rate = read_wav(fetch(repo, path))
        raw = trim(raw, rate, longest + 0.1)
        root = root_of(inst, note, raw, rate)
        x = trim(resample(raw, rate, sr), sr, longest)
        zone = {"root": root}
        if inst == "pad":
            x, zone["loop"] = loopify(x, sr)
        made.setdefault(inst, []).append((fade(x, sr), sr, "%s-%d.wav" % (inst, root), zone, repo, path))
    for inst, items in made.items():
        gain = PEAK / max(peak(x) for x, *_ in items)
        zones = []
        for x, sr, fname, zone, repo, path in sorted(items, key=lambda t: t[3]["root"]):
            write_wav(os.path.join(OUT, fname), x, sr, gain)
            zones.append(dict(file=fname, **zone))
            lic.append((fname, repo, path, "mono, %d Hz, trimmed%s, faded" % (sr, ", looped with a crossfade" if "loop" in zone else "")))
        kits[inst] = {"zones": zones, "attack": {"pad": 0.15}.get(inst, 0.003), "release": {"piano": 0.3, "pad": 0.6, "bass": 0.15, "pluck": 0.4}[inst],
                       "gain": GAIN[inst]}
    for fname, repo, path, longest, level in DRUMS:
        raw, rate = read_wav(fetch(repo, path))
        x = fade(trim(resample(trim(raw, rate, longest + 0.1), rate, 44100), 44100, longest), 44100)
        write_wav(os.path.join(OUT, fname), x, 44100, PEAK / peak(x) * level)
        lic.append((fname, repo, path, "mono, 44100 Hz, trimmed, faded"))
    tom = lambda f, r: {"file": f, "rate": r}
    kits["drums"] = {"hits": {
        "35": "kick.wav", "36": "kick.wav", "37": "clap.wav", "38": "snare.wav", "39": "clap.wav", "40": "snare.wav",
        "42": "hat-closed.wav", "44": "hat-closed.wav", "46": "hat-open.wav",
        "41": tom("tom-low.wav", 0.85), "43": tom("tom-low.wav", 1), "45": tom("tom-low.wav", 1.15),
        "47": tom("tom-high.wav", 0.9), "48": tom("tom-high.wav", 1), "50": tom("tom-high.wav", 1.12)}}
    doc = {"about": ("The DAW's default sounds (made by tools/daw_sounds.py from CC0 recordings, see LICENSES.txt). "
                     "instruments.<name>.zones: a note plays the zone whose root (MIDI note) is nearest, sped up or slowed "
                     "by 2^((note-root)/12); a zone with loop [from, to] (seconds) loops while the note is held. "
                     "attack and release are seconds, gain is how loud the instrument plays against the others. drums.hits maps a MIDI drum note to a file, or to {file, rate}. "
                     "Files sit beside this one. An instrument not listed here plays the built-in synth."),
           "format": 1, "base": "/daw/sounds/", "instruments": kits}
    with open(os.path.join(OUT, "kits.json"), "w", newline="\n") as f:
        json.dump(doc, f, indent=1); f.write("\n")
    with open(os.path.join(OUT, "LICENSES.txt"), "w", newline="\n") as f:
        f.write("Sources of the DAW's default sounds. Every recording is public domain (CC0 1.0 Universal,\n"
                "https://creativecommons.org/publicdomain/zero/1.0/): credit is not required, but it is given.\n"
                "Made by tools/daw_sounds.py, which also says how to make them again.\n\n")
        for r, (name, sha) in REPOS.items():
            f.write("%s = https://github.com/%s at commit %s\n" % (r, name, sha))
        f.write("\n")
        for fname, repo, path, what in sorted(lic):
            f.write("%s\n    from %s: %s\n    licence: CC0 1.0; changes: %s\n" % (fname, repo, path, what))
    print("done:", sum(os.path.getsize(os.path.join(OUT, n)) for n in os.listdir(OUT)), "bytes")


if __name__ == "__main__":
    main()
