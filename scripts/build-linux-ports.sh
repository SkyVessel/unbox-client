#!/usr/bin/env bash
# Run from a Linux x86_64 build host with JDK 25 active.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${JDK17_HOME:?Set JDK17_HOME to a JDK 17 installation}"
: "${JDK21_HOME:?Set JDK21_HOME to a JDK 21 installation}"
export UNBOX_MINECRAFT_VERSION=26.3
sh scripts/build-mod.sh
python3 scripts/prepare-game-runtime.py 26.3 --compile-only --neoforge
python3 scripts/build-neoforge-mod.py
for v in 1.20.1 1.21.11; do
    python3 scripts/prepare-backport-deps.py "$v"
    (
        cd client-mod
        JAVA_HOME="$JDK21_HOME" PATH="$JDK21_HOME/bin:$PATH" ./gradlew --no-daemon --max-workers=3 \
            -Porg.gradle.java.installations.paths="$JDK17_HOME,$JDK21_HOME" -Pminecraft="$v" remapJar
    )
    jars=(client-mod/build/fabric-"$v"/libs/*-"$v"-fabric.jar)
    if [[ ${#jars[@]} != 1 || ! -f ${jars[0]} ]]; then
        echo "Expected one remapped Fabric JAR for $v" >&2
        exit 1
    fi
    cp "${jars[0]}" "src-tauri/resources/unbox-client-$v-beta.jar"
    python3 scripts/package-friend-worlds.py "$v" fabric "${jars[0]}" "src-tauri/resources/unbox-friends-$v-fabric.jar"
done
for jar in unbox-client-{1.20.1,1.21.11,26.3,neoforge-26.3}-beta unbox-friends-{1.20.1-fabric,1.21.11-fabric,26.3-fabric,26.3-neoforge}; do
    [[ -s "src-tauri/resources/$jar.jar" ]] || { echo "Missing $jar.jar" >&2; exit 1; }
done
if [[ ${1:-} != --modules-only ]]; then
    VITE_LINUX_BETA=1 exec bash scripts/build-linux-appimage.sh
fi
