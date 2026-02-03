import io
import json
import os
import tempfile
import time
import uuid
import subprocess

from flask import Flask, jsonify, render_template, request, send_file
import pandas as pd


app = Flask(__name__)

_UPLOADS = {}
_TTL_SECONDS = 30 * 60


def _cleanup_uploads() -> None:
    now = time.time()
    stale = [k for k, v in _UPLOADS.items() if now - v["ts"] > _TTL_SECONDS]
    for k in stale:
        _UPLOADS.pop(k, None)


@app.get("/")
def index():
    return render_template("index.html")


@app.post("/columns")
def columns():
    _cleanup_uploads()
    file = request.files.get("file")
    if not file:
        return jsonify({"error": "No file uploaded."}), 400

    raw = file.read()
    if not raw:
        return jsonify({"error": "Uploaded file is empty."}), 400

    try:
        df = pd.read_csv(io.BytesIO(raw))
    except Exception as exc:
        return jsonify({"error": f"Failed to read CSV file: {exc}"}), 400

    if df.shape[1] < 2:
        return jsonify({"error": "CSV must have gene names plus at least one sample column."}), 400

    gene_col = df.columns[0]
    sample_cols = list(df.columns[1:])

    file_id = str(uuid.uuid4())
    _UPLOADS[file_id] = {"bytes": raw, "ts": time.time()}

    return jsonify(
        {
            "file_id": file_id,
            "gene_col": gene_col,
            "sample_cols": sample_cols,
        }
    )


def _run_r_analysis(csv_path: str, group_map: dict, method: str) -> bytes:
    script_path = os.path.join(os.path.dirname(__file__), "r_scripts", "run_de.R")

    with tempfile.TemporaryDirectory() as tmpdir:
        meta_path = os.path.join(tmpdir, "meta.json")
        out_path = os.path.join(tmpdir, "results.csv")

        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump({"group_map": group_map, "method": method}, f)

        cmd = ["Rscript", script_path, csv_path, meta_path, out_path]
        proc = subprocess.run(cmd, capture_output=True, text=True)
        if proc.returncode != 0:
            raise RuntimeError(proc.stderr.strip() or "Rscript failed.")

        with open(out_path, "rb") as f:
            return f.read()


@app.post("/export")
def export():
    _cleanup_uploads()
    payload = request.get_json(silent=True) or {}
    file_id = payload.get("file_id")
    group_map = payload.get("group_map") or {}
    method = (payload.get("method") or "").lower().strip()

    if not file_id or file_id not in _UPLOADS:
        return jsonify({"error": "Upload expired or missing. Please upload again."}), 400
    if method not in {"edger", "deseq2"}:
        return jsonify({"error": "Unsupported method."}), 400

    groups = {v for v in group_map.values() if v in {"A", "B"}}
    if groups != {"A", "B"}:
        return jsonify({"error": "Select samples for both Group A and Group B."}), 400

    raw = _UPLOADS[file_id]["bytes"]
    with tempfile.NamedTemporaryFile(delete=False, suffix=".csv") as tmp:
        tmp.write(raw)
        csv_path = tmp.name

    try:
        result_bytes = _run_r_analysis(csv_path, group_map, method)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400
    finally:
        try:
            os.remove(csv_path)
        except OSError:
            pass

    buf = io.BytesIO(result_bytes)
    buf.seek(0)
    return send_file(
        buf,
        as_attachment=True,
        download_name="de_results.csv",
        mimetype="text/csv",
    )


if __name__ == "__main__":
    app.run(debug=True)
