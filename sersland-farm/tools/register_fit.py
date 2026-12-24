"""Warp models for tools/register.py. All give a shift (dx, dy) in metres for a place (x, y) in metres."""
import numpy as np
from scipy import ndimage, sparse
from scipy.sparse.linalg import splu

SIMPLE = {"shift": 1, "similarity": 4, "affine": 3, "quadratic": 6}


def basis(name, x, y, frame):
    u, v = (x - frame[0]) / frame[2], (y - frame[1]) / frame[2]
    o = np.ones_like(u)
    return {"shift": np.c_[o], "affine": np.c_[o, u, v], "quadratic": np.c_[o, u, v, u * u, u * v, v * v]}[name]


class Simple:
    """One shift, turn-and-scale, affine or quadratic surface for the whole area."""

    def __init__(self, name, frame):
        self.name, self.frame = name, frame

    def rows(self, x, y):
        if self.name == "similarity":
            u, v = (x - self.frame[0]) / self.frame[2], (y - self.frame[1]) / self.frame[2]
            o, z = np.ones_like(u), np.zeros_like(u)
            return np.stack([np.c_[o, z, u, -v], np.c_[z, o, v, u]], 1).reshape(-1, 4)
        b = basis(self.name, x, y, self.frame)
        z = np.zeros_like(b)
        return np.stack([np.c_[b, z], np.c_[z, b]], 1).reshape(-1, 2 * b.shape[1])

    def penalty(self, u):
        return sparse.csr_matrix((len(self.rows(np.zeros(1), np.zeros(1)).T),) * 2)

    def at(self, x, y):
        return (self.rows(np.asarray(x, float), np.asarray(y, float)) @ self.u).reshape(-1, 2)


class Sheet:
    """A stiff rubber sheet: shifts on a coarse grid that resists bending, but may crease along the joins
    between the air photos the mosaic was pasted together from."""

    def __init__(self, stiff, box, cell=200.0, crease=0.8):
        self.name, self.stiff, self.box, self.cell, self.crease = "sheet %g" % stiff, stiff, box, cell, crease
        self.nx, self.ny = int(np.ceil((box[2] - box[0]) / cell)) + 1, int(np.ceil((box[3] - box[1]) / cell)) + 1
        n = self.n = self.nx * self.ny
        I = np.arange(n).reshape(self.ny, self.nx)
        k = 2 ** 0.5
        bends = [((I[:, :-2], I[:, 1:-1], I[:, 2:]), (1, -2, 1)), ((I[:-2], I[1:-1], I[2:]), (1, -2, 1)),
                 ((I[1:, 1:], I[1:, :-1], I[:-1, 1:], I[:-1, :-1]), (k, -k, -k, k))]
        self.D = sparse.vstack([sum(sparse.csr_matrix((np.full(c.size, float(f)), (np.arange(c.size), c.ravel())), (c.size, n))
                                    for c, f in zip(cells, factors)) for cells, factors in bends]).tocsr()

    def weights(self, x, y):
        u = np.clip((np.asarray(x, float) - self.box[0]) / self.cell, 0, self.nx - 1.001)
        v = np.clip((np.asarray(y, float) - self.box[1]) / self.cell, 0, self.ny - 1.001)
        i, j = u.astype(int), v.astype(int)
        fx, fy = u - i, v - j
        idx = np.stack([j * self.nx + i, j * self.nx + i + 1, (j + 1) * self.nx + i, (j + 1) * self.nx + i + 1], 1)
        return idx, np.stack([(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy], 1)

    def rows(self, x, y):
        idx, w = self.weights(x, y)
        m = len(idx)
        r = np.repeat(np.arange(m) * 2, 4)
        return sparse.csr_matrix((np.r_[w.ravel(), w.ravel()], (np.r_[r, r + 1], np.r_[idx.ravel(), idx.ravel() + self.n])), (2 * m, 2 * self.n))

    def penalty(self, u):
        t = np.hypot(self.D @ u[:self.n], self.D @ u[self.n:]) if u is not None else np.zeros(self.D.shape[0])
        K = self.stiff * self.D.T @ sparse.diags(1 / np.sqrt(1 + (t / self.crease) ** 2)) @ self.D + 1e-6 * sparse.eye(self.n)
        return sparse.block_diag([K, K])

    def at(self, x, y):
        idx, w = self.weights(x, y)
        g = np.c_[self.u[:self.n], self.u[self.n:]]
        return (g[idx] * w[..., None]).sum(1)

    def grid(self):
        return np.stack([self.u[:self.n].reshape(self.ny, self.nx), self.u[self.n:].reshape(self.ny, self.nx)], -1)

    def smooth_at(self, x, y):
        """Like at(), but curved between grid points so that no road is kinked at a grid line. For drawing."""
        c = [np.clip((np.asarray(y) - self.box[1]) / self.cell, 0, self.ny - 1), np.clip((np.asarray(x) - self.box[0]) / self.cell, 0, self.nx - 1)]
        g = self.grid()
        return np.stack([ndimage.map_coordinates(g[..., k], c, order=3, mode="nearest") for k in (0, 1)], -1)


def fit(model, x, y, d, W, sure, rounds=12, cut=3.0):
    """Weighted least squares. W holds xx, yy, xy weights. Automatic matches that disagree are let go step by step
    (Geman-McClure); points marked `sure`, checked by eye, are never dropped, only softened (Huber)."""
    A = sparse.csr_matrix(model.rows(x, y))              # two rows per point: x, then y
    keep, u = np.ones(len(x)), None
    i = np.arange(len(x)) * 2
    for it in range(rounds):
        k = keep
        F = sparse.csr_matrix((np.r_[k * W[:, 0], k * W[:, 1], k * W[:, 2], k * W[:, 2]], (np.r_[i, i + 1, i, i + 1], np.r_[i, i + 1, i + 1, i])))
        K = A.T @ F @ A + model.penalty(u) + 1e-9 * sparse.eye(A.shape[1])
        u = splu(K.tocsc(), permc_spec="MMD_AT_PLUS_A", options={"SymmetricMode": True}).solve(A.T @ (F @ d.ravel()))
        e = (A @ u).reshape(-1, 2) - d
        r = np.sqrt(np.maximum(W[:, 0] * e[:, 0] ** 2 + W[:, 1] * e[:, 1] ** 2 + 2 * W[:, 2] * e[:, 0] * e[:, 1], 0))
        keep = np.where(sure, 1 / np.maximum(1, r / 3), 1 / (1 + (r / max(cut, 8 - it)) ** 2) ** 2)
    model.u, model.r = u, r
    return model
