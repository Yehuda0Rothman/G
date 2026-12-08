#!/usr/bin/env python3
import json, re, time
from pathlib import Path
import requests

S=requests.Session()
S.headers.update({"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"})
targets=[
 "gamejolt.com/site-api/web/discover/games/overview/488610",
 "gamejolt.com/games/FnafWorldUpdate3/488610",
 "ssr.gamejolt.net/games/FnafWorldUpdate3/488610",
]
out={"cdx":{},"proxies":{},"current_api":None}
for target in targets:
 try:
  u="https://web.archive.org/cdx/search/cdx"
  params={"url":target+"*","output":"json","filter":"statuscode:200","fl":"timestamp,original,statuscode,mimetype,digest,length","collapse":"digest","filter2":"timestamp:2026"}
  r=S.get(u,params=params,timeout=45)
  out["cdx"][target]={"status":r.status_code,"url":r.url,"body":r.text[:40000]}
 except Exception as e: out["cdx"][target]={"error":repr(e)}
for label,url in {
 "jina_game":"https://r.jina.ai/http://gamejolt.com/games/FnafWorldUpdate3/488610",
 "jina_ssr":"https://r.jina.ai/http://ssr.gamejolt.net/games/FnafWorldUpdate3/488610",
}.items():
 try:
  r=S.get(url,timeout=60)
  text=r.text
  hits=[]
  for m in re.finditer("Last Seasonal|1\\.2\\.8|Hope that's all",text,re.I):
   hits.append(text[max(0,m.start()-1500):m.end()+2500])
  out["proxies"][label]={"status":r.status_code,"final_url":r.url,"length":len(text),"hits":hits[:10],"start":text[:2000]}
 except Exception as e: out["proxies"][label]={"error":repr(e)}
try:
 r=S.get("https://gamejolt.com/site-api/web/discover/games/overview/488610?ignore",timeout=45)
 d=r.json(); p=d.get("payload") or {}
 out["current_api"]={"status":r.status_code,"packages":p.get("packages"),"builds":p.get("builds"),"releases":p.get("releases")}
except Exception as e:out["current_api"]={"error":repr(e)}
Path("seasonal-archive-probe.json").write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding="utf-8")
for source,data in out["cdx"].items():
 print("\\nCDX",source,data.get("status"),data.get("url"))
 print(data.get("body","")[:4000])
for source,data in out["proxies"].items():
 print("\\nPROXY",source,data.get("status"),data.get("final_url"),"length",data.get("length"))
 print(json.dumps(data.get("hits",[]),ensure_ascii=False)[:7000] or data.get("start",""))
