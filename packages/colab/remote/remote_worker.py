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

JOB_DIR = Path("/content/h3_job")
JOB_FILE = JOB_DIR / "job.json"
OUT_DIR = JOB_DIR / "out"
METRICS_FILE = JOB_DIR / "remote_metrics.json"
COMFY_ROOT = Path("/content/ComfyUI")
COMFY_URL = "http://127.0.0.1:8188"
REPO_ID = "Comfy-Org/MiniMax-H3"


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


def ensure_comfyui() -> float:
    """Clone ComfyUI and install dependencies if not present. Returns elapsed seconds."""
    t0 = time.time()
    if not (COMFY_ROOT / "main.py").exists():
        print("[setup] Cloning ComfyUI...", flush=True)
        subprocess.run(
            ["git", "clone", "--depth", "1", "https://github.com/comfyanonymous/ComfyUI.git", str(COMFY_ROOT)],
            check=True,
        )
        print("[setup] Installing ComfyUI requirements...", flush=True)
        subprocess.run(
            [sys.executable, "-m", "pip", "install", "-q", "-r", str(COMFY_ROOT / "requirements.txt")],
            check=True,
        )
    else:
        print("[setup] ComfyUI already present, verifying helper packages...", flush=True)
    subprocess.run(
        [sys.executable, "-m", "pip", "install", "-q", "huggingface_hub", "hf_transfer", "safetensors", "accelerate"],
        check=True,
    )
    elapsed = round(time.time() - t0, 1)
    print(f"[setup] ComfyUI ready in {elapsed}s", flush=True)
    return elapsed


def download_weights(cuda_version: str, modes: set[str]) -> tuple[dict[str, str], float]:
    """Download official Comfy-Org/MiniMax-H3 quantized weights needed by job modes."""
    t0 = time.time()
    os.environ["HF_HUB_ENABLE_HF_TRANSFER"] = "1"
    from huggingface_hub import hf_hub_download

    use_int8 = cuda_version.startswith("13.")
    variant = "int8_convrot" if use_int8 else "fp8_scaled"
    vae_file = "minimax_h3_video_vae_int8_convrot.safetensors" if use_int8 else "minimax_h3_video_vae_fp16.safetensors"
    clip_file = "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors"
    audio_vae_file = "minimax_h3_audio_vae_fp32.safetensors"

    need_fl2va = bool(modes - {"ref2va"}) or not modes
    need_ref2va = "ref2va" in modes

    fl2va_unet = f"minimax_h3_fl2va_pruned_{variant}.safetensors"
    fl2va_lora = "minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors"
    ref2va_unet = f"minimax_h3_ref2va_pruned_{variant}.safetensors"
    ref2va_lora = "minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors"

    files: list[tuple[str, str]] = [
        ("text_encoders", clip_file),
        ("vae", vae_file),
        ("vae", audio_vae_file),
    ]
    if need_fl2va:
        files.extend([("diffusion_models", fl2va_unet), ("loras", fl2va_lora)])
    if need_ref2va:
        files.extend([("diffusion_models", ref2va_unet), ("loras", ref2va_lora)])

    models_root = COMFY_ROOT / "models"
    print(f"[weights] Variant={variant} (CUDA {cuda_version}), modes={sorted(modes)}, downloading to {models_root}...", flush=True)

    total = len(files)
    for idx, (subdir, filename) in enumerate(files, start=1):
        target = models_root / subdir / filename
        if target.is_file() and target.stat().st_size > 0:
            print(f"[weights] [{idx}/{total}] Cached: {subdir}/{filename}", flush=True)
            continue
        t_file = time.time()
        print(f"[weights] [{idx}/{total}] Downloading {subdir}/{filename}...", flush=True)
        hf_hub_download(
            repo_id=REPO_ID,
            filename=f"{subdir}/{filename}",
            local_dir=str(models_root),
        )
        size_gb = target.stat().st_size / (1024**3)
        print(f"[weights] [{idx}/{total}] Done {filename} ({size_gb:.2f} GiB in {time.time() - t_file:.1f}s)", flush=True)

    active = {
        "variant": variant,
        "unet": fl2va_unet,
        "lora": fl2va_lora,
        "ref2va_unet": ref2va_unet,
        "ref2va_lora": ref2va_lora,
        "clip": clip_file,
        "video_vae": vae_file,
        "audio_vae": audio_vae_file,
    }
    elapsed = round(time.time() - t0, 1)
    print(f"[weights] All {len(files)} weight files ready in {elapsed}s", flush=True)
    return active, elapsed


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


def ensure_comfyui_server() -> float:
    t0 = time.time()
    if wait_comfyui(timeout=3):
        print("[comfyui] Server already running on 127.0.0.1:8188", flush=True)
        return 0.0

    log_path = Path("/content/comfyui.log")
    log_file = open(log_path, "w", encoding="utf-8")
    print("[comfyui] Starting headless ComfyUI (--lowvram)...", flush=True)
    proc = subprocess.Popen(
        [sys.executable, "main.py", "--listen", "127.0.0.1", "--port", "8188", "--lowvram"],
        cwd=str(COMFY_ROOT),
        stdout=log_file,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )

    deadline = time.time() + 120
    while time.time() < deadline:
        if proc.poll() is not None:
            break
        if wait_comfyui(timeout=2):
            elapsed = round(time.time() - t0, 1)
            print(f"[comfyui] Ready in {elapsed}s", flush=True)
            return elapsed

    log_file.flush()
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
        "10": {
            "inputs": {
                "lora_name": lora_name,
                "strength_model": 1.0,
                "model": ["1", 0],
            },
            "class_type": "LoraLoaderModelOnly",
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
            "inputs": {"model": ["10", 0], "conditioning": ["6", 0]},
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
                "model": ["10", 0],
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

    if mode == "i2v":
        ref_name = shot.get("remote_ref_name")
        if not ref_name:
            raise ValueError(f"Shot '{shot_id}' has mode=i2v but no remote_ref_name.")
        src = JOB_DIR / "refs" / ref_name
        dst = COMFY_ROOT / "input" / ref_name
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        wf["20"] = {
            "inputs": {"image": ref_name, "upload": "image"},
            "class_type": "LoadImage",
        }
        wf["6"]["inputs"]["first_frame"] = ["20", 0]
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
            src = JOB_DIR / "refs" / ref_name
            dst = COMFY_ROOT / "input" / ref_name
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
    for node_out in outputs.values():
        for key in ("videos", "gifs", "images"):
            for item in node_out.get(key, []):
                fname = item.get("filename", "")
                if fname.endswith(".mp4"):
                    sub = item.get("subfolder", "")
                    candidate = COMFY_ROOT / "output" / sub / fname
                    if candidate.is_file():
                        return candidate
    raise RuntimeError(f"No .mp4 found in ComfyUI outputs: {json.dumps(outputs)[:500]}")


def run_shot(shot: dict[str, Any], defaults: dict[str, Any], weights: dict[str, str], timeout_sec: int = 900) -> dict[str, Any]:
    shot_id = shot["id"]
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
                mp4_dst = OUT_DIR / f"{shot_id}.mp4"
                shutil.copy2(mp4_src, mp4_dst)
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
            print(f"[render] Still rendering {shot_id} ({int(time.time() - t0)}s elapsed)...", flush=True)
            last_log = time.time()
        time.sleep(3)

    raise TimeoutError(f"Shot {shot_id} timed out after {timeout_sec}s.")


def cmd_setup() -> None:
    t0 = time.time()
    modes = {"i2v"}
    if JOB_FILE.is_file():
        job = json.loads(JOB_FILE.read_text(encoding="utf-8"))
        job_modes = {s.get("mode", "t2v").lower() for s in job.get("shots", [])}
        if job_modes:
            modes = job_modes
    gpu_info = check_gpu()
    setup_sec = ensure_comfyui()
    weights, download_sec = download_weights(gpu_info["cuda_version"], modes)
    server_sec = ensure_comfyui_server()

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
    METRICS_FILE.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n[setup] Ready for shots (total {state['timings_sec']['total_setup']}s).", flush=True)


def cmd_render(shot_id: str) -> None:
    job = json.loads(JOB_FILE.read_text(encoding="utf-8"))
    if not METRICS_FILE.is_file():
        cmd_setup()
    state = json.loads(METRICS_FILE.read_text(encoding="utf-8"))
    defaults = job.get("defaults", {})
    shots = {s["id"]: s for s in job.get("shots", [])}
    if shot_id not in shots:
        raise ValueError(f"Unknown shot_id '{shot_id}'. Available: {list(shots)}")

    shot = shots[shot_id]
    mode = shot.get("mode", "t2v").lower()
    weights, _ = download_weights(state["gpu"]["cuda_version"], {mode})
    state["weights"] = weights
    ensure_comfyui_server()
    result = run_shot(shot, defaults, state["weights"])
    state.setdefault("shots", []).append(result)
    METRICS_FILE.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")


def main() -> None:
    mode = os.environ.get("H3_ACTION", "all")
    if mode == "setup":
        cmd_setup()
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
