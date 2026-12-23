import json
from db import connect
from cases import C
cons={}
out=[]
for corpus,id,q,kind,sql,tests in C:
    con=cons.setdefault(corpus, connect(corpus))
    rows=con.sql(sql).fetchall()
    if kind=='figure': exp=rows[0][0]
    elif kind=='groups': exp=[[str(r[0]),r[1]] for r in rows]
    else: exp=sorted(str(r[0]) for r in rows)
    out.append(dict(corpus=corpus,id=id,question=q,kind=kind,sql=sql,expected=exp,tests=tests))
    print(id, exp if kind!='list' else f'{len(exp)}: {exp[:6]}')
json.dump(out,open('bench.json','w'),indent=1,default=str)
