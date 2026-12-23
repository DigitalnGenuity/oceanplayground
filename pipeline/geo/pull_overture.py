"""Saves Nova Scotia's part of an Overture Maps release as parquet files. No account is needed.

Usage: pull_overture.py <release, such as 2026-12-16.0> <output folder> <places|divisions|areas|land|wide|water|roads|minor ...>
"""
import sys,time
import pyarrow.parquet as pq, pyarrow as pa, pyarrow.compute as pc, pyarrow.fs as fs
from concurrent.futures import ThreadPoolExecutor
NS=(-66.5,43.3,-59.6,47.3)
# Neighbouring coast, so the map does not end in a straight line when zoomed out.
WIDE=(-73,40,-53,50.5)
s3=fs.S3FileSystem(anonymous=True,region='us-west-2')
REL,OUT=sys.argv[1],sys.argv[2]
R=f'overturemaps-us-west-2/release/{REL}/'
def pull(theme,typ,cols,out,flt=None,area=NS):
    t=time.time(); X0,Y0,X1,Y1=area
    files=[f.path for f in s3.get_file_info(fs.FileSelector(f'{R}theme={theme}/type={typ}')) if f.path.endswith('.parquet')]
    def one(p):
        f=pq.ParquetFile(s3.open_input_file(p)); md=f.metadata; names=[md.schema.column(i).path for i in range(md.num_columns)]
        ix={k:names.index('bbox.'+k) for k in('xmin','xmax','ymin','ymax')}; keep=[]
        for g in range(md.num_row_groups):
            rg=md.row_group(g); s={k:rg.column(i).statistics for k,i in ix.items()}
            if s['xmin'].min<=X1 and s['xmax'].max>=X0 and s['ymin'].min<=Y1 and s['ymax'].max>=Y0: keep.append(g)
        r=[]
        for g in keep:
            tb=f.read_row_group(g,columns=cols+['bbox'])
            b=tb['bbox'].combine_chunks()
            m=pc.and_(pc.and_(pc.less_equal(b.field('xmin'),X1),pc.greater_equal(b.field('xmax'),X0)),pc.and_(pc.less_equal(b.field('ymin'),Y1),pc.greater_equal(b.field('ymax'),Y0)))
            tb=tb.filter(m)
            if flt: tb=flt(tb)
            if tb.num_rows: r.append(tb)
        return r
    with ThreadPoolExecutor(12) as ex: parts=[t for l in ex.map(one,files) for t in l]
    tb=pa.concat_tables(parts,promote_options='permissive'); pq.write_table(tb,f'{OUT}/{out}.parquet'); print(out,tb.num_rows,len(files),round(time.time()-t),flush=True)
isin=lambda c,v:(lambda t:t.filter(pc.is_in(t[c],pa.array(v))))
J=dict(
 places=lambda:pull('places','place',['id','geometry','basic_category','taxonomy','names','confidence','websites','phones','addresses','sources','operating_status','brand'],'places'),
 divisions=lambda:pull('divisions','division',['id','geometry','names','subtype','class','country','region','population','sources','hierarchies'],'divisions',isin('country',['CA'])),
 roads=lambda:pull('transportation','segment',['id','geometry','class','names','routes'],'roads',isin('class',['motorway','trunk','primary','secondary','tertiary'])),
 land=lambda:pull('base','land',['id','geometry','subtype','class','names'],'land',isin('subtype',['land'])),
 wide=lambda:pull('base','land',['id','geometry','subtype'],'wide',isin('subtype',['land']),WIDE),
 water=lambda:pull('base','water',['id','geometry','subtype','class','names'],'water',isin('subtype',['lake','river','reservoir'])),
 areas=lambda:pull('divisions','division_area',['id','geometry','names','subtype','class','country','region'],'areas',isin('region',['CA-NS'])),
 minor=lambda:pull('transportation','segment',['id','geometry','class','names'],'minor',isin('class',['residential','unclassified'])),
)
for k in sys.argv[3:]:
    try:J[k]()
    except Exception as e: print(k,'ERR',repr(e)[:400])
