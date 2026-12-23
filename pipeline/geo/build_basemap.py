"""Builds public/map/nova-scotia.pmtiles from the land, wide, water, roads and minor files that pull_overture.py saves.

Usage: build_basemap.py <folder with the parquet files>. Needs pyarrow, shapely and tippecanoe (pip install tippecanoe).
"""
import json, os, subprocess, sys
import pyarrow.parquet as pq
from shapely import from_wkb, box, simplify, clip_by_rect
from shapely.geometry import mapping
G=sys.argv[1].rstrip('/')+'/'; os.makedirs(G+'gj',exist_ok=True)
B=(-66.5,43.3,-59.6,47.3)
NS=[(-66.5,43.3,-59.6,45.0),(-64.55,45.0,-59.6,47.3),(-65.9,45.0,-64.0,45.45)]
def inns(b): return any(b['xmin']<=x1 and b['xmax']>=x0 and b['ymin']<=y1 and b['ymax']>=y0 for x0,y0,x1,y1 in NS)
def out(name,rows):
    n=0
    with open(G+f'gj/{name}.ndjson','w') as f:
        for g,p,t in rows:
            if g.is_empty: continue
            f.write(json.dumps({'type':'Feature','tippecanoe':t,'properties':p,'geometry':mapping(g)})+'\n'); n+=1
    print(name,n)
def rd(n): return pq.read_table(G+n+'.parquet').to_pylist()
def land():
    for r in rd('land'):
        g=clip_by_rect(from_wkb(r['geometry']),*B); yield g,{}, {'minzoom':4}
    # Everything outside the box, coarse and only while zoomed out.
    hole=box(*B)
    for r in rd('wide'):
        g=from_wkb(r['geometry'])
        if g.area<2e-4: continue
        g=simplify(g,.004).buffer(0).difference(hole)
        yield g,{},{'minzoom':4,'maxzoom':9}
def water():
    for r in rd('water'):
        g=from_wkb(r['geometry'])
        if g.geom_type not in('Polygon','MultiPolygon') or not inns(r['bbox']): continue
        a=g.area
        if a<4e-6: continue
        nm=(r['names'] or {}).get('primary'); z=5 if a>5e-3 else 7 if a>5e-4 else 9 if a>5e-5 else 11
        yield clip_by_rect(g,*B),({'n':nm} if nm and a>5e-5 else {}),{'minzoom':z}
Z={'motorway':5,'trunk':5,'primary':7,'secondary':8,'tertiary':10}
def roads():
    for r in rd('roads'):
        if not inns(r['bbox']): continue
        nm=(r['names'] or {}).get('primary'); rt=next((x['ref'] for x in (r['routes'] or []) if x.get('ref')),None)
        p={'c':{'motorway':1,'trunk':1,'primary':2,'secondary':3,'tertiary':4}[r['class']]}
        if nm:p['n']=nm
        if rt:p['r']=rt
        yield clip_by_rect(from_wkb(r['geometry']),*B),p,{'minzoom':Z[r['class']]}
def minor():
    for r in rd('minor'):
        if not inns(r['bbox']): continue
        nm=(r['names'] or {}).get('primary'); yield clip_by_rect(from_wkb(r['geometry']),*B),({'n':nm} if nm else {}),{'minzoom':12}
for n,f in(('land',land),('water',water),('roads',roads),('minor',minor)): out(n,f())
# One -L per layer and no -l: a single -l would fold every layer into one.
subprocess.run(['tippecanoe','-q','-f','-o','public/map/nova-scotia.pmtiles','-Z4','-z13','--no-tile-size-limit','--no-feature-limit','--drop-smallest-as-needed','--simplification=6','--coalesce',
                *(a for n in ('land','water','roads','minor') for a in ('-L',f'{n}:{G}gj/{n}.ndjson'))],check=True)
print('public/map/nova-scotia.pmtiles',os.path.getsize('public/map/nova-scotia.pmtiles'))
