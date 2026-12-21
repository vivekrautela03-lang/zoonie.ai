"""
Builds and cryptographically signs the real native Android APK (ZOONIE-1.0.0-Android.apk)
using the locally installed Android SDK (aapt2, d8, zipalign, apksigner) and OpenJDK 17.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import zipfile
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ANDROID_DIR = ROOT / "mobile" / "android"
BUILD_DIR = ANDROID_DIR / "build"
PUBLIC_DIR = ROOT / "frontend" / "public"
DOWNLOADS_DIR = ROOT / "storage" / "downloads"
PUBLIC_DOWNLOADS_DIR = PUBLIC_DIR / "downloads"

VERSION = "1.0.0"
APK_FILENAME = f"ZOONIE-{VERSION}-Android.apk"

SDK_DIR = Path(os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT") or (Path.home() / "AppData/Local/Android/Sdk"))
JDK_BIN = Path(r"C:\Program Files\Microsoft\jdk-17.0.20.101-hotspot\bin")


def _find_build_tools() -> Path:
    bt_root = SDK_DIR / "build-tools"
    versions = sorted([p for p in bt_root.iterdir() if p.is_dir()], reverse=True)
    # Prefer 35/36/34 stable build tools
    for pref in ("36.0.0", "35.0.0", "34.0.0"):
        cand = bt_root / pref
        if cand.exists():
            return cand
    if not versions:
        raise RuntimeError(f"No Android build-tools found in {bt_root}")
    return versions[0]


def _find_android_jar() -> Path:
    plat_root = SDK_DIR / "platforms"
    for pref in ("android-35", "android-34", "android-36", "android-37.0"):
        jar = plat_root / pref / "android.jar"
        if jar.exists():
            return jar
    for p in sorted(plat_root.iterdir(), reverse=True):
        jar = p / "android.jar"
        if jar.exists():
            return jar
    raise RuntimeError(f"No android.jar found in {plat_root}")


def _run(cmd: list[str], cwd: Path | None = None) -> str:
    print(">", " ".join(str(c) for c in cmd))
    res = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"Command failed ({res.returncode}):\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}")
    return (res.stdout or "") + (res.stderr or "")


def generate_android_icons() -> None:
    mark_path = PUBLIC_DIR / "zoonie-mark-dark.png"
    mark = Image.open(mark_path).convert("RGBA")
    densities = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }
    for folder, size in densities.items():
        out_dir = ANDROID_DIR / "res" / folder
        out_dir.mkdir(parents=True, exist_ok=True)
        canvas = Image.new("RGBA", (size, size), (250, 248, 245, 255))
        pad = int(size * 0.18)
        max_w = size - pad * 2
        max_h = size - pad * 2
        ratio = min(max_w / mark.width, max_h / mark.height)
        nw, nh = max(1, int(mark.width * ratio)), max(1, int(mark.height * ratio))
        resized = mark.resize((nw, nh), Image.Resampling.LANCZOS)
        canvas.alpha_composite(resized, ((size - nw) // 2, (size - nh) // 2))
        canvas.save(out_dir / "ic_launcher.png", "PNG")


def ensure_keystore() -> Path:
    ks = ANDROID_DIR / "zoonie-release.keystore"
    if not ks.exists():
        keytool = str(JDK_BIN / "keytool.exe")
        _run([
            keytool, "-genkeypair", "-v",
            "-keystore", str(ks),
            "-alias", "zoonie",
            "-keyalg", "RSA",
            "-keysize", "2048",
            "-validity", "10000",
            "-storepass", "zoonie2026",
            "-keypass", "zoonie2026",
            "-dname", "CN=ZOONIE, OU=Mobile, O=ZOONIE, L=Global, S=NA, C=US",
        ])
    return ks


def build_apk() -> Path:
    bt = _find_build_tools()
    android_jar = _find_android_jar()
    aapt2 = str(bt / "aapt2.exe")
    d8 = str(bt / "d8.bat")
    zipalign = str(bt / "zipalign.exe")
    apksigner = str(bt / "apksigner.bat")
    javac = str(JDK_BIN / "javac.exe")

    if BUILD_DIR.exists():
        shutil.rmtree(BUILD_DIR)
    gen_dir = BUILD_DIR / "gen"
    obj_dir = BUILD_DIR / "obj"
    dex_dir = BUILD_DIR / "dex"
    compiled_res = BUILD_DIR / "res_compiled"
    for d in (gen_dir, obj_dir, dex_dir, compiled_res):
        d.mkdir(parents=True, exist_ok=True)

    # 1. Generate real crisp ZOONIE icons for every Android screen density
    generate_android_icons()

    # 2. Compile resources with aapt2
    res_zip = BUILD_DIR / "compiled_res.zip"
    _run([aapt2, "compile", "--dir", str(ANDROID_DIR / "res"), "-o", str(res_zip)])

    # 3. Link resources + AndroidManifest.xml + offline assets -> base unsigned APK + R.java
    base_apk = BUILD_DIR / "base.apk"
    _run([
        aapt2, "link",
        "-I", str(android_jar),
        "--manifest", str(ANDROID_DIR / "AndroidManifest.xml"),
        "-A", str(ANDROID_DIR / "assets"),
        "--java", str(gen_dir),
        "-o", str(base_apk),
        str(res_zip),
    ])

    # 4. Compile Java sources (MainActivity.java + generated R.java)
    java_files = [str(p) for p in (ANDROID_DIR / "src").rglob("*.java")] + [str(p) for p in gen_dir.rglob("*.java")]
    _run([
        javac,
        "--release", "11",
        "-classpath", str(android_jar),
        "-d", str(obj_dir),
        *java_files,
    ])

    # 5. Convert bytecode to Android Dalvik Executable (classes.dex) via d8
    class_files = [str(p) for p in obj_dir.rglob("*.class")]
    _run([
        d8,
        "--min-api", "24",
        "--lib", str(android_jar),
        "--output", str(dex_dir),
        *class_files,
    ])

    # 6. Inject classes.dex into APK
    unaligned_apk = BUILD_DIR / "unaligned.apk"
    shutil.copy2(base_apk, unaligned_apk)
    with zipfile.ZipFile(unaligned_apk, "a", zipfile.ZIP_DEFLATED) as zf:
        zf.write(dex_dir / "classes.dex", "classes.dex")

    # 7. Zipalign for Android 11+ (page-aligned native resources)
    aligned_apk = BUILD_DIR / "aligned.apk"
    _run([zipalign, "-p", "-f", "4", str(unaligned_apk), str(aligned_apk)])

    # 8. Sign with v1 + v2 + v3 APK Signature Scheme (min-sdk 21 forces v1 JAR signing too for universal OEM compatibility!)
    ks = ensure_keystore()
    DOWNLOADS_DIR.mkdir(parents=True, exist_ok=True)
    PUBLIC_DOWNLOADS_DIR.mkdir(parents=True, exist_ok=True)
    final_apk = DOWNLOADS_DIR / APK_FILENAME
    _run([
        apksigner, "sign",
        "--ks", str(ks),
        "--ks-key-alias", "zoonie",
        "--ks-pass", "pass:zoonie2026",
        "--key-pass", "pass:zoonie2026",
        "--min-sdk-version", "21",
        "--v1-signing-enabled", "true",
        "--v2-signing-enabled", "true",
        "--v3-signing-enabled", "true",
        "--out", str(final_apk),
        str(aligned_apk),
    ])

    # 9. Cryptographically verify the final APK!
    verify_out = _run([apksigner, "verify", "--verbose", str(final_apk)])
    print("APK VERIFICATION PASSED:\n", verify_out)

    # Mirror into frontend/public/downloads/ for live Vercel CDN hosting
    shutil.copy2(final_apk, PUBLIC_DOWNLOADS_DIR / APK_FILENAME)
    print(f"Built signed Android APK: {final_apk} ({final_apk.stat().st_size} bytes)")
    return final_apk


if __name__ == "__main__":
    build_apk()
