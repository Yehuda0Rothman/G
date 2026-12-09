#!/usr/bin/env python3
import hashlib, json, pathlib, re, subprocess, sys

ROOT = pathlib.Path("merge-investigation")
BIN = pathlib.Path("tools/ctfak-cpp/build/ctfak-cpp")
INPUTS = ROOT / "inputs"
DUMPS = ROOT / "dumps"
REPORT = ROOT / "comparison-report.md"
JSON_REPORT = ROOT / "comparison-report.json"
INPUTS.mkdir(parents=True, exist_ok=True)
DUMPS.mkdir(parents=True, exist_ok=True)

LABELS = {
    "01-fwu3r-halloween-build-patch-1.0.3.exe": "Halloween 1.0.3",
    "02-fwu3r-christmas-dlc-updated.exe": "Christmas DLC",
    "04-fwu3r-xbox-controller-patch-2-v1.2.89.exe": "Xbox Patch 2 v1.2.89 (base candidate)",
    "Fnaf.World.Update.3.Reimagined.Demo.0.8.8.exe": "Demo 0.8.8",
    "Demo.0.8.9.8-bit.illlusion.exe": "Demo 0.8.9",
}
BASE_LABEL = "Xbox Patch 2 v1.2.89 (base candidate)"

def safe(value):
    return re.sub(r"[^A-Za-z0-9._-]+", "_", value).strip("_") or "game"

def run_tool(exe, label, tool, log_path):
    out_dir = DUMPS / safe(label)
    cmd = [str(BIN.resolve()), "-path", str(exe.resolve()), "-tool", tool,
           "-closeonfinish", "-dumps", str(out_dir.resolve())]
    with log_path.open("w", encoding="utf-8", errors="replace") as log:
        try:
            completed = subprocess.run(cmd, stdout=log, stderr=subprocess.STDOUT,
                                       timeout=2400, check=False)
            return {"returncode": completed.returncode, "command": cmd}
        except subprocess.TimeoutExpired:
            log.write("\nTIMEOUT after 2400 seconds\n")
            return {"returncode": None, "error": "timeout", "command": cmd}
        except Exception as exc:
            log.write(f"\nERROR: {type(exc).__name__}: {exc}\n")
            return {"returncode": None, "error": f"{type(exc).__name__}: {exc}",
                    "command": cmd}

def event_counts(frame):
    groups = (frame.get("events") or {}).get("groups") or []
    return (len(groups),
            sum(len(group.get("conditions") or []) for group in groups),
            sum(len(group.get("actions") or []) for group in groups))

def frame_signature(frame):
    raw = json.dumps(frame, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()

def read_game(exe, label):
    log_json = ROOT / (safe(label) + "-json.log")
    parser_result = run_tool(exe, label, "Export Structure as JSON", log_json)
    if parser_result.get("returncode") != 0:
        return {"label": label, "file": exe.name, "analysis_status": "parser_failed",
                "parser": parser_result, "log": str(log_json)}
    candidates = list((DUMPS / safe(label)).rglob("application.json"))
    if not candidates:
        return {"label": label, "file": exe.name, "analysis_status": "json_not_found",
                "parser": parser_result, "log": str(log_json)}
    app_path = candidates[0]
    try:
        app = json.loads(app_path.read_text(encoding="utf-8"))
    except Exception as exc:
        return {"label": label, "file": exe.name, "analysis_status": "invalid_json",
                "error": f"{type(exc).__name__}: {exc}", "log": str(log_json)}
    frames = app.get("frames") or []
    objects = app.get("objects") or []
    bank_paths = list((DUMPS / safe(label)).rglob("banks.json"))
    banks = {}
    if bank_paths:
        try:
            banks = json.loads(bank_paths[0].read_text(encoding="utf-8"))
        except Exception:
            pass
    frame_map = {}
    for index, frame in enumerate(frames):
        name = frame.get("name") or f"Frame {index+1}"
        frame_map[name] = frame
    object_names = sorted({obj.get("name", "") for obj in objects if obj.get("name")})
    return {
        "label": label, "file": exe.name, "analysis_status": "ok",
        "app": {"name": app.get("name"), "author": app.get("author"),
                "productVersion": app.get("productVersion"),
                "productBuild": app.get("productBuild")},
        "frames": frames, "frame_names": list(frame_map.keys()),
        "frame_map": frame_map, "objects": object_names,
        "object_count": len(objects), "frame_count": len(frames),
        "image_count": len(banks.get("images") or []),
        "sound_count": len(banks.get("sounds") or []),
        "pack_count": len(banks.get("packData") or []),
        "event_groups": sum(event_counts(frame)[0] for frame in frames),
        "event_conditions": sum(event_counts(frame)[1] for frame in frames),
        "event_actions": sum(event_counts(frame)[2] for frame in frames),
        "application_json": str(app_path),
    }

def main():
    if not BIN.exists():
        raise RuntimeError(f"Analyzer executable not found: {BIN}")
    files = sorted(INPUTS.glob("*.exe"))
    if not files:
        raise RuntimeError("No EXE inputs were downloaded.")
    results = []
    for exe in files:
        label = LABELS.get(exe.name, exe.stem)
        print(f"Analyzing {label}: {exe.name}", flush=True)
        result = read_game(exe, label)
        results.append(result)
        if result.get("analysis_status") == "ok":
            event_log = ROOT / (safe(label) + "-events.log")
            result["events_listing"] = run_tool(exe, label, "Events Listing", event_log)
        print(f"  status: {result.get('analysis_status')}", flush=True)

    base = next((result for result in results
                 if result.get("label") == BASE_LABEL and result.get("analysis_status") == "ok"), None)
    comparisons = []
    if base:
        base_frames = set(base["frame_names"])
        base_objects = set(base["objects"])
        for item in results:
            if item is base or item.get("analysis_status") != "ok":
                continue
            names = set(item["frame_names"])
            objects = set(item["objects"])
            common = names & base_frames
            changed = [name for name in sorted(common)
                       if frame_signature(item["frame_map"][name]) != frame_signature(base["frame_map"][name])]
            comparisons.append({
                "version": item["label"],
                "new_frames_vs_base": sorted(names - base_frames),
                "frames_missing_from_version_vs_base": sorted(base_frames - names),
                "new_objects_vs_base": sorted(objects - base_objects),
                "same_name_frames_with_different_structure": changed,
                "base_frame_coverage": round(100 * len(common) / max(1, len(base_frames)), 1),
                "is_frame_name_superset": base_frames.issubset(names),
                "is_object_name_superset": base_objects.issubset(objects),
            })

    summary = {
        "analyzer": "CTFAK C++ clean-room parser",
        "note": "Structural inspection only. This does not rebuild or merge an executable.",
        "games": [{k: v for k, v in item.items()
                   if k not in ("frames", "frame_map", "objects")} for item in results],
        "base_candidate": BASE_LABEL if base else None,
        "comparisons_to_base_candidate": comparisons,
    }
    JSON_REPORT.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    lines = [
        "# FNaF World Update 3 — merge feasibility inspection", "",
        "Analyzer: CTFAK C++ (clean-room Clickteam Fusion parser).", "",
        "> This report compares compiled game structures. It does not itself merge or rewrite any EXE.", "",
        "## Parsed builds", "",
        "| Build | Parser result | Fusion build | Frames | Objects | Images | Sounds | Event groups | Conditions | Actions |",
        "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for item in results:
        if item.get("analysis_status") != "ok":
            lines.append(f"| {item['label']} | {item.get('analysis_status')} | — | — | — | — | — | — | — | — |")
            continue
        app = item.get("app") or {}
        lines.append(
            f"| {item['label']} | OK | {app.get('productBuild', '—')} | {item['frame_count']} | "
            f"{item['object_count']} | {item['image_count']} | {item['sound_count']} | "
            f"{item['event_groups']} | {item['event_conditions']} | {item['event_actions']} |"
        )
    lines += ["", "## Differences against Xbox Patch 2 v1.2.89", ""]
    if not base:
        lines.append("The base candidate could not be parsed; no version comparison was possible.")
    else:
        for comp in comparisons:
            lines += [
                f"### {comp['version']}",
                f"- Shared frame-name coverage: {comp['base_frame_coverage']}%",
                f"- This build contains every base frame name: {comp['is_frame_name_superset']}",
                f"- This build contains every base object name: {comp['is_object_name_superset']}",
                f"- Base frames absent from this build: {len(comp['frames_missing_from_version_vs_base'])}",
                f"- Extra frame names in this build: {len(comp['new_frames_vs_base'])}",
                f"- Extra object names in this build: {len(comp['new_objects_vs_base'])}",
                f"- Same-name frames with different serialized structure: {len(comp['same_name_frames_with_different_structure'])}",
            ]
            for title, key in [
                ("Extra frames", "new_frames_vs_base"),
                ("Missing base frames", "frames_missing_from_version_vs_base"),
                ("Extra objects", "new_objects_vs_base"),
                ("Changed frames", "same_name_frames_with_different_structure"),
            ]:
                values = comp[key]
                if values:
                    lines.append(f"- {title}: " + ", ".join(values[:35]) +
                                 (" …" if len(values) > 35 else ""))
            lines.append("")
    lines += [
        "## What this means", "",
        "- If the Xbox build already contains the frames, objects, and event changes found in the older DLC builds, it may already be the most complete base.",
        "- Unique frames or objects in another build indicate content worth investigating, but copying them into the base requires remapping object/image/sound handles, global values, frame links, and event references.",
        "- The parser exports inspection data; it does not provide an editor-ready merged MFA writer. A successful parse is not proof that a safe executable merge can be made.",
        "- Thumbnail renders are image references only and do not contain playable game logic.", "",
        "## Per-build parser logs", "",
    ]
    for item in results:
        lines.append(f"- {item['label']}: {item.get('log', 'no log')}")
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(REPORT.read_text(encoding="utf-8"))
    if not base or not any(item.get("analysis_status") == "ok" for item in results):
        sys.exit(2)

if __name__ == "__main__":
    main()
