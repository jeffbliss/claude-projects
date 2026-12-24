"""Matching for tools/register.py: how far is a patch of an old photo from the same patch today?

Pictures are compared by the direction of their edges, not their brightness, because a field that was dark in
1938 may be bright today. The edge angle is doubled, so a light road on dark ground and a dark road on light
ground look alike.
"""
import numpy as np
from scipy import fft, ndimage


def edges(a, bad=None, sigma=1.5):
    """Contrast-blind edge picture (complex: angle doubled, strength evened out over about 120 m)."""
    if bad is None:
        bad = ~np.isfinite(a) | (a == 0)
    a = np.where(bad, 0, a).astype(np.float32)
    if bad.any():
        near = ndimage.gaussian_filter((~bad).astype(np.float32), 8)
        a = np.where(bad, ndimage.gaussian_filter(a, 8) / np.maximum(near, 1e-3), a)
    g = ndimage.gaussian_filter(a, sigma, order=(0, 1)) + 1j * ndimage.gaussian_filter(a, sigma, order=(1, 0))
    size = np.abs(g)
    even = np.sqrt(np.maximum(ndimage.uniform_filter(size * size, 121), 0)) + 1e-3
    out = (g / (size + 1e-9)) ** 2 * np.minimum(size / even, 3)
    if bad.any():
        out[ndimage.binary_dilation(bad, iterations=6)] = 0
    return out.astype(np.complex64)


def match(old, ref, cx, cy, win, search, prior=(0.0, 0.0), mask=None):
    """Shift d, in pixels (x right, y down), such that old[c + d] looks like ref[c].

    Returns dx, dy, score (0-1), score over the best rival more than 10 px away, and the 2x2 curvature of the
    peak (xx, yy, xy): sharp in both directions at a junction, flat along a straight road. None if unusable.
    """
    h = win // 2
    px, py = int(round(prior[0])), int(round(prior[1]))
    r0, c0, n = cy - h, cx - h, win + 2 * search
    rr, cc = r0 - search + py, c0 - search + px
    if min(r0, c0, rr, cc) < 0 or rr + n > old.shape[0] or cc + n > old.shape[1]:
        return None
    R = ref[r0:r0 + win, c0:c0 + win]
    if R.shape != (win, win):
        return None
    O = old[rr:rr + n, cc:cc + n]
    t = np.hanning(win + 2)[1:-1]
    w = np.outer(t, t).astype(np.float32)
    if mask is not None:
        w = w * mask[r0:r0 + win, c0:c0 + win]
    k, m = fft.next_fast_len(n), 2 * search + 1
    top = fft.ifft2(fft.fft2(O, (k, k)) * np.conj(fft.fft2(R * w, (k, k)))).real[:m, :m]
    eo = fft.ifft2(fft.fft2(np.abs(O) ** 2, (k, k)) * np.conj(fft.fft2(w, (k, k)))).real[:m, :m]
    er = (np.abs(R) ** 2 * w).sum()
    if er < 1e-3:
        return None
    S = top / np.sqrt(np.maximum(eo, 1e-3) * er)
    i, j = np.unravel_index(S.argmax(), S.shape)
    if not (2 <= i < m - 2 and 2 <= j < m - 2):      # best at the rim of the search: not a real peak
        return None
    yy, xx = np.ogrid[:m, :m]
    rival = S[(yy - i) ** 2 + (xx - j) ** 2 > 100].max()
    y, x = np.mgrid[-2:3, -2:3]
    A = np.c_[x.ravel() ** 2, y.ravel() ** 2, (x * y).ravel(), x.ravel(), y.ravel(), np.ones(25)]
    a, b, c, d, e, _ = np.linalg.lstsq(A, S[i - 2:i + 3, j - 2:j + 3].ravel(), rcond=None)[0]
    H = np.array([[2 * a, c], [c, 2 * b]])
    o = np.zeros(2)
    if abs(np.linalg.det(H)) > 1e-12:
        o = -np.linalg.solve(H, [d, e])
        if np.abs(o).max() > 2:
            o = np.zeros(2)
    return j - search + px + o[0], i - search + py + o[1], S[i, j], S[i, j] / max(rival, 1e-6), -H[0, 0], -H[1, 1], -H[0, 1]


def weights(q, sigma, sharp):
    """2x2 weight of each match from its peak shape: full across a sharp peak, almost none along a straight road."""
    H = np.stack([q[:, 6], q[:, 8], q[:, 8], q[:, 7]], 1).reshape(-1, 2, 2)
    ev, V = np.linalg.eigh(H)
    k = np.clip(ev / sharp, 0, 1)
    k[k < 0.08] *= 0.05
    W = np.einsum("nij,nj,nkj->nik", V, k / sigma ** 2, V)
    return np.c_[W[:, 0, 0], W[:, 1, 1], W[:, 0, 1]]
