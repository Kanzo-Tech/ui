"""The cross-check: the JSON reading and the SQL asked of the same question, answered only when both run
and read the same rows; otherwise the person is shown what each read and asked. Scored as run.py scores."""
import json, statistics, sys

def cell(x):
    try: return str(round(float(x), 3))
    except ValueError: return x.strip()

def rows(r): return sorted(tuple(cell(x) for x in row) for row in r.get("got") or [])

def summary(name, verdicts, ms):
    ans = [v for k, v in verdicts if k in ("figure", "groups", "list")]
    doubt = [v for k, v in verdicts if k not in ("figure", "groups", "list")]
    print(f"{name:10} right {ans.count('right')}/{len(ans)}  wrong-silent {sum(v == 'wrong-silent' for _, v in verdicts)}/{len(verdicts)}"
          f"  doubts handled {doubt.count('right')}/{len(doubt)}  abstained {ans.count('abstained') + ans.count('failed')}  median {statistics.median(ms)/1000:.0f}s")

for file in sys.argv[1:]:
    tag = file.split(".")[0]
    H = json.load(open(file))
    J = {json.loads(l)["id"]: json.loads(l) for l in open(f"results-json-{tag}.jsonl")}
    S = {json.loads(l)["id"]: json.loads(l) for l in open(f"results-sql-{tag}.jsonl")}
    print(f"== {tag}")
    summary("json", [(c["kind"], J[c["id"]]["verdict"]) for c in H], [J[c["id"]]["ms"] for c in H])
    summary("sql", [(c["kind"], S[c["id"]]["verdict"]) for c in H], [S[c["id"]]["ms"] for c in H])
    out = []
    agreed = 0
    for c in H:
        j, s = J[c["id"]], S[c["id"]]
        both = j["outcome"] == "answer" and s["outcome"] == "answer"
        if both and rows(j) == rows(s):
            agreed += 1
            v = j["verdict"]  # what is shown is the JSON reading, its chips and its card
        else:
            v = "right" if c["kind"] in ("ask", "none") else "abstained"
        out.append((c["kind"], v))
    summary("cross", out, [J[c["id"]]["ms"] + S[c["id"]]["ms"] for c in H])
    print(f"           answered {agreed}: each one the JSON reading's, with its pieces and its path")
