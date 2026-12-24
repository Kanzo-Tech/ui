import math
def same(kind, got, exp):
    """Scored by execution, as the bench scores: a figure the number, a breakdown every label and count, a list every value."""
    try:
        if kind == "figure":
            v = got[0][0]
            return v is not None and math.isclose(float(v), float(exp), rel_tol=1e-3, abs_tol=1e-3)
        if kind == "groups":
            g = {(str(r[0]), round(float(r[-1]), 3)) for r in got}
            e = {(str(a), round(float(b), 3)) for a, b in exp}
            return g == e
        return sorted(str(r[0]) for r in got) == sorted(exp)
    except Exception:
        return False
