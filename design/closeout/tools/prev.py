import sys,json;sys.path.insert(0,'.')
def dump(S):
    try:b=json.load(open('/tmp/p/canvas.json'))['boards']
    except:b={}
    for k,v in S.items(): b[k+'.dc.html']=dict(w=v[1],h=v[2]);open(f'/tmp/p/{k}.dc.html','w').write(v[4])
    json.dump({'boards':b},open('/tmp/p/canvas.json','w'))
