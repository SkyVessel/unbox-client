#!/usr/bin/env python3
"""Exercise the packaged 26.3 classes over HTTP. An optional public JAR enables a live Modrinth check."""
from pathlib import Path
import subprocess,tempfile,os,sys
root=Path(__file__).resolve().parents[1]
libraries=root/'.cache/runtime-26.3/libraries'
gson=next(libraries.glob('com/google/code/gson/gson/*/*.jar'))
with tempfile.TemporaryDirectory() as tmp:
    cp=os.pathsep.join(map(str,[tmp,root/'src-tauri/resources/unbox-client-26.3-beta.jar',gson]))
    subprocess.run(['javac','-cp',cp,'-d',tmp,root/'tests/ResumableSyncTest.java'],check=True)
    subprocess.run(['java','-cp',cp,'dev.unbox.client.ResumableSyncTest',tmp,*sys.argv[1:]],check=True)
