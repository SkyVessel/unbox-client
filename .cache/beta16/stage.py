from pathlib import Path
import sys,re,subprocess,time
d=Path('.cache/beta16')
platform=sys.argv[1]
for attempt in range(1200):
 log=(d/(platform+'.log')).read_text()
 if 'Finished 1 bundle' in log:break
 if 'failed to build' in log or 'error[E' in log or 'Error failed' in log:sys.exit(log[-1200:])
 time.sleep(1)
else:sys.exit('Build timed out')
def publish(action):subprocess.run(['python3',d/'publish.py','beta',action],check=True)
publish(platform)
binary=(Path('src-tauri/target/release/bundle/macos/Unbox Client.app/Contents/MacOS/unbox-client') if platform=='mac' else next((d/'publish-beta/extracted').rglob('unbox-client.exe')))
data=binary.read_bytes()
assert re.search(rb'assets/index-[\w-]+\.js',Path('dist/index.html').read_bytes())[0] in data
assert b'World is asleep. An authorized member' not in data
assert b'export_cape' in data
publish('stage-'+platform)
