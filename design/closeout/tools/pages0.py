from brand import *
import pages1,pages2
B=brand();C=console()
ALL={}
for m in (pages1,pages2):
    for _,_,rows in m.PAGES:
        for _,d in rows: ALL.update(d)
ALL.update(C)
def short(f):
    t=ALL[f][0]
    if t.startswith("Account: "): return "Account"
    for p in ("Barber: ","Owner: ","Web: ","Account: "): t=t.replace(p,"") if not p=="Web: " else t.replace(p,"")+", web" if t.startswith(p) else t
    return t[0].upper()+t[1:]
def mapb():
    hd=["Arrive","Get ready","The visit","The money","Leave"]
    g=f'<div style="position: absolute; inset: 0; padding: 56px; box-sizing: border-box; display: flex; flex-direction: column; gap: 28px">{k.h("From first open to signed out",48)}<div style="flex: 1; display: grid; grid-template-columns: 120px repeat(5, minmax(0, 1fr)); grid-template-rows: auto repeat(3, auto); align-content: start">'
    g+='<span></span>'+"".join(f'<span style="padding: 0 0 12px 16px; font-size: 20px; font-weight: 680; border-bottom: 1.5px solid {L["i"]}">{x}</span>' for x in hd)
    for nm,cs in lifemap():
        g+=f'<span style="padding: 22px 0; font-size: 24px; {HD}; border-right: 5px double {L["l"]}; border-bottom: 1px solid {L["l"]}">{nm}</span>'
        for c in cs: g+=f'<div style="padding: 16px 12px 20px 16px; display: flex; flex-direction: column; border-bottom: 1px solid {L["l"]}">'+"".join(f'<a href="{f}.dc.html" style="min-height: 32px; display: flex; align-items: center; text-decoration: none; font-size: 16px; font-weight: 500">{short(f)}</a>' for f in c)+'</div>'
    return "Lifecycle map",1440,960,False,doc("Lifecycle map",L,g+'</div></div>',1440,960)
Bk=list(B)
TH={}
for T in (NIGHT,INK,CHALK,MOSS,CLAY):
    z=T["name"].replace(" ","")
    TH[f"Home{z}"]=salon_home(T,f"Home, {T['name']}")
TH2={f"Booked{T['name'].replace(' ','')}":confirmed(T,f"Booked, {T['name']}") for T in (NIGHT,INK,CHALK,MOSS,CLAY)}
BRAND=[("brand","Brand",[("The logo",{x:B[x] for x in Bk[:4]}),("Color, type, devices",{x:B[x] for x in Bk[4:]})]),("map","Lifecycle map",[("Every screen, in order",{"LifecycleMap":mapb()})])]
ck=list(C)
CONS=[("console","5 Web console",[("Sign in and run the day",{x:C[x] for x in ck[:4]}),("Know the business",{x:C[x] for x in ck[4:7]}),("Set the rules",{x:C[x] for x in ck[7:]})])]
THEM=[("themes","8 Salon themes",[("One app, each salon's own look",TH),("Booked, in each theme",TH2)])]
P2=pages2.PAGES
PAGES=BRAND+pages1.PAGES+P2[:2]+CONS+P2[2:]+THEM
