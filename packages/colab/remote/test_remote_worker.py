"""Unit tests for lazy async ref2va weight prefetching in remote_worker.py / weights.py."""

from __future__ import annotations

import fcntl
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

REMOTE_DIR = Path(__file__).resolve().parent
if str(REMOTE_DIR) not in sys.path:
    sys.path.insert(0, str(REMOTE_DIR))

import remote_worker  # noqa: E402
import weights  # noqa: E402


class LazyRef2vaPrefetchTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.job_dir = self.root / "h3_job"
        self.job_dir.mkdir(parents=True, exist_ok=True)
        self.comfy_root = self.root / "ComfyUI"
        (self.comfy_root / "models").mkdir(parents=True, exist_ok=True)
        (self.comfy_root / "main.py").write_text("# stub\n", encoding="utf-8")

        self.patches = [
            mock.patch.object(remote_worker, "JOB_DIR", self.job_dir),
            mock.patch.object(remote_worker, "JOB_FILE", self.job_dir / "job.json"),
            mock.patch.object(remote_worker, "SHOTS_DIR", self.job_dir / "shots"),
            mock.patch.object(remote_worker, "OUT_DIR", self.job_dir / "out"),
            mock.patch.object(remote_worker, "METRICS_FILE", self.job_dir / "remote_metrics.json"),
            mock.patch.object(remote_worker, "PREFETCH_LOCK_FILE", self.job_dir / "prefetch.lock"),
            mock.patch.object(remote_worker, "COMFY_ROOT", self.comfy_root),
            mock.patch.object(weights, "COMFY_ROOT", self.comfy_root),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self) -> None:
        for p in reversed(self.patches):
            p.stop()
        self.tmp.cleanup()

    def _write_job(self, shots: list[dict]) -> None:
        (self.job_dir / "job.json").write_text(
            json.dumps({"defaults": {}, "shots": shots}),
            encoding="utf-8",
        )

    def _write_metrics(self, cuda_version: str = "12.4") -> None:
        (self.job_dir / "remote_metrics.json").write_text(
            json.dumps({"gpu": {"cuda_version": cuda_version, "vram_gb": 24}, "weights": {}, "shots": []}),
            encoding="utf-8",
        )

    def _touch_cached_ref2va(self, cuda_version: str = "12.4") -> None:
        _, files, _ = weights._resolve_weight_plan(cuda_version, {"ref2va"})
        for subdir, filename in files:
            target = self.comfy_root / "models" / subdir / filename
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(b"ok")

    def _run_setup_mocked(self) -> tuple[mock.MagicMock, mock.MagicMock]:
        with (
            mock.patch.object(remote_worker, "check_gpu", return_value={"cuda_version": "12.4", "vram_gb": 24}),
            mock.patch.object(remote_worker, "ensure_comfyui", return_value=0.1),
            mock.patch.object(remote_worker, "ensure_comfyui_server", return_value=0.1),
            mock.patch.object(remote_worker, "download_weights", return_value=({"variant": "fp8_scaled"}, 0.1)) as dl,
            mock.patch.object(remote_worker.subprocess, "Popen") as popen,
        ):
            remote_worker.cmd_setup()
            return dl, popen

    def test_setup_without_job_does_not_prefetch_ref2va(self) -> None:
        dl, popen = self._run_setup_mocked()
        dl.assert_called_once_with("12.4", {"i2v"})
        popen.assert_not_called()

    def test_setup_i2v_only_job_does_not_prefetch_ref2va(self) -> None:
        self._write_job([{"id": "s1", "mode": "i2v"}, {"id": "s2", "mode": "t2v"}])
        dl, popen = self._run_setup_mocked()
        dl.assert_called_once_with("12.4", {"i2v", "t2v"})
        popen.assert_not_called()

    def test_setup_ref2va_only_job_downloads_ref2va_directly(self) -> None:
        self._write_job([{"id": "s1", "mode": "ref2va"}])
        dl, popen = self._run_setup_mocked()
        dl.assert_called_once_with("12.4", {"ref2va"})
        popen.assert_not_called()

    def test_setup_mixed_job_downloads_fl2va_and_spawns_ref2va_prefetch(self) -> None:
        self._write_job([{"id": "s1", "mode": "i2v"}, {"id": "s2", "mode": "ref2va"}])
        dl, popen = self._run_setup_mocked()
        dl.assert_called_once_with("12.4", {"i2v"})
        popen.assert_called_once()
        self.assertEqual(popen.call_args.kwargs["env"]["H3_ACTION"], "prefetch")

    def test_render_i2v_only_job_never_prefetches_ref2va(self) -> None:
        self._write_metrics()
        self._write_job([{"id": "s1", "mode": "i2v"}])
        with (
            mock.patch.object(remote_worker, "download_weights", return_value=({}, 0.0)) as dl,
            mock.patch.object(remote_worker, "ensure_comfyui_server", return_value=0.0),
            mock.patch.object(remote_worker, "run_shot", return_value={"id": "s1", "mode": "i2v"}),
            mock.patch.object(remote_worker.subprocess, "Popen") as popen,
        ):
            remote_worker.cmd_render("s1")
        dl.assert_called_once_with("12.4", {"i2v"}, quiet_if_cached=True)
        popen.assert_not_called()

    def test_render_mixed_job_i2v_shot_spawns_ref2va_prefetch_once(self) -> None:
        self._write_metrics()
        self._write_job([{"id": "s1", "mode": "i2v"}, {"id": "s2", "mode": "ref2va"}])
        with (
            mock.patch.object(remote_worker, "download_weights", return_value=({}, 0.0)),
            mock.patch.object(remote_worker, "ensure_comfyui_server", return_value=0.0),
            mock.patch.object(remote_worker, "run_shot", return_value={"id": "s1", "mode": "i2v"}),
            mock.patch.object(remote_worker.subprocess, "Popen") as popen,
        ):
            remote_worker.cmd_render("s1")
        popen.assert_called_once()
        self.assertEqual(popen.call_args.kwargs["env"]["H3_ACTION"], "prefetch")

    def test_render_mixed_job_skips_prefetch_when_already_cached_or_locked(self) -> None:
        self._write_metrics()
        self._write_job([{"id": "s1", "mode": "i2v"}, {"id": "s2", "mode": "ref2va"}])

        # Case 1: prefetch lock is actively held
        lock_path = self.job_dir / "prefetch.lock"
        with open(lock_path, "a+") as lock_file:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            try:
                with (
                    mock.patch.object(remote_worker, "download_weights", return_value=({}, 0.0)),
                    mock.patch.object(remote_worker, "ensure_comfyui_server", return_value=0.0),
                    mock.patch.object(remote_worker, "run_shot", return_value={"id": "s1", "mode": "i2v"}),
                    mock.patch.object(remote_worker.subprocess, "Popen") as popen,
                ):
                    remote_worker.cmd_render("s1")
                popen.assert_not_called()
            finally:
                fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)

        # Case 2: ref2va weights already cached
        self._touch_cached_ref2va("12.4")
        with (
            mock.patch.object(remote_worker, "download_weights", return_value=({}, 0.0)),
            mock.patch.object(remote_worker, "ensure_comfyui_server", return_value=0.0),
            mock.patch.object(remote_worker, "run_shot", return_value={"id": "s1", "mode": "i2v"}),
            mock.patch.object(remote_worker.subprocess, "Popen") as popen,
        ):
            remote_worker.cmd_render("s1")
        popen.assert_not_called()

    def test_render_ref2va_shot_downloads_directly_without_background_spawn(self) -> None:
        self._write_metrics()
        self._write_job([{"id": "s1", "mode": "ref2va"}, {"id": "s2", "mode": "i2v"}])
        with (
            mock.patch.object(remote_worker, "download_weights", return_value=({}, 0.0)) as dl,
            mock.patch.object(remote_worker, "ensure_comfyui_server", return_value=0.0),
            mock.patch.object(remote_worker, "run_shot", return_value={"id": "s1", "mode": "ref2va"}),
            mock.patch.object(remote_worker.subprocess, "Popen") as popen,
        ):
            remote_worker.cmd_render("s1")
        dl.assert_called_once_with("12.4", {"ref2va"}, quiet_if_cached=True)
        popen.assert_not_called()

    def test_cmd_prefetch_skips_when_lock_already_held(self) -> None:
        self._write_metrics()
        lock_path = self.job_dir / "prefetch.lock"
        with open(lock_path, "a+") as lock_file:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            try:
                with mock.patch.object(remote_worker, "download_weights") as dl:
                    remote_worker.cmd_prefetch()
                dl.assert_not_called()
            finally:
                fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)

    def test_render_reads_per_shot_spec_and_honors_env_prefetch_flag(self) -> None:
        self._write_metrics()
        shots_dir = self.job_dir / "shots"
        shots_dir.mkdir(parents=True, exist_ok=True)
        (shots_dir / "s_dyn.json").write_text(
            json.dumps(
                {
                    "defaults": {"width": 960, "height": 544},
                    "shot": {"id": "s_dyn", "mode": "i2v", "prompt": "hi"},
                }
            ),
            encoding="utf-8",
        )
        with (
            mock.patch.dict(remote_worker.os.environ, {"H3_PREFETCH_REF2VA": "1"}),
            mock.patch.object(remote_worker, "download_weights", return_value=({}, 0.0)),
            mock.patch.object(remote_worker, "ensure_comfyui_server", return_value=0.0),
            mock.patch.object(
                remote_worker,
                "run_shot",
                return_value={"id": "s_dyn", "mode": "i2v"},
            ) as run_shot,
            mock.patch.object(remote_worker.subprocess, "Popen") as popen,
        ):
            remote_worker.cmd_render("s_dyn")
        run_shot.assert_called_once()
        self.assertEqual(run_shot.call_args.args[0]["id"], "s_dyn")
        popen.assert_called_once()
        self.assertEqual(popen.call_args.kwargs["env"]["H3_ACTION"], "prefetch")


if __name__ == "__main__":
    unittest.main()
