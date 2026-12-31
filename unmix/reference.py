"""Makes unmix/reference_tests.blood: numbers from the code of Stem Fission itself, with made-up masks instead of its weights.

Needs PyTorch and torchaudio, and a checkout of github.com/facebookresearch/stem-fission (made with 5f4ab8b5):
    PYTHONPATH=path/to/stem-fission python unmix/reference.py > unmix/reference_tests.blood
"""

import torch
from torch import nn
from torchaudio.functional import resample

from stem_fission.encoder import log_mel_spectrogram
from stem_fission.pipeline import StemSeparator
from stem_fission.separator import Separator

RATE = 48000
# At some lengths torchaudio rounds the changed length in 32 bits and loses a frame. Here it does not.
FRAMES = 9 * RATE + 120
STEMS = ("drums", "bass", "other", "vocals")
mels, spectra = [], []


def song():
    """The same as `made_up` in unmix_tests.blood."""
    t = torch.arange(FRAMES, dtype=torch.float64) / RATE
    tau = 2 * torch.pi
    left = 0.3 * torch.sin(tau * 110 * t) + 0.2 * torch.sin(tau * (300 + 400 * t) * t) + 0.1 * torch.sin(tau * 9001 * t)
    right = 0.25 * torch.sin(tau * 111.5 * t) + 0.2 * torch.sin(tau * 2500 * t) * torch.sin(tau * 3 * t) ** 8
    return torch.stack((left, right)).float()


class Encoder(nn.Module):
    def __init__(self):
        super().__init__()
        self.weight = nn.Parameter(torch.zeros(1))

    def forward(self, audio):
        mels.append(log_mel_spectrogram(resample(audio.mean(1), 44100, 24000))[0])


class Masks(Separator):
    def __init__(self):
        nn.Module.__init__(self)
        self.outputs, self.inputs, self.pass_embedding = 4, 1, None

    def forward(self, mixture, features, passes=1):
        return self._estimate(mixture.unsqueeze(1), [torch.zeros(1)])

    def _transform(self, spectrum, residuals, embedding):
        spectra.append(spectrum[0])
        c, f, b = (torch.arange(n, dtype=torch.float64) for n in (16, 801, 1025))
        return (0.5 * torch.cos(0.37 * c[:, None, None] + 0.011 * f[:, None] + 0.0023 * b)).float()[None]


def table(name, rows):
    print(f"priv const {name}: [[f64; {len(rows[0])}]; {len(rows)}] = [")
    for row in rows:
        print("    [" + ", ".join(str(int(x)) + ".0" if i < len(row) - 1 else f"{x:.9f}" for i, x in enumerate(row)) + "],")
    print("]\n")


with torch.inference_mode():
    parts = StemSeparator(Encoder(), {STEMS: Masks()}, STEMS).separate(song(), RATE)

print("/// Made by unmix/reference.py. Do not edit.\nnamespace unmix\n")
print("// Piece, row, band, value.")
table("MEL_REFERENCE", [(p, r, b, mels[p][r, b].item()) for p in (0, 1) for r in (0, 1, 57, 400, 798, 799) for b in (0, 1, 9, 40, 90, 127)])
print("// Piece, plane, row, bin, value. Piece 3 ends beyond the song.")
table("SPECTRUM_REFERENCE", [(p, c, r, b, spectra[p][c, r, b].item()) for p in (0, 1, 3) for c in range(4) for r in (0, 1, 333, 650, 800) for b in (5, 116)])
print("// Part (drums, bass, voice), side, frame, value.")
places = (0, 1, 777, 150000, 191999, 192001, 200000, 230400, 383990, 400000, FRAMES - 2, FRAMES - 1)
table("PARTS_REFERENCE", [(i, s, n, parts[name][s, n].item()) for i, name in enumerate(("drums", "bass", "vocals")) for s in (0, 1) for n in places])
