#!/usr/bin/env python3
from __future__ import annotations
import hashlib, json, os, pathlib, re, sys, zipfile
from email.message import Message
from urllib.parse import urlparse, unquote
import requests

ROOT = pathlib.Path("dist")
ASSETS = ROOT / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)
S = requests.Session()
S.headers.update({
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
})

GAMES = [
    {"id":"946129","slug":"refreshed","name":"FNaF World Refreshed","wanted":"1.6.1","source":"https://gamejolt.com/games/FWrefreshed/946129"},
    {"id":"996891","slug":"ultra","name":"FNaF World Ultra","wanted":"3.1.0","source":"https://gamejolt.com/games/FWU/996891"},
    {"id":"124921","slug":"original","name":"FNaF World (original)","wanted":"0.1.24","source":"https://gamejolt.com/games/fnaf-world/124921"},
    {"id":"679779","slug":"randomizer","name":"FNaF World Randomizer","wanted":"1.2.7","source":"https://gamejolt.com/games/fnafworldrandom/679779"},
]
ITCH_GAMES = [
    {"slug":"plushie-saga","name":"FNaF World: The Plushie Saga","base":"https://sincerelyproductions.itch.io","page":"fwppe","source":"https://sincerelyproductions.itch.io/fwppe"},
    {"slug":"new-horizons","name":"FNaF World: New Horizons","base":"https://grandcaesar1987.itch.io","page":"fnafwnh","source":"https://grandcaesar1987.itch.io/fnafwnh"},
]
EXCLUDE = ("thumbnail","render pack","soundtrack","music pack","ost","wallpaper","trailer","demo","teaser","concept art")
EXTS = {".exe",".zip",".7z",".rar",".msi"}

def flatten(x):
    if isinstance(x,dict):
        for k,v in x.items():
            yield str(k); yield from flatten(v)
    elif isinstance(x,list):
        for v in x: yield from flatten(v)
    elif x is not None: yield str(x)

def safe_name(s):
    s = unquote(s or "download.bin")
    s = re.sub(r"[^A-Za-z0-9._() -]+","_",s).strip(" .")
    return s[:150] or "download.bin"

def response_name(r, fallback):
    m = Message(); m["content-disposition"] = r.headers.get("Content-Disposition","")
    return safe_name(m.get_filename() or pathlib.Path(urlparse(r.url).path).name or fallback)

def sha256(path):
    h=hashlib.sha256()
    with open(path,"rb") as f:
        for b in iter(lambda:f.read(1024*1024),b""): h.update(b)
    return h.hexdigest()

def get_gamejolt_build(game):
    base=f"https://gamejolt.com/site-api/web/discover/games/overview/{game['id']}?ignore"
    r=S.get(base,timeout=60); r.raise_for_status()
    payload=r.json().get("payload") or {}
    builds=payload.get("builds") or []
    if not builds: raise RuntimeError(f"No downloadable builds listed for {game['name']}")
    eligible=[]
    for b in builds:
        info=" ".join(flatten(b)); low=info.lower()
        if any(w in low for w in EXCLUDE): continue
        eligible.append((b,info))
    if not eligible: raise RuntimeError(f"All builds were demo/artwork for {game['name']}")
    wanted=game["wanted"].lower()
    matches=[x for x in eligible if wanted in x[1].lower()]
    # Keep all platform builds for the wanted version (typically Windows and Android).
    chosen=matches[:4] if matches else eligible[:2]
    results=[]
    for idx,(b,info) in enumerate(chosen,1):
        bid=str(b.get("id") or "")
        if not bid: continue
        endpoint=f"https://gamejolt.com/site-api/web/discover/games/builds/get-download-url/{bid}"
        lr=S.post(endpoint,data="forceDownload:true",headers={"Content-Type":"application/x-www-form-urlencoded"},timeout=60)
        lr.raise_for_status()
        file_url=(lr.json().get("payload") or {}).get("url")
        if not file_url: raise RuntimeError(f"Game Jolt returned no file URL for build {bid}")
        tm=re.search(r"token=([^&]+)",file_url)
        if tm:
            sr=S.get(f"https://gamejolt.net/site-api/gameserver/{tm.group(1)}",timeout=60); sr.raise_for_status()
            file_url=(sr.json().get("payload") or {}).get("url") or ""
        if not file_url.startswith("https://"): raise RuntimeError(f"Invalid download URL for build {bid}")
        dr=S.get(file_url,stream=True,timeout=(30,300)); dr.raise_for_status()
        fname=response_name(dr,f"{game['slug']}-{bid}.bin")
        ext=pathlib.Path(fname).suffix.lower()
        # Keep Windows/desktop builds only; exclude APK and explicitly mobile files.
        if ext == ".apk" or any(term in fname.lower() for term in ("android", "mobile", "arm64")):
            print(f"SKIPPED non-Windows build: {fname}", flush=True)
            continue
        if ext not in EXTS:
            # Retain an informative extension where the server supplied one;
            # executable/game archives only are retained in the personal backup.
            raise RuntimeError(f"Skipped non-game or unrecognized file type: {fname}")
        dest=ASSETS / f"{game['slug']}-{idx}-{fname}"
        size=0
        with open(dest,"wb") as f:
            for chunk in dr.iter_content(1024*1024):
                if chunk: f.write(chunk); size+=len(chunk)
        if size < 1024*1024:
            dest.unlink(missing_ok=True); raise RuntimeError(f"Downloaded file too small: {fname}")
        results.append({
            "game":game["name"],"version_target":game["wanted"],
            "source":game["source"],"build_id":bid,"metadata":b,
            "file":dest.name,"bytes":size,"sha256":sha256(dest),
        })
        print(f"DOWNLOADED {game['slug']} {fname} {size} bytes",flush=True)
    if not results: raise RuntimeError(f"No files downloaded for {game['name']}")
    return results

def download_itch(game):
    base=game["base"]; slug=game["page"]; prefix=f"{base}/{slug}"
    page=S.get(f"{prefix}/purchase",timeout=60); page.raise_for_status()
    html=page.text
    mt=re.search(r'<meta name="csrf_token" content="([^"]+)"',html) or re.search(r'<meta name="csrf_token" value="([^"]+)"',html)
    if not mt: raise RuntimeError(f"itch.io CSRF token not found for {game['name']}")
    csrf=mt.group(1)
    rr=S.post(f"{prefix}/download_url",data={"csrf_token":csrf},
              headers={"Referer":f"{prefix}/purchase","X-Requested-With":"XMLHttpRequest"},timeout=60)
    rr.raise_for_status()
    signed=(rr.json() or {}).get("url")
    if not signed: raise RuntimeError(f"itch.io did not provide a download page for {game['name']}")
    dl=S.get(signed,timeout=60); dl.raise_for_status()
    blocks=re.findall(r'<div class="upload".*?</div>\s*</div>',dl.text,re.S)
    uploads=[]
    for block in blocks:
        mid=re.search(r'data-upload_id="(\d+)"',block)
        mn=re.search(r'<strong[^>]*class="name"[^>]*>(.*?)</strong>',block,re.S)
        if not mn: mn=re.search(r'<strong[^>]*title="([^"]+)"[^>]*class="name"',block,re.S)
        if mid:
            label=re.sub(r"<[^>]+>","",mn.group(1)).strip() if mn else f"upload-{mid.group(1)}"
            uploads.append((mid.group(1),label))
    if not uploads:
        for m in re.finditer(r'data-upload_id="(\d+)"',dl.text):
            uploads.append((m.group(1),f"upload-{m.group(1)}"))
    if not uploads: raise RuntimeError(f"No uploaded game file found on itch.io page for {game['name']}")
    # Pick the largest listed upload by asking the endpoint for each one; usually one installer/ZIP.
    for uid,label in uploads:
        fr=S.post(f"{prefix}/file/{uid}?source=game_download",data={"csrf_token":csrf},
                  headers={"Referer":signed,"X-Requested-With":"XMLHttpRequest"},timeout=60)
        fr.raise_for_status()
        file_url=(fr.json() or {}).get("url")
        if not file_url: continue
        dr=S.get(file_url,stream=True,timeout=(30,300)); dr.raise_for_status()
        fname=response_name(dr,f"{game['slug']}-{uid}.zip")
        ext=pathlib.Path(fname).suffix.lower()
        if ext == ".apk" or any(term in fname.lower() for term in ("android", "mobile", "arm64")):
            continue
        if ext not in EXTS: continue
        dest=ASSETS/f"{game['slug']}-{fname}"
        size=0
        with open(dest,"wb") as f:
            for chunk in dr.iter_content(1024*1024):
                if chunk: f.write(chunk); size+=len(chunk)
        if size<1024*1024:
            dest.unlink(missing_ok=True); continue
        item={"game":game["name"],"source":game["source"],"file":dest.name,"bytes":size,"sha256":sha256(dest)}
        print(f"DOWNLOADED {game['slug']} {fname} {size} bytes",flush=True)
        return [item]
    raise RuntimeError(f"No playable upload could be downloaded for {game['name']}")

def main():
    manifest={"created_at":"2026-12-07","purpose":"Private personal backup only","games":[],"errors":[]}
    for g in GAMES:
        try: manifest["games"].extend(get_gamejolt_build(g))
        except Exception as e:
            manifest["errors"].append({"game":g["name"],"error":str(e)})
            print(f"WARNING {g['name']}: {e}",file=sys.stderr,flush=True)
    for g in ITCH_GAMES:
        try: manifest["games"].extend(download_itch(g))
        except Exception as e:
            manifest["errors"].append({"game":g["name"],"error":str(e)})
            print(f"WARNING {g['name']}: {e}",file=sys.stderr,flush=True)
    (ROOT/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf-8")
    lines=["FNaF World — personal backup collection","",
           "These files are intended only as a private backup for the repository owner.",
           "The games are credited to their original creators. Do not share these files.",
           "Download source pages and SHA-256 checksums are listed in manifest.json.","",
           "Downloaded files:"]
    for x in manifest["games"]:
        lines.append(f"- {x['game']}: {x['file']} ({x['bytes']} bytes)")
        lines.append(f"  Source: {x['source']}")
        lines.append(f"  SHA-256: {x['sha256']}")
    if manifest["errors"]:
        lines += ["","Not downloaded (see workflow logs):"]
        for e in manifest["errors"]: lines.append(f"- {e['game']}: {e['error']}")
    (ROOT/"README-PRIVATE-BACKUP.txt").write_text("\n".join(lines)+"\n",encoding="utf-8")
    if not manifest["games"]: raise SystemExit("No game files were downloaded.")
    print(f"TOTAL_FILES={len(manifest['games'])}",flush=True)

if __name__=="__main__": main()
