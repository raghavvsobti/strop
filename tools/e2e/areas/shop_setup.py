from env import API, DB, OUT, WEB, ZONE
import json,urllib.request,subprocess,sys
A=API+"/v1"
def call(m,p,b=None,t=None,ok=True):
    r=urllib.request.Request(A+p,method=m,data=None if b is None else json.dumps(b).encode(),headers={**({"content-type":"application/json"} if b is not None else {}),**({"authorization":"Bearer "+t} if t else {})})
    try: return json.loads(urllib.request.urlopen(r).read() or b"null")
    except urllib.error.HTTPError as e:
        x=e.read().decode()
        if ok: print("ERR",m,p,x[:300])
        return json.loads(x) if x.startswith("{") else x
def login(ph,name=None):
    c=call("POST","/auth/otp/start",{"phone":ph})["devCode"]
    return call("POST","/auth/otp/verify",{"phone":ph,"code":c,**({"name":name} if name else {})})
def sql(q):
    subprocess.run(["psql",DB,"-qAt","-c",q],check=True)
S="/salons/halden"
if __name__=="__main__":
    sql("UPDATE opening_hours SET opens='05:00',closes='23:00' WHERE tenant_id=(SELECT id FROM tenant WHERE slug='halden');UPDATE shift SET starts='05:00',ends='23:00' WHERE tenant_id=(SELECT id FROM tenant WHERE slug='halden')")
    T={}
    T["owner"]=login("+15550100001"); o=T["owner"]["accessToken"]
    print(call("GET","/me",t=o)["memberships"])
    print(call("POST",S+"/access",{"name":"Dana Desk","phone":"+15550100031","role":"desk","grants":[]},o).get("people","?")[-1:])
    call("POST",S+"/access",{"name":"Ari Admin","phone":"+15550100032","role":"admin","grants":["closing","outreach"]},o)
    T["desk"]=login("+15550100031"); T["admin"]=login("+15550100032"); T["idris"]=login("+15550100011"); T["sam"]=login("+15550100021"); T["lena"]=login("+15550100022")
    json.dump(T,open(OUT+"tok.json","w"))
    import datetime
    sv={s["name"]:s["id"] for s in call("GET",S+"/services")["services"]}
    st={s["name"]:s["id"] for s in call("GET",S+"/staff")["staff"]}
    today=datetime.datetime.now(__import__("zoneinfo").ZoneInfo(ZONE)).date().isoformat()
    def walk(staff,name,svc,phone=None):
        return call("POST",S+"/walk-ins",{"staffId":st[staff],"serviceIds":[sv[svc]],"name":name,**({"phone":phone} if phone else {})},o)
    def pay(a,method,tip,**k):
        call("POST",S+f"/appointments/{a['id']}/start",{},o)
        q=call("POST",S+f"/appointments/{a['id']}/quote",{"tipMinor":tip},o)
        r=call("POST",S+f"/appointments/{a['id']}/checkout",{"tipMinor":tip,"tenders":[{"method":method,"amountMinor":q["dueMinor"]}]},o)
        return r
    # three paid visits, moved into the past so the chairs are free again
    for i,(s,n,v,m,tip) in enumerate([("Idris","Theo Lang","Cut","cash",700),("Tomas","Ben Ode","Cut + beard","card",900),("Kenji","Max Roy","Cut","cash",200)]):
        a=walk(s,n,v); pay(a,m,tip)
        sql(f"UPDATE appointment SET period=tstzrange(lower(period)-interval '80 min',upper(period)-interval '80 min','[)'),service_start=service_start-interval '80 min',service_end=service_end-interval '80 min' WHERE id='{a['id']}'")
    a=walk("Kenji","Finn Olsen","Cut"); call("POST",S+f"/appointments/{a['id']}/start",{},o)
    def book(who,staff,svc,idx,date=today):
        av=call("GET",S+f"/availability?date={date}&serviceIds={sv[svc]}&staff={st[staff]}")
        sl=av["options"][0]["slots"]; t=T[who]["accessToken"]
        h=call("POST",S+"/appointments",{"serviceIds":[sv[svc]],"staff":st[staff],"start":sl[idx],"idempotencyKey":f"k{who}{idx}{date}xx"},t)
        return call("POST",S+f"/appointments/{h['id']}/confirm",{},t)
    b1=book("sam","Idris","Cut",3); b2=book("lena","Tomas","Cut + beard",5)
    tm=(datetime.date.fromisoformat(today)+datetime.timedelta(days=1)).isoformat()
    book("lena","Idris","Cut",8,tm)
    for n,p,sf in [("Jay Moss","+15550100041","any"),("Amir Jaber",None,st["Rafael"])]:
        call("POST",S+"/line/shop",{"name":n,**({"phone":p} if p else {}),"serviceIds":[sv["Cut"]],"staff":sf},o)
    d=datetime.date.fromisoformat(today)+datetime.timedelta(days=12)
    call("POST",S+"/time-off",{"from":d.isoformat(),"to":(d+datetime.timedelta(days=2)).isoformat(),"kind":"leave"},T["idris"]["accessToken"])
    # one bad review to answer
    sql("SELECT set_config('app.tenant_id',(SELECT id::text FROM tenant WHERE slug='halden'),false);UPDATE review SET rating_service=2,comment='Good cut, but I waited 40 minutes past my time.' WHERE id=(SELECT id FROM review ORDER BY created_at DESC LIMIT 1); UPDATE app_user SET notify_prefs=notify_prefs||'{\"news\":true}' WHERE phone='+15550100021'")
    print("ok",[n["kind"] for n in call("GET",S+"/today",t=o)["needs"]])
