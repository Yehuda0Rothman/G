import json, requests
from pathlib import Path
s=requests.Session()
s.headers.update({"User-Agent":"Mozilla/5.0","Accept":"application/json, text/plain, */*","Referer":"https://gamejolt.com/games/FnafWorldUpdate3/488610"})
u="https://gamejolt.com/site-api/web/discover/games/overview/488610?ignore"
r=s.get(u,timeout=40); r.raise_for_status(); d=r.json(); p=d.get("payload") or {}
keys=["packages","releases","sellables","externalPackages","launchOptions","customMessages","posts"]
out={"payload_keys":list(p.keys()),"collections":{}}
for k in keys:
 v=p.get(k)
 out["collections"][k]=v
Path("gamejolt-catalog.json").write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding="utf-8")
for k in keys:
 v=p.get(k)
 if isinstance(v,list):
  print("\\n##",k,"count",len(v))
  for z in v[:80]:
   if isinstance(z,dict):
    print(json.dumps({x:z.get(x) for x in ("id","title","name","description","version","status","created_on","updated_on","game_id","game_release_id","game_package_id","build_id","url","slug","type") if x in z},ensure_ascii=False))
   else: print(str(z)[:500])
 else: print(k,type(v).__name__,str(v)[:500])
