"""Adds positions for event venues to data/registry/venues.json.

Looks up every venue named by a stored event in Overture Maps places. A venue is added only
when its name matches exactly (ignoring case, accents, punctuation and a leading "The") and all
matches near the event's community sit within 300 m of each other. Usage: build_venues.py <places.parquet>
"""
import glob, json, math, os, re, sys, unicodedata
from collections import defaultdict
import pyarrow.parquet as pq
from shapely import from_wkb
F = "data/registry/venues.json"
norm = lambda s: re.sub(r"^the ", "", re.sub(r"[^a-z0-9]+", " ", unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower().replace("'", "").replace("&", " and ")).strip())
km = lambda a, b: math.hypot((a[1] - b[1]) * 79, (a[0] - b[0]) * 111)
C = {c["id"]: c for c in json.load(open("data/registry/communities.json"))}
P = defaultdict(list)
for p in pq.read_table(sys.argv[1]).to_pylist():
    if p["confidence"] >= .5 and (p["names"] or {}).get("primary"):
        g = from_wkb(p["geometry"]); P[norm(p["names"]["primary"].replace("’", "'"))].append((g.y, g.x, p["id"]))
old = {(v["communityId"], norm(v["name"])): v for v in (json.load(open(F)) if os.path.exists(F) else [])}
todo = set()
for f in ["data/store/events.ndjson"] + glob.glob("data/store/archive/*.ndjson"):
    for l in open(f):
        e = json.loads(l)
        if e.get("venue") and e.get("communityId") and "lat" in C[e["communityId"]]: todo.add((e["venue"], e["communityId"]))
miss = []
for v, c in sorted(todo):
    names = [re.sub(r"\s*\(.*?\)", "", x).strip() for x in [v, v.split(",")[0]]]
    k = next((norm(n.replace("’", "'")) for n in names if len(norm(n)) > 4 and not re.match(r"\d", n) and norm(n.replace("’", "'")) in P), None)
    if (c, norm(names[1].replace("’", "'"))) in old: continue
    here = (C[c]["lat"], C[c]["lon"])
    hit = [p for p in P.get(k, []) if km(p, here) < 15]
    if not hit or any(km(hit[0], h) > .3 for h in hit): miss.append(f"{v} [{c}]"); continue
    name = names[1]; old[(c, norm(name))] = dict(name=name, communityId=c, lat=round(hit[0][0], 5), lon=round(hit[0][1], 5), source="overture-places", ref=hit[0][2])
R = sorted(old.values(), key=lambda v: (v["communityId"], v["name"]))
open(F, "w").write("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False) for r in R) + "\n]\n")
print(len(R), "venues located,", len(miss), "not matched:", miss)
