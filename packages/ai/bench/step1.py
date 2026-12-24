import json, sys, statistics
from link import Index, link, covers, Embedder
import os
T=float(os.environ.get("T","0"))
from devatoms import A
dev = [dict(c, atoms=A[c["id"]]) for c in json.load(open("bench.json"))]
held = json.load(open("heldout.json"))
indexes = {}
def run(cases, label, show=False):
    need = hit = 0; sizes = []; full = 0; scored = 0
    for c in cases:
        if not c["atoms"]: continue
        ix = indexes.get(c["corpus"])
        if ix is None:
            ix = indexes[c["corpus"]] = Index(c["corpus"])
            if T: ix.embedder = Embedder(ix, T)
        cands = link(ix, c["question"])
        sizes.append(len(cands))
        ok = [covers(cands, a) for a in c["atoms"]]
        need += len(ok); hit += sum(ok); scored += 1; full += all(ok)
        if show and not all(ok): print(f"  miss {c['id']}: {[a for a, o in zip(c['atoms'], ok) if not o]}")
    print(f"{label}: atoms {hit}/{need} ({100*hit/need:.0f}%), questions with every atom {full}/{scored}, candidates median {statistics.median(sizes)} max {max(sizes)}")
run(dev, "dev (the 30)", show=True)
if "--held" in sys.argv: run(held, "held out", show=True)
