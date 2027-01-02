#!/usr/bin/env python3
"""Remote Colab VM worker for MiniMax H3 (T2V / I2V) via headless ComfyUI.

Runs inside a Colab L4/A100/G4 runtime (via `colab exec -s <name> -f remote_worker.py`).
Reads `/content/h3_job/job.json`, prepares ComfyUI + official Comfy-Org/MiniMax-H3
quantized weights in `/content/ComfyUI`, renders all shots sequentially, and writes
MP4 outputs + `/content/h3_job/remote_metrics.json`.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from weights import (
    COMFY_ROOT,
    download_weights,
    has_cached_weights,
    heartbeat,
    is_prefetch_active,
    try_acquire_prefetch_lock,
)

JOB_DIR = Path("/content/h3_job")
JOB_FILE = JOB_DIR / "job.json"
SHOTS_DIR = JOB_DIR / "shots"
OUT_DIR = JOB_DIR / "out"
METRICS_FILE = JOB_DIR / "remote_metrics.json"
PREFETCH_LOCK_FILE = JOB_DIR / "prefetch.lock"
COMFY_URL = "http://127.0.0.1:8188"
COMFY_REPO = "https://github.com/comfyanonymous/ComfyUI.git"
DEFAULT_COMFY_COMMIT = "756a14f758682361d57a5332f837080b1624df5f"
HF_ENV_FILE = JOB_DIR / "hf.env"


def safe_child(base: Path, name: str) -> Path:
    """Resolve `base / name` while preventing path traversal or absolute path escape."""
    if not name or "/" in name or "\\" in name or "\x00" in name or name in (".", ".."):
        raise ValueError(f"Unsafe path component: {name!r}")
    base_resolved = base.resolve()
    target = (base_resolved / name).resolve()
    if target == base_resolved or not target.is_relative_to(base_resolved):
        raise ValueError(f"Path escapes base directory: {name!r}")
    return target


def write_json_atomic(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def load_hf_token() -> None:
    """Load HF_TOKEN from the environment or the uploaded hf.env file."""
    existing = (
        os.environ.get("HF_TOKEN") or os.environ.get("HUGGING_FACE_HUB_TOKEN") or ""
    ).strip()
    if existing:
        os.environ["HF_TOKEN"] = existing
        os.environ["HUGGING_FACE_HUB_TOKEN"] = existing
        return
    if not HF_ENV_FILE.is_file():
        return
    for raw in HF_ENV_FILE.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        if key.strip() != "HF_TOKEN":
            continue
        value = value.strip().strip('"').strip("'")
        if value:
            os.environ["HF_TOKEN"] = value
            os.environ["HUGGING_FACE_HUB_TOKEN"] = value
        return


def check_gpu() -> dict[str, Any]:
    """Ensure we have an L4/A100/G4-class GPU (CC >= 8.0); block T4 before wasting time."""
    import torch

    if not torch.cuda.is_available():
        raise RuntimeError("No CUDA GPU available in this Colab runtime.")

    name = torch.cuda.get_device_name(0)
    major, minor = torch.cuda.get_device_capability(0)
    vram_gb = round(torch.cuda.get_device_properties(0).total_memory / (1024**3), 2)
    cuda_ver = torch.version.cuda or "unknown"

    info = {
        "gpu_name": name,
        "compute_capability": f"{major}.{minor}",
        "vram_gb": vram_gb,
        "cuda_version": cuda_ver,
    }
    print(f"[gpu] {name} | CC {major}.{minor} | VRAM {vram_gb} GiB | CUDA {cuda_ver}", flush=True)

    if major < 8:
        raise RuntimeError(
            f"Unsupported GPU {name} (CC {major}.{minor} < 8.0). MiniMax H3 requires L4/A100/G4."
        )
    return info


def _clone_comfyui() -> None:
    """Clone ComfyUI into COMFY_ROOT at pinned commit, preserving existing files (e.g. cached models/)."""
    commit = (os.environ.get("COMFY_COMMIT") or DEFAULT_COMFY_COMMIT).strip()
    COMFY_ROOT.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(COMFY_ROOT / ".git", ignore_errors=True)
    subprocess.run(["git", "-C", str(COMFY_ROOT), "init", "-q"], check=True)
    subprocess.run(["git", "-C", str(COMFY_ROOT), "remote", "add", "origin", COMFY_REPO], check=True)
    subprocess.run(["git", "-C", str(COMFY_ROOT), "fetch", "--depth", "1", "origin", commit], check=True)
    subprocess.run(["git", "-C", str(COMFY_ROOT), "checkout", "-f", "FETCH_HEAD"], check=True)


def ensure_comfyui() -> float:
    """Clone ComfyUI and install dependencies if not present. Returns elapsed seconds."""
    t0 = time.time()
    if not (COMFY_ROOT / "main.py").exists():
        print("[setup] Cloning ComfyUI...", flush=True)
        with heartbeat("setup", "克隆 ComfyUI"):
            _clone_comfyui()
        print("[setup] Installing ComfyUI requirements...", flush=True)
        with heartbeat("setup", "安装 ComfyUI 依赖"):
            subprocess.run(
                [sys.executable, "-m", "pip", "install", "-q", "-r", str(COMFY_ROOT / "requirements.txt")],
                check=True,
            )
    else:
        print("[setup] ComfyUI already present, verifying helper packages...", flush=True)
    with heartbeat("setup", "安装辅助依赖"):
        subprocess.run(
            [sys.executable, "-m", "pip", "install", "-q", "huggingface_hub", "safetensors", "accelerate"],
            check=True,
        )
    elapsed = round(time.time() - t0, 1)
    print(f"[setup] ComfyUI ready in {elapsed}s", flush=True)
    return elapsed


def wait_comfyui(timeout: int = 120) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{COMFY_URL}/system_stats", timeout=3) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            pass
        time.sleep(2)
    return False


def comfyui_vram_args(vram_gb: float | None) -> list[str]:
    """Pick ComfyUI VRAM flags by GPU memory to avoid PCIe thrashing on A100."""
    if vram_gb is not None and vram_gb >= 70:
        return ["--highvram"]
    if vram_gb is not None and vram_gb >= 36:
        return []
    return ["--lowvram"]


def ensure_comfyui_server(vram_gb: float | None = None) -> float:
    t0 = time.time()
    if wait_comfyui(timeout=3):
        print("[comfyui] Server already running on 127.0.0.1:8188", flush=True)
        return 0.0

    log_path = Path("/content/comfyui.log")
    vram_args = comfyui_vram_args(vram_gb)
    vram_label = " ".join(vram_args) if vram_args else "default/normalvram"
    vram_info = f", VRAM {vram_gb} GiB" if vram_gb is not None else ""
    print(f"[comfyui] Starting headless ComfyUI ({vram_label}{vram_info})...", flush=True)
    sanitized_env = {
        k: v
        for k, v in os.environ.items()
        if k not in ("HF_TOKEN", "HUGGING_FACE_HUB_TOKEN")
    }
    with open(log_path, "w", encoding="utf-8") as log_file:
        proc = subprocess.Popen(
            [sys.executable, "main.py", "--listen", "127.0.0.1", "--port", "8188", *vram_args],
            cwd=str(COMFY_ROOT),
            env=sanitized_env,
            stdout=log_file,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )

    def last_log_line() -> str:
        try:
            lines = log_path.read_text(encoding="utf-8", errors="replace").splitlines()
            return lines[-1][:120] if lines else ""
        except Exception:
            return ""

    deadline = time.time() + 120
    with heartbeat("comfyui", "ComfyUI 初始化中", last_log_line):
        while time.time() < deadline:
            if proc.poll() is not None:
                break
            if wait_comfyui(timeout=2):
                elapsed = round(time.time() - t0, 1)
                print(f"[comfyui] Ready in {elapsed}s", flush=True)
                return elapsed

    if proc.poll() is None:
        try:
            proc.terminate()
            proc.wait(timeout=5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
    tail = log_path.read_text(encoding="utf-8", errors="replace").splitlines()[-40:]
    raise RuntimeError("ComfyUI failed to start:\n" + "\n".join(tail))


def align_frames(length: int) -> int:
    """MiniMax H3 requires frame count = 17*k + 5 (e.g. 73, 90, 107, 124)."""
    k = max(1, round((length - 5) / 17))
    return 17 * k + 5


def build_workflow(shot: dict[str, Any], defaults: dict[str, Any], weights: dict[str, str]) -> dict[str, Any]:
    mode = shot.get("mode", "t2v").lower()
    width = int(shot.get("width", defaults.get("width", 960)))
    height = int(shot.get("height", defaults.get("height", 544)))
    length = align_frames(int(shot.get("length", defaults.get("length", 124))))
    default_steps = 4 if mode == "ref2va" else 8
    steps = int(shot.get("steps", defaults.get("steps", default_steps)))
    fps = float(shot.get("fps", defaults.get("fps", 24.0)))
    seed = int(shot.get("seed", 1024))
    shot_id = shot["id"]

    unet_name = weights["ref2va_unet"] if mode == "ref2va" else weights["unet"]
    lora_name = weights["ref2va_lora"] if mode == "ref2va" else weights["lora"]
    use_turbo = steps < 16
    model_ref = ["10", 0] if use_turbo else ["1", 0]

    wf: dict[str, Any] = {
        "1": {
            "inputs": {"unet_name": unet_name, "weight_dtype": "default"},
            "class_type": "UNETLoader",
        },
        "2": {
            "inputs": {"clip_name": weights["clip"], "type": "minimax", "device": "default"},
            "class_type": "CLIPLoader",
        },
        "4": {
            "inputs": {"vae_name": weights["video_vae"]},
            "class_type": "VAELoader",
        },
        "11": {
            "inputs": {"vae_name": weights["audio_vae"]},
            "class_type": "VAELoader",
        },
        "6": {
            "inputs": {
                "prompt": shot["prompt"],
                "width": width,
                "height": height,
                "length": length,
                "clip": ["2", 0],
                "vae": ["4", 0],
            },
            "class_type": "MiniMaxH3ImageToVideo",
        },
        "7": {
            "inputs": {"model": model_ref, "conditioning": ["6", 0]},
            "class_type": "BasicGuider",
        },
        "14": {
            "inputs": {"noise_seed": seed},
            "class_type": "RandomNoise",
        },
        "15": {
            "inputs": {"sampler_name": "res_multistep"},
            "class_type": "KSamplerSelect",
        },
        "16": {
            "inputs": {
                "steps": steps,
                "denoise": 1.0,
                "scheduler": "simple",
                "model": model_ref,
            },
            "class_type": "BasicScheduler",
        },
        "3": {
            "inputs": {
                "noise": ["14", 0],
                "guider": ["7", 0],
                "sampler": ["15", 0],
                "sigmas": ["16", 0],
                "latent_image": ["6", 1],
            },
            "class_type": "SamplerCustomAdvanced",
        },
        "8": {
            "inputs": {"samples": ["3", 0], "vae": ["4", 0]},
            "class_type": "VAEDecode",
        },
        "12": {
            "inputs": {"samples": ["3", 0], "vae": ["11", 0]},
            "class_type": "VAEDecodeAudio",
        },
        "13": {
            "inputs": {"images": ["8", 0], "audio": ["12", 0], "fps": fps},
            "class_type": "CreateVideo",
        },
        "9": {
            "inputs": {
                "video": ["13", 0],
                "filename_prefix": shot_id,
                "format": "mp4",
                "codec": "auto",
            },
            "class_type": "SaveVideo",
        },
    }

    if use_turbo:
        wf["10"] = {
            "inputs": {
                "lora_name": lora_name,
                "strength_model": 1.0,
                "model": ["1", 0],
            },
            "class_type": "LoraLoaderModelOnly",
        }

    if mode == "i2v":
        ref_name = shot.get("remote_ref_name")
        if not ref_name:
            raise ValueError(f"Shot '{shot_id}' has mode=i2v but no remote_ref_name.")
        src = safe_child(JOB_DIR / "refs", ref_name)
        dst = safe_child(COMFY_ROOT / "input", ref_name)
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        wf["20"] = {
            "inputs": {"image": ref_name, "upload": "image"},
            "class_type": "LoadImage",
        }
        wf["6"]["inputs"]["first_frame"] = ["20", 0]

        last_name = shot.get("remote_last_frame_name")
        if last_name:
            last_src = safe_child(JOB_DIR / "refs", last_name)
            last_dst = safe_child(COMFY_ROOT / "input", last_name)
            last_dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(last_src, last_dst)
            wf["21"] = {
                "inputs": {"image": last_name, "upload": "image"},
                "class_type": "LoadImage",
            }
            wf["6"]["inputs"]["last_frame"] = ["21", 0]

        middle_frames = shot.get("remote_middle_frames") or []
        if middle_frames:
            cond_ref: list[Any] = ["6", 0]
            for idx, mf in enumerate(middle_frames):
                mid_name = mf["name"]
                mid_pos = float(mf.get("position", 50))
                mid_src = safe_child(JOB_DIR / "refs", mid_name)
                mid_dst = safe_child(COMFY_ROOT / "input", mid_name)
                mid_dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(mid_src, mid_dst)
                img_node_id = str(30 + idx * 2)
                guide_node_id = str(31 + idx * 2)
                frame_idx = max(1, min(length - 2, round((mid_pos / 100.0) * (length - 1))))
                wf[img_node_id] = {
                    "inputs": {"image": mid_name, "upload": "image"},
                    "class_type": "LoadImage",
                }
                wf[guide_node_id] = {
                    "inputs": {
                        "positive": cond_ref,
                        "vae": ["4", 0],
                        "latent": ["6", 1],
                        "image": [img_node_id, 0],
                        "frame_idx": frame_idx,
                    },
                    "class_type": "MiniMaxH3AddGuide",
                }
                cond_ref = [guide_node_id, 0]
            wf["7"]["inputs"]["conditioning"] = cond_ref
    elif mode == "ref2va":
        ref_names = shot.get("remote_ref_names", [])
        if not ref_names:
            raise ValueError(f"Shot '{shot_id}' has mode=ref2va but no remote_ref_names.")
        wf["6"] = {
            "inputs": {
                "prompt": shot["prompt"],
                "width": width,
                "height": height,
                "length": length,
                "ref_image_size": shot.get("ref_image_size", defaults.get("ref_image_size", "match")),
                "clip": ["2", 0],
                "vae": ["4", 0],
                "audio_vae": ["11", 0],
            },
            "class_type": "MiniMaxH3ReferenceToVideo",
        }
        for idx, ref_name in enumerate(ref_names):
            src = safe_child(JOB_DIR / "refs", ref_name)
            dst = safe_child(COMFY_ROOT / "input", ref_name)
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            node_id = str(20 + idx)
            wf[node_id] = {
                "inputs": {"image": ref_name, "upload": "image"},
                "class_type": "LoadImage",
            }
            wf["6"]["inputs"][f"ref_images.ref_image_{idx}"] = [node_id, 0]
    elif mode != "t2v":
        raise ValueError(f"Unsupported mode '{mode}' for shot '{shot_id}' (supported: t2v, i2v, ref2va).")

    return wf


def http_json(url: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {e.code} on {url}: {body}") from e


def find_output_mp4(history_entry: dict[str, Any]) -> Path:
    outputs = history_entry.get("outputs", {})
    out_root = (COMFY_ROOT / "output").resolve()
    for node_out in outputs.values():
        for key in ("videos", "gifs", "images"):
            for item in node_out.get(key, []):
                fname = item.get("filename", "")
                if fname.endswith(".mp4"):
                    sub = item.get("subfolder", "")
                    candidate = (out_root / sub / fname).resolve()
                    if candidate.is_relative_to(out_root) and candidate.is_file():
                        return candidate
    raise RuntimeError(f"No .mp4 found in ComfyUI outputs: {json.dumps(outputs)[:500]}")


def run_shot(shot: dict[str, Any], defaults: dict[str, Any], weights: dict[str, str], timeout_sec: int = 900) -> dict[str, Any]:
    shot_id = shot["id"]
    mp4_dst = safe_child(OUT_DIR, f"{shot_id}.mp4")
    wf = build_workflow(shot, defaults, weights)
    t0 = time.time()
    print(f"\n[render] Submitting {shot_id} (mode={shot.get('mode', 't2v')})...", flush=True)
    res = http_json(f"{COMFY_URL}/prompt", {"prompt": wf})
    prompt_id = res["prompt_id"]

    deadline = time.time() + timeout_sec
    last_log = time.time()
    while time.time() < deadline:
        hist = http_json(f"{COMFY_URL}/history/{prompt_id}")
        if prompt_id in hist:
            entry = hist[prompt_id]
            status = entry.get("status", {})
            if status.get("status_str") == "error":
                raise RuntimeError(f"ComfyUI error on {shot_id}: {json.dumps(status)[:800]}")
            if status.get("completed"):
                mp4_src = find_output_mp4(entry)
                OUT_DIR.mkdir(parents=True, exist_ok=True)
                mp4_part = OUT_DIR / f".{shot_id}.mp4.part"
                shutil.copy2(mp4_src, mp4_part)
                os.replace(mp4_part, mp4_dst)
                elapsed = round(time.time() - t0, 1)
                size_mb = round(mp4_dst.stat().st_size / (1024**2), 2)
                print(f"[render] Done {shot_id}: {mp4_dst.name} ({size_mb} MB in {elapsed}s)", flush=True)
                return {
                    "id": shot_id,
                    "mode": shot.get("mode", "t2v"),
                    "elapsed_sec": elapsed,
                    "output_file": mp4_dst.name,
                    "size_mb": size_mb,
                }
        if time.time() - last_log >= 20:
            print(f"[render] 渲染中 {shot_id} ... 已用 {int(time.time() - t0)}s", flush=True)
            last_log = time.time()
        time.sleep(1.5)

    try:
        http_json(f"{COMFY_URL}/interrupt", {})
    except Exception:
        pass
    raise TimeoutError(f"Shot {shot_id} timed out after {timeout_sec}s.")


def _maybe_spawn_ref2va_prefetch(cuda_version: str, tag: str) -> bool:
    """Lazily start a detached background process to prefetch ref2va weights if needed."""
    if has_cached_weights(cuda_version, {"ref2va"}) or is_prefetch_active(PREFETCH_LOCK_FILE):
        return False
    log_path = JOB_DIR / "prefetch.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "PYTHONUNBUFFERED": "1", "H3_ACTION": "prefetch"}
    with open(log_path, "a", encoding="utf-8") as log_file:
        subprocess.Popen(
            [sys.executable, str(Path(__file__).resolve())],
            env=env,
            stdout=log_file,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
    print(f"[{tag}] Started background ref2va prefetch (log: {log_path})", flush=True)
    return True


def cmd_setup() -> None:
    t0 = time.time()
    has_job = JOB_FILE.is_file()
    modes = {"i2v"}
    prefetch_ref2va = False
    if has_job:
        job = json.loads(JOB_FILE.read_text(encoding="utf-8"))
        job_modes = {s.get("mode", "t2v").lower() for s in job.get("shots", [])}
        if job_modes:
            non_ref2va = job_modes - {"ref2va"}
            if "ref2va" in job_modes and non_ref2va:
                modes = non_ref2va
                prefetch_ref2va = True
            else:
                modes = job_modes
    gpu_info = check_gpu()
    setup_sec = ensure_comfyui()
    weights, download_sec = download_weights(gpu_info["cuda_version"], modes)
    server_sec = ensure_comfyui_server(gpu_info.get("vram_gb"))

    state = {
        "gpu": gpu_info,
        "weights": weights,
        "timings_sec": {
            "setup_comfyui": setup_sec,
            "download_weights": download_sec,
            "start_server": server_sec,
            "total_setup": round(time.time() - t0, 1),
        },
        "shots": [],
    }
    write_json_atomic(METRICS_FILE, state)
    if prefetch_ref2va:
        _maybe_spawn_ref2va_prefetch(gpu_info["cuda_version"], "setup")
    print(f"\n[setup] Ready for shots (total {state['timings_sec']['total_setup']}s).", flush=True)


def cmd_prefetch() -> None:
    """Download ref2va weights in the background when lazily triggered (idempotent)."""
    with try_acquire_prefetch_lock(PREFETCH_LOCK_FILE) as acquired:
        if not acquired:
            print("[prefetch] Already running; skipping duplicate prefetch.", flush=True)
            return
        if not METRICS_FILE.is_file() or not (COMFY_ROOT / "main.py").exists():
            print("[prefetch] Setup not complete yet; skipping background prefetch.", flush=True)
            return
        cuda_version = json.loads(METRICS_FILE.read_text(encoding="utf-8"))["gpu"]["cuda_version"]
        download_weights(cuda_version, {"ref2va"})
        print("[prefetch] Weights ready.", flush=True)


def _load_shot_spec(shot_id: str) -> tuple[dict[str, Any], dict[str, Any], bool]:
    """Load a single shot spec from shots/<shot_id>.json if present, else job.json."""
    shot_file = safe_child(SHOTS_DIR, f"{shot_id}.json")
    env_prefetch = os.environ.get("H3_PREFETCH_REF2VA", "").strip().lower() in (
        "1",
        "true",
        "yes",
    )
    if shot_file.is_file():
        payload = json.loads(shot_file.read_text(encoding="utf-8"))
        shot = payload.get("shot", payload)
        defaults = payload.get("defaults", {})
        prefetch_ref2va = env_prefetch or bool(payload.get("prefetch_ref2va"))
        return shot, defaults, prefetch_ref2va

    job = json.loads(JOB_FILE.read_text(encoding="utf-8"))
    defaults = job.get("defaults", {})
    job_shots = job.get("shots", [])
    shots = {s["id"]: s for s in job_shots}
    if shot_id not in shots:
        raise ValueError(f"Unknown shot_id '{shot_id}'. Available: {list(shots)}")
    job_modes = {s.get("mode", "t2v").lower() for s in job_shots}
    prefetch_ref2va = env_prefetch or ("ref2va" in job_modes)
    return shots[shot_id], defaults, prefetch_ref2va


def cmd_render(shot_id: str) -> None:
    if not METRICS_FILE.is_file():
        cmd_setup()
    state = json.loads(METRICS_FILE.read_text(encoding="utf-8"))
    shot, defaults, prefetch_ref2va = _load_shot_spec(shot_id)

    mode = shot.get("mode", "t2v").lower()
    if mode != "ref2va" and prefetch_ref2va:
        _maybe_spawn_ref2va_prefetch(state["gpu"]["cuda_version"], "render")
    weights, _ = download_weights(state["gpu"]["cuda_version"], {mode}, quiet_if_cached=True)
    state["weights"] = weights
    ensure_comfyui_server(state.get("gpu", {}).get("vram_gb"))
    result = run_shot(shot, defaults, state["weights"])
    state.setdefault("shots", []).append(result)
    write_json_atomic(METRICS_FILE, state)


def main() -> None:
    load_hf_token()
    mode = os.environ.get("H3_ACTION", "all")
    if mode == "setup":
        cmd_setup()
    elif mode == "prefetch":
        cmd_prefetch()
    elif mode == "render":
        shot_id = os.environ.get("H3_SHOT_ID", "")
        if not shot_id:
            raise ValueError("H3_ACTION=render requires H3_SHOT_ID env var.")
        cmd_render(shot_id)
    else:
        cmd_setup()
        job = json.loads(JOB_FILE.read_text(encoding="utf-8"))
        for shot in job.get("shots", []):
            cmd_render(shot["id"])


if __name__ == "__main__":
    main()
