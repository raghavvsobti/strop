import re,glob
from rev3 import *
import rev1,rev2,rev3,pages1,pages2,pages0
V1="/home/claude/closeout/v1/"
def v1(f): return re_body(open(V1+f+".dc.html").read())
R1,R2_,R3,R4,R5,R6,R7,R8,R9,R10=rev1.r1(),rev1.r2(),rev1.r3(),rev1.r4(),rev1.r5(),rev2.r6(),rev2.r7(),rev2.r8(),rev3.r9(),rev2.r10()
NEW={};[NEW.update(x) for x in (R1,R2_,R3,R4,R5,R6,R7,R8,R9,R10)]
LIVE=rev3.live();TA,TB=rev3.themes()
def one(k_):
    for _,_,rows in pages1.PAGES+pages2.PAGES+pages0.CONS:
        for _,d in rows:
            if k_ in d: return d[k_]
cnt=[0]
def mini(src,w,h,lab,H=820):
    cnt[0]+=1;s=H/h
    if w*s>900: s=900/w
    src=re.sub(r'(id|for)="f-',lambda m:f'{m[1]}="m{cnt[0]}-',src).replace("min-height: 100vh",f"width: {w}px; height: {h}px; overflow: hidden");src=re.sub(r' id="look"','',src)
    return f'<figure style="margin: 0; display: flex; flex-direction: column; gap: 14px"><figcaption style="font-size: 20px; font-weight: 650">{lab}</figcaption><div data-bleed="1" style="width: {w*s:.0f}px; height: {h*s:.0f}px; overflow: hidden"><div data-bleed="1" style="width: {w}px; height: {h}px; transform: scale({s:.4f}); transform-origin: 0 0">{src}</div></div></figure>',w*s
def N_(f,lab=None): t=NEW.get(f) or LIVE.get(f) or one(f);return mini(re_body(t[4]),t[1],t[2],lab or "Now")
def O_(f,h=844,w=390): return mini(v1(f),w,h,"Version 1")
def rb(i,title,gap,fix,ms):
    W=520+sum(int(m[1])+44 for m in ms)+40
    bd=f'<main style="flex: 1; padding: 56px; box-sizing: border-box; display: flex; gap: 44px"><section style="flex: 0 0 396px; display: flex; flex-direction: column; gap: 22px"><span style="font-size: 190px; line-height: .78; {NUM}; color: {A}">{i}</span><h1 style="margin: 0; font-size: 44px; {HD}">{title}</h1><div style="flex: 1"></div><p style="margin: 0; font-size: 20px; line-height: 1.45"><strong>The gap.</strong> {gap}</p><p style="margin: 0; font-size: 20px; line-height: 1.45; border-top: 5px double {L["i"]}; padding-top: 20px"><strong>The fix.</strong> {fix}</p></section>'+"".join(m[0] for m in ms)+'</main>'
    return f"{i}. {title}",W,980,False,doc(f"Revision {i}: {title}",{**L,"g":L["r"]},bd,W,980,extra="table{border-collapse:collapse;width:100%}th{text-align:left;font-weight:600;font-size:14px}\n",fonts=rev3.ALLF.replace("&amp;display",  "&amp;family=IBM+Plex+Sans+Arabic:wght@400;600;700&amp;display"))
REV={
"Rev01":rb(1,"One tap for regulars","A returning customer went through four screens to book the cut he always gets.","Home opens with his usual, at the next time his barber is free. A first visit still starts with the barbers. The number is asked only after a time is held.",[O_("SalonHome"),N_("SalonHome"),N_("HomeFirst","Now, first visit")]),
"Rev02":rb(2,"Walk-ins and full days","Walk-ins were one form at the desk. A full day was a dead end.","Join the line from the street and wait anywhere. On a full day, a waitlist offers the first place that opens. The barber sees booked and walk-in as one list.",[O_("WalkIn"),N_("InLine","Now, in the line"),N_("SpotOpened","Now, a place opened"),N_("BarberNext","Now, the barber")]),
"Rev03":rb(3,"The cut is remembered","The barber had one line of notes. A new barber had to guess.","Every cut is drawn as a comb, from neck to top, with guard numbers, photos and skin notes. The customer owns the card.",[O_("VisitCard"),N_("VisitCard"),N_("CutCard","Now, the customer's card")]),
"Rev04":rb(4,"Reasons to come back","Nothing paid in advance, and one person per booking.","Monthly plans and packs of five, two chairs at the same time for a parent and child, and gift cards by text.",[N_("Plans"),N_("GroupBook"),N_("GiftCard")]),
"Rev05":rb(5,"What needs you, first","The owner saw a total. Empty chairs and bad reviews stayed hidden.","Today opens with three things to act on, next to how the day compares. Empty hours turn into a text to the regulars who are due.",[O_("OwnerToday"),N_("OwnerToday"),N_("FillGaps","Now, tomorrow's gaps")]),
"Rev06":rb(6,"Every way money moves","One way to pay barbers. No products, refunds, plans or split payments.","Checkout takes products, gift cards and plans together. Each barber can be on a share, chair rent or a wage. Refunds say whose share pays.",[O_("Charge"),N_("Checkout"),N_("ConsolePay","Now, pay deals")]),
"Rev07":rb(7,"Fair to the barber","Evaluation was a rating and two percentages, seen only by the owner.","Twelve weeks next to the salon's middle, what to talk about, and what was agreed. The barber sees the same page.",[O_("TeamPhone"),N_("BarberGrowth","Now, the barber"),N_("ConsoleBarber","Now, the owner")]),
"Rev08":rb(8,"Out of the phone, into the shop","Nothing for the door, the wall or a wrist.","A tablet to check in, a wall screen that shows who is next, and lock screen, watch and home screen views.",[N_("Kiosk","Now, tablet at the door"),N_("LineScreen","Now, screen on the wall")]),
"Rev09":rb(9,"Four salons, four apps","Themes changed the color. Every salon still had the same app.","Five layouts and ten themes. Four new themes bring their own typefaces and corners. A beauty salon starts with services, a solo barber with one time.",[O_("HomeInk"),N_("ChairsHome","Now, Chairs"),N_("BoardHome","Now, Board"),N_("PosterHome","Now, Poster"),N_("MenuHome","Now, Menu")]),
"Rev10":rb(10,"For everyone, everywhere","English only, one text size, and a barber alone in a stranger's home.","Arabic from right to left with a tax receipt, a bigger text mode, and a safety check on home visits. Customers can be brought over from an old app.",[N_("ArHome","Now, Arabic"),N_("ArReceipt","Now, tax receipt"),N_("BigText","Now, bigger text"),N_("HomeSafe","Now, home visit safety")]),
}
RVW=[("Customer","Four screens to book the usual cut",1),("Customer","No walk-in line, no waitlist on a full day",2),("Barber","No record of the cut, only a note",3),("Customer","No plans, packs, gift cards or family booking",4),("Owner","A total, but nothing to act on",5),("Owner","No chair rent, wage, products or refunds",6),("Barber","Rated by the owner without seeing why",7),("Owner","No admin or front desk permissions",7),("Shop","Nothing for the door or the wall",8),("Salon","Every salon had the same layout",9),("Everyone","English only, one text size, no safety on home visits",10)]
def review():
    r="".join(f'<div style="display: flex; align-items: center; min-height: 62px; border-bottom: 1px solid {L["l"]}; font-size: 22px"><span style="flex: 0 0 170px; color: {L["m"]}">{a}</span><span style="flex: 1; font-weight: 600">{b}</span><a href="Rev{c_:02d}.dc.html" style="display: flex; align-items: baseline; gap: 12px; text-decoration: none; color: {A}; font-weight: 600; font-size: 18px">Revision<span style="font-size: 40px; line-height: 1; {NUM}; width: 40px; text-align: end">{c_}</span></a></div>' for a,b,c_ in RVW)
    return "What version 1 was missing",1280,980,False,doc("What version 1 was missing",L,f'<main style="flex: 1; padding: 56px; box-sizing: border-box; display: flex; flex-direction: column; gap: 28px"><h1 style="margin: 0; font-size: 64px; {HD}">What version 1 was missing</h1><div style="border-top: 2px solid {L["i"]}">{r}</div></main>',1280,980)
LAN=[("Customer",[["Welcome","FindSalon","HomeFirst","HoldPhone","Code","ArHome","BigText"],["SalonHome","JoinLine","Service","GroupBook","HomeAddress","Time","Waitlist","SpotOpened"],["Booked","VisitDetail","Move","Cancel","InLine","DayOf"],["PayTip","Rate","Receipt","CutCard","Plans","GiftCard"],["Account","Devices","SignOut","SignedOut"]]),
 ("Barber",[["Phone","Code","ChooseRole","Invite"],["BarberToday","BarberNext","MyHours","SoloRates","DueList"],["VisitCard","InChair","HomeRequest","OnTheWay","HomeSafe"],["Checkout","ChargeDone","CutSave","Earnings","BarberGrowth","MyClose"],["AccountBarber","SignOutStaff","SignedOut"]]),
 ("Owner",[["OpenKind","OpenBasics","OpenHours","OpenPrices","OpenImport","OpenReady"],["OwnerToday","ConsoleDay","WalkIn","FillGaps","ConsoleGrow"],["TeamPhone","ConsoleBarber","ReviewReply","ConsoleReviews","ConsoleRules","ConsoleAccess","ConsoleLook"],["CloseVisits","CloseCash","ClosePay","CloseSign","DayClosed","Reopen","Refund","ConsolePay","ConsoleStock","ConsoleIncome"],["AccountOwner","SignOut","SignedOut"]])]
BASE={}
for _,_,rows in pages1.PAGES+pages2.PAGES+pages0.CONS:
    for _,d in rows: BASE.update(d)
ALL={**BASE,**NEW,**LIVE}
pages0.ALL.clear();pages0.ALL.update(ALL)
import brand;pages0.lifemap=lambda:LAN
MP=pages0.mapb();MP=(MP[0],1440,1240,False,MP[4].replace("height: 960px",'height: 1240px').replace('"height":960','"height":1240'))
G=lambda *ks:{x:ALL[x] for x in ks}
PAGES=[pages0.BRAND[0],("revisions","10 revisions",[("The review",{"Review":review()}),("Ten passes, each on top of the last",{x:REV[x] for x in list(REV)[:5]}),("",{x:REV[x] for x in list(REV)[5:]})]),("map","Lifecycle map",[("Every screen, in order",{"LifecycleMap":MP})]),
("start","1 Sign in and set up",[("First open and sign in",G("Splash","Welcome","FindSalon","HoldPhone","Phone","Code","CodeWrong","Name","Notify")),("Staff: pick a chair, join a team",G("ChooseRole","Invite")),("Owner: open a salon",G("OpenKind","OpenBasics","OpenHours","OpenPrices","OpenImport","OpenReady"))]),
("customer","2 Customer",[("Home and booking",G("SalonHome","HomeFirst","BarberProfile","Service","HomeAddress","Time","Confirm","Booked")),("Walk in, wait, bring others",G("JoinLine","InLine","Waitlist","SpotOpened","GroupBook")),("Change plans",G("Visits","VisitDetail","Move","Cancel","Cancelled")),("Visit day, pay, remember",G("DayOf","PayTip","Rate","Receipt","CutCard","Plans","GiftCard"))]),
("barber","3 Barber",[("A day at the chair",G("BarberToday","BarberNext","VisitCard","InChair","Charge","Checkout","ChargeDone","CutSave","MyClose")),("Home visits",G("HomeRequest","OnTheWay","HomeSafe")),("Money, growth, hours",G("Earnings","BarberGrowth","DueList","MyHours","SoloRates"))]),
("owner","4 Owner",[("Run the day",G("OwnerToday","FillGaps","ReviewReply","WalkIn","MonthPhone","TeamPhone")),("Close the day",G("CloseVisits","CloseCash","ClosePay","CloseSign","DayClosed","Reopen","Refund"))]),
("console","5 Web console",[("Run the day",G("WebSignIn","ConsoleDay","ConsoleGrow","ConsoleClose","ConsoleClosed")),("People and money",G("ConsoleIncome","ConsoleTeam","ConsoleBarber","ConsolePay","ConsoleReviews")),("Set it up your way",G("ConsoleLook","ConsoleServices","ConsoleStock","ConsoleRules","ConsoleAccess","PlatformSalons"))]),
("shop","6 In the shop",[("Door, wall, wrist",G("Kiosk","LineScreen","Glance"))]),
("looks","7 Layouts and themes",[("Chairs, for North Street Chairs",G("ChairsHome","ChairsTime","ChairsBooked")),("Board, for Room Barbers",G("BoardHome","BoardTime","BoardBooked")),("Poster, for Idris Cuts",G("PosterHome","PosterTime","PosterBooked")),("Menu, for Alma",G("MenuHome","MenuTime","MenuBooked")),("One home screen in nine more themes",TA),("Booked, in nine more themes",TB)]),
("everyone","8 For everyone",[("Arabic, right to left",G("ArHome","ArTime","ArReceipt")),("Bigger text",G("BigText"))])]+pages2.PAGES[2:]
PAGES=[(a,{"account":"9 Account and sign out","states":"10 When things go wrong"}.get(a,b),c) for a,b,c in PAGES]
