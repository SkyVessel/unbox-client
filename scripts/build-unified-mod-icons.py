#!/usr/bin/env python3
"""Editable SVG master set. Preserved marks follow the actual 1.8.9 monochrome renderer.

Rasterization is a separate offline step; no SVG parser is added to the game.
"""
from pathlib import Path
import json, shutil, hashlib, re

ROOT=Path(__file__).resolve().parents[1]
DEST=ROOT/'design/mod-icons/svg'
DEST.mkdir(parents=True,exist_ok=True)
inventory=json.loads((ROOT/'design/mod-icons-2026-11-17/inventory.json').read_text())
legacy=ROOT/'client-mod/src/unpvp/resources/assets/unbox/solid'
paths=json.loads((legacy/'icons.json').read_text())

def path(d,fill=True):
    return f'<path d="{d}"'+(' fill="currentColor" stroke="none"' if fill else '')+'/>'
def rect(x,y,w,h,r=3):return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="currentColor" stroke="none"/>'
def circle(x,y,r,fill=True):return f'<circle cx="{x}" cy="{y}" r="{r}"'+(' fill="currentColor" stroke="none"' if fill else '')+'/>'
def svg(body):return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" fill-rule="evenodd" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">'+body+'</svg>\n'

# Geometry follows the three approved concept sheets, simplified for small UI sizes.
marks={
'minimap':path('M5 14 22 6v44L5 58Zm21-8 13 7v44l-13-7Zm17 7 16-7v44l-16 8ZM46 25a5 5 0 1 1 10 0c0 4-5 10-5 10s-5-6-5-10Z'),
'crosshair':path('M32 7v13m0 24v13M7 32h13m24 0h13',False)+circle(32,32,3.5),
'scoreboard':path('M8 8h48v48H8ZM17 19h1m8 0h22M17 32h1m8 0h22M17 45h1m8 0h16',False),
'performance':path('M20 4v7m12-7v7m12-7v7M20 53v7m12-7v7m12-7v7M4 20h7m-7 12h7m-7 12h7m42-24h7m-7 12h7m-7 12h7',False)+path('M14 13h36v38H14Zm22 7L22 35h9l-3 11 16-19H33Z'),
'veinminer':path('m9 53 25-29 6 6-25 29ZM20 10q22-6 33 20l-6 6-11-14-16-7Z')+rect(39,40,18,18)+rect(25,48,10,10),
'fallingtree':path('M25 43H13C0 43 3 26 14 24 8 11 24 6 29 12 36 1 52 9 49 20 65 22 62 43 45 43H39v5l-14 6Zm0 15 14-6v9H25Z'),
'inventory':rect(5,6,21,21)+rect(32,6,21,21)+rect(5,33,21,21)+rect(32,33,14,15)+path('M36 58q20 0 20-19m-7 6 7-7 6 7',False),
'particles':path('M30 6q2 20 21 24-19 4-21 24Q26 34 8 30 26 26 30 6Z')+rect(49,7,9,9,2)+rect(7,49,8,8,2),
'combat-hitboxes':path('m7 13 23-8 27 8v42l-24 5-26-5Zm0 0 12 4m25 0 13-4M7 55l12-4m25 0 13 4',False)+rect(26,18,11,11,2)+path('M20 32h24v18h-6V39h-3v18h-6V39h-3v11h-6Z'),
'shieldfixes':path('M32 4q11 8 25 10v19q0 17-25 27Q7 50 7 33V14q14-2 25-10Zm7 13v8h-8v6h8v8h6v-8h8v-6h-8v-8Z'),
'bettertotemcounter':path('M21 6h23v13h10v17H43v15h-7v9h-9v-9h-7V36H9V19h12Zm6 11v10h11V17Z')+rect(52,43,8,8,2)+rect(52,54,8,8,2),
'elytraswapperplus':path('M27 6 9 13 2 45l8 5 2 10 16-26ZM37 6l18 7 7 32-8 5-2 10-16-26Z')+path('M29 23q7-9 12-1m-3-7 5 8-8 1M35 41q-7 9-12 1m3 7-5-8 8-1',False),
'hitcolor':rect(23,3,18,17)+path('M14 25h36v23H39v13H25V48H14Zm18 2-4 8-9-2 6 8-6 7 10-1 3 10 3-10 10 1-6-7 6-8-9 2Z'),
'daytime':circle(32,38,20,False)+path('M32 24v15h10M21 11a12 12 0 0 1 22 0M32 2V0M13 8l-4-4m42 4 4-4',False),
'statuseffecttimer':path('M14 6h36M14 58h36M18 8v9c0 6 9 10 10 15-1 5-10 9-10 15v9m28-48v9c0 6-9 10-10 15 1 5 10 9 10 15v9',False)+path('M32 30c-15 17-3 24 3 16 3-5-3-12-3-16Z'),
'shieldreturn':path('M32 4 57 15v17q0 17-25 29Q7 49 7 32V15ZM30 20a12 12 0 1 1-11 14l-5 1a18 18 0 1 0 17-21Z'),
'appleskin':path('M34 15q-2-13 15-13-2 13-15 13ZM31 20C4 6-4 42 14 57q7 6 17 0c10 6 17 1 23-11-14-1-17-17-5-23-5-9-14-7-18-3Z'),
'shulkerboxtooltip':path('M8 20 13 6h38l5 14-6 9H14Zm7-1h34l-2-6H18Z')+path('M8 32h48v22H43l-8 8v-8H8Zm7 5v11h8V37Zm13 0v11h8V37Zm13 0v11h8V37Z'),
'naturalmotionblur':rect(5,16,25,32,4)+path('M37 19h22M37 32h17M37 45h11',False),
'viewmodel':path('m39 24 12 12 12 25H42L29 40Zm-10 9 7-8 9 10-9 9Z')+path('M25 10v22H7m13-17 5-6 5 6M12 27l-6 5 6 5',False),
'handtweaks':path('m5 43 13-24q3-5 6-1l-5 13 6 2 8-19q3-5 6-1l-7 21 5 3 8-16q4-4 7 0l-7 19q-7 24-24 17Z')+path('M42 4q15 5 18 20m-20-9q8 2 11 11',False),
'bactromod':path('M3 32q29-37 58 0Q32 69 3 32Zm11-3v6h20v-6Zm33 0H35v6h12Z')+circle(35,32,6,False),
'betterhitreg':path('m7 4 20 16 7-6 6 6-7 7 16 20-6 6-20-16-6 7-6-6 6-7L1 11Z')+path('m43 17 6 6 12-15M39 54q9 10 20 0',False),
'crosshairaddons':path('M7 22V8h14m22 0h14v14M7 43v14h14m22 0h14V43M32 21v22M21 32h22',False),
'elytrapitch':path('M28 8H15L1 37l7 7 20-15Zm8 0h13l14 29-7 7-20-15Z')+rect(29,5,6,24,2)+path('M13 48q19 20 38 0m-38 0 2 8m-2-8 8 1m30-1-2 8m2-8-8 1',False),
'mousetweaks':path('M7 24C7 6 32 6 32 24Zm0 5h25v16C32 63 7 63 7 45Z')+path('M20 12v13M36 34h17m-6-6 6 6-6 6',False)+rect(49,9,12,12)+rect(49,47,12,12),
'eatingpack':path('M15 23C-4 25 1 57 20 57 37 57 40 34 29 28c-6 5-14 1-14-5ZM43 28q20-15 20 7c0 12-8 15-8 15v11H43V49l-9-12Z')+path('M24 7q12 0 14 13m-13-7q6 0 7 7',False),
'freelook':circle(32,27,17,False)+circle(32,27,9)+path('M12 38C-14 48 24 64 56 46m-8-4 10 4-7 7M53 32q18 7 6 15',False),
'tab':circle(12,12,5)+path('M4 26v-4q8-9 16 0v4Z')+path('M27 14h31M27 34h31M27 54h23',False)+circle(12,32,5)+path('M4 46v-4q8-9 16 0v4Z')+circle(12,52,5)+path('M4 64v-3q8-9 16 0v3Z'),
'hotbar':path('M3 22h20v-5h18v5h20v25H41v5H23v-5H3Zm10 0v25m10-25v25m18-25v25m10-25v25',False),
'shulker':path('m4 17 30-13 25 8-29 14Zm0 7 25 10v26L4 50Zm31 10 25-10v26L35 60Z')+path('M32 39q4-22 24-22m-7-7 10 7-10 7',False),
'effectbars':path('M10 3C-3 20 23 20 10 3Zm0 21C-3 41 23 41 10 24Zm0 21C-3 62 23 62 10 45Z')+rect(24,9,37,7)+rect(24,30,29,7)+rect(24,51,18,7),
'classic':path('M39 4h9v9L24 37l5 5-5 5-7-6-8 8-6-6 8-8-6-7 5-5 5 5Z')+path('m41 32 11-11 5 5-11 11 4 4-5 5-4-4-5 5-4-4 5-5-4-4 4-4Z')+path('M9 54q26 12 49-8',False),
'hand':path('M34 5 57 14v21L34 44 13 35V14Zm0 6-14 6 14 6 16-6Z')+path('M4 39 13 25q6-3 7 3l-6 9 13 1q8 4 0 8l-10 1 9 1q7 5-1 8H13l-7 6-6-6Z')+path('M61 51a12 12 0 1 1-24 0 12 12 0 1 1 24 0ZM43 44v14h4V44Zm8 0v14h4V44Z'),
'resources':path('M20 4h36v37M13 12h36v37M5 20h36v39H5Zm0 39 36-39',False),
'freecam':path('M7 19V7h12m26 0h12v12M7 45v12h12m26 0h12V45',False)+rect(16,22,25,21,4)+path('m44 27 10-6v23l-10-7Z'),
# Remaining built-ins retain the approved family, with independent functional shapes.
'gravestones':path('M16 59V27a16 16 0 0 1 32 0v32ZM10 59h44M32 23v20M24 30h16',False),
'items':path('m16 10 16-7 17 8-17 9Zm-1 6 14 8v17l-14-7Zm20 8 15-8v18l-15 7Z')+path('M6 49q23 17 52 0m-7-6 7 6-8 4',False),
'dynamiclight':path('M22 15V6h20v9M17 17h30l7 36H10Zm-3 39h26',False)+path('M32 23q-14 18 0 24 14-6 0-24Z'),
'bookshelf':path('M6 6h52v52H6ZM6 33h52M14 13v15m10-15v15m12-15 6 15M14 40v11m10-11v11m12-11 6 11',False),
'spatial':path('m6 16 37-9v38L6 55Zm11 6 17-4v17l-17 5Zm32-6 10-3v36l-10 3',False),
'ghast':path('M12 5h40v34H12Zm8 10v6h7v-6Zm17 0v6h7v-6ZM23 28q9 10 18 0v-4q-9 10-18 0Z')+path('M17 39v15m10-15v21m10-21v14m10-14v20',False),
'building':path('M5 31h22v28H5Zm30 0h24v28H35ZM20 5h24v18H20Z')+path('M5 24V9h9m36 0h9v15',False),
'variants':path('M18 4 4 27h28Zm18 28h24v26H36Z')+circle(16,46,11,False)+path('M43 9h13v14m-1-13L38 26',False),
'cape':path('M20 5h24l11 49-23 7-23-7Zm1 4q11 12 22 0M23 20l-7 29m25-29 7 29',False),
}
aliases={'time':'daytime','blur':'naturalmotionblur','lookbehind':'lookback','itemphysics':'items'}
manifest={}
for m in inventory:
    id=m['id'];canonical=aliases.get(id,id);p=DEST/(canonical+'.svg')
    if m['iconAction']=='keep-1.8.9':
        source=legacy/'icons'/('time.svg' if id=='fullbright' else id+'.svg')
        if id in ('coordinates','zoom'):
            p.write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 65 65"><path fill="currentColor" d="'+paths[id]+'"/></svg>\n')
        else:
            # Legacy VectorIcons unions all painted paths irrespective of their colors.
            original=DEST.parent/'preserved-source';original.mkdir(exist_ok=True)
            shutil.copy2(source,original/(id+'.svg'))
            data=source.read_text()
            data=re.sub(r' color="[^"]*"','',data)
            data=re.sub(r'(fill|stroke)="(?!none")[^"]*"',lambda m:m[1]+'="currentColor"',data)
            p.write_text(data)
    elif (DEST.parent/'restored-source'/(canonical+'.svg')).exists():
        shutil.copy2(DEST.parent/'restored-source'/(canonical+'.svg'),p)
    elif (DEST.parent/'approved-outlines'/(canonical+'.svg')).exists():
        shutil.copy2(DEST.parent/'approved-outlines'/(canonical+'.svg'),p)
    elif canonical in marks:p.write_text(svg(marks[canonical]))
    # A semantic alias may refer to a preserved asset created later in the catalogue.
    manifest[id]={'asset':canonical,'title':m['title'],'preserved':m['iconAction']=='keep-1.8.9','versions':m['versions']}
for id,m in manifest.items():
    p=DEST/(m['asset']+'.svg');assert p.exists(),id
    m['sha256']=hashlib.sha256(p.read_bytes()).hexdigest()
(DEST.parent/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
web=ROOT/'app/public/assets/mod-icons';web.mkdir(exist_ok=True)
for p in DEST.glob('*.svg'):shutil.copy2(p,web/p.name)
print(f'{len(manifest)} modules, {len(set(m["asset"] for m in manifest.values()))} distinct SVG symbols')
