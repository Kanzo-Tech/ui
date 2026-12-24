"""The variants of Ask, asked of Qwen3-4B behind llama.cpp, each with the same linker's candidates.

  json      the reading, its every name an enum of the question's candidates (the proposal)
  sentence  the same reading written as a canonical sentence, held to a grammar of the candidates
  tools     SQLRooms' shape: a small schema per kind of view, its names free text, checked after
  sql       the model writes DuckDB SQL over the graph's tables, checked by running it

Every variant gets three attempts, each after the first carrying what was wrong. Usage:
  python3 run.py VARIANT FILE.json [ids…]   → results-VARIANT-FILE.jsonl, resumable
"""
import json, os, re, sys, time, urllib.request
from db import connect
from reading import Schema, compile_reading, Ask, Wrong, NUMERIC, TEMPORAL
from score import same

URL = "http://localhost:8088/v1/chat/completions"
VARIANT, FILE = sys.argv[1], sys.argv[2]
ONLY = set(sys.argv[3:])
CANDS = json.load(open("candidates.json"))
OUT = f"results-{VARIANT}-{os.path.basename(FILE).split('.')[0]}.jsonl"
done = {json.loads(l)["id"] for l in open(OUT)} if os.path.exists(OUT) else set()


def chat(system, user, schema=None, grammar=None, max_tokens=400):
    body = {"messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "temperature": 0.2, "top_p": 0.95, "max_tokens": max_tokens, "seed": 7,
            "chat_template_kwargs": {"enable_thinking": False}}
    if schema: body["response_format"] = {"type": "json_schema", "json_schema": {"schema": schema}}
    if grammar: body["grammar"] = grammar
    req = urllib.request.Request(URL, json.dumps(body).encode(), {"content-type": "application/json"})
    d = json.load(urllib.request.urlopen(req, timeout=600))
    return d["choices"][0]["message"]["content"], d["usage"]


def graph_text(s):
    lines = ["Types and their properties:"]
    for t in s.types:
        props = [f"{c.split('.', 1)[1]} ({dt.lower()})" for c, dt in s.columns.items() if c.startswith(t + ".")]
        lines.append(f"- {t}: {', '.join(props) or 'no properties'}")
    lines.append("Edges (source -label-> target):")
    lines += [f"- {a} -{l}-> {b}" for a, l, b in s.edges]
    return "\n".join(lines)


def cands_text(cs, k=25):
    shown = [c for c in cs if c["kind"] == "value"][:10] + [c for c in cs if c["kind"] != "value"][:k]
    return "What the question's words were linked to in the data (best first):\n" + "\n".join(
        f"- {c['atom']}: {c['evidence']}" for c in shown), shown


RULES = """Answer kinds: "number" is one number (how many, what average); "breakdown" is a number per value of one property (by, per, top N); "list" is the values of one property for the rows that match (which, who, list).
If the question can be read two different ways over this data, answer "ask" and say the readings in "why". If the data cannot answer it (a property it needs does not exist, or it asks why), answer "none" and say what is missing in "why". Never guess a property that is not listed. Ask only when the two readings would give different answers: a question that names its values plainly is not ambiguous, and most questions are not."""


def reading_schema(shown, s):
    atoms = [c["atom"] for c in shown]
    measurable = sorted({a for a in atoms if a in s.types or any(f"{e[0]}.{e[1]}" == a for e in s.edges)}
                        | {a for a in atoms if s.columns.get(a) in NUMERIC} | {a.split("=")[0].split(".")[0] for a in atoms if "." in a and a.split("=")[0].split(".")[0] in s.types})
    props = sorted({a.split("=")[0] for a in atoms if a.split("=")[0] in s.columns})
    values = sorted({a for a in atoms if "=" in a})
    compare = sorted(p for p in props if s.columns[p] in NUMERIC + TEMPORAL)
    nullable = lambda xs: {"anyOf": [{"enum": xs}, {"type": "null"}]} if xs else {"type": "null"}
    filt = []
    if values: filt.append({"type": "object", "properties": {"is": {"enum": values}}, "required": ["is"]})
    if compare: filt.append({"type": "object", "properties": {"field": {"enum": compare}, "op": {"enum": ["=", ">", "<", ">=", "<="]}, "value": {"type": "string", "pattern": "^[0-9][0-9:. -]{0,18}$"}}, "required": ["field", "op", "value"]})
    schema = {"type": "object", "properties": {
        "reading": {"type": "string", "maxLength": 160},
        "answer": {"enum": ["number", "breakdown", "list", "ask", "none"]},
        "measure": {"type": "object", "properties": {"agg": {"enum": ["count", "sum", "avg", "min", "max"]}, "of": {"enum": measurable or ["(none)"]}}, "required": ["agg", "of"]},
        "group": nullable(props), "show": nullable(props),
        "filters": {"type": "array", "items": {"anyOf": filt}, "maxItems": 3} if filt else {"type": "array", "maxItems": 0},
        "order": nullable(["desc", "asc"]), "top": {"anyOf": [{"type": "integer", "minimum": 1, "maximum": 100}, {"type": "null"}]},
        "end": nullable(["from", "to"]),
    }, "required": ["reading", "answer", "measure", "group", "show", "filters", "order", "top", "end"]}
    return schema


KIND = {"number": "figure", "breakdown": "groups", "list": "list", "ask": "ask", "none": "none"}


def unfilter(r):
    r = {**r, "answer": KIND.get(r.get("answer"), r.get("answer"))}
    fs = []
    for f in r.get("filters") or []:
        if "is" in f:
            p, v = f["is"].split("=", 1); fs.append({"field": p, "op": "=", "value": v})
        else:
            fs.append(f)
    return {**r, "filters": fs}


JSON_SYSTEM = f"""You read a question about a graph's data as a short structured reading. Use only the names offered.
measure.of is what is counted (a type or an edge, e.g. Airport.routeTo counts routes) or the numeric property aggregated. group is the property a breakdown is by; show is the property a list shows. A filter "is" pins a value found in the data; a comparison filters a number or a date. Paths between types are found for you: never mention them. On an edge from a type to itself, "end" says which end group or show is on (filters are on the "from" end). top keeps the first n, ordered by the measure.
First write in "reading" how you read the question, in a few words; then the reading itself.
{RULES}

Examples, over a graph of Book (title, year, pages), Author (name, country) and Book -writtenBy-> Author:
"How many books by Italian authors?" → {{"reading":"count books whose author's country is Italy","answer":"number","measure":{{"agg":"count","of":"Book"}},"group":null,"show":null,"filters":[{{"is":"Author.country=Italy"}}],"order":null,"top":null,"end":null}}
"How many books from before 1950?" → {{"reading":"count books, year before 1950","answer":"number","measure":{{"agg":"count","of":"Book"}},"group":null,"show":null,"filters":[{{"field":"Book.year","op":"<","value":"1950"}}],"order":null,"top":null,"end":null}}
"Books by French authors" → {{"reading":"list book titles whose author's country is France","answer":"list","measure":{{"agg":"count","of":"Book"}},"group":null,"show":"Book.title","filters":[{{"is":"Author.country=France"}}],"order":null,"top":null,"end":null}}
"Average pages per country" → {{"reading":"average pages, broken down by author country","answer":"breakdown","measure":{{"agg":"avg","of":"Book.pages"}},"group":"Author.country","show":null,"filters":[],"order":null,"top":null,"end":null}}"""

SENT_SYSTEM = f"""You rewrite a question about a graph's data as one canonical sentence, using only the names offered. Forms:
  count TYPE_OR_EDGE [where CONDITION [and CONDITION]] [by PROPERTY] [top N]
  average|sum|min|max of NUMERIC_PROPERTY [where …] [by PROPERTY] [top N]
  list PROPERTY [where …] [top N by NUMERIC_PROPERTY]
  ask: <the two readings, in your words>
  none: <what the data lacks, in your words>
Answer with a read whenever the offered names can express the question; ask: and none: are for the rare question they cannot.
A CONDITION is a value found in the data, written Type.property = "value", or a comparison, Type.property > 1930. Paths between types are found for you. On an edge from a type to itself, add "at to" to group or list at the target end.
{RULES.replace('answer "ask" and say the readings in "why"', 'write ask: and the readings').replace('answer "none" and say what is missing in "why"', 'write none: and what is missing')}

Examples, over a graph of Book (title, year, pages), Author (name, country) and Book -writtenBy-> Author:
"How many books by Italian authors?" → count Book where Author.country = "Italy"
"How many books from before 1950?" → count Book where Book.year < 1950
"Books by French authors" → list Book.title where Author.country = "France"
"Average pages per country" → average of Book.pages by Author.country"""


def sentence_grammar(shown, s):
    atoms = [c["atom"] for c in shown]
    lit = lambda xs: " | ".join(json.dumps(x) for x in xs) if xs else '"(none)"'
    types = sorted({a for a in atoms if a in s.types or any(f"{e[0]}.{e[1]}" == a for e in s.edges)} | {a.split("=")[0].split(".")[0] for a in atoms if "." in a and a.split("=")[0].split(".")[0] in s.types})
    props = sorted({a.split("=")[0] for a in atoms if a.split("=")[0] in s.columns})
    nums = sorted(p for p in props if s.columns[p] in NUMERIC)
    cmp_ = sorted(p for p in props if s.columns[p] in NUMERIC + TEMPORAL)
    vals = sorted({a for a in atoms if "=" in a})
    valcond = " | ".join(json.dumps(v.split('=')[0] + ' = "' + v.split('=', 1)[1] + '"') for v in vals) or '"(none)"'
    return f"""root ::= read | "ask: " text | "none: " text
read ::= ("count " typ | agg " of " num | "list " prop) wh? by? at? top?
agg ::= "average" | "sum" | "min" | "max"
typ ::= {lit(types)}
prop ::= {lit(props)}
num ::= {lit(nums)}
cmpp ::= {lit(cmp_)}
cond ::= {valcond} | cmpp " " op " " number
op ::= "=" | ">" | "<" | ">=" | "<="
number ::= [0-9] [0-9:.-]{{0,12}}
wh ::= " where " cond (" and " cond)?
by ::= " by " prop
at ::= " at to"
top ::= " top " [1-9] [0-9]? (" by " num)?
text ::= [^\\n]{{1,200}}
"""


def parse_sentence(t):
    t = t.strip()
    if t.startswith("ask:"): return {"answer": "ask", "why": t[4:].strip()}
    if t.startswith("none:"): return {"answer": "none", "why": t[5:].strip()}
    r = {}
    m = re.match(r"^(count (\S+)|(average|sum|min|max) of (\S+)|list (\S+))(.*)$", t)
    rest = m.group(6)
    if m.group(2): r["measure"] = {"agg": "count", "of": m.group(2)}
    elif m.group(3): r["measure"] = {"agg": {"average": "avg"}.get(m.group(3), m.group(3)), "of": m.group(4)}
    else: r["show"] = m.group(5); r["measure"] = None
    fs = []
    w = re.search(r" where (.*?)(?= by | at to| top |$)", rest)
    if w:
        for c in w.group(1).split(" and "):
            mm = re.match(r'(\S+) = "(.*)"$', c) or re.match(r"(\S+) (=|>=|<=|>|<) (\S+)$", c)
            fs.append({"field": mm.group(1), "op": "=", "value": mm.group(2)} if mm.lastindex == 2 else {"field": mm.group(1), "op": mm.group(2), "value": mm.group(3)})
    r["filters"] = fs
    b = re.search(r"(?<!top \d) by (\S+)", rest.split(" top ")[0])
    if b: r["group"] = b.group(1)
    if " at to" in rest: r["end"] = "to"
    tp = re.search(r" top (\d+)(?: by (\S+))?", rest)
    if tp:
        r["top"] = int(tp.group(1)); r["order"] = "desc"
        if tp.group(2): r["by"] = tp.group(2)
    r["answer"] = "list" if "show" in r else "groups" if "group" in r else "figure"
    if r["answer"] == "figure" and r.get("top") and r.get("measure"): pass
    return r


TOOLS_SYSTEM = f"""You answer a question about a graph's data by calling one view tool, as a dashboard agent does. Tools:
- stat: one number. {{"tool":"stat","agg":"count|sum|avg|min|max","of":"Type, Source.edge or Type.property","filters":[{{"field":"Type.property","op":"=","value":"…"}}]}}
- bar_chart: a breakdown. {{"tool":"bar_chart","group":"Type.property","agg":…,"of":…,"filters":[…],"sort":"value-desc|value-asc","maxBars":N}}
- table: a list. {{"tool":"table","column":"Type.property","filters":[…],"limit":N}}
- ask: {{"tool":"ask","why":"the two readings"}}   none: {{"tool":"none","why":"what the data lacks"}}
Name properties as Type.property. Paths between types are found for you. On an edge from a type to itself, add "end":"to" to group or list at the target end.
If the question can be read two ways over this data, call ask. If the data cannot answer it, call none.

Examples, over a graph of Book (title, year, pages), Author (name, country) and Book -writtenBy-> Author:
"How many books by Italian authors?" → {{"tool":"stat","agg":"count","of":"Book","filters":[{{"field":"Author.country","op":"=","value":"Italy"}}]}}
"How many books from before 1950?" → {{"tool":"stat","agg":"count","of":"Book","filters":[{{"field":"Book.year","op":"<","value":"1950"}}]}}
"Books by French authors" → {{"tool":"table","column":"Book.title","filters":[{{"field":"Author.country","op":"=","value":"France"}}]}}
"Average pages per country" → {{"tool":"bar_chart","group":"Author.country","agg":"avg","of":"Book.pages"}}"""

TOOLS_SCHEMA = {"type": "object", "properties": {"tool": {"enum": ["stat", "bar_chart", "table", "ask", "none"]}, "why": {"type": "string", "maxLength": 200},
    "agg": {"enum": ["count", "sum", "avg", "min", "max"]}, "of": {"type": "string", "maxLength": 60}, "group": {"type": "string", "maxLength": 60}, "column": {"type": "string", "maxLength": 60},
    "filters": {"type": "array", "maxItems": 3, "items": {"type": "object", "properties": {"field": {"type": "string", "maxLength": 60}, "op": {"enum": ["=", ">", "<", ">=", "<="]}, "value": {"type": "string", "maxLength": 80}}, "required": ["field", "op", "value"]}},
    "sort": {"enum": ["value-desc", "value-asc"]}, "maxBars": {"type": "integer", "minimum": 1, "maximum": 100}, "limit": {"type": "integer", "minimum": 1, "maximum": 1000}, "end": {"enum": ["from", "to"]}},
    "required": ["tool"]}


def from_tool(t):
    k = t.get("tool")
    if k in ("ask", "none"): return {"answer": k, "why": t.get("why", "")}
    r = {"filters": t.get("filters") or [], "end": t.get("end")}
    if k == "stat": r.update(answer="figure", measure={"agg": t.get("agg", "count"), "of": t.get("of")})
    elif k == "bar_chart": r.update(answer="groups", group=t.get("group"), measure={"agg": t.get("agg", "count"), "of": t.get("of") or (t.get("group") or "").split(".")[0] or None}, top=t.get("maxBars"), order="asc" if t.get("sort") == "value-asc" else ("desc" if t.get("maxBars") else None))
    else: r.update(answer="list", show=t.get("column"), measure=None, top=t.get("limit"))
    return r


SQL_SYSTEM = """You write one DuckDB SQL query answering a question about a graph's data. Each vertex type is a table with its properties as columns and `_graphArVertexIndex` as its key. Each edge `Source -label-> Target` is a table named Source_label_Target with columns src and dst, the key of each end. A figure is one row with one number; a breakdown is two columns, the label and the number; a list is one column.
Answer with SQL whenever the tables can answer the question. Only if the question can be read two ways that give different answers, answer only `ASK: ` and the two readings. If the data cannot answer it, answer only `NONE: ` and what is missing. Otherwise answer only the SQL, with no explanation.

Examples, over Book (title, year, pages), Author (name, country) and Book_writtenBy_Author:
"How many books by Italian authors?" → SELECT count(*) FROM Book b JOIN Book_writtenBy_Author w ON w.src = b._graphArVertexIndex JOIN Author a ON a._graphArVertexIndex = w.dst WHERE a.country = 'Italy'
"How many books from before 1950?" → SELECT count(*) FROM Book WHERE year < 1950
"Books by French authors" → SELECT b.title FROM Book b JOIN Book_writtenBy_Author w ON w.src = b._graphArVertexIndex JOIN Author a ON a._graphArVertexIndex = w.dst WHERE a.country = 'France'
"Average pages per country" → SELECT a.country, avg(b.pages) FROM Book b JOIN Book_writtenBy_Author w ON w.src = b._graphArVertexIndex JOIN Author a ON a._graphArVertexIndex = w.dst GROUP BY 1"""


def covered(r, cs):
    """The proposal's coverage oracle: a value the question names whole is in a piece of the reading, or the
    reading says why not. Of the values one span names (Chrome: a comment's, a post's, a person's browser),
    one is enough — choosing among them is the model's."""
    used = {f"{f['field']}={f['value']}" for f in r.get("filters") or []}
    named = {}
    for c in cs:
        if c["kind"] == "value" and c["score"] >= 1.0:
            named.setdefault(tuple(c["span"]), []).append(c["atom"])
    for span, atoms in named.items():
        if not used & set(atoms):
            raise Wrong(f"the question names {' or '.join(atoms[:3])}, and no filter of the reading holds it")


def run_case(c, con, s):
    cs = CANDS[c["id"]]
    ctext, shown = cands_text(cs)
    user = f"{graph_text(s)}\n\n{ctext}\n\nQuestion: {c['question']}"
    feedback, attempts, log = "", 0, []
    for attempt in range(1, 4):
        attempts = attempt
        u = user + (f"\n\n{feedback}" if feedback else "")
        try:
            if VARIANT == "json":
                text, _ = chat(JSON_SYSTEM, u, schema=reading_schema(shown, s)); r = unfilter(json.loads(text))
            elif VARIANT == "sentence":
                text, _ = chat(SENT_SYSTEM, u, grammar=sentence_grammar(shown, s), max_tokens=200); r = parse_sentence(text)
            elif VARIANT == "tools":
                text, _ = chat(TOOLS_SYSTEM, u, schema=TOOLS_SCHEMA); r = from_tool(json.loads(text))
            else:
                text, _ = chat(SQL_SYSTEM, u, max_tokens=500)
                t = re.sub(r"^```(sql)?|```$", "", text.strip(), flags=re.M).strip()
                if t.startswith("ASK:"): return dict(outcome="ask", text=text, attempts=attempt)
                if t.startswith("NONE:"): return dict(outcome="none", text=text, attempts=attempt)
                try:
                    got = con.sql(t).fetchall()
                except Exception as e:
                    feedback = f"Your query was:\n{t}\nIt failed: {str(e).splitlines()[0][:300]}\nWrite it again, fixed."; log.append(feedback); continue
                return dict(outcome="answer", text=text, sql=t, got=[list(map(str, g)) for g in got[:50]], attempts=attempt, rows=got)
            log.append(text)
            if r.get("answer") in ("ask", "none"): return dict(outcome=r["answer"], text=text, attempts=attempt)
            if VARIANT in ("json", "sentence"): covered(r, cs)
            sql = compile_reading(r, s)
            got = con.sql(sql).fetchall()
            return dict(outcome="answer", text=text, sql=sql, got=[list(map(str, g)) for g in got[:50]], attempts=attempt, rows=got, read_as=r.get("answer"))
        except Ask as e:
            return dict(outcome="ask", text=text, why=str(e), attempts=attempt, by="oracle")
        except (Wrong, KeyError, AttributeError, TypeError, ValueError, json.JSONDecodeError) as e:
            feedback = f"Your previous answer was {text.strip()}. It does not hold: {e}. Answer again, fixing it."
            log.append(f"wrong: {e}")
        except Exception as e:
            feedback = f"Your previous answer was {text.strip()}. It failed: {str(e).splitlines()[0][:200]}. Answer again, fixing it."
            log.append(f"failed: {e}")
    return dict(outcome="failed", attempts=attempts, log=log, text=log[-1] if log else "")


def verdict(c, res):
    k, o = c["kind"], res["outcome"]
    if k in ("figure", "groups", "list"):
        if o == "answer": return "right" if same(k, res["rows"], c["expected"]) else "wrong-silent"
        return "abstained" if o in ("ask", "none") else "failed"
    if k == "ask": return "right" if o == "ask" else "partial" if o == "none" else "wrong-silent" if o == "answer" else "failed"
    return "right" if o == "none" else "partial" if o == "ask" else "wrong-silent" if o == "answer" else "failed"


cases = [c for c in json.load(open(FILE)) if (not ONLY or c["id"] in ONLY) and c["id"] not in done]
cons, schemas = {}, {}
for c in cases:
    con = cons.setdefault(c["corpus"], connect(c["corpus"]))
    s = schemas.setdefault(c["corpus"], Schema(c["corpus"], con))
    t0 = time.time()
    res = run_case(c, con, s)
    res["ms"] = int(1000 * (time.time() - t0))
    v = verdict(c, res)
    res.pop("rows", None)
    line = dict(id=c["id"], kind=c["kind"], question=c["question"], verdict=v, **res)
    open(OUT, "a").write(json.dumps(line, default=str) + "\n")
    print(f"{c['id']:32} {v:13} {res['outcome']:7} {res['attempts']} {res['ms']/1000:.0f}s  {(res.get('text') or '')[:110]!r}", flush=True)
