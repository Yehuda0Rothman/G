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

# Fetch historical public Game Jolt HTML snapshots around the period when v1.2.8 was listed.
out["snapshots"]={}
for ts in ["20260629205115","20261116211752","20250530165333","20250417200653"]:
    url=f"https://web.archive.org/web/{ts}id_/https://gamejolt.com/games/FnafWorldUpdate3/488610"
    try:
        rr=S.get(url,timeout=40)
        body=rr.text
        found=[]
        for pat in ("Last Seasonal","1.2.8","Seasonal patch"):
            for mm in list(re.finditer(pat,body,re.I))[:8]:
                found.append({"term":pat,"offset":mm.start(),"context":body[max(0,mm.start()-3000):mm.end()+5000]})
        out["snapshots"][ts]={"status":rr.status_code,"final_url":rr.url,"content_type":rr.headers.get("Content-Type"),"length":len(rr.content),"hits":found[:20],"start":body[:1000]}
    except Exception as e: out["snapshots"][ts]={"error":repr(e)}



try:
    rr=S.get("https://gamejolt.com/site-api/web/discover/games/packages/488610",timeout=35)
    try: payload=rr.json()
    except: payload=rr.text[:2000]
    out["all_packages_api"]={"status":rr.status_code,"body":payload}
except Exception as e:
    out["all_packages_api"]={"error":repr(e)}

out["package_api_tests"]={}
for method,path in [
 ("GET","/site-api/web/discover/games/packages/1060306"),
 ("GET","/site-api/web/discover/games/packages/1060306?ignore"),
 ("GET","/site-api/web/discover/games/packages/1060306/builds"),
 ("GET","/site-api/web/discover/games/builds?game_package_id=1060306"),
 ("GET","/site-api/web/discover/games/releases/"),
 ("POST","/site-api/web/discover/games/builds/get-download-url/1060306"),
]:
    try:
        url="https://gamejolt.com"+path
        if method=="GET": rr=S.get(url,timeout=20)
        else: rr=S.post(url,data="forceDownload:true",headers={"Content-Type":"application/x-www-form-urlencoded"},timeout=20)
        try: body=rr.json()
        except: body=rr.text[:1000]
        out["package_api_tests"][method+" "+path]={"status":rr.status_code,"content_type":rr.headers.get("Content-Type"),"body":body}
    except Exception as e: out["package_api_tests"][method+" "+path]={"error":repr(e)}
# Try historical package ID as the build ID in the actual download endpoint.

Path("seasonal-archive-probe.json").write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding="utf-8")
for source,data in out["cdx"].items():
 print("\\nCDX",source,data.get("status"),data.get("url"))
 print(data.get("body","")[:4000])
for source,data in out["proxies"].items():
 print("\\nPROXY",source,data.get("status"),data.get("final_url"),"length",data.get("length"))
 print(json.dumps(data.get("hits",[]),ensure_ascii=False)[:7000] or data.get("start",""))
