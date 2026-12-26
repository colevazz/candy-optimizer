"""Trains the small cell recogniser used by src/vision.js (numpy only).
usage: train.py DATA_DIR [--holdout SOURCE_OR_SHOT[,..]] [--out model.json]
DATA_DIR holds shots/*.png, work/truth.json (labelled grids) and dl/ (sprite sets); none of that art ships with the app."""
import sys,json,glob,os,base64
import numpy as np
from PIL import Image
D=sys.argv[1]; HO=sys.argv[sys.argv.index('--holdout')+1] if '--holdout' in sys.argv else None
OUT=sys.argv[sys.argv.index('--out')+1] if '--out' in sys.argv else None
rng=np.random.default_rng(int(os.environ.get("SEED",7))); N=14
KIND=['hole','candy','bomb','F1','F2','F3','F4','F5','swirl','machine','chocolate','ingredient','ribbon','U2','jelly','bubbles','W1','W2','W3','W4','U1','U3','U4','U5']
COL=['r','o','y','g','b','p']; SPEC=['','h','v','w','f']; LOCK=['none','licorice','marmalade','honey']
def parse(l):
    if l=='.': return (0,-1,-1,0)
    lock=0
    if l[0]=='x': lock,l=1,l[1:]
    elif l[0]=='m': lock,l=2,l[1:]
    if l=='HN': return (8,-1,-1,3)
    if l=='F': return (5,-1,-1,lock)
    if l in KIND: return (KIND.index(l),-1,-1,lock)
    k={'S':8,'BB':2,'GM':9,'CH':10,'IN':11,'RB':12,'JG':14,'BU':15}.get(l)
    if k is not None: return (k,-1,-1,lock)
    return (1,COL.index(l[0]),SPEC.index(l[1:]),lock)
def patch(im,x0,y0,pw,ph,jx=0,jy=0,z=1):   # must match Vision.patch
    H,W=im.shape[:2]; w,h=pw*z,ph*z; x0=x0+(.5+jx)*pw-w/2; y0=y0+(.5+jy)*ph-h/2; sx,sy=w/N,h/N
    r=lambda v:int(np.floor(v+.5)); kx=max(1,min(4,r(sx))); ky=max(1,min(4,r(sy)))
    X=np.clip(np.floor(x0+(np.arange(N*kx)+.5)/kx*sx),0,W-1).astype(int); Y=np.clip(np.floor(y0+(np.arange(N*ky)+.5)/ky*sy),0,H-1).astype(int)
    return im[Y][:,X].astype(np.float32).reshape(N,ky,N,kx,3).mean((1,3))
truth=json.load(open(f'{D}/work/truth.json')); shots={}; cells=[]; bgs=[]
for n,t in truth.items():
    im=np.asarray(Image.open(f'{D}/shots/{n}.png').convert('RGB')); shots[n]=im; q=t['grid']; grp=n.split('_')[0]
    for r,row in enumerate(t['cells']):
        for c,l in enumerate(row):
            if l!='?': cells.append((grp,n,q['x']+c*q['pw'],q['y']+r*q['ph'],q['pw'],q['ph'],parse(l),l))
    if n=='live_gift': cells+=[(grp,n,q['x']+(6+a%3)*q['pw'],q['y']+(4+a//3)*q['ph'],q['pw'],q['ph'],(0,-1,-1,0),'.') for a in range(9) for _ in range(14)]  # the gift box: one picture spread over nine squares
    for c in [c for c in cells if c[1]==n and c[7]=='.']:  # gaps that show art, not plain background, are the hard ones: see them more often
        if np.abs(np.diff(patch(im,*c[2:6]).mean(2),axis=0)).mean()>9: cells+=[c]*6
    for _ in range(60):  # scenery and buttons outside the board count as "not a cell"
        x=rng.uniform(0,im.shape[1]-q['pw']);y=rng.uniform(0,im.shape[0]-q['ph'])
        if x+q['pw']<q['x']-10 or x>q['x']+q['cols']*q['pw']+10 or y+q['ph']<q['y']-.6*q['ph'] or y>q['y']+q['rows']*q['ph']+.3*q['ph']: bgs.append((grp,n,x,y,q['pw'],q['ph'],(0,-1,-1,0),'.'))
HS=HO.split(',') if HO else []
held=lambda c: c[0] in HS or c[1] in HS
tr=[c for c in cells+bgs if not held(c)]; te=[c for c in cells if held(c)]
# sprites
sp=[]; C=dict(blue='b',green='g',orange='o',purple='p',red='r',yellow='y')
for f in glob.glob(f'{D}/dl/nviennot_candy-crusher/assets/*.png'):
    b=os.path.basename(f)[:-4]; l=None
    if b.startswith(('hstripe_','vstripe_','wrapped_')): l=C[b.split('_')[1]]+b[0]
    elif b.startswith('sprinkle'): l='BB'
    elif b in('cherry','nut'): l='IN'
    elif b=='chocolate': l='CH'
    elif b=='liquorice': l='S'
    if l: sp.append((np.asarray(Image.open(f).convert('RGBA')).astype(np.float32),parse(l),l))
if HO not in('ccbot',):
    for f in glob.glob(f'{D}/dl/ccbot/Training_Data/*/*.bmp'):
        d=f.split('/')[-2]; l='BB' if d=='Chocolate' else C[d.split('_')[0].lower()]+({'Striped_H':'h','Striped_V':'v','Wrapped':'w'}[d.split('_',1)[1]] if '_' in d else '')
        a=np.asarray(Image.open(f).convert('RGBA')).astype(np.float32); sp.append((a,parse(l),l))
# licorice ropes lifted from locked cells, re-used over other candies
ropes=[]
for g,n,x,y,pw,ph,p,l in tr:
    if l[0]=='x' and l!='xBB':
        a=patch(shots[n],x,y,pw,ph); m=np.clip((95-a.max(2))/40,0,1); ropes.append((a,m[...,None]))
# The phone game's marmalade is a yellow glaze: every pixel is a fixed mix of glaze and the piece below. Fit that mix from pieces seen both with and without it.
HL=sys.argv[sys.argv.index('--holdlabel')+1].split(',') if '--holdlabel' in sys.argv else []
te=te or [c for c in tr if c[7] in HL]; tr=[c for c in tr if c[7] not in HL]
def glaze():
    A=[];B=[]; mean=lambda L:np.mean([patch(shots[n],x,y,pw,ph) for g,n,x,y,pw,ph,p,l in L],0)
    for l in sorted({c[7] for c in tr if c[1].startswith(('live_l15','user_b','game1_0')) and c[7][0]=='m'}):
        top=[c for c in tr if c[7]==l and c[1].startswith(('live_l15','user_b','game1_0'))][:12]; low=[c for c in tr if c[7]==l[1:] and c[1].startswith(('live','user','game1','knee'))][:12]
        if low: A.append(mean(low)); B.append(mean(top))
    if len(A)<4: return None
    A,B=np.array(A),np.array(B); a0=A.mean(0); b0=B.mean(0); g=((A-a0)*(B-b0)).sum((0,3))/(((A-a0)**2).sum((0,3))+3*40**2*3); g=np.clip(g,0,1)[...,None]
    return g,b0-g*a0
GLAZE=glaze(); print('glaze',None if GLAZE is None else np.round(GLAZE[0][::4,::4,0],2).tolist())
def bgcol():
    t=rng.random()
    if t<.45: c=np.array([70,90,125])+rng.normal(0,18,3)
    elif t<.6: c=np.array([55,65,75])+rng.normal(0,12,3)
    elif t<.7: c=np.array([75,60,115])+rng.normal(0,12,3)
    elif t<.8: c=np.array([60,120,105])+rng.normal(0,15,3)
    else: c=np.array([205,208,235])+rng.normal(0,14,3)
    return np.clip(c,0,255)
def glow(p):  # the game pulses candies it hints at: brighter, washed toward yellow-white, and a little larger
    q=p.max(2,keepdims=True)-p.min(2,keepdims=True); m=np.clip((q-60)/60,0,1)*rng.uniform(.3,1); k=np.array([rng.uniform(1.0,1.4),rng.uniform(1.15,1.7),rng.uniform(1.0,1.8)])
    return np.clip(p*(1-m)+(p*k+rng.uniform(0,14))*m,0,255)
def pointer(p):  # mouse pointer resting on a square
    y0,x0=rng.integers(-1,9),rng.integers(1,11); p=p.copy(); a,b=p.copy(),None
    for i in range(6):
        for j in range(-1,i//1+2):
            y,x=y0+i,x0+j
            if 0<=y<N and 0<=x<N and j<=4: edge=j in(-1,i+1,4) or i==5; p[y,x]=245 if edge else 12
    return p*.85+a*.15
HUE=dict(r=0,o=28,y=50,g=115,b=212,p=290)
def recolor(p,to):  # an orange fish in another color (some fish colors aren't in the labelled screenshots)
    import colorsys
    p=p.copy()
    for y in range(N):
        for x in range(N):
            h,s,v=colorsys.rgb_to_hsv(*(p[y,x]/255)); h*=360
            if s>.35 and (h<62 or h>345): p[y,x]=np.array(colorsys.hsv_to_rgb(((h-28 if h<200 else h-388)*.6+HUE[to])%360/360,min(1,s*rng.uniform(.9,1.05)),v))*255
    return p
def aug(p,strong=True):
    p=p*rng.uniform(.86,1.13)+rng.normal(0,5,3)
    g=p.mean(2,keepdims=True); p=g+(p-g)*rng.uniform(.75,1.15)
    if rng.random()<.12: p=p.copy(); p[:rng.integers(1,4)]=[20,120,150]+rng.normal(0,10,3)   # cannon lip over the top edge
    if rng.random()<.06: # the glow where a conveyor belt enters or leaves the board
        p=p.copy(); k=rng.integers(1,4); w=np.linspace(rng.uniform(.5,1),.1,k)[None,:,None]; c=np.array([rng.uniform(60,190),rng.uniform(170,245),rng.uniform(235,255)])
        if rng.random()<.5: p[:,:k]=p[:,:k]*(1-w)+c*w
        else: p[:,-k:]=p[:,-k:]*(1-w[:,::-1])+c*w[:,::-1]
    if rng.random()<.06: # portal glow
        p=p.copy(); p[-2 if rng.random()<.5 else 0]=rng.uniform(120,255)
    return np.clip(p+rng.normal(0,rng.uniform(0,5),p.shape),0,255)
def j(s=.07): return dict(jx=rng.normal(0,s*.6),jy=rng.normal(0,s*.6),z=rng.uniform(.93,1.08))
by={}
for c in tr: by.setdefault(c[7],[]).append(c)
sby={}
for s in sp: sby.setdefault(s[2],[]).append(s)
def scenery():  # made-up level backgrounds: gradients, bands, rounded panel edges
    a,b=rng.uniform(0,255,3),rng.uniform(0,255,3)
    if rng.random()<.6: b=np.clip(a+rng.normal(0,25,3),0,255)
    yy,xx=np.mgrid[0:N,0:N]/N; t=np.clip(rng.normal(.5,.3)+(xx-.5)*rng.normal(0,1)+(yy-.5)*rng.normal(0,1),0,1)
    if rng.random()<.35: t=(t>.5).astype(float)
    p=a+(b-a)*t[...,None]
    if rng.random()<.5: # board frame peeking in on some sides
        f=bgcol()*.85; k=rng.integers(1,3)
        if rng.random()<.5: p[:k]=f
        if rng.random()<.5: p[-k:]=f
        if rng.random()<.5: p[:,:k]=f
        if rng.random()<.5: p[:,-k:]=f
    return p
def sample(l,zoom=None):
    j=(lambda: dict(jx=rng.normal(0,.03),jy=rng.normal(0,.03),z=zoom)) if zoom else globals()['j']
    if l=='.' and rng.random()<.35: return scenery(),(0,-1,-1,0)
    if l[1:]=='f' and by.get('of') and l not in by and l!='of': g,n,x,y,pw,ph,p,_=by['of'][rng.integers(len(by['of']))]; return recolor(patch(shots[n],x,y,pw,ph,**j()),l[0]),parse(l)
    src=by.get(l,[]); ss=sby.get(l,[])
    if ss and (not src or rng.random()<(.5 if len(src)<8 else .12)):
        a,p,_=ss[rng.integers(len(ss))]; H,W=a.shape[:2]; bg=bgcol(); q=dict(j())
        pad=20; b=np.zeros((H+2*pad,W+2*pad,4),np.float32); b[...,:3]=bg; b[pad:-pad,pad:-pad]=a
        al=b[...,3:]/255; b=b[...,:3]*al+bg*(1-al); return patch(b,pad,pad,W,H,**q),p
    g,n,x,y,pw,ph,p,_=src[rng.integers(len(src))]; return patch(shots[n],x,y,pw,ph,**j()),p
# goal pictures from the strip at the top of the game (already cut out as 14x14 squares by src/header.js)
goals=[g for g in json.load(open(f'{D}/hdr/icons.json')) if g['src'] not in HS] if os.path.exists(f'{D}/hdr/icons.json') else []; gby={}
for g in goals: gby.setdefault(g['l'],[]).append(np.array(g['v'],np.float32).reshape(N,N,3))
def mirror(p): p=p.copy(); p[8:,7:]=p[8:,:7][:,::-1]; return p  # as src/header.js does, to hide the count
labels=sorted(set(by)|set(sby)|({'rf','yf','gf'} if by.get('of') else set())); w=np.array([min(260,60+len(by.get(l,[])))*(3.2 if l=='.' else 1) for l in labels],float); w/=w.sum()
ICON=[l for l in labels if l[0] not in'xm.' and l not in('?','HN','JG','BU')]+[c for c in 'roygbp' if c in labels]*3
def make(n):
    X=np.zeros((n,N*N*3),np.float32); Y=np.zeros((n,4),int)
    for i,k in enumerate(rng.choice(len(labels),n,p=w)):
        l=labels[k]
        if gby and rng.random()<.11: # a goal picture; pieces are drawn a little larger there than on the board
            if rng.random()<.55:
                l=ICON[rng.integers(len(ICON))]; p,y=sample(l,rng.uniform(.76,1.02)); X[i]=(aug(mirror(p))/127.5-1).reshape(-1); Y[i]=y; continue
            q=sorted(gby); l=q[rng.integers(len(q))]; p=gby[l][rng.integers(len(gby[l]))]; X[i]=(aug(p)/127.5-1).reshape(-1); Y[i]=parse(l); continue
        p,y=sample(l); y=list(y)
        if y[0]>0 and rng.random()<.03: p=mirror(p)
        if ropes and y[0] in(1,2,3,4,5,6,7) and y[3]==0 and rng.random()<.16:
            a,m=ropes[rng.integers(len(ropes))]; p=p*(1-m)+a*m; y[3]=1
        if GLAZE and y[0] not in(0,9,14,15) and y[3]==0 and rng.random()<.13:
            p=np.clip(GLAZE[0]*rng.uniform(.8,1.15)*p+GLAZE[1]+rng.normal(0,6,3),0,255); y[3]=2
        if y[0]==1 and rng.random()<.14: p=glow(p)
        if y[0]>0 and rng.random()<.04: p=pointer(p)
        X[i]=(aug(p)/127.5-1).reshape(-1); Y[i]=y
    return X,Y
HEADS=[len(KIND),len(COL),len(SPEC),len(LOCK)]; SZ=[N*N*3,int(os.environ.get('WIDTH',96)),48]; O=sum(HEADS)
def init(a,b): return rng.normal(0,np.sqrt(2/a),(a,b)).astype(np.float32)
P=[init(SZ[0],SZ[1]),np.zeros(SZ[1],np.float32),init(SZ[1],SZ[2]),np.zeros(SZ[2],np.float32),init(SZ[2],O)*.3,np.zeros(O,np.float32)]
m=[np.zeros_like(p) for p in P]; v=[np.zeros_like(p) for p in P]
def fwd(X): 
    h1=np.maximum(0,X@P[0]+P[1]); h2=np.maximum(0,h1@P[2]+P[3]); return h1,h2,h2@P[4]+P[5]
def soft(z): z=z-z.max(1,keepdims=True); e=np.exp(z); return e/e.sum(1,keepdims=True)
def step(X,Y,t,lr):
    h1,h2,o=fwd(X); G=np.zeros_like(o); s=0
    for h,k in enumerate(HEADS):
        ok=Y[:,h]>=0; q=soft(o[:,s:s+k]); T=np.full_like(q,.02/k); T[np.arange(len(Y)),np.maximum(0,Y[:,h])]+=.98; G[:,s:s+k]=(q-T)*ok[:,None]/len(Y); s+=k
    g=[None]*6; g[4]=h2.T@G; g[5]=G.sum(0); d2=(G@P[4].T)*(h2>0); g[2]=h1.T@d2; g[3]=d2.sum(0); d1=(d2@P[2].T)*(h1>0); g[0]=X.T@d1; g[1]=d1.sum(0)
    for i in range(6):
        m[i]=.9*m[i]+.1*g[i]; v[i]=.999*v[i]+.001*g[i]**2; P[i]-=lr*(m[i]/(1-.9**t)/(np.sqrt(v[i]/(1-.999**t))+1e-8)+(1e-4*P[i] if i%2==0 else 0))
X,Y=make(int(os.environ.get('SAMPLES',80000))); t=0; E=int(os.environ.get('EPOCHS',22))
for e in range(E):
    o=rng.permutation(len(X))
    for i in range(0,len(X),128): t+=1; step(X[o[i:i+128]],Y[o[i:i+128]],t,1.5e-3*(.5+.5*np.cos(np.pi*e/E))+2e-5)
def pred(X):
    o=fwd(X)[2]; s=0; r=[]; c=[]
    for k in HEADS: q=soft(o[:,s:s+k]); r.append(q.argmax(1)); c.append(q.max(1)); s+=k
    return np.array(r).T,np.array(c).T
def evalset(S,name):
    if not S: return
    X=np.array([(patch(shots[n],x,y,pw,ph)/127.5-1).reshape(-1) for g,n,x,y,pw,ph,p,l in S]); R,Cn=pred(X); bad=[]
    for a,cf,s in zip(R,Cn,S):
        y=s[6]; ok=a[0]==y[0] and a[3]==y[3] and (y[0]!=1 or (a[1]==y[1] and a[2]==y[2])) or (y[0]==0 and a[0]==0)
        conf=min(cf[0],cf[3],*(cf[1:3] if a[0]==1 else [1]))
        if not ok: bad.append((s[1][:14]+':'+s[7],KIND[a[0]]+(':'+COL[a[1]]+SPEC[a[2]] if a[0]==1 else '')+('/'+LOCK[a[3]] if a[3] else ''),round(float(conf),2)))
    print(f'{name}: {len(S)-len(bad)}/{len(S)} = {100*(1-len(bad)/len(S)):.1f}%  misses: {bad[:14]}',flush=True)
evalset(te if HO else [c for c in cells],('HELD-OUT '+HO) if HO else 'train')
if OUT:  # locked sprites come from a different source than the training locks
    LS=[]
    for f in glob.glob(f'{D}/dl/nviennot_candy-crusher/assets/locked_*.png'):
        a=np.asarray(Image.open(f).convert('RGBA')).astype(np.float32); al=a[...,3:]/255; im=a[...,:3]*al+np.array([70,90,125])*(1-al)
        k='SPR'+f; shots[k]=im; LS.append(('s',k,0,0,im.shape[1],im.shape[0],parse('x'+C[f.split('_')[-1][:-4]]),'x'+C[f.split('_')[-1][:-4]]))
    evalset(LS,'unseen locked sprites')
    L=[]
    for p in P:
        s=float(np.abs(p).max()/127) if p.ndim==2 else 0
        L.append(dict(shape=list(p.shape),scale=s,b64=base64.b64encode((np.round(p/s).astype(np.int8) if s else p.astype('<f4')).tobytes()).decode()))
    json.dump(dict(n=N,kinds=KIND,colors=COL,specials=SPEC,locks=LOCK,heads=HEADS,layers=L),open(OUT,'w')); print('wrote',OUT,os.path.getsize(OUT))
