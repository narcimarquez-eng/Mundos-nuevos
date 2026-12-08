#!/usr/bin/env python3
# Prepara assets/desierto/cactus-atlas.webp + .json desde la hoja de sprites con fondo magenta
# (modelos-fuente/desierto/cactus-hoja-magenta.jpg, hecha con Gemini).
#  1. Quita el fondo: modelo del fondo (degradado magenta-rosa) por celdas, alfa por distancia al fondo,
#     «desmezcla» del color en los bordes y quita el tinte magenta (despill).
#  2. Recorta las piezas elegidas (SPR: id de la mancha, nombre, capa y alto real en m), las empaqueta en un atlas de
#     2048 px de ancho y extiende el color bajo lo transparente (sin halos con los mipmaps).
# Uso (desde la raíz): pip install numpy scipy pillow && python3 tools/preparar-atlas-cactus.py
# Los id de SPR son las manchas que salen al etiquetar ESA imagen; con otra hoja hay que volver a elegirlas.
import numpy as np, json
from PIL import Image
from scipy import ndimage as ndi
ORIGEN='modelos-fuente/desierto/cactus-hoja-magenta.jpg'
DESTINO='assets/desierto/'

def quitar_fondo(src):
  im=np.array(Image.open(src).convert('RGB')).astype(np.float32)
  H,W,_=im.shape
  R,G,B=im[...,0],im[...,1],im[...,2]
  # clear background seeds
  seed=(R>215)&(B>215)&(G<np.minimum(R,B)-45)
  # background model: coarse grid medians, filled
  cs=24
  gh,gw=(H+cs-1)//cs,(W+cs-1)//cs
  bg=np.zeros((gh,gw,3),np.float32); ok=np.zeros((gh,gw),bool)
  for j in range(gh):
    for i in range(gw):
      m=seed[j*cs:(j+1)*cs,i*cs:(i+1)*cs]
      if m.sum()>cs*cs*0.15:
        bg[j,i]=np.median(im[j*cs:(j+1)*cs,i*cs:(i+1)*cs][m],axis=0); ok[j,i]=True
  # fill missing with nearest
  idx=ndi.distance_transform_edt(~ok,return_distances=False,return_indices=True)
  bg=bg[idx[0],idx[1]]
  for c in range(3): bg[...,c]=ndi.gaussian_filter(bg[...,c],1.5)
  bgf=np.stack([ndi.zoom(bg[...,c],(H/gh,W/gw),order=1)[:H,:W] for c in range(3)],-1)
  d=np.abs(im-bgf).max(-1)
  # hue-based: magenta-ish pixels are background even if lighter/darker
  mag=(np.minimum(R,B)-G)
  a=np.clip((d-28)/(80-28),0,1)
  a=a*a*(3-2*a)
  # pixels that are strongly magenta relative to brightness -> background-ish
  a=np.where((mag>70)&(np.abs(R-B)<40),np.minimum(a,0.0+np.clip((110-mag)/40,0,1)),a)
  # unmix colour
  aa=np.maximum(a,1e-3)[...,None]
  col=(im-(1-aa)*bgf)/aa
  col=np.clip(col,0,255)
  # despill: limit magenta excess (R and B both above G strongly, at edges)
  lo=a<0.98
  m2=np.minimum(col[...,0],col[...,2])-col[...,1]
  fix=lo&(m2>15)
  col[...,0]=np.where(fix,np.minimum(col[...,0],col[...,1]+15+0*m2),col[...,0])
  col[...,2]=np.where(fix,np.minimum(col[...,2],col[...,1]+15),col[...,2])
  return np.dstack([col,a*255])

im=quitar_fondo(ORIGEN).astype(np.float32)
a=im[...,3]
lab,n=ndi.label(ndi.binary_dilation(a>90,iterations=1))
objs=ndi.find_objects(lab)
# despill de magenta en todo (no usamos flores ni tunas)
R,G,B=im[...,0],im[...,1],im[...,2]
ex=np.clip(np.minimum(R,B)-G,0,None)
R-=ex; B-=ex
# (id, nombre, capa, alto en m)
SPR=[
 (5,'nopalera_grande','cactus',2.0),(3,'saguaro_joven','cactus',4.2),(2,'saguaro_brazos','cactus',4.8),
 (4,'candelabro','cactus',3.8),(6,'columna','cactus',3.4),(1,'saguaro_grande','cactus',6.0),
 (13,'saguaro_y','cactus',3.6),(9,'retorcido','cactus',3.0),(18,'cholla_arbol','cactus',3.0),
 (19,'organo','cactus',3.6),(26,'nopal','cactus',1.4),(39,'nopal_b','cactus',1.5),
 (34,'cereus','cactus',2.3),(40,'cereus_b','cactus',2.1),
 (29,'biznaga_grande','bajo',0.9),(36,'biznaga','bajo',0.55),(41,'biznaga_b','bajo',0.9),(43,'biznaga_c','bajo',0.7),
 (47,'biznaga_peq','bajo',0.42),(22,'mata_cactus','bajo',0.5),(23,'mata_cactus_b','bajo',0.55),(37,'mata_cactus_c','bajo',0.5),
 (33,'mammillaria','bajo',0.42),(46,'mata_cactus_d','bajo',0.55),(27,'agave','bajo',0.6),(38,'agave_azul','bajo',0.6),
 (45,'agave_grande','bajo',0.85),(42,'aloe','bajo',0.7),(44,'aloe_b','bajo',0.7),(32,'haworthia','bajo',0.35),(35,'sedum','bajo',0.4),
 (197,'matorral_seco','seco',1.1),(146,'matorral_seco_b','seco',0.7),(152,'hierba_seca','seco',0.45),(222,'tocon','seco',0.8),
 (176,'mata_base','seco',1.2),(157,'brote_tierra','seco',0.25),(51,'brote','seco',0.22),(141,'brote_b','seco',0.22),
]
PAD=6
piezas=[]
for (i,nombre,capa,alto) in SPR:
  s=objs[i-1]; y0,y1,x0,x1=s[0].start,s[0].stop,s[1].start,s[1].stop
  m=(lab[y0:y1,x0:x1]==i)
  m=ndi.binary_dilation(m,iterations=2)
  al=a[y0:y1,x0:x1]*m
  ys,xs=np.nonzero(al>8); y0b,y1b,x0b,x1b=ys.min(),ys.max()+1,xs.min(),xs.max()+1
  al=al[y0b:y1b,x0b:x1b]
  al=np.minimum(al,ndi.grey_erosion(al,size=(3,3)))  # 1 px menos de borde: sin halo rosa
  rgb=np.dstack([R,G,B])[y0+y0b:y0+y1b,x0+x0b:x0+x1b].copy()
  if capa=='seco':  # lo seco, sin restos morados del fondo: hacia pardo
    r_,g_,b_=rgb[...,0],rgb[...,1],rgb[...,2]
    b_[:]=np.minimum(b_,g_*0.82); r_[:]=np.maximum(r_,g_*1.08)
  piezas.append(dict(nombre=nombre,capa=capa,alto=alto,rgb=rgb,a=al))
# empaquetado en estantes, por alto descendente
W=2048
orden=sorted(range(len(piezas)),key=lambda k:-piezas[k]['a'].shape[0])
x=y=0; fila=0; pos={}
for k in orden:
  h,w=piezas[k]['a'].shape
  if x+w+2*PAD>W: x=0; y+=fila; fila=0
  pos[k]=(x+PAD,y+PAD); x+=w+2*PAD; fila=max(fila,h+2*PAD)
Ht=y+fila
Hp=1<<int(np.ceil(np.log2(Ht)))
print('alto usado',Ht,'->',Hp)
rgb=np.zeros((Hp,W,3),np.float32); al=np.zeros((Hp,W),np.float32)
for k,(px,py) in pos.items():
  p=piezas[k]; h,w=p['a'].shape
  rgb[py:py+h,px:px+w]=p['rgb']*(p['a'][...,None]>0)+rgb[py:py+h,px:px+w]*(p['a'][...,None]==0)
  al[py:py+h,px:px+w]=np.maximum(al[py:py+h,px:px+w],p['a'])
# extender color hacia lo transparente (para mipmaps sin halo)
solid=al>128
idx=ndi.distance_transform_edt(~solid,return_distances=False,return_indices=True)
rgb=np.where((al<=128)[...,None],rgb[idx[0],idx[1]],rgb)
out=np.dstack([np.clip(rgb,0,255),al]).astype(np.uint8)
Image.fromarray(out,'RGBA').save(DESTINO+'cactus-atlas.webp',quality=88,method=6)
meta={'ancho':W,'alto':Hp,'piezas':[]}
for k,p in enumerate(piezas):
  px,py=pos[k]; h,w=p['a'].shape
  meta['piezas'].append({'id':p['nombre'],'capa':p['capa'],'alto':p['alto'],'ancho':round(p['alto']*w/h,3),
    'uv':[round(px/W,5),round(1-(py+h)/Hp,5),round(w/W,5),round(h/Hp,5)]})
json.dump(meta,open(DESTINO+'cactus-atlas.json','w'),indent=1,ensure_ascii=False)
