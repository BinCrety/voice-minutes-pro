#!/usr/bin/env python3
"""
Bundle self-contained Apple Silicon (arm64) runtime binaries and relocated dylibs
into `<App>/Contents/Resources/runtime` for zero-dependency DMG distribution.
"""

import os
import re
import shutil
import subprocess
import sys
from pathlib import Path


def run(cmd):
    subprocess.run(cmd, check=True)


def capture(cmd):
    return subprocess.check_output(cmd, text=True)


def resolve_executable(candidates):
    for p in candidates:
        if p and os.path.isfile(p) and os.access(p, os.X_OK):
            return os.path.realpath(p)
    return None


def parse_otool_l(macho_path):
    """Return (deps, rpaths) parsed from `otool -l`."""
    out = capture(["/usr/bin/otool", "-l", macho_path])
    deps = []
    rpaths = []
    mode = None
    for raw_line in out.splitlines():
        line = raw_line.strip()
        if line.startswith("cmd LC_LOAD_DYLIB") or line.startswith("cmd LC_REEXPORT_DYLIB"):
            mode = "dylib"
        elif line.startswith("cmd LC_RPATH"):
            mode = "rpath"
        elif line.startswith("cmd "):
            mode = None
        elif mode == "dylib" and line.startswith("name "):
            dep = line[5:].split(" (offset")[0].strip()
            deps.append(dep)
            mode = None
        elif mode == "rpath" and line.startswith("path "):
            rp = line[5:].split(" (offset")[0].strip()
            rpaths.append(rp)
            mode = None
    return deps, rpaths


def is_system_dep(dep):
    return dep.startswith("/System/") or dep.startswith("/usr/lib/")


def resolve_dep(dep, source_real, source_rpaths, fallback_lib_dirs):
    source_dir = os.path.dirname(source_real)
    if dep.startswith("@rpath/"):
        rel = dep[len("@rpath/"):]
        search_dirs = []
        for rp in source_rpaths:
            expanded = rp.replace("@loader_path", source_dir).replace("@executable_path", source_dir)
            search_dirs.append(expanded)
        search_dirs.extend([source_dir, os.path.join(os.path.dirname(source_dir), "lib")])
        search_dirs.extend(fallback_lib_dirs)
        for d in search_dirs:
            cand = os.path.join(d, rel)
            if os.path.exists(cand):
                return os.path.realpath(cand)
        raise RuntimeError(f"Cannot resolve {dep} referenced by {source_real}")
    if dep.startswith("@loader_path/") or dep.startswith("@executable_path/"):
        rel = dep.split("/", 1)[1]
        cand = os.path.join(source_dir, rel)
        if os.path.exists(cand):
            return os.path.realpath(cand)
        raise RuntimeError(f"Cannot resolve {dep} referenced by {source_real}")
    if os.path.exists(dep):
        return os.path.realpath(dep)
    raise RuntimeError(f"Missing dependency {dep} referenced by {source_real}")


def is_fat_binary(path):
    out = capture(["/usr/bin/lipo", "-info", path])
    return "Non-fat file" not in out and "arm64" in out


def patch_ggml_libexec_path(dylib_path: Path):
    """Replace embedded Homebrew Cellar ggml libexec path with an equal-length non-existent path
    so bundled whisper-cli only loads its colocated runtime/bin/libggml-*.so plugins."""
    raw = dylib_path.read_bytes()
    pattern = re.compile(rb"/(?:opt/homebrew|usr/local)/Cellar/ggml/[^/\x00]+/libexec")

    def repl(match):
        orig = match.group(0)
        prefix = b"/var/empty/."
        if len(orig) <= len(prefix):
            raise RuntimeError(f"Unexpected short ggml libexec path: {orig!r}")
        return prefix + (b"x" * (len(orig) - len(prefix)))

    patched, count = pattern.subn(repl, raw)
    if count > 0:
        if len(patched) != len(raw):
            raise RuntimeError(f"Length mismatch patching {dylib_path}")
        dylib_path.write_bytes(patched)
    if b"/Cellar/ggml/" in dylib_path.read_bytes():
        raise RuntimeError(f"Unpatched /Cellar/ggml/ string remains in {dylib_path}")


def main():
    if len(sys.argv) < 2:
        print("Usage: bundle_runtime.py <runtime_dir>", file=sys.stderr)
        sys.exit(1)

    runtime_dir = Path(sys.argv[1]).resolve()
    bin_dir = runtime_dir / "bin"
    lib_dir = runtime_dir / "lib"
    if runtime_dir.exists():
        shutil.rmtree(runtime_dir)
    bin_dir.mkdir(parents=True, exist_ok=True)
    lib_dir.mkdir(parents=True, exist_ok=True)

    node_src = resolve_executable([
        os.environ.get("NODE_BIN"),
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
        shutil.which("node"),
    ])
    ffmpeg_src = resolve_executable([
        os.environ.get("FFMPEG_BIN"),
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
        shutil.which("ffmpeg"),
    ])
    ffprobe_src = resolve_executable([
        os.environ.get("FFPROBE_BIN"),
        "/opt/homebrew/bin/ffprobe",
        "/usr/local/bin/ffprobe",
        shutil.which("ffprobe"),
    ])
    whisper_src = resolve_executable([
        os.environ.get("WHISPER_BIN"),
        "/opt/homebrew/bin/whisper-cli",
        "/usr/local/bin/whisper-cli",
        shutil.which("whisper-cli"),
    ])

    missing = [name for name, val in [
        ("node", node_src),
        ("ffmpeg", ffmpeg_src),
        ("ffprobe", ffprobe_src),
        ("whisper-cli", whisper_src),
    ] if not val]
    if missing:
        raise RuntimeError(f"Missing required host binaries for runtime bundling: {', '.join(missing)}")

    # 1. Copy node (extract arm64 slice when universal to save ~120MB)
    node_dst = bin_dir / "node"
    if is_fat_binary(node_src):
        run(["/usr/bin/lipo", "-thin", "arm64", node_src, "-output", str(node_dst)])
    else:
        shutil.copy2(node_src, node_dst)
    os.chmod(node_dst, 0o755)

    # 2. Copy ffmpeg, ffprobe, whisper-cli, and ggml backend plugins
    staged_entries = []  # list of (dst_path, orig_real_path, kind)
    for dst_name, src_path in [
        ("ffmpeg", ffmpeg_src),
        ("ffprobe", ffprobe_src),
        ("whisper-cli", whisper_src),
    ]:
        dst = bin_dir / dst_name
        shutil.copy2(src_path, dst)
        os.chmod(dst, 0o755)
        staged_entries.append((dst, src_path, "bin"))

    ggml_plugin_dirs = [
        Path("/opt/homebrew/opt/ggml/libexec"),
        Path("/usr/local/opt/ggml/libexec"),
    ]
    for plugin_dir in ggml_plugin_dirs:
        if plugin_dir.is_dir():
            for so_file in sorted(plugin_dir.glob("libggml-*.so")):
                real_so = os.path.realpath(so_file)
                dst_so = bin_dir / so_file.name
                shutil.copy2(real_so, dst_so)
                os.chmod(dst_so, 0o755)
                staged_entries.append((dst_so, real_so, "plugin"))
            break

    # 3. Walk transitive dylib closure
    fallback_lib_dirs = [
        "/opt/homebrew/opt/whisper-cpp/lib",
        "/opt/homebrew/opt/ggml/lib",
        "/opt/homebrew/lib",
        "/usr/local/lib",
    ]
    copied_libs = {}  # orig_real_path -> dst_lib_path
    queue = [(dst, orig, kind) for (dst, orig, kind) in staged_entries]
    rewrites = []  # (dst_path, kind, [(old_dep, target_basename), ...])

    while queue:
        dst_path, orig_real, kind = queue.pop(0)
        deps, rpaths = parse_otool_l(orig_real)
        dep_changes = []
        for dep in deps:
            if is_system_dep(dep):
                continue
            resolved = resolve_dep(dep, orig_real, rpaths, fallback_lib_dirs)
            lib_basename = os.path.basename(resolved)
            if resolved not in copied_libs:
                lib_dst = lib_dir / lib_basename
                shutil.copy2(resolved, lib_dst)
                os.chmod(lib_dst, 0o755)
                copied_libs[resolved] = lib_dst
                queue.append((lib_dst, resolved, "lib"))
            dep_changes.append((dep, lib_basename))
        rewrites.append((dst_path, kind, dep_changes))

    # 4. Rewrite install IDs and load paths so zero /opt/homebrew or /usr/local paths remain
    for dst_path, kind, dep_changes in rewrites:
        cmd = ["/usr/bin/install_name_tool"]
        if kind == "lib":
            cmd.extend(["-id", f"@loader_path/{dst_path.name}"])
        elif kind == "plugin":
            cmd.extend(["-id", f"@loader_path/{dst_path.name}"])

        for old_dep, target_basename in dep_changes:
            if kind == "bin":
                new_dep = f"@executable_path/../lib/{target_basename}"
            elif kind == "plugin":
                new_dep = f"@loader_path/../lib/{target_basename}"
            else:
                new_dep = f"@loader_path/{target_basename}"
            if old_dep != new_dep:
                cmd.extend(["-change", old_dep, new_dep])

        if len(cmd) > 1:
            cmd.append(str(dst_path))
            run(cmd)

    # 4.5 Isolate libggml from host Homebrew libexec plugins
    for ggml_lib in sorted(lib_dir.glob("libggml*.dylib")):
        patch_ggml_libexec_path(ggml_lib)

    # 5. Verify relocation and ad-hoc codesign libs -> plugins -> binaries
    all_macho = (
        sorted(lib_dir.glob("*.dylib"))
        + sorted(bin_dir.glob("*.so"))
        + [bin_dir / "node", bin_dir / "ffmpeg", bin_dir / "ffprobe", bin_dir / "whisper-cli"]
    )
    for macho in all_macho:
        deps, _ = parse_otool_l(str(macho))
        for dep in deps:
            if dep.startswith("/opt/homebrew") or dep.startswith("/usr/local"):
                raise RuntimeError(f"Unrelocated dependency {dep} in {macho}")
        run(["/usr/bin/codesign", "--force", "--sign", "-", str(macho)])

    total_bytes = sum(p.stat().st_size for p in runtime_dir.rglob("*") if p.is_file())
    print(
        f"✅ Bundled standalone arm64 runtime: {len(copied_libs)} dylibs + 4 tools "
        f"({total_bytes / (1024 * 1024):.1f} MB) -> {runtime_dir}"
    )


if __name__ == "__main__":
    main()
