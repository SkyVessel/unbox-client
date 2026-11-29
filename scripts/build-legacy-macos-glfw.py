"""Build the Vanilla 1.16.5 window library from the exact GLFW revision used by LWJGL 3.3.1.

Input: https://codeload.github.com/glfw/glfw/tar.gz/97da62a027794d9ff0f4512268cb9a73a8fb5073
Run on macOS with the upstream archive path as the argument.
"""
import hashlib
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile

archive = Path(sys.argv[1])
if hashlib.sha256(archive.read_bytes()).hexdigest() != '768f5e36ee364c3968ff4f7e0f4776357e609e1349952f49d3e7308c5a7ac4c7':
    raise SystemExit('Unexpected GLFW source archive')
resources = Path(__file__).resolve().parents[1] / 'src-tauri/resources'
with tempfile.TemporaryDirectory() as temp:
    with tarfile.open(archive) as source:
        source.extractall(temp, filter='data')
    root = next(Path(temp).glob('glfw-*'))
    src = root / 'src'
    cocoa = src / 'cocoa_window.m'
    error = '_glfwInputError(GLFW_FEATURE_UNAVAILABLE,\n                    "Cocoa: Regular windows do not have icons on macOS");'
    contents = cocoa.read_text()
    assert contents.count(error) == 1
    cocoa.write_text(contents.replace(error, '/* Unbox: ignore the legacy game window icon on Cocoa. */'))
    sources = ('context.c init.c input.c monitor.c platform.c vulkan.c window.c egl_context.c osmesa_context.c '
               'null_init.c null_monitor.c null_window.c null_joystick.c cocoa_time.c posix_module.c posix_thread.c '
               'cocoa_init.m cocoa_joystick.m cocoa_monitor.m cocoa_window.m nsgl_context.m').split()
    name = 'glfw-legacy-macos.dylib'
    subprocess.run(['xcrun','clang','-dynamiclib','-O2','-arch','arm64','-arch','x86_64','-mmacosx-version-min=11.0',
                    '-D_GLFW_COCOA','-I',str(root/'include'),'-framework','Cocoa','-framework','IOKit','-framework','CoreFoundation',
                    '-install_name','@rpath/'+name,'-o',str(resources/name),*sources],cwd=src,check=True)
    (resources/'glfw-legacy-LICENSE.txt').write_text('GLFW 97da62a, modified by Unbox to ignore Cocoa window icons for Minecraft 1.16.5.\n\n'+(root/'LICENSE.md').read_text())
