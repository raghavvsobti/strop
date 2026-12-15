import sys,re
from html.parser import HTMLParser
VOID={'meta','link','br','input','img','hr','path','line','circle','rect','source'}
class P(HTMLParser):
    def __init__(s):
        super().__init__(); s.st=[]; s.err=[]
    def handle_starttag(s,t,a):
        if t not in VOID: s.st.append((t,s.getpos()))
    def handle_startendtag(s,t,a): pass
    def handle_endtag(s,t):
        if t in VOID: return
        if not s.st: s.err.append(('extra',t,s.getpos())); return
        if s.st[-1][0]!=t: s.err.append(('mismatch',t,s.st[-1],s.getpos()))
        else: s.st.pop()
for f in sys.argv[1:]:
    src=open(f).read()
    p=P(); p.feed(src)
    print(f, 'errors:',p.err[:5],'open:',p.st[:5])
    js=src.split('data-dc-script')[1].split('>',1)[1].rsplit('</script>',1)[0]
    open('/tmp/x.js','w').write(js+'\nclass DCLogic{};')
