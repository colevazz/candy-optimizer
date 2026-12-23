"""Trains the small digit recogniser used by src/header.js. usage: digits.py digits.json [--holdout SRC,..] [--out digits_model.json]"""
import sys,json,base64,numpy as np
A=json.load(open(sys.argv[1])); HO=sys.argv[sys.argv.index('--holdout')+1].split(',') if '--holdout' in sys.argv else []
OUT=sys.argv[sys.argv.index('--out')+1] if '--out' in sys.argv else None
rng=np.random.default_rng(3); W,H=10,14; tr=[a for a in A if a['src'] not in HO]; te=[a for a in A if a['src'] in HO]
by={}
for a in tr: by.setdefault(a['d'],[]).append(np.array(a['v'],np.float32))
def warp(v,k=1):
    m=v[:-1].reshape(H,W); y,x=np.mgrid[0:H,0:W].astype(float); cx,cy=(W-1)/2,(H-1)/2
    a=1+rng.normal(0,.06*k); b=1+rng.normal(0,.06*k); s=rng.normal(0,.07*k); X=(x-cx)*a+(y-cy)*s+cx+rng.normal(0,.35*k); Y=(y-cy)*b+cy+rng.normal(0,.35*k)
    x0=np.floor(X).astype(int); y0=np.floor(Y).astype(int); fx,fy=X-x0,Y-y0
    g=lambda yy,xx: np.where((yy>=0)&(yy<H)&(xx>=0)&(xx<W),m[np.clip(yy,0,H-1),np.clip(xx,0,W-1)],0)
    q=(g(y0,x0)*(1-fx)+g(y0,x0+1)*fx)*(1-fy)+(g(y0+1,x0)*(1-fx)+g(y0+1,x0+1)*fx)*fy
    t=rng.uniform(.75,1.35); q=np.clip((q-.5)*t+.5+rng.normal(0,.09),0,1)+rng.normal(0,.05,q.shape)
    return np.append(np.clip(q,0,1).reshape(-1),v[-1]*(1+rng.normal(0,.05))).astype(np.float32)
def junk(): # not a digit: halves of digits, two digits pushed together, smooth blobs
    k=rng.random(); v=by[rng.integers(10)]; a=v[rng.integers(len(v))][:-1].reshape(H,W).copy(); v=by[rng.integers(10)]; b=v[rng.integers(len(v))][:-1].reshape(H,W)
    if k<.35: a=np.repeat(a[:H//2],2,0) if rng.random()<.5 else np.repeat(a[H//2:],2,0)
    elif k<.65: a=np.concatenate([a[:,::2],b[:,::2]],1); return np.append(a.reshape(-1),rng.uniform(.9,1.6)).astype(np.float32)
    elif k<.8: a=a[::-1]
    else: yy,xx=np.mgrid[0:H,0:W]; a=(((xx-4.5)/rng.uniform(3.5,6))**2+((yy-6.5)/rng.uniform(5,8))**2<1).astype(float)
    return np.append(a.reshape(-1),rng.uniform(.4,1.1)).astype(np.float32)
missing=[d for d in range(10) if d not in by]
n=30000; Y=rng.integers(0,11,n)
if missing: Y=np.where(np.isin(Y,missing),10,Y); 
if missing:
    for d in missing: by[d]=by[next(iter(by))]
X=np.stack([junk() if y==10 else warp(by[y][rng.integers(len(by[y]))]) for y in Y])
S=[W*H+1,28,11]; P=[rng.normal(0,np.sqrt(2/S[0]),(S[0],S[1])),np.zeros(S[1]),rng.normal(0,.2,(S[1],S[2])),np.zeros(S[2])]; m=[p*0 for p in P]; v=[p*0 for p in P]; t=0
def fwd(X): h=np.maximum(0,X@P[0]+P[1]); o=h@P[2]+P[3]; o=o-o.max(1,keepdims=True); q=np.exp(o); return h,q/q.sum(1,keepdims=True)
E=14
for e in range(E):
    o=rng.permutation(n)
    for i in range(0,n,96):
        k=o[i:i+96]; x=X[k]; h,q=fwd(x); T=np.full_like(q,.03/11); T[np.arange(len(k)),Y[k]]+=.97; G=(q-T)/len(k); d=(G@P[2].T)*(h>0); g=[x.T@d,d.sum(0),h.T@G,G.sum(0)]; t+=1; lr=3e-3*(.5+.5*np.cos(np.pi*e/E))+2e-5
        for j in range(4): m[j]=.9*m[j]+.1*g[j]; v[j]=.999*v[j]+.001*g[j]**2; P[j]-=lr*(m[j]/(1-.9**t)/(np.sqrt(v[j]/(1-.999**t))+1e-8)+(3e-4*P[j] if j%2==0 else 0))
def ev(S,name):
    if not S: return
    q=fwd(np.array([a['v'] for a in S],np.float32))[1]; g=q.argmax(1); ok=g==np.array([a['d'] for a in S]); sure=q.max(1)>=.7; from collections import Counter
    print(f'{name}: {ok.sum()}/{len(S)} right, {(~ok&sure).sum()} wrong while sure; misses',Counter((a["src"],a["kind"],a["d"],int(b)) for a,b,k in zip(S,g,ok) if not k).most_common(8))
ev(te,'HELD-OUT '+','.join(HO)); ev(tr,'train')
if OUT:
    L=[]
    for p in P: s=float(np.abs(p).max()/127) if p.ndim==2 else 0; L.append(dict(shape=list(p.shape),scale=s,b64=base64.b64encode((np.round(p/s).astype(np.int8) if s else p.astype('<f4')).tobytes()).decode()))
    json.dump(dict(layers=L),open(OUT,'w')); print('wrote',OUT)
