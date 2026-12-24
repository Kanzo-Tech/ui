"""The reading, compiled: a short list of pieces pinned to the graph, made SQL by code.

The model never writes a join. Every type a reading names is reached from the measured one along the
graph's one shortest path, as the crossfilter carries a clause (`Graph.reach`); two shortest paths, or
none, is a question for the person, not a guess.
"""
import os, re
from collections import deque

NUMERIC = ("INTEGER", "BIGINT", "DOUBLE", "FLOAT", "DECIMAL", "SMALLINT", "HUGEINT", "UINTEGER", "UBIGINT", "TINYINT")
TEMPORAL = ("DATE", "TIMESTAMP", "TIMESTAMP WITH TIME ZONE")


class Ask(Exception):
    """The reading is fine, but the graph gives it two meanings: the person chooses."""


class Wrong(Exception):
    """The reading does not hold: said to the model, which tries again."""


class Schema:
    def __init__(self, corpus, con):
        root = f"/home/user/askbench/fixtures/graphs/{corpus}/graph"
        self.con = con
        self.types = sorted(os.listdir(f"{root}/vertex"))
        self.edges = [tuple(e.split("_", 2)) for e in sorted(os.listdir(f"{root}/edge"))]
        self.columns = {}
        for t in self.types:
            for c, dt in con.sql(f"select column_name, data_type from information_schema.columns where table_name='{t}'").fetchall():
                if not c.startswith("_") and c != "subject":
                    self.columns[f"{t}.{c}"] = dt

    def paths(self, a, b):
        """Every shortest path from type a to type b, as (edge, forward) steps."""
        if a == b:
            return [[]]
        best, found = None, []
        q = deque([(a, [])])
        seen = {a: 0}
        while q:
            t, path = q.popleft()
            if best is not None and len(path) >= best:
                continue
            for e in self.edges:
                s, l, d = e
                for nxt, fwd in ((d, True), (s, False)) if s != d else ():
                    if (s if fwd else d) != t:
                        continue
                    if nxt == b:
                        best = len(path) + 1
                        found.append(path + [(e, fwd)])
                    elif seen.get(nxt, 99) >= len(path) + 1:
                        seen[nxt] = len(path) + 1
                        q.append((nxt, path + [(e, fwd)]))
        return found


def q(name):
    return '"' + name.replace('"', '""') + '"'


def literal(value, dtype):
    if dtype in NUMERIC:
        try:
            float(value)
            return str(value)
        except ValueError:
            raise Wrong(f"«{value}» is not a number")
    if dtype in TEMPORAL:
        return f"CAST('{value}' AS {dtype})"
    return "'" + str(value).replace("'", "''") + "'"


def compile_reading(r, schema):
    """A reading as SQL, or Ask / Wrong."""
    answer = r.get("answer")
    if answer in ("ask", "none"):
        return None
    measure = r.get("measure") or {"agg": "count", "of": None}
    of = measure.get("of")
    agg = measure.get("agg", "count")
    group, show = r.get("group"), r.get("show")
    filters = r.get("filters") or []
    fields = [f for f in [group, show] if f] + [f["field"] for f in filters]
    if not of:
        if answer == "list" and show:
            of = show.split(".")[0]
        else:
            raise Wrong("say what is counted or measured: `measure.of`")
    edge = next((e for e in schema.edges if f"{e[0]}.{e[1]}" == of), None)
    if edge is None and of not in schema.types and of not in schema.columns:
        raise Wrong(f"`{of}` is not a type, an edge or a property of the graph")
    for f in fields:
        if f not in schema.columns:
            raise Wrong(f"`{f}` is not a property of the graph")
    if agg != "count":
        if of not in schema.columns or schema.columns[of] not in NUMERIC:
            raise Wrong(f"{agg} needs a numeric property, and `{of}` is not one")
    anchor = edge[0] if edge else of.split(".")[0]
    joins, alias = [], {}
    if edge:
        s, l, d = edge
        joins.append(f'FROM {q("_".join(edge))} e')
        alias[s] = "src"
        joins.append(f'JOIN {q(s)} src ON src._graphArVertexIndex = e.src')
        if s == d:
            end = "dst" if r.get("end") == "to" else "src"
            # Filters sit on the edge's source; a group or a list on the end the reading names.
            joins.append(f'JOIN {q(d)} dst ON dst._graphArVertexIndex = e.dst')
            alias_for = lambda f, role: "src" if role == "filter" else end
        else:
            joins.append(f'JOIN {q(d)} dst ON dst._graphArVertexIndex = e.dst')
            alias[d] = "dst"
            alias_for = None
    else:
        joins.append(f"FROM {q(anchor)} a0")
        alias[anchor] = "a0"
        alias_for = None
    n = 0
    for t in dict.fromkeys(f.split(".")[0] for f in fields):
        if t in alias:
            continue
        starts = [x for x in alias]
        options = []
        for start in starts:
            for p in schema.paths(start, t):
                options.append((len(p), start, p))
        if not options:
            raise Ask(f"nothing in the graph links `{anchor}` to `{t}`")
        shortest = min(o[0] for o in options)
        best = [o for o in options if o[0] == shortest]
        if len({tuple((e, f) for e, f in o[2]) for o in best}) > 1:
            ways = sorted({" → ".join(e[1] for e, _ in o[2]) for o in best})
            raise Ask(f"`{anchor}` reaches `{t}` along more than one path: {', '.join(ways)}")
        _, start, path = best[0]
        prev = alias[start]
        for (s, l, d), fwd in path:
            n += 1
            ea, va = f"e{n}", f"v{n}"
            here, there = ("src", "dst") if fwd else ("dst", "src")
            joins.append(f'JOIN {q("_".join((s, l, d)))} {ea} ON {ea}.{here} = {prev}._graphArVertexIndex')
            joins.append(f'JOIN {q(d if fwd else s)} {va} ON {va}._graphArVertexIndex = {ea}.{there}')
            prev = va
        alias[t] = prev

    def col(f, role="field"):
        t, c = f.split(".", 1)
        a = alias_for(f, role) if alias_for else alias[t]
        return f"{a}.{q(c)}"

    where = []
    for f in filters:
        op = f.get("op", "=")
        if op not in ("=", "!=", ">", "<", ">=", "<="):
            raise Wrong(f"`{op}` is not a comparison")
        dt = schema.columns[f["field"]]
        v = str(f.get("value"))
        if dt in TEMPORAL and re.fullmatch(r"\d{4}", v):
            where.append(f"year({col(f['field'], 'filter')}) {op} {v}")
        else:
            if dt == "VARCHAR" and op == "=":
                exists = schema.con.sql(f"select 1 from {q(f['field'].split('.')[0])} where {q(f['field'].split('.')[1])} = {literal(v, dt)} limit 1").fetchall()
                if not exists:
                    raise Wrong(f"`{f['field']}` never holds «{v}»")
            where.append(f"{col(f['field'], 'filter')} {op} {literal(v, dt)}")
    w = f" WHERE {' AND '.join(where)}" if where else ""
    if edge:
        m = "count(*)" if agg == "count" else f"{agg}({col(of)})"
    else:
        m = f"count(DISTINCT a0._graphArVertexIndex)" if agg == "count" else f"{agg}({col(of)})"
    body = " ".join(joins)
    if answer == "list":
        if not show:
            raise Wrong("a list says which property it lists: `show`")
        order = ""
        if r.get("order") and r.get("by"):
            order = f" ORDER BY {col(r['by'])} {'DESC' if r['order'] == 'desc' else 'ASC'}"
        top = f" LIMIT {int(r['top'])}" if r.get("top") else ""
        return f"SELECT DISTINCT {col(show)}{', ' + col(r['by']) if order else ''} {body}{w}{order}{top}"
    if answer == "groups":
        g = group or show
        if not g:
            raise Wrong("a breakdown says what it groups by: `group`")
        order = f" ORDER BY 2 {'ASC' if r.get('order') == 'asc' else 'DESC'}, 1" if r.get("order") or r.get("top") else ""
        top = f" LIMIT {int(r['top'])}" if r.get("top") else ""
        return f"SELECT {col(g)}, {m} {body}{w} GROUP BY 1{order}{top}"
    return f"SELECT {m} {body}{w}"
