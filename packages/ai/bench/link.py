"""Step 1 of the reading design, prototyped: a question's words linked to the graph with no model.

Candidates come from three places, all read from the graph and none written by hand for a question:
the names of types, properties and edges; every distinct short text value of every property; and,
for a number in the question, the properties whose type can hold it. Each candidate keeps the words it
came from and why (`evidence`), which is what the reading shows the person.
"""
import os, re, unicodedata
from db import connect

IRREGULAR = {"people": "person", "men": "man", "women": "woman", "children": "child"}
STOP = set("a an the of in on at to by for from with and or is are was were be been do does did how many much what which who whom whose where when why there their it its this that these those per most more than top all each any some have has had get got me my show list give tell".split())

def strip(s): return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")
def stem(w):
    w = w.lower()
    if w in IRREGULAR: return IRREGULAR[w]
    w = re.sub(r"ies$", "y", w)
    w = re.sub(r"(ches|shes|sses|xes)$", lambda m: m.group(0)[:-2], w)
    return re.sub(r"([^s])s$", r"\1", w)
def words(text):
    text = re.sub(r"([a-z])([A-Z])", r"\1 \2", strip(str(text)))
    return [w for w in re.split(r"[^\w]+", text.replace("_", " ")) if w]
def norm(text): return [stem(w) for w in words(text)]

class Index:
    """What a graph offers a question: names and values, by their normalized words."""
    def __init__(self, corpus, max_len=60):
        self.con = con = connect(corpus)
        root = f"/home/user/askbench/fixtures/graphs/{corpus}/graph"
        self.types = sorted(os.listdir(f"{root}/vertex"))
        self.edges = []  # (src, label, dst)
        for e in sorted(os.listdir(f"{root}/edge")):
            src, label, dst = e.split("_", 2)
            self.edges.append((src, label, dst))
        self.entries = []  # (atom, kind, words, text)
        self.columns = {}
        for t in self.types:
            self.entries.append((t, "type", norm(t), t))
            cols = con.sql(f"select column_name, data_type from information_schema.columns where table_name='{t}'").fetchall()
            for c, dt in cols:
                if c.startswith("_") or c == "subject": continue
                self.columns[f"{t}.{c}"] = dt
                self.entries.append((f"{t}.{c}", "property", norm(c), c))
                if dt == "VARCHAR":
                    for (v,) in con.sql(f'select distinct "{c}" from "{t}" where "{c}" is not null and length("{c}") <= {max_len}').fetchall():
                        self.entries.append((f"{t}.{c}={v}", "value", norm(v), v))
        for s, l, d in self.edges:
            self.entries.append((f"{s}.{l}", "edge", norm(l), l))
        self.embedder = None
        self.by_first = {}
        for i, e in enumerate(self.entries):
            if e[2]: self.by_first.setdefault(e[2][0], []).append(i)

def jw(a, b):
    """Jaro-Winkler, for a misspelt word."""
    if a == b: return 1.0
    la, lb = len(a), len(b)
    if not la or not lb: return 0.0
    r = max(la, lb) // 2 - 1
    ma, mb = [False] * la, [False] * lb
    m = 0
    for i in range(la):
        for j in range(max(0, i - r), min(lb, i + r + 1)):
            if not mb[j] and a[i] == b[j]:
                ma[i] = mb[j] = True; m += 1; break
    if not m: return 0.0
    t, k = 0, 0
    for i in range(la):
        if ma[i]:
            while not mb[k]: k += 1
            if a[i] != b[k]: t += 1
            k += 1
    j = (m / la + m / lb + (m - t / 2) / m) / 3
    p = 0
    while p < min(4, la, lb) and a[p] == b[p]: p += 1
    return j + p * 0.1 * (1 - j)

def link(index, question):
    """Every candidate for every span of the question: (span, atom, kind, score, evidence)."""
    q = norm(question)
    content = [i for i, w in enumerate(q) if w not in STOP]
    out = []
    for i, w in enumerate(q):
        if w in STOP: continue
        # Whole entries that start here, matched word for word.
        for k in index.by_first.get(w, []):
            atom, kind, ew, text = index.entries[k]
            if q[i:i + len(ew)] == ew:
                out.append(((i, i + len(ew)), atom, kind, 1.0, f"{kind} «{text}» named whole"))
        # A word inside a longer entry: «Bilbao» in «Bilbao Airport» — not a word that names a type or a
        # property whole, which every value holding it would echo («Airport» in each airport's name).
        names = any(e[2] == [w] for k in index.by_first.get(w, []) for e in [index.entries[k]] if e[1] in ("type", "property", "edge"))
        for atom, kind, ew, text in ([] if names else index.entries):
            if len(ew) > 1 and w in ew[1:] and len(w) > 3:
                out.append(((i, i + 1), atom, kind, 0.6, f"{kind} «{text}» holds the word"))
            elif len(ew) > 1 and ew[0] == w and q[i:i + len(ew)] != ew and len(w) > 3:
                out.append(((i, i + 1), atom, kind, 0.6, f"{kind} «{text}» holds the word"))
        # A misspelt word: one-word entries only.
        if len(w) >= 5:
            for atom, kind, ew, text in index.entries:
                if len(ew) == 1 and ew[0] != w and jw(w, ew[0]) >= 0.92:
                    out.append(((i, i + 1), atom, kind, 0.7, f"{kind} «{text}» spelt alike"))
        # A number: what can hold it.
        if re.fullmatch(r"\d+(\.\d+)?", w):
            year = re.fullmatch(r"1[5-9]\d\d|20\d\d", w)
            for col, dt in index.columns.items():
                if dt in ("DATE", "TIMESTAMP", "TIMESTAMP WITH TIME ZONE") and year:
                    out.append(((i, i + 1), col, "property", 0.5, f"a year, and «{col}» is a date"))
                elif dt in ("INTEGER", "BIGINT", "DOUBLE", "FLOAT", "DECIMAL", "SMALLINT", "HUGEINT", "UINTEGER", "UBIGINT"):
                    out.append(((i, i + 1), col, "property", 0.4, f"a number, and «{col}» is one"))
    # What the named types hold, and what is near them: the model chooses among these, scored low.
    if index.embedder: out += index.embedder(question, [q[i] for i in content])
    named = {c[1].split("=")[0].split(".")[0] for c in out if c[3] >= 0.4}
    for t in named:
        for col in index.columns:
            if col.startswith(t + "."):
                out.append(((-1, -1), col, "property", 0.3, f"a property of «{t}», which the question names"))
    near = set(named)
    for _ in range(2):
        for s, l, d in index.edges:
            if s in near or d in near:
                out.append(((-1, -1), f"{s}.{l}", "edge", 0.2, f"an edge of «{s if s in near else d}»"))
                near |= {s, d}
    for t in near - named:
        out.append(((-1, -1), t, "type", 0.2, "a type near one the question names"))
    # Keep the best evidence per atom.
    best = {}
    for c in out:
        if c[1] not in best or c[3] > best[c[1]][3]: best[c[1]] = c
    return sorted(best.values(), key=lambda c: (-c[3], c[0]))

def covers(cands, atom):
    """Whether an atom the reading needs is among the candidates: a type through itself or anything of it."""
    atoms = {c[1] for c in cands}
    if atom in atoms: return True
    if "." not in atom:  # a type is offered by its own properties, values and edges
        return any(a.split(".")[0] == atom or a.split("=")[0].split(".")[0] == atom for a in atoms)
    return False

import json as _json, math as _math, urllib.request as _rq
_cache = {}
def _embed(texts):
    todo = [t for t in dict.fromkeys(texts) if t not in _cache]
    for i in range(0, len(todo), 64):
        body = _json.dumps({"input": todo[i:i + 64]}).encode()
        req = _rq.Request("http://localhost:8090/v1/embeddings", body, {"content-type": "application/json"})
        for t, d in zip(todo[i:i + 64], _json.load(_rq.urlopen(req))["data"]):
            v = d["embedding"]; n = _math.sqrt(sum(x * x for x in v)); _cache[t] = [x / n for x in v]
    return [_cache[t] for t in texts]

class Embedder:
    """Names, and the values of few-valued properties, by meaning: «prize» near «award», «women» near «female»."""
    def __init__(self, index, threshold, few=50):
        self.threshold = threshold
        counts = {}
        for atom, kind, ew, text in index.entries:
            if kind == "value": counts[atom.split("=")[0]] = counts.get(atom.split("=")[0], 0) + 1
        self.items = [(atom, kind, " ".join(words(text)).lower()) for atom, kind, ew, text in index.entries
                      if kind != "value" or (counts[atom.split("=")[0]] <= few and len(ew) <= 3)]
        self.vectors = _embed([t for _, _, t in self.items])
    def __call__(self, question, content_words):
        spans = list(dict.fromkeys(content_words + [" ".join(p) for p in zip(content_words, content_words[1:])]))
        out = []
        for span, v in zip(spans, _embed(spans) if spans else []):
            for (atom, kind, text), u in zip(self.items, self.vectors):
                s = sum(a * b for a, b in zip(u, v))
                if s >= self.threshold and text != span:
                    out.append(((-2, -2), atom, kind, round(0.5 * s, 3), f"{kind} «{text}» means much the same as «{span}» ({s:.2f})"))
        return out
