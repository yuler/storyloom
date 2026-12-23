"""Weight download helpers for the remote worker (official Comfy-Org/MiniMax-H3 weights)."""

from __future__ import annotations

import fcntl
import os
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Callable, Iterator

COMFY_ROOT = Path("/content/ComfyUI")
REPO_ID = "Comfy-Org/MiniMax-H3"

HEARTBEAT_SEC = 10


@contextmanager
def heartbeat(tag: str, label: str, detail: Callable[[], str] | None = None) -> Iterator[None]:
    """Print `[tag] label ... Ns (detail)` every HEARTBEAT_SEC while the block runs."""
    stop = threading.Event()
    t0 = time.time()

    def loop() -> None:
        while not stop.wait(HEARTBEAT_SEC):
            try:
                extra = detail() if detail else ""
            except Exception:
                extra = ""
            suffix = f" ({extra})" if extra else ""
            print(f"[{tag}] {label} ... 已用 {int(time.time() - t0)}s{suffix}", flush=True)

    thread = threading.Thread(target=loop, daemon=True)
    thread.start()
    try:
        yield
    finally:
        stop.set()
        thread.join(timeout=1)


def _download_progress(models_root: Path, subdir: str, filename: str) -> str:
    """Best-effort size of the partially downloaded file (hf writes *.incomplete)."""
    candidates = [models_root / subdir / filename]
    candidates += list((models_root / ".cache" / "huggingface" / "download" / subdir).glob(f"{filename}*.incomplete"))
    sizes = [c.stat().st_size for c in candidates if c.exists()]
    return f"已下载 {max(sizes) / (1024**3):.2f} GiB" if sizes else "等待开始"


@contextmanager
def _weight_lock(models_root: Path, subdir: str, filename: str, label: str) -> Iterator[None]:
    """Serialize downloads of the same weight file across background prefetch and render."""
    lock_dir = models_root / ".locks"
    lock_dir.mkdir(parents=True, exist_ok=True)
    lock_path = lock_dir / f"{subdir}__{filename}.lock"
    with open(lock_path, "a+") as lock_file:
        try:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(f"[weights] {label} 后台预取进行中，等待完成: {subdir}/{filename}...", flush=True)
            with heartbeat(
                "weights",
                f"{label} 等待 {filename}",
                lambda sd=subdir, fn=filename: _download_progress(models_root, sd, fn),
            ):
                fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)


def download_weights(cuda_version: str, modes: set[str]) -> tuple[dict[str, str], float]:
    """Download official Comfy-Org/MiniMax-H3 quantized weights needed by job modes."""
    t0 = time.time()
    os.environ["HF_HUB_ENABLE_HF_TRANSFER"] = "1"
    token = (
        os.environ.get("HF_TOKEN") or os.environ.get("HUGGING_FACE_HUB_TOKEN") or ""
    ).strip() or None
    if token:
        print("[weights] Hugging Face downloads authenticated with HF_TOKEN", flush=True)
    else:
        print("[weights] HF_TOKEN not set; Hugging Face downloads are unauthenticated", flush=True)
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
        label = f"[{idx}/{total}]"
        with _weight_lock(models_root, subdir, filename, label):
            if target.is_file() and target.stat().st_size > 0:
                print(f"[weights] {label} Cached: {subdir}/{filename}", flush=True)
                continue
            t_file = time.time()
            print(f"[weights] {label} Downloading {subdir}/{filename}...", flush=True)
            with heartbeat(
                "weights",
                f"{label} 下载 {filename}",
                lambda sd=subdir, fn=filename: _download_progress(models_root, sd, fn),
            ):
                hf_hub_download(
                    repo_id=REPO_ID,
                    filename=f"{subdir}/{filename}",
                    local_dir=str(models_root),
                    token=token,
                )
            size_gb = target.stat().st_size / (1024**3)
            print(f"[weights] {label} Done {filename} ({size_gb:.2f} GiB in {time.time() - t_file:.1f}s)", flush=True)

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
