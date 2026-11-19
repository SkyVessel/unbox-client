import hashlib
import json
from pathlib import Path
import unittest
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
class UnifiedIcons(unittest.TestCase):
    def setUp(self):
        self.icons = json.loads((ROOT / 'design/mod-icons/manifest.json').read_text())
    def test_inventory_is_complete(self):
        inventory = json.loads((ROOT / 'design/mod-icons-2026-11-17/inventory.json').read_text())
        self.assertEqual(set(self.icons), {m['id'] for m in inventory})
        for mod in inventory:
            self.assertEqual(self.icons[mod['id']]['versions'], mod['versions'])
    def test_preserved_selection(self):
        self.assertEqual({k for k,v in self.icons.items() if v['preserved']}, set('ping fps cps keystrokes coordinates armor sprint zoom chat nickname potions fullbright sneak hurtcam bobbing lookback'.split()))
    def test_only_same_functions_share_assets(self):
        aliases = {'time':'daytime', 'blur':'naturalmotionblur', 'lookbehind':'lookback', 'itemphysics':'items'}
        for key, mod in self.icons.items():
            self.assertEqual(mod['asset'], aliases.get(key, key))
    def test_svg_and_runtime_assets_are_unique_and_in_sync(self):
        svg_hashes, png_hashes = {}, {}
        for key,mod in self.icons.items():
            asset = mod['asset'];svg = (ROOT / f'design/mod-icons/svg/{asset}.svg').read_bytes()
            tree = ET.fromstring(svg)
            self.assertTrue(tree.tag.endswith('svg'))
            self.assertIsNotNone(tree.get('viewBox'))
            self.assertNotIn(b'<image',svg)
            self.assertNotIn(b'<script',svg)
            digest = hashlib.sha256(svg).hexdigest()
            self.assertEqual(digest, mod['sha256'])
            self.assertEqual(svg_hashes.setdefault(digest,asset),asset)
            self.assertEqual(svg,(ROOT / f'app/public/assets/mod-icons/{asset}.svg').read_bytes())
            png=(ROOT / f'client-mod/src/main/resources/assets/unbox/textures/ui/module-{asset}.png').read_bytes()
            self.assertEqual(png[:8],b'\x89PNG\r\n\x1a\n')
            self.assertEqual(int.from_bytes(png[16:20],'big'),384)
            self.assertEqual(int.from_bytes(png[20:24],'big'),384)
            self.assertEqual(png_hashes.setdefault(hashlib.sha256(png).hexdigest(),asset),asset)
    def test_approved_and_restored_outlines_and_filtering(self):
        assets = {i['asset'] for i in self.icons.values()}
        vectors = json.loads((ROOT / 'client-mod/src/main/resources/assets/unbox/ui/module-vectors.json').read_text())
        self.assertEqual(set(vectors), assets)
        restored = ROOT / 'design/mod-icons/restored-source'
        self.assertEqual({p.stem for p in restored.glob('*.svg')}, set('bookshelf resources spatial building variants performance'.split()))
        for folder in ('restored-source', 'approved-outlines'):
            for source in (ROOT / 'design/mod-icons' / folder).glob('*.svg'):
                self.assertEqual(source.read_bytes(), (ROOT / 'design/mod-icons/svg' / source.name).read_bytes())
        for asset in assets:
            meta = json.loads((ROOT / f'client-mod/src/main/resources/assets/unbox/textures/ui/module-{asset}.png.mcmeta').read_text())
            self.assertTrue(meta['texture']['blur'])
            self.assertTrue(meta['texture']['clamp'])
if __name__ == '__main__': unittest.main()
