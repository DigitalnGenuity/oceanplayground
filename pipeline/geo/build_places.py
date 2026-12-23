"""Builds data/store/places.ndjson from Overture Maps places plus data/curated/places.json.

Usage: build_places.py <places.parquet> <release> (areas.parquet beside it). Run by hand when a new Overture
release is wanted (monthly at most). Curated facts always win over open data, and an
existing place keeps its ID, slug and createdAt.
"""
import json, math, os, re, sys, unicodedata, datetime
from collections import Counter, defaultdict
import pyarrow.parquet as pq
from shapely import from_wkb, STRtree, Point

SRC, REL = sys.argv[1], sys.argv[2]
NOW = datetime.date.today().isoformat()
com = json.load(open("data/registry/communities.json")); C = {c["id"]: c for c in com}
cur = json.load(open("data/curated/places.json"))
OUT = "data/store/places.ndjson"
old = {r["id"]: r for r in map(json.loads, open(OUT))} if os.path.exists(OUT) else {}
norm = lambda s: re.sub(r"[^a-z0-9]+", " ", unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower().replace("'", "")).strip()
slug = lambda s: norm(s).replace(" ", "-")[:60].strip("-")
def km(a, b, c, d):
    p = math.pi / 180
    h = math.sin((c - a) * p / 2) ** 2 + math.cos(a * p) * math.cos(c * p) * math.sin((d - b) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))
M2C = json.load(open("pipeline/geo/municipality_county.json"))
AREAS = [(from_wkb(r["geometry"]), M2C[r["names"]["primary"]]) for r in pq.read_table(SRC.replace("places", "areas")).to_pylist()
         if r["subtype"] == "county" and r["class"] == "land" and r["names"]["primary"] in M2C]
TREE = STRtree([a[0] for a in AREAS])
def near(lat, lon):
    """Nearest registry community in the same county, so a place is never matched across the water."""
    hit = [i for i in TREE.query(Point(lon, lat), predicate="within")]
    cty = AREAS[hit[0]][1] if hit else None
    pool = [c for c in com if "lat" in c and (not cty or c["county"] == cty)]
    return min((km(lat, lon, c["lat"], c["lon"]), c["id"]) for c in pool)
SKIP = json.load(open("data/curated/exclude.json"))

HOUSING = re.compile(r"apartment|suites?\b|lofts?\b|plaza|reit\b|propert|rental|condo|residen|realty|tower|estates?\b|manor|heights|terrace|killam|mall|storage|street|\binc\b|ltd|unit|cemetery|building|developments?\b|landing", re.I)
HIST = re.compile(r"histor|heritage|\bfort|citadel|church|lighthouse|light\b|memorial|museum|battery|canal|monument|courthouse|town clock|battle|redoubt|\bmill\b|academy|settlement|national", re.I)
CHAIN = re.compile(r"mcdonald|tim horton|subway|a&w|a & w|wendy|burger king|kfc|dairy queen|starbucks|pizza hut|domino|greco|mary brown|taco bell|harvey|swiss chalet|boston pizza|popeye|second cup|robin.?s donut|pita pit|quiznos|dooly|papa john|little caesar|pizza delight|smitty|montana.?s|east side mario|the keg|jack astor|moxie|kelsey|denny|cora|freshii|mucho burrito|bar burrito|barburrito|booster juice|baskin|cold stone|menchie|jungle jim|wok box|thai express|edo japan|costco|walmart|irving|circle k|needs conv|sobeys|superstore|five guys|chatime|gong cha|fat burger|firehouse|triple o|new york fries|orange julius|osmow|mr\.? ?sub|pizza pizza|panago|pizzatown|wing.?n.?it|ihop|chipotle|opa!|manchu wok|dave.?s hot|krispy|cinnabon|catering", re.I)
def classify(name, t, w):
    h = t["hierarchy"] or []; p = t["primary"]; n = name
    if "museum" in h: return "attraction", ("gallery" if p == "art_museum" else "museum")
    if p == "lighthouse" and w is not None: return "attraction", "lighthouse"
    if p in ("historic_site", "fort") and HIST.search(n) and not HOUSING.search(n): return "attraction", "historic"
    if p == "beach" and re.search(r"beach|park|cove|head", n, re.I) and not re.search(r"camp|hotel|motel|resort|cottage|rental|house|inn\b|tan|volley", n, re.I): return "attraction", "beach"
    if p in ("park", "national_park", "nature_reserve") and re.search(r"provincial park|national park|wilderness|nature|regional park|adventure|conservation|look.?off", n, re.I): return "attraction", "park"
    if p in ("hiking_trail", "mountain_bike_trail") and re.search(r"trail|falls|cape|coastal|hike", n, re.I) and not re.search(r"stable|school|club|associat|access|snowmobile|atv", n, re.I): return "attraction", "trail"
    if p in ("waterfall",): return "attraction", "trail"
    if p == "botanical_garden": return "attraction", "garden"
    if p == "farmers_market" and re.search(r"farmer.{0,3} market|community market|market place", n, re.I) and w: return "attraction", "market"
    if p in ("winery", "brewery", "distillery") and w and re.search(r"win|vine|brew|distill|cider|beer|estate|spirits|planters|bridge|lightfoot|ironworks", n, re.I) and not re.search(r"supply|u-?brew|crafters|water.?n|storage|casa", n, re.I): return "attraction", "drinks"
    if p in ("zoo", "aquarium", "wildlife_sanctuary", "petting_zoo") and w: return "attraction", "wildlife"
    if p == "art_gallery" and w and re.search(r"galler|art", n, re.I) and not re.search(r"tattoo|framing|photo", n, re.I): return "attraction", "gallery"
    if p in ("boat_tour", "whale_watching_tour", "sightseeing_tour_agency", "wine_tour", "food_tour", "historical_tour") and w: return "attraction", "tour"
    if p in ("ski_resort", "ice_skating_rink", "amusement_park", "water_park", "miniature_golf_course", "observatory") and w: return "attraction", "recreation"
    if h[:1] == ["food_and_drink"] and w and (h[1:2] == ["restaurant"] or p in ("cafe", "bakery", "diner", "pub", "gastropub", "irish_pub", "tea_room", "bistro", "delicatessen", "food_truck_stand", "ice_cream_shop", "coffee_shop")) and not CHAIN.search(n): return "dining", p
    if h[:1] == ["lodging"] and w and p in ("campground", "bed_and_breakfast", "hotel", "motel", "cottage", "lodge", "inn", "cabin", "resort", "rv_park", "hostel", "beach_resort", "guest_house") and not re.search(r"apartment|realty|property manag|storage|masonic|legion|elks|\blodge (no|#)", n, re.I):
        return "stay", {"bed_and_breakfast": "bnb", "rv_park": "campground", "beach_resort": "resort", "cabin": "cottage", "guest_house": "bnb"}.get(p, p)
CUIS = {"cafe": "Café", "coffee_shop": "Café", "restaurant": None, "bar_and_grill_restaurant": "Bar and grill", "irish_pub": "Pub", "pub": "Pub", "gastropub": "Pub", "diner": "Diner", "food_truck_stand": "Food truck", "ice_cream_shop": "Ice cream", "tea_room": "Tea room", "delicatessen": "Deli", "breakfast_and_brunch_restaurant": "Breakfast and brunch", "comfort_food_restaurant": "Comfort food", "fish_and_chips_restaurant": "Fish and chips", "theme_restaurant": None}
rows = []
curre = re.compile("|".join(c["match"] for c in cur), re.I)
for p in pq.read_table(SRC).to_pylist():
    a = next((a for a in p["addresses"] or [] if (a or {}).get("region") == "CA-NS"), None)
    t = p["taxonomy"]; name = (p["names"] or {}).get("primary")
    if p["id"] in SKIP: continue
    if not a or not name or p["operating_status"] not in (None, "open"): continue
    w = next((u for u in p["websites"] or [] if re.match(r"https?://[^\s/]+\.[^\s]+$", u)), None)
    iscur = curre.search(name)
    k = classify(name, t, w) if t else None
    if p["confidence"] < (.9 if k and k[0] != "attraction" else .85) and not iscur: continue
    if not k and not iscur: continue
    if len(name) > 90 or not re.search(r"[A-Za-z]{3}", name): continue
    g = from_wkb(p["geometry"]); d, c = near(g.y, g.x)
    if d > 60: continue
    rows.append(dict(name=re.sub(r"\s+", " ", name).strip(), lat=round(g.y, 5), lon=round(g.x, 5), k=k, w=w, conf=p["confidence"], id=p["id"], c=c, d=d,
                     addr=a.get("freeform"), loc=a.get("locality"), upd=max((s["update_time"] or "")[:10] for s in p["sources"]), ds=sorted({s["dataset"] for s in p["sources"] if s["dataset"] != "Overture"}), prim=t["primary"] if t else None))
used, final, report = set(), [], []
def rec(r, typ, kind, title, extra=None):
    e = extra or {}; oid = "p-" + r["id"][:8] if r else "p-" + slug(title); prev = old.get(oid, {})
    c = C[r["c"]] if r else C[e["community"]]
    o = dict(id=oid, type=typ, kind=kind, title=title, slug=prev.get("slug") or f"{slug(title)}-{oid[2:6]}", communityId=c["id"], regionId=c["regionId"])
    if r:
        o.update(lat=r["lat"], lon=r["lon"], geo=dict(precision="exact", source="overture-places", ref=r["id"], verified=r["upd"]), nearKm=round(r["d"], 1))
        if r["addr"]: o["address"] = ", ".join(x for x in (r["addr"], r["loc"]) if x)
    elif "lat" in c: o.update(lat=c["lat"], lon=c["lon"], geo=dict(precision="community", source="community-registry", verified=NOW))
    url = e.get("url") or (r and r["w"])
    if url: o["url"] = url
    cu = e.get("cuisine") or (typ == "dining" and (CUIS[r["prim"]] if r["prim"] in CUIS else r["prim"].replace("_restaurant", "").replace("_", " ").capitalize()))
    if cu: o["cuisine"] = cu
    for f in ("summary", "hours", "season", "accessibility", "image"):
        if e.get(f): o[f] = e[f]
    o["price"] = {**e["price"], "currency": "CAD", "asOf": "2026-12-23"} if e.get("price") else {"state": "unknown"}
    o["curated"] = bool(e.get("summary") or e.get("price"))
    o["sources"] = ([dict(sourceId="official-site", url=e["url"], retrieved="2026-12-23")] if e.get("url") else []) + ([dict(sourceId="overture-places", url="https://overturemaps.org/", record=r["id"], retrieved=NOW, release=REL)] if r else [])
    o["createdAt"] = prev.get("createdAt", NOW)
    return o
for e in cur:
    c = C[e["community"]]; m = re.compile(e["match"], re.I)
    v = [r for r in rows if m.search(r["name"]) and km(r["lat"], r["lon"], c["lat"], c["lon"]) < 45]
    exact = norm(e.get("title", e["match"].split("|")[0]))
    want = e.get("type", "attraction")
    v.sort(key=lambda r: (norm(r["name"]) != exact, not (r["k"] and r["k"][0] == want), len(r["name"]), -r["conf"]))
    r = v[0] if v else None
    title = e.get("title") or e["match"].split("|")[0]
    report.append((title, r and r["name"], r and r["addr"], len(v)))
    for x in v:
        if km(x["lat"], x["lon"], r["lat"], r["lon"]) < 3 and (not x["k"] or x["k"][0] == want): used.add(x["id"])
    if r: used.add(r["id"]); r = {**r, "c": e["community"], "d": km(r["lat"], r["lon"], c["lat"], c["lon"])}
    final.append(rec(r, want, e.get("kind") or "restaurant", title, e))
G = defaultdict(list)
for r in sorted((r for r in rows if r["k"] and r["id"] not in used), key=lambda r: (-bool(r["w"]), -r["conf"], r["id"])):
    key = (r["k"][0], re.sub(r"\b(the|restaurant|and|museum|society|provincial park|ns|nova scotia)\b", "", norm(r["name"])).replace(" ", ""))
    if any(km(r["lat"], r["lon"], q["lat"], q["lon"]) < 6 for q in G[key]): continue
    G[key].append(r)
    nm = r["name"].title() if r["name"].isupper() and len(r["name"]) > 5 else r["name"]
    final.append(rec(r, r["k"][0], r["k"][1] if r["k"][0] != "dining" else "restaurant", nm))
for i in [k for k, v in Counter(o["id"] for o in final).items() if v > 1]: print("duplicate", [o["title"] for o in final if o["id"] == i])
final.sort(key=lambda o: o["id"]); assert len({o["id"] for o in final}) == len(final), [k for k, v in Counter(o["id"] for o in final).items() if v > 1]
with open(OUT, "w") as f:
    for o in final: f.write(json.dumps(o, ensure_ascii=False) + "\n")
print(len(final), Counter((o["type"], o["kind"]) for o in final))
for x in report: print(x)
