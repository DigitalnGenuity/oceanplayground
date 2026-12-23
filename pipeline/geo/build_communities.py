"""Builds data/registry/{communities,regions}.json.

Names, counties and regions come from the previous site's community list plus every
locality its records mention. Coordinates come from Overture Maps divisions
(OpenStreetMap, ODbL). Usage: build_communities.py <divisions.parquet> <old index.html>
"""
import json, re, sys, math, unicodedata
from collections import defaultdict
import pyarrow.parquet as pq
from shapely import from_wkb

div, html = sys.argv[1], open(sys.argv[2], encoding="utf-8").read()
grab = lambda n: json.loads(re.search(rf"const {n}=(\{{.*?\}});", html).group(1))
XY, COUNTIES = grab("XY"), grab("COUNTIES")
SPECIAL = grab("SPECIAL")
REG = [("halifax", "Halifax Region", ["Halifax"]), ("annapolis-valley", "Annapolis Valley", ["Kings", "Annapolis", "Hants"]),
       ("south-shore", "South Shore", ["Lunenburg", "Queens", "Shelburne"]),
       ("cape-breton", "Cape Breton", ["Cape Breton", "Inverness", "Victoria", "Richmond"]),
       ("northumberland-shore", "Northumberland Shore", ["Pictou", "Antigonish"]), ("eastern-shore", "Eastern Shore", ["Guysborough"]),
       ("central", "Central Nova Scotia", ["Colchester"]), ("yarmouth-acadian-shores", "Yarmouth & Acadian Shores", ["Yarmouth", "Digby"]),
       ("fundy-shore", "Fundy Shore", ["Cumberland"])]
RID = {n: i for i, n, _ in REG}
SPECIAL.update({"Nine Mile River": "Central Nova Scotia", "Martinique": "Eastern Shore", "Seaforth": "Eastern Shore"})
county = {m: c for c, ms in COUNTIES.items() for m in ms}
L = "data/legacy/"
for f, k in (("events", "events"), ("events-archive", "events"), ("jobs", "items")):
    for r in json.load(open(L + f + ".json"))[k]:
        if r["community"] and r["county"]: county.setdefault(r["community"], r["county"])
# Places named only in news stories, resolved by hand from the story text.
county.update({"Brooklyn": "Queens", "Cookville": "Lunenburg", "Goffs": "Halifax", "Eskasoni": "Cape Breton", "Seaforth": "Halifax", "Grand Pré": "Kings",
               "Point Tupper": "Richmond", "Petit-de-Grat": "Richmond", "Peggy's Cove": "Halifax", "Brier Island": "Digby", "Joggins": "Cumberland",
               "Port Royal": "Annapolis", "Wentworth": "Cumberland", "Maitland": "Hants", "Advocate Harbour": "Cumberland", "Wallace": "Cumberland",
               "Economy": "Colchester", "Port Medway": "Queens", "Wedgeport": "Yarmouth", "Tor Bay": "Guysborough", "Lawrencetown Beach": "Halifax",
               "Hebbville": "Lunenburg", "Enfield": "Hants", "Kingston": "Kings", "Maitland Bridge": "Annapolis", "Prospect": "Halifax", "Sambro": "Halifax",
               "Ship Harbour": "Halifax", "Pleasant Bay": "Inverness", "Neils Harbour": "Victoria", "Brookfield": "Colchester", "Earltown": "Colchester"})
ALIAS = {"St. Peter's": ["Saint Peter's", "St Peters"], "St. Ann's": ["St Anns", "Saint Anns"], "Peggy's Cove": ["Peggys Cove"], "Clark's Harbour": ["Clarks Harbour"],
         "Chéticamp": ["Cheticamp"], "Potlotek": ["Chapel Island", "Potlotek First Nation"], "Margaree": ["Margaree Forks", "Margaree Harbour"], "Sydney": ["Sydney, Cape Breton"],
         "Pubnico": ["West Pubnico", "Lower West Pubnico"], "East River St. Mary's": ["East River St. Marys", "East River Saint Marys"], "Lawrencetown Beach": ["Lawrencetown"],
         "L'Ardoise": ["Lower L'Ardoise", "L'Ardoise West"], "Cape Sable Island": ["Centreville"], "Digby Neck": ["Sandy Cove"], "Martinique": ["West Petpeswick", "East Petpeswick"],
         "Glencoe Station": ["Glencoe Mills"], "Neils Harbour": ["Neil's Harbour"], "Brier Island": ["Westport"], "Ingonish Beach": ["Ingonish Centre"], "Tantallon": ["Upper Tantallon"],
         "Wagmatcook": ["Wagmatcook First Nation", "Nyanza"], "Port Royal": ["Port-Royal"], "Grand Pré": ["Grand-Pré", "Grand Pre"], "Bear Point": ["Bear Point"], "Whitney Pier": ["Whitney Pier"],
         "Maitland Bridge": ["Maitland Bridge"], "Conway": ["Conway"], "Lower River": ["Lower River Inhabitants", "Lower River"]}
norm = lambda s: re.sub(r"[^a-z0-9]+", " ", unicodedata.normalize("NFKD", s.replace("Saint ", "St ")).encode("ascii", "ignore").decode().lower().replace("'", "")).strip()
slug = lambda s: norm(s).replace(" ", "-")
D = defaultdict(list)
for r in pq.read_table(div).to_pylist():
    if r["region"] != "CA-NS" or r["subtype"] in ("region", "county"): continue
    p = from_wkb(r["geometry"]); D[norm(r["names"]["primary"])].append((p.x, p.y, r["id"], r["class"] or r["subtype"], r["sources"][0]["record_id"]))
# Rough lon/lat from the old site's drawn map, used only to choose between same-name localities.
ax = (-60.19 + 63.575) / (914.5 - 423.2); ay = (46.137 - 44.648) / (207.8 - 514.3)
rough = lambda n: (-63.575 + (XY[n][0] - 423.2) * ax, 44.648 + (XY[n][1] - 514.3) * ay)
cc = {c: tuple(sum(v) / len(v) for v in zip(*[rough(m) for m in ms if m in XY])) for c, ms in COUNTIES.items()}
# Not in the divisions data: median position of open-data places that carry the name.
MEDIAN = json.load(open("pipeline/geo/median_positions.json"))
out, miss = [], []
for n in sorted(county, key=norm):
    ref = rough(n) if n in XY else cc[county[n]]
    cands = [x for a in [n] + ALIAS.get(n, []) for x in D.get(norm(a), [])[:9]]
    dist = lambda x: math.hypot((x[0] - ref[0]) * .71, x[1] - ref[1])
    best = min(cands, key=dist, default=None)
    if not best or dist(best) > (.25 if n in XY else .75): miss.append((n, county[n], best and round(dist(best), 2))); best = None
    region = SPECIAL.get(n) or next(name for _, name, cs in REG if county[n] in cs)
    rec = dict(id=slug(n), name=n, slug=slug(n), county=county[n], regionId=RID[region])
    al = [a for a in ALIAS.get(n, []) if norm(a) != norm(n) and n not in ("Digby Neck", "Cape Sable Island", "Martinique", "Glencoe Station")]
    if al: rec["aliases"] = al
    if best: rec.update(lat=round(best[1], 5), lon=round(best[0], 5), geo=dict(source="overture-divisions", ref=best[4], class_=best[3]))
    elif n in MEDIAN: rec.update(lat=MEDIAN[n][0], lon=MEDIAN[n][1], geo=dict(source="overture-places-median", ref=None, class_="locality"))
    out.append(rec)
w = lambda f, o: open(f"data/registry/{f}.json", "w").write("[\n" + ",\n".join(json.dumps(x, ensure_ascii=False) for x in o) + "\n]\n")
w("communities", out)
w("regions", [dict(id=i, name=n, slug=i, counties=c) for i, n, c in REG])
print(len(out), "communities; without coordinates:", miss)
