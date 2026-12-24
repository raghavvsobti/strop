"""Logo files: SVG masters plus PNG sizes."""
from kit import *
import os,subprocess,re,shutil
O="/home/claude/closeout/logo";shutil.rmtree(O,ignore_errors=True)
for d in("svg","png","app-icons"): os.makedirs(f"{O}/{d}")
def sv(name,x): 
    x=re.sub(r' style="[^"]*"','',x).replace("<svg ",'<svg xmlns="http://www.w3.org/2000/svg" ',1);open(f"{O}/svg/{name}.svg","w").write(x)
V={"color":(LEDGER["i"],LEDGER["a"]),"on-dark":(NIGHT["i"],NIGHT["a"]),"on-blue":(LEDGER["g"],LEDGER["i"]),"black":("#000","#000"),"white":("#fff","#fff")}
for v,(i,a) in V.items():
    sv(f"closeout-mark-{v}",msvg(960,i,a,label="Closeout"));sv(f"closeout-lockup-{v}",lockup(320,i,a));sv(f"closeout-stacked-{v}",lockup(480,i,a,True));sv(f"closeout-wordmark-{v}",wsvg(240,i,label="Closeout"))
sv("closeout-mark-small",msvg(96,LEDGER["i"],LEDGER["a"],True,label="Closeout"))
for f in os.listdir(O+"/svg"): subprocess.run(["rsvg-convert","-o",f"{O}/png/{f[:-4]}.png",f"{O}/svg/{f}"],check=True)
def icon(name,px,bg,i,a,sc=.6,small=False):
    s,sl=mark(small);o=(1-sc)/2*96
    b=f'<rect width="96" height="96" fill="{bg}"/>' if bg else ""
    x=f'<svg xmlns="http://www.w3.org/2000/svg" width="{px}" height="{px}" viewBox="0 0 96 96">{b}<g transform="translate({o} {o}) scale({sc})"><path fill="{i}" d="{s}"/><path fill="{a}" d="{sl}"/></g></svg>'
    open("/tmp/i.svg","w").write(x);subprocess.run(["rsvg-convert","-o",f"{O}/app-icons/{name}.png","/tmp/i.svg"],check=True)
L=LEDGER;N=NIGHT
icon("ios-1024",1024,L["a"],L["g"],L["i"]);icon("ios-dark-1024",1024,None,N["i"],N["a"]);icon("ios-tinted-1024",1024,None,"#F2F2F2","#A8A8A8")
icon("android-foreground-1024",1024,None,L["g"],L["i"],.42);icon("android-monochrome-1024",1024,None,"#fff","#fff",.42);icon("play-store-512",512,L["a"],L["g"],L["i"])
icon("splash-1024",1024,None,L["g"],L["i"],.5);icon("notification-96",96,None,"#fff","#fff",.9)
for p in (48,32,16): icon(f"favicon-{p}",p,None,L["i"],L["a"],1,p<=24)
open(O+"/README.txt","w").write(f"Closeout logo files\n\nsvg        Masters. Use these first.\npng        The same logos as PNG with clear backgrounds.\napp-icons  iPhone, Android, splash, notification and browser tab icons.\n\nAndroid icon background color: {L['a']}\nPage {L['g']}  Ink {L['i']}  Pen blue {L['a']}  Night page {N['g']}  Night blue {N['a']}\nTypeface: Archivo (Google Fonts, open licence).\nBelow 24 px use closeout-mark-small.\n")
os.chdir("/home/claude/closeout");shutil.make_archive("Closeout-logo-files","zip","logo")
