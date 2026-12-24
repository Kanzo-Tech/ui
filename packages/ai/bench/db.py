import duckdb, glob, os, sys
def connect(name):
    root=f'/home/user/askbench/fixtures/graphs/{name}/graph'
    con=duckdb.connect()
    for t in sorted(os.listdir(f'{root}/vertex')):
        groups=[g for g in sorted(os.listdir(f'{root}/vertex/{t}')) if g!='vertex_count']
        sel=None
        for i,g in enumerate(groups):
            con.sql(f"create view \"{t}_{i}\" as select * from read_parquet('{root}/vertex/{t}/{g}/chunk*')")
        q=f'select * from "{t}_0"' + ''.join(f' join (select * exclude (_graphArVertexIndex), _graphArVertexIndex as _i{i} from "{t}_{i}") on _i{i}=_graphArVertexIndex' for i in range(1,len(groups)))
        con.sql(f'create view "{t}" as {q}')
    for e in sorted(os.listdir(f'{root}/edge')):
        con.sql(f"create view \"{e}\" as select _graphArSrcIndex as src, _graphArDstIndex as dst from read_parquet('{root}/edge/{e}/ordered_by_source/adj_list/part*/chunk*')")
    return con
if __name__=='__main__':
    con=connect(sys.argv[1])
    for (n,) in con.sql("select table_name from information_schema.tables").fetchall():
        cols=[c for (c,) in con.sql(f"select column_name from information_schema.columns where table_name='{n}'").fetchall()]
        if '_' in n and n.split('_')[-1].isdigit(): continue
        cnt=con.sql(f'select count(*) from "{n}"').fetchall()[0][0]
        print(n,cnt,[c for c in cols if not c.startswith('_')])
