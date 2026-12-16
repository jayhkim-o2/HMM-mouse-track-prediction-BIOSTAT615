"""Compare the JavaScript HMM answers with the independent Python version (SPEC test 3).

Usage (from the repo root):
    node sim/export_cases.mjs
    python python/compare.py            # Windows: py python/compare.py

Exits with code 1 if anything differs by more than 1e-9 (relative for log-likelihoods of long
sequences), so the deploy workflow can stop on a failure.
"""

import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from hmm_check import forward_log, viterbi_log  # noqa: E402

TOL = 1e-9


def main():
    path = Path(__file__).parent.parent / "results" / "hmm_cases.json"
    cases = json.loads(path.read_text())["cases"]
    failures = []
    worst_filtered = worst_loglik = worst_vit = 0.0
    for c in cases:
        m = c["model"]
        init, A, B = np.array(m["init"]), np.array(m["A"]), np.array(m["B"])
        symbols = np.array(c["symbols"], dtype=int)

        filtered, log_lik = forward_log(init, A, B, symbols)
        path_py, logp_py = viterbi_log(init, A, B, symbols)

        d_f = float(np.max(np.abs(filtered - np.array(c["filtered"]))))
        # Log-likelihoods of 1,000-step sequences are in the thousands; compare relatively.
        d_ll = abs(log_lik - c["logLik"]) / max(1.0, abs(c["logLik"]))
        d_v = abs(logp_py - c["viterbi_logProb"]) / max(1.0, abs(c["viterbi_logProb"]))
        worst_filtered, worst_loglik, worst_vit = max(worst_filtered, d_f), max(worst_loglik, d_ll), max(worst_vit, d_v)

        problems = []
        if d_f > TOL:
            problems.append(f"filtered differ by {d_f:.2e}")
        if d_ll > TOL:
            problems.append(f"log-likelihood differs by {d_ll:.2e}")
        if d_v > TOL:
            problems.append(f"Viterbi log-prob differs by {d_v:.2e}")
        if path_py != c["viterbi_path"]:
            problems.append("Viterbi paths differ")
        if problems:
            failures.append(f"{c['label']} (T={len(symbols)}): " + "; ".join(problems))

    print(f"Compared {len(cases)} cases (JavaScript core/hmm.js vs independent NumPy version).")
    print(f"  worst filtered-probability difference: {worst_filtered:.2e}")
    print(f"  worst relative log-likelihood difference: {worst_loglik:.2e}")
    print(f"  worst relative Viterbi log-probability difference: {worst_vit:.2e}")
    if failures:
        print(f"FAIL: {len(failures)} case(s) differ:")
        for f in failures[:20]:
            print("  " + f)
        sys.exit(1)
    print("PASS: all filtered probabilities, log-likelihoods and Viterbi paths agree within 1e-9.")


if __name__ == "__main__":
    main()
