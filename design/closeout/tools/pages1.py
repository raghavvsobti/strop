from flow1 import *
a=start();ks=list(a);c=customer();cs=list(c)
PAGES=[("start","1 Sign in and set up",[("First open and sign in",{x:a[x] for x in ks[:8]}),("Staff: pick a chair, join a team",{x:a[x] for x in ks[8:10]}),("Owner: open a salon",{x:a[x] for x in ks[10:]})]),
("customer","2 Customer",[("Find and book",{x:c[x] for x in cs[:7]}),("Change plans",{x:c[x] for x in cs[7:12]}),("Visit day, pay, rate",{x:c[x] for x in cs[12:]})])]
