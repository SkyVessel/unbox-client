#!/usr/bin/env python3
"""Trace the approved sheets' silhouettes without redesigning their geometry.
Requires ImageMagick and Potrace for this offline authoring step only.
"""
from pathlib import Path
import subprocess, tempfile, json, hashlib
ROOT=Path(__file__).resolve().parents[1]
out=ROOT/'design/mod-icons/approved-outlines';out.mkdir(exist_ok=True)
sheets=[('batch-01-proposal.png',362,[(55,302),(391,644),(741,990)],
 ['minimap','crosshair','scoreboard',None,'veinminer','fallingtree','inventory','particles','combat-hitboxes','shieldfixes','bettertotemcounter','elytraswapperplus']),
 ('batch-02-conflicts.png',362,[(25,280),(342,547),(604,790),(850,1010)],
 ['hitcolor','daytime','statuseffecttimer','shieldreturn','appleskin','shulkerboxtooltip','naturalmotionblur','viewmodel','handtweaks','bactromod','betterhitreg','crosshairaddons','elytrapitch','mousetweaks','eatingpack','freelook']),
 ('batch-03-hud-and-controls.png',443,[(40,362),(460,777)],
 ['tab','hotbar','shulker','effectbars','classic','hand',None,'freecam'])]
records={}
with tempfile.TemporaryDirectory() as temp:
 temp=Path(temp)
 for sheet,cw,rows,ids in sheets:
  source=ROOT/'design/mod-icons-2026-11-17'/sheet
  for i,id in enumerate(ids):
   if not id:continue
   y0,y1=rows[i//4];crop=f'{cw}x{y1-y0}+{cw*(i%4)}+{y0}'
   mask=temp/'trim.pbm'
   subprocess.run(['magick',str(source),'-crop',crop,'+repage','-colorspace','gray','-threshold','60%','-trim','+repage',str(mask)],check=True)
   dims=subprocess.check_output(['magick','identify','-format','%w %h',str(mask)],text=True).split();side=round(max(map(int,dims))*64/56)
   subprocess.run(['magick',str(mask),'-gravity','center','-background','white','-extent',f'{side}x{side}',str(temp/'square.pbm')],check=True)
   subprocess.run(['potrace',str(temp/'square.pbm'),'-s','-o',str(out/(id+'.svg')),'--opttolerance','0.15','--alphamax','1'],check=True)
   p=out/(id+'.svg');s=p.read_text();start=s.index('<svg');s=s[start:].replace('#000000','currentColor');p.write_text(s)
   records[id]={'sheet':sheet,'crop':crop,'threshold':.6,'svgSha256':hashlib.sha256(p.read_bytes()).hexdigest()}
(out/'sources.json').write_text(json.dumps(records,indent=2)+'\n')
print('Traced',len(records),'approved silhouettes')
