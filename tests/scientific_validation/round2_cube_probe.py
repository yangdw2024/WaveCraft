"""Generate and capture a real Multiwfn MO Cube through the WaveCraft API."""

from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import shutil
from pathlib import Path


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--session", type=Path, required=True)
    ap.add_argument("--sample", type=Path, required=True)
    ap.add_argument("--report", type=Path, required=True)
    ap.add_argument("--artifact-dir", type=Path, required=True)
    args = ap.parse_args()
    session = json.loads(args.session.read_text(encoding="utf-8-sig"))
    conn = http.client.HTTPConnection("127.0.0.1", int(session["port"]), timeout=1800)
    payload = {"file_path": str(args.sample.resolve()), "orbital_index": 204, "grid_quality": "Coarse", "isovalue": 0.03, "timeout_secs": 1800}
    headers = {"Origin": f"http://127.0.0.1:{session['port']}", "X-WaveCraft-Token": session["session_token"], "Content-Type": "application/json"}
    conn.request("POST", "/api/orbital/cube", json.dumps(payload).encode(), headers)
    response = conn.getresponse()
    raw = response.read()
    conn.close()
    result = json.loads(raw.decode("utf-8", "replace"))
    record = {"http_status": response.status, "request": payload, "result": result}
    copied = []
    if response.status == 200:
        args.artifact_dir.mkdir(parents=True, exist_ok=True)
        candidate_paths = list(result.get("generated_files", []))
        if result.get("cube_path"):
            candidate_paths.append(result["cube_path"])
        for raw_path in candidate_paths:
            source = Path(raw_path)
            if source.suffix.lower() in {".cub", ".cube"} and source.is_file():
                dest = args.artifact_dir / source.name
                shutil.copy2(source, dest)
                copied.append({"name": dest.name, "size_bytes": dest.stat().st_size, "sha256": hashlib.sha256(dest.read_bytes()).hexdigest()})
    record["evidence_cubes"] = copied
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({"http_status": response.status, "evidence_cubes": copied}, ensure_ascii=True))
    return 0 if response.status == 200 and copied else 1


if __name__ == "__main__":
    raise SystemExit(main())
