#!/usr/bin/env python3
"""Render the complete MFA inspection JSON as one readable UTF-8 text file."""

from __future__ import annotations

import json
import sys
import textwrap
from pathlib import Path
from typing import Any


def write_value(out, label: str, value: Any, depth: int = 0) -> None:
    """Write every dict entry and list item; never sample or truncate arrays."""
    prefix = " " * depth

    if isinstance(value, dict):
        if not value:
            out.write(f"{prefix}{label}: {{}}\n")
            return
        out.write(f"{prefix}{label}:\n")
        for key, child in value.items():
            write_value(out, str(key), child, depth + 2)
        return

    if isinstance(value, list):
        if not value:
            out.write(f"{prefix}{label}: []\n")
            return
        out.write(f"{prefix}{label} ({len(value)} items):\n")
        for index, child in enumerate(value):
            if isinstance(child, (dict, list)):
                out.write(f"{prefix}  [{index}]\n")
                write_value(out, "item", child, depth + 4)
            else:
                write_value(out, f"[{index}]", child, depth + 2)
        return

    if isinstance(value, str):
        if label.lower() in {"base64", "rawbase64"}:
            out.write(f"{prefix}{label} ({len(value)} base64 characters):\n")
            for chunk in textwrap.wrap(value, width=96):
                out.write(f"{prefix}  {chunk}\n")
            return
        if "\n" in value:
            out.write(f"{prefix}{label}:\n")
            for line in value.splitlines():
                out.write(f"{prefix}  | {line}\n")
            return
        out.write(f"{prefix}{label}: {json.dumps(value, ensure_ascii=False)}\n")
        return

    out.write(f"{prefix}{label}: {json.dumps(value, ensure_ascii=False)}\n")


def main() -> int:
    if len(sys.argv) != 3:
        print("Usage: render-readable-report.py input.json output.txt", file=sys.stderr)
        return 2

    source = Path(sys.argv[1])
    destination = Path(sys.argv[2])
    projects = json.loads(source.read_text(encoding="utf-8-sig"))

    if not isinstance(projects, list) or not projects:
        raise SystemExit("Inspection JSON contains no projects.")

    target = next(
        (
            project for project in projects
            if str(project.get("file", "")).lower().startswith(
                "04-fwu3r-xbox-controller-patch-2-v1.2.89"
            )
        ),
        None,
    )
    if target is None:
        raise SystemExit("The expected Xbox Controller Patch 2 v1.2.89 project is missing.")

    if target.get("status") != "parsed":
        raise SystemExit(
            "The target MFA did not parse successfully: "
            + str(target.get("error", target.get("status")))
        )

    frames = target.get("frames") or []
    detailed = target.get("detailedEventFrames") or []
    expected_frame_count = int(target.get("frameCount", -1))
    if len(frames) != expected_frame_count:
        raise SystemExit(
            f"Frame inventory mismatch: expected {expected_frame_count}, got {len(frames)}."
        )
    if len(detailed) != expected_frame_count:
        raise SystemExit(
            "Full event export is incomplete: "
            f"expected {expected_frame_count} frames, got {len(detailed)}."
        )

    # Verify that all per-frame event groups reconcile with the project totals.
    # This catches accidental omissions even if all 67 frame headers are present.
    detailed_group_count = sum(len(frame.get("eventGroups") or []) for frame in detailed)
    detailed_condition_count = sum(
        int(group.get("conditionCount", len(group.get("conditions") or [])))
        for frame in detailed for group in (frame.get("eventGroups") or [])
    )
    detailed_action_count = sum(
        int(group.get("actionCount", len(group.get("actions") or [])))
        for frame in detailed for group in (frame.get("eventGroups") or [])
    )
    reported_counts = {
        "event groups": int(target.get("totalEventGroups", -1)),
        "conditions": int(target.get("totalConditions", -1)),
        "actions": int(target.get("totalActions", -1)),
    }
    actual_counts = {
        "event groups": detailed_group_count,
        "conditions": detailed_condition_count,
        "actions": detailed_action_count,
    }
    for label, actual in actual_counts.items():
        expected = reported_counts[label]
        if actual != expected:
            raise SystemExit(
                f"Full event export mismatch for {label}: "
                f"project summary reports {expected}, detailed frames contain {actual}."
            )

    destination.parent.mkdir(parents=True, exist_ok=True)
    with destination.open("w", encoding="utf-8", newline="\n") as out:
        out.write("FNAF WORLD UPDATE 3 REIMAGINED — COMPLETE MFA TEXT EXPORT\n")
        out.write("=" * 76 + "\n")
        out.write("Source project: " + str(target.get("file", "")) + "\n")
        out.write("This file expands the complete inspection structure into readable text.\n")
        out.write("Lists and object fields are written in full; no first-N sampling is applied.\n")
        out.write("\nPROJECT SUMMARY\n")
        out.write("-" * 76 + "\n")

        summary_keys = [
            "sizeBytes", "roundtripVerified", "roundtripFile", "roundtripError",
            "status", "app", "frameCount", "totalObjects", "totalInstances",
            "totalEventGroups", "totalConditions", "totalActions",
            "imageCount", "soundCount", "fontCount",
        ]
        for key in summary_keys:
            if key in target:
                write_value(out, key, target[key], 0)

        out.write("\nEVENT-COVERAGE VALIDATION\n")
        out.write("-" * 76 + "\n")
        out.write(f"Detailed frames: {len(detailed)} / {expected_frame_count}\n")
        out.write(f"Event groups: {detailed_group_count} / {reported_counts['event groups']}\n")
        out.write(f"Conditions: {detailed_condition_count} / {reported_counts['conditions']}\n")
        out.write(f"Actions: {detailed_action_count} / {reported_counts['actions']}\n")

        out.write("\nGLOBAL DATA AND GLOBAL EVENT LOGIC\n")
        out.write("-" * 76 + "\n")
        for key in [
            "globals", "imageHandles", "soundHandles", "fontHandles"
        ]:
            if key in target:
                write_value(out, key, target[key], 0)

        summary_by_index = {
            int(frame.get("index", index)): frame
            for index, frame in enumerate(frames)
        }

        out.write("\nCOMPLETE FRAME EXPORT\n")
        out.write("=" * 76 + "\n")
        for detail_index, detail in enumerate(detailed):
            index = int(detail.get("index", detail_index))
            name = str(detail.get("name", "<unnamed frame>"))
            handle = detail.get("handle", "?")
            out.write(
                f"\nFRAME {index + 1}/{len(detailed)} — {name} "
                f"(index={index}, handle={handle})\n"
            )
            out.write("-" * 76 + "\n")

            summary = summary_by_index.get(index)
            if summary is not None:
                write_value(out, "frameMetadataAndObjectLoaderDetails", summary, 0)

            detail_copy = {
                key: value for key, value in detail.items()
                if key not in {"index", "name", "handle"}
            }
            write_value(out, "frameObjectMapInstancesAndEvents", detail_copy, 0)

        out.write("\nEND OF COMPLETE FRAME EXPORT\n")
        out.write("=" * 76 + "\n")
        out.write(
            f"Frames exported: {len(detailed)} / {expected_frame_count}\n"
            f"Event groups reported: {target.get('totalEventGroups', 0)}\n"
            f"Conditions reported: {target.get('totalConditions', 0)}\n"
            f"Actions reported: {target.get('totalActions', 0)}\n"
        )

    print(
        f"Readable report created: {destination} "
        f"({destination.stat().st_size} bytes; {len(detailed)} frames)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
