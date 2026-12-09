set -eu
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
export NODE_OPTIONS=--dns-result-order=ipv4first
d=.cache/beta16
channel=https://printoria.printoria-studio.workers.dev/unbox/releases
fixture="$d/unbox-update-fixture/Unbox Client.app"
app='src-tauri/target/release/bundle/macos/Unbox Client.app'
test -s "$d/publish-beta/verified.json"
test "$(plutil -extract CFBundleShortVersionString raw "$fixture/Contents/Info.plist")" = 0.2.29-beta.15
"$d/UpdaterQA.app/Contents/MacOS/update" "$fixture/Contents/MacOS/unbox-client" "$channel/v0.2.29-beta.16/latest.json"
codesign --verify --strict --deep "$fixture"
cmp "$fixture/Contents/MacOS/unbox-client" "$app/Contents/MacOS/unbox-client"
test "$(plutil -extract CFBundleShortVersionString raw "$fixture/Contents/Info.plist")" = 0.2.29-beta.16
curl --noproxy '*' -fsS "$channel/latest.json" -o "$d/stable-at-activation.json"
cmp "$d/stable-before.json" "$d/stable-at-activation.json"
python3 "$d/publish.py" beta activate
curl --noproxy '*' -fsS "$channel/latest.json" -o "$d/stable-after.json"
cmp "$d/stable-before.json" "$d/stable-after.json"
"$d/UpdaterQA.app/Contents/MacOS/update" "$fixture/Contents/MacOS/unbox-client" "$channel/beta.json" --current
