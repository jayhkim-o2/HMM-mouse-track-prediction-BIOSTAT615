"""Independent Python/NumPy version of the HMM math (SPEC test 3).

Written separately from the JavaScript in core/hmm.js, so that agreement between the two is
real evidence that both are right. Uses log space throughout (a different technique from the
JS's per-step rescaling), so the two implementations do not share their numerical approach.
"""

import numpy as np


def _logsumexp(a, axis=None):
    """log(sum(exp(a))) computed without underflow."""
    m = np.max(a, axis=axis, keepdims=True)
    m = np.where(np.isfinite(m), m, 0.0)
    out = m + np.log(np.sum(np.exp(a - m), axis=axis, keepdims=True))
    return np.squeeze(out, axis=axis) if axis is not None else out.item()


def forward_log(init, A, B, symbols):
    """Forward algorithm in log space.

    Returns (filtered, log_lik): filtered[t] = P(state at t | symbols[0..t]).
    """
    log_init, log_A, log_B = np.log(init), np.log(A), np.log(B)
    log_alpha = log_init + log_B[:, symbols[0]]
    filtered = [np.exp(log_alpha - _logsumexp(log_alpha))]
    for o in symbols[1:]:
        # log_alpha_new[j] = logsumexp_i(log_alpha[i] + log_A[i, j]) + log_B[j, o]
        log_alpha = _logsumexp(log_alpha[:, None] + log_A, axis=0) + log_B[:, o]
        filtered.append(np.exp(log_alpha - _logsumexp(log_alpha)))
    return np.array(filtered), _logsumexp(log_alpha)


def viterbi_log(init, A, B, symbols):
    """Most likely state path, in log space. Ties go to the lower state index
    (numpy.argmax returns the first maximum)."""
    log_A, log_B = np.log(A), np.log(B)
    delta = np.log(init) + log_B[:, symbols[0]]
    back = []
    for o in symbols[1:]:
        scores = delta[:, None] + log_A          # scores[i, j]: best path ending i, then i -> j
        back.append(np.argmax(scores, axis=0))
        delta = np.max(scores, axis=0) + log_B[:, o]
    state = int(np.argmax(delta))
    log_prob = float(delta[state])
    path = [state]
    for bp in reversed(back):
        state = int(bp[state])
        path.append(state)
    return path[::-1], log_prob
