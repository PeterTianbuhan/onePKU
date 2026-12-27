"""Explicit, optional subtitle setup. Never changes an existing environment.

Run install.sh from a downloaded OnePKU source checkout. Only this installer
downloads dependencies/models; runtime inference remains offline.
"""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile
import uuid

HERE = Path(__file__).resolve().parent
BELLE = ("mlx-community/belle-whisper-large-v3-turbo-zh-8bit", "cb886304c3822efe538ac975446080fe370cb243")
QWEN = {
    "asr": ("mlx-community/Qwen3-ASR-1.7B-8bit", "a8379a2e2f9e313c9292cdf1af4055ab56d50d55"),
    "aligner": ("mlx-community/Qwen3-ForcedAligner-0.6B-8bit", "0e1a68e91d815300c7c9754b2a7639378b23db15"),
}
DEFAULT_ROOT = Path.home() / "Library/Application Support/me.petertian.OnePKU"


def run(args, **kwargs):
    return subprocess.run([str(a) for a in args], check=True, **kwargs)


def check(config):
    for key in ("python", "ffmpeg"):
        path = Path(config.get(key, ""))
        if not path.is_absolute() or not path.is_file() or not os.access(path, os.X_OK):
            raise RuntimeError(f"{key} 不可用；原配置保持不变。")
    print("正在离线检查字幕组件（会短暂加载模型）…", flush=True)
    run([config["python"], HERE / "check_runtime.py"],
        input=json.dumps(config), text=True, timeout=180)


def publish(config_path, config, expected):
    # Do not overwrite a concurrent settings edit. The old runtime remains intact.
    current = config_path.read_bytes() if config_path.exists() else None
    if current != expected:
        raise RuntimeError("配置已被其他操作更改，未覆盖；请重新运行安装工具。")
    if current is not None:
        backup = config_path.with_name(f"subtitles-provider.backup-{uuid.uuid4().hex}.json")
        with backup.open("xb") as file:
            os.chmod(backup, 0o600)
            file.write(current)
    fd, temp = tempfile.mkstemp(prefix=".subtitle-config-", dir=config_path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            json.dump(config, file, ensure_ascii=False, indent=2)
            file.write("\n")
            file.flush()
            os.fsync(file.fileno())
        os.replace(temp, config_path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def snapshot(python, repo, revision):
    download = """
from huggingface_hub import snapshot_download
import sys
print(snapshot_download(sys.argv[1], revision=sys.argv[2], token=False,
                        allow_patterns=["*.json", "*.txt", "*.safetensors"]))
"""
    env = dict(os.environ, HF_HUB_DISABLE_TELEMETRY="1")
    env.pop("HF_HUB_OFFLINE", None)
    result = run([python, "-c", download, repo, revision],
                 stdout=subprocess.PIPE, text=True, env=env)
    model = Path(result.stdout.strip().splitlines()[-1])
    if not model.is_dir():
        raise RuntimeError("模型下载未完成，原配置保持不变。")
    return model


def install_slide_reader(model, ffmpeg):
    # Vision is optional. Check for the developer tools before invoking the
    # compiler shim, which can otherwise open a system installation dialog.
    try:
        run(["/usr/bin/xcode-select", "-p"], stdout=subprocess.DEVNULL)
        run(["/usr/bin/swiftc", HERE / "slide.swift", "-o", model / "slide"], timeout=120)
        (model / "ffmpeg").symlink_to(ffmpeg)
        print("已启用本机课件文字识别。")
    except (OSError, subprocess.SubprocessError):
        print("未能安装课件文字识别，仍可按声音生成字幕。")


def install(args):
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        raise RuntimeError("自动安装目前仅支持 Apple Silicon Mac；字幕导入不受此限制。")
    root = args.data_dir.expanduser().resolve()
    config_path = root / "subtitles-provider.json"
    original = config_path.read_bytes() if config_path.exists() else None
    if args.check:
        if original is None:
            raise RuntimeError("尚未安装字幕组件。运行 bash scripts/subtitles/install.sh 安装。")
        check(json.loads(original))
        return
    current = None
    if original is not None:
        try:
            engine = json.loads(original).get("engine")
            current = {"qwen3-asr": "qwen3", "mlx-audio": "belle"}.get(engine)
        except (ValueError, AttributeError):
            if not args.replace:
                raise RuntimeError("字幕配置格式有误，可加 --replace 备份并重新安装。")
    if original is not None and not args.replace:
        if args.model and args.model != current:
            raise RuntimeError("已有其他字幕配置，请加 --replace 安装并切换，旧配置会备份。")
        check(json.loads(original))
        print("已有配置可用，直接复用；没有安装或更改任何文件。")
        return
    uv = shutil.which("uv")
    ffmpeg = shutil.which("ffmpeg")
    if not uv or not ffmpeg:
        raise RuntimeError("请先安装缺少的工具：brew install uv ffmpeg，然后重试。")
    if int(platform.mac_ver()[0].split(".")[0]) < 14:
        raise RuntimeError("此字幕组件需要 macOS 14 或以上。")
    root.mkdir(parents=True, exist_ok=True)
    lock_dir = root / "subtitle-locks"
    lock_dir.mkdir(mode=0o700, exist_ok=True)
    lock_path = lock_dir / (hashlib.sha256(b"recognition-runtime").hexdigest() + ".lock")
    with lock_path.open("a+") as lock:
        os.chmod(lock_path, 0o600)
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("字幕正在生成或另一安装正在运行，请结束后再试。")
        # A new versioned directory avoids modifying an environment in use and
        # keeps venv absolute paths valid (virtual environments cannot be moved).
        name = args.model or current or "belle"
        runtime = root / "subtitle-runtimes" / (name + "-" + uuid.uuid4().hex[:12])
        size = "Qwen3-ASR 和时间对齐模型（约 3.74 GB）" if name == "qwen3" else "Belle 中文模型（约 864 MB）"
        print(f"将安装独立 Python 3.12 环境和{size}，另需运行依赖空间。", flush=True)
        print("安装失败可重新运行；已下载的模型和包会复用缓存，原有字幕不变。", flush=True)
        run([uv, "venv", "--python", "3.12", "--managed-python", runtime])
        python = runtime / "bin/python"
        run([uv, "pip", "sync", "--python", python, HERE / "requirements.lock"])
        print("正在取得固定版本模型…", flush=True)
        config = {"python": str(python), "ffmpeg": ffmpeg}
        if name == "qwen3":
            # Keep the adapter and both pinned snapshots together. Existing
            # OnePKU builds can run this through the v1 adapter protocol.
            model = runtime / "qwen3"
            model.mkdir(mode=0o700)
            for role, spec in QWEN.items():
                (model / role).symlink_to(snapshot(python, *spec), target_is_directory=True)
            adapter = model / "provider.py"
            shutil.copyfile(HERE / "qwen_provider.py", adapter)
            install_slide_reader(model, ffmpeg)
            config.update(label="Qwen3-ASR 1.7B · 本机", engine="qwen3-asr",
                          model=str(model), adapter=str(adapter))
        else:
            config.update(label="Belle Whisper 中文 · 本机", engine="mlx-audio",
                          model=str(snapshot(python, *BELLE)))
        check(config)
        publish(config_path, config, original)
        print("字幕组件已安装。回到 OnePKU 设置刷新，或重新打开播放器，即可生成字幕。")


def main():
    parser = argparse.ArgumentParser(description="OnePKU 可选本机字幕组件（Apple Silicon）")
    parser.add_argument("--check", action="store_true", help="仅离线检查已有配置，不安装或改写")
    parser.add_argument("--replace", action="store_true", help="新建环境并替换配置；保留旧配置备份与环境")
    parser.add_argument("--model", choices=["belle", "qwen3"], help="安装模型，首次安装默认 belle")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_ROOT,
                        help="自定义安装目录，供隔离验收使用")
    args = parser.parse_args()
    if args.check and (args.replace or args.model):
        parser.error("--check 只检查当前配置，不能指定 --replace 或 --model")
    try:
        install(args)
    except (RuntimeError, OSError, ValueError, subprocess.SubprocessError) as error:
        print(f"字幕组件未启用：{error}", file=sys.stderr)
        if isinstance(error, subprocess.CalledProcessError) and error.stderr:
            print(error.stderr[-3000:], file=sys.stderr)
        print("已有配置未被安装步骤改写；可检查后重试，或用 --replace 创建新环境。", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
