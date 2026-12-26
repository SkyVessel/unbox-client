#!/usr/bin/env bash
# Build the Linux x86_64 AppImage with Minecraft's optional Flite narrator.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $(uname -sm) == "Linux x86_64" ]]
tmp=$(mktemp -d)
dest=src-tauri/linux-flite
mkdir "$dest" || { rmdir "$tmp"; exit 1; }
trap 'rm -rf -- "$tmp" "$dest"' EXIT
deb=libflite1_2.2-3_amd64.deb
if [[ -n ${FLITE_DEB:-} ]]; then
    cp -- "$FLITE_DEB" "$tmp/$deb"
else
    curl --fail --location --retry 3 --proto '=https' \
        "https://archive.ubuntu.com/ubuntu/pool/universe/f/flite/$deb" -o "$tmp/$deb"
fi
(cd "$tmp" && echo "079ec37390feef7b59a099bc0cb56a1fc9f922c17c6415ee813010436ce5840e  $deb" | sha256sum -c -)
dpkg-deb -x "$tmp/$deb" "$tmp/extracted"
for lib in flite flite_usenglish flite_cmulex flite_cmu_us_kal16; do
    cp -L "$tmp/extracted/usr/lib/x86_64-linux-gnu/lib$lib.so.1" "$dest/"
done
# Minecraft JNA requests unversioned names. Keep SONAMEs for their dependencies.
cp "$dest/libflite.so.1" "$dest/libflite.so"
cp "$dest/libflite_cmu_us_kal16.so.1" "$dest/libflite_cmu_us_kal16.so"
cp "$tmp/extracted/usr/share/doc/libflite1/copyright" "$dest/Flite-LICENSE.txt"
export LD_LIBRARY_PATH="$PWD/$dest${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
npm run tauri -- build --bundles appimage --no-sign --ci --verbose \
    --config '{"bundle":{"resources":["resources/*","linux-flite/*"]}}' -- --locked
