from flow2 import *
b=barber();o=owner();a=account();s=states();bk=list(b);ok=list(o);ak=list(a)
P=lambda d,ks:{x:d[x] for x in ks}
PAGES=[("barber","3 Barber",[("A day at the chair",P(b,["BarberToday","VisitCard","InChair","Charge","ChargeDone","MyClose"])),("Home visits, money, hours",P(b,["HomeRequest","OnTheWay","Earnings","MyHours","SoloRates"]))]),
("owner","4 Owner",[("Run the day",P(o,["OwnerToday","WalkIn","MonthPhone","TeamPhone"])),("Close the day",P(o,["CloseVisits","CloseCash","ClosePay","CloseSign","DayClosed"]))]),
("account","6 Account and sign out",[("Account",P(a,["Account","AccountBarber","AccountOwner","EditProfile","NotifySettings","Devices"])),("Leaving",P(a,["SignOut","SignOutStaff","SignedOut","Expired","DeleteAccount"]))]),
("states","7 When things go wrong",[("Empty, offline, taken, closed, loading, declined",s)])]
