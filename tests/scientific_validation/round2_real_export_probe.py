"""Round-two real OPV /export regression probe.

The sample path is supplied by the caller so this probe never embeds a local
drive or user name. It records HTTP status, output metadata, and a short real
file preview; it does not synthesize or substitute export content.
"""

from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import shutil
from pathlib import Path


def call(port: int, token: str, path: str, payload: dict) -> tuple[int, object]:
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=600)
    headers = {
        "Origin": f"http://127.0.0.1:{port}",
        "X-WaveCraft-Token": token,
        "Content-Type": "application/json",
    }
    conn.request("POST", "/api" + path, json.dumps(payload).encode("utf-8"), headers)
    response = conn.getresponse()
    raw = response.read()
    conn.close()
    try:
        return response.status, json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return response.status, raw.decode("utf-8", "replace")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--session", type=Path, required=True)
    parser.add_argument("--sample", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--formats", nargs="+", default=["xyz"])
    parser.add_argument("--artifact-dir", type=Path)
    parser.add_argument("--expect-status", type=int, default=200)
    args = parser.parse_args()

    session = json.loads(args.session.read_text(encoding="utf-8-sig"))
    sample = args.sample.resolve()
    digest = hashlib.sha256(sample.read_bytes()).hexdigest()
    record = {
        "sample_name": sample.name,
        "sample_size_bytes": sample.stat().st_size,
        "sample_sha256": digest,
        "exports": {},
    }
    all_ok = True
    for fmt in args.formats:
        payload = {"file_path": str(sample), "format": fmt, "timeout_secs": 600}
        status, result = call(int(session["port"]), str(session["session_token"]), "/export", payload)
        item = {"http_status": status, "result": result}
        if status == args.expect_status == 200 and isinstance(result, dict):
            output = Path(str(result["exported_path"]))
            item["output_exists"] = output.is_file()
            item["output_size_bytes"] = output.stat().st_size if output.is_file() else 0
            item["output_sha256"] = hashlib.sha256(output.read_bytes()).hexdigest() if output.is_file() else None
            item["output_preview"] = output.read_text(encoding="utf-8", errors="replace")[:2000] if output.is_file() else ""
            if args.artifact_dir and output.is_file():
                args.artifact_dir.mkdir(parents=True, exist_ok=True)
                copied = args.artifact_dir / f"real_opv_export.{fmt if fmt != 'fchk' else 'fch'}"
                shutil.copy2(output, copied)
                item["evidence_copy"] = str(copied)
        elif status == args.expect_status:
            item["expected_status"] = True
        else:
            all_ok = False
        if args.expect_status == 200:
            all_ok = all_ok and bool(item.get("output_exists"))
        record["exports"][fmt] = item
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(record, indent=2, ensure_ascii=False))
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
