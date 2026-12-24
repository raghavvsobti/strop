import { formatMoney } from "@strop/domain";
import { useMemo } from "react";
import { clock, inZone } from "../state/time";
import { type Language, useLanguage } from "./language";

/** Every word on the customer's screens, in English and Arabic. Figures stay 0 to 9 in both. */

const EN = {
  days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
  daysShort: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  months: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  monthsShort: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  am: "AM",
  pm: "PM",
};
const AR: typeof EN = {
  days: ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"],
  daysShort: ["اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت", "أحد"],
  months: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
  monthsShort: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
  am: "ص",
  pm: "م",
};
const LOCAL_SIGNS: Record<string, string> = { AED: "د.إ", SAR: "ر.س", QAR: "ر.ق", KWD: "د.ك", BHD: "د.ب", OMR: "ر.ع", EGP: "ج.م", JOD: "د.أ" };

const en1 = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Arabic counts change the word: one, two, 3 to 10, 11 and up. */
const ar1 = (n: number, one: string, two: string, few: string, many: string) =>
  n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${n} ${few}` : `${n} ${many}`;
const ORD = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const ORD_AR = ["", "الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة", "السادسة", "السابعة", "الثامنة", "التاسعة", "العاشرة"];
/** Text for a map, a calendar or a message: without the marks that only order it on screen. */
export const plain = (s: string) => s.replace(/[\u2066-\u2069]/g, "");
export const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/** "Halden Barber Co." already ends the sentence. */
const stop = (s: string) => (/[.]\u2069?$/.test(s) ? s : `${s}.`);
/** "Today" is written small inside a sentence. Names of days are not. */
const low = (d: string) => (/^To/.test(d) ? d.toLowerCase() : d);
/** Keeps an Arabic phrase in its own order inside a left-to-right figure. */
const rl = (s: string) => `\u2067${s}\u2069`;
const minEn = (n: number) => en1(n, "minute", "minutes");
const minAr = (n: number) => ar1(n, "دقيقة واحدة", "دقيقتان", "دقائق", "دقيقة");
/** "25 min", "4 h 40", "2 h" */
const spanEn = (n: number) => (n < 60 ? `${n} min` : n % 60 ? `${Math.floor(n / 60)} h ${n % 60}` : `${n / 60} h`);
const spanAr = (n: number) => rl(n < 60 ? `${n} د` : n % 60 ? `${Math.floor(n / 60)} س ${n % 60} د` : `${n / 60} س`);
const hourAr = (n: number) => ar1(n, "ساعة", "ساعتين", "ساعات", "ساعة");
const pplAr = (n: number) => ar1(n, "شخص واحد", "شخصان", "أشخاص", "شخصًا");

const en = {
  otherLanguage: "العربية",
  home: "Home", visits: "Visits", account: "Account", tryAgain: "Try again",
  today: "Today", tomorrow: "Tomorrow", wentWrong: "Something went wrong. Try again.",
  minutes: minEn, min: (n: number) => `${n} min`,
  span: spanEn,
  from: (x: string) => `from ${x}`, range: (a: string, b: string) => `${a} to ${b}`,
  withWho: (what: string, who: string) => `${what} with ${who}`,
  any: "Any", anyone: "Any barber",
  openUntil: (x: string) => `Open until ${x}`, opensAt: (x: string) => `Opens at ${x}`, closedToday: "Closed for today",
  // home
  same: "Same as last time?", bookIt: "Book it", yourUsual: (who: string) => `Your usual, with ${who}`,
  noUsualTimes: (who: string) => `${who} has no open time in the next two weeks.`, anotherTime: "Another time",
  paysAfter: "You pay at the shop, after the visit.",
  walkIn: (ahead: number) => (ahead === 0 ? "Walk in now, nobody ahead" : `Walk in now, ${ahead} ahead`), chairBy: (x: string) => `In the chair by about ${x}`,
  youAreInLine: (n: number) => `You are ${nth(n)} in line`,
  somethingElse: "Something else", allServices: "All services", bringFamily: "Bring family", atMyPlace: "At my place", atSalon: "At the salon",
  nextVisit: "Your next visit", seeVisit: "See the visit", spotOpen: (d: string) => `${d} opened up`,
  nextFree: "Next free chair", freeWho: (who: string, day: string) => `${who}, ${low(day)}`, tallToday: "Tall strokes are open.",
  barbers: "Barbers", bookChair: "Book a chair", walkInShort: "Walk in", noTimesSoon: "No open times in the next days",
  closedOn: (d: string) => `Closed on ${d}s.`, openNext: (d: string, x: string) => `Open ${d} at ${x}.`, stillOpen: (d: string, n: number) => `${d} still has ${en1(n, "open time", "open times")}.`, bookFor: (d: string) => `Book for ${d}`,
  freeFirst: (d: string) => `Free first, ${low(d)}`, nextFreeShort: (d: string) => `Next free, ${low(d)}`, anyoneNow: "Anyone, walk in now",
  nextChairs: "Next chairs", pickDay: "Pick a day", inMin: (x: string) => `in ${x}`,
  iAmFree: "My next free chair is at", iCanCome: "I can be at yours at", posterWith: (who: string) => `Next free with ${who}`, posterLine: (d: string, what: string, price: string) => `${d}. ${what}, ${price}.`,
  posterHomeLine: (d: string, what: string, price: string, fee: string) => `${d}. ${what}, ${price}, plus ${fee} to come to you.`, otherTimes: "Other times", anotherDay: "Another day",
  yesCome: (x: string) => `Yes, come at ${x}`, yesBook: (x: string) => `Hold ${x}`, prices: "Prices", myCuts: "My cuts", callMe: "Call me", callSalon: (n: string) => `Call ${n}`,
  extras: "Extras", services: "Services", bookMore: "Book more than one", packs: "Packs", yourCut: "Your cut",
  // service
  whatDoing: "What are we doing?", add: "Add", who: "Who", pickTime: "Pick a time", pickService: "Pick a service", needsMain: (x: string) => `${x} goes with a cut. Pick one above.`,
  doesNotOffer: "Does not do this", noService: "This salon has no services yet.",
  whereCome: "Where should he come?", address: "Address", addressHint: "Street, number, flat", forDoor: "For the door", doorHint: "Only your barber sees this.",
  useLocation: "Use where I am now", locationSet: "Place found. Set it again", findPlace: "Find this address", locationWhy: "We need the place on the map to see who can reach you.",
  locationDenied: "Location is off. Allow it for this app, then try again.", notFound: "We could not find this address. Add the street number and the city.",
  total: "Total", answersIn: "Your barber accepts or declines. You pay nothing if he declines.",
  // time
  when: "When?", moveWhen: "Move to when?", hint: "Tall strokes are open. The bright ones are yours. Tap a day or a time.", morning: "Morning", afternoon: "Afternoon", evening: "Evening",
  hold: (x: string) => `Hold ${x}`, tapTime: "Tap a time", sameSame: "Same barber, same price.", moveTo: (d: string, x: string) => `Move to ${d} ${x}`, closed: "closed", taken: "taken",
  dayFull: (d: string) => `${d} is full`, joinWaitlist: "Join the waitlist", fullWaitlist: "Full, join the waitlist", nothingLeft: (d: string) => `No open times left on ${d}.`, noBarberThere: "No barber visits this address. Try the salon instead.",
  someoneQuicker: "Someone was quicker", wentWhile: (x: string) => `${x} went while you were choosing. These are the closest.`, wentNone: (x: string) => `${x} went while you were choosing.`, minEarlier: (n: number) => `${minEn(n)} earlier`, minLater: (n: number) => `${minEn(n)} later`, sameOther: "Same time, other chair", seeAll: "See all times",
  sideBySide: (d: string) => `${d}, side by side`, whoAt: (who: string, x: string) => `${who} at ${x}`, tapDrag: "Tap a time", takenBlock: "Taken", openBlock: (a: string, b: string) => `Open, ${a} to ${b}`, you: (n: number) => `You, ${minEn(n)}`,
  whichDay: "Which day?", dayAt: (d: string, x: string) => `${d} at ${x}`, bookDay: (d: string, x: string) => `Hold ${d} ${x}`, combLabel: (d: string, n: number) => `${d} by quarter hour, ${en1(n, "open time", "open times")}`, noServicePicked: "Pick a service first.",
  // confirm
  right: "Right so far?", doneBy: (d: string, x: string) => `${d}, done by ${x}`, change: "Change", payAfter: "Pay after the visit", atShop: "You pay at the shop, cash or card. The app does not take payments.", atDoor: "You pay your barber after the visit. The app does not take payments.",
  callout: "Travel to you", bookWith: (x: string, who: string) => `Book ${x} with ${who}`, sendRequest: (who: string) => `Ask ${who} to come`, heldFor: (x: string) => `Held for you for ${x}`,
  holdOver: "The hold ran out", holdOverText: (x: string) => `We kept ${x} for five minutes and then let it go. It may still be open.`, pickAgain: "Pick the time again", alreadyBooked: "This one is not waiting any more", homeAfter: (who: string) => `${who} answers your request, and gets your address only after he accepts.`,
  bookAll: (n: number) => (n === 2 ? "Book both chairs" : `Book ${n} chairs`),
  freeUntil: (x: string, d: string) => `Free to move or cancel until ${x} on ${d}.`, thenFee: (n: string, fee: string) => `After that ${n} charges ${fee} if you cancel.`, thenNoMove: "After that you can still cancel, but not move it here.",
  insideFee: (h: number, n: string, fee: string) => `It starts in less than ${en1(h, "hour", "hours")}. ${n} charges ${fee} if you cancel.`, insideFree: (h: number) => `It starts in less than ${en1(h, "hour", "hours")}, so it cannot be moved here. Cancelling is still free.`, freeAlways: "Free to cancel until it starts.",
  // booked
  seeYou: (d: string) => `See you ${low(d)}`, waitingFor: (who: string) => `Waiting for ${who}`, answersBy: (who: string, x: string) => `${who} answers by ${x}. If he cannot come, the time is let go and you pay nothing.`,
  visitCount: (n: number, name: string) => `Your ${ORD[n] ?? nth(n)} visit to ${stop(name)}`, closesFive: "This one closes a five.", nextCloses: "The next one closes a five.",
  addCalendar: "Add to calendar", moveOrCancel: "Move or cancel", hasYou: (who: string) => `${who} has you`, onBoard: "You are on the board", sitAt: "Sit down at", barber: "Barber", upAt: "Up at", lookingForward: (who: string) => `${who} is looking forward to seeing you on`, sendFriend: "Send to a friend", seeYouName: (d: string, n: string) => `See you ${low(d)}, ${n}.`,
  // visits
  yourVisits: "Your visits", next: "Next", before: "Before", youRated: (n: number) => `You rated it ${n}`, notRated: "Not rated yet", rate: "Rate", countAt: (n: string) => `Count at ${n}`, moreClose: (n: number) => (n === 0 ? "That closes a five." : n === 1 ? "One more visit closes the five." : `${["", "", "Two", "Three", "Four"][n]} more visits close the five.`), ofFive: (n: number) => `${n} of 5`,
  nothingYet: "Nothing on the sheet yet", firstStroke: "Your first visit draws the first stroke.", signInVisits: "Sign in to see your visits", signInText: "Your phone number is enough.", signIn: "Sign in",
  noConnection: (x: string) => `No connection. Saved copy from ${x}.`, savedNote: "It may have changed. Move and cancel work again when you are back online.", waitlisted: "On the waitlist", cancelled: "Cancelled", noShow: "Missed", declined: "He could not come", expired: "Not booked", requested: (who: string) => `Waiting for ${who}`, inChair: "In the chair", forGuest: (n: string) => `For ${n}`,
  // detail
  openMaps: "Open in maps", noteFor: (who: string) => `Note for ${who}`, noteHint: "What should he know?", saveNote: "Save note", noteSaved: "Saved", moveVisit: "Move this visit", cancelVisit: "Cancel visit", detailDur: (what: string, n: number) => `${what}, ${minEn(n)}`,
  minutesToChair: (n: number): string => (n === 1 ? "minute to your chair" : "minutes to your chair"), minutesToDoor: (n: number): string => (n === 1 ? "minute until he comes" : "minutes until he comes"), startingNow: "It is your time", redLine: "The red line is now.",
  onMyWay: "I am on my way", iWillBe: "Yes, I am coming", knows: (who: string) => `${who} knows you are coming.`, late: "Running late? Call the salon",
  inTheChair: "In the chair", checkedIn: "You are checked in", takeSeat: (who: string) => `Take a seat. ${who} calls you.`, payHere: "Pay at the shop when you are done", payHereText: "Cash or card, at the desk. The app does not take payments. You choose the tip there.",
  doneTitle: "Done", feeDue: (x: string) => `A fee of ${x} applies to this visit. You pay it at the shop.`, rateVisit: (who: string) => `How was ${who}?`, bookAgain: "Book this again", notPaid: "Not settled yet. You pay at the shop.",
  missedText: "The salon marked this one as missed.", declinedText: (who: string) => `${who} could not take this visit. You pay nothing.`, expiredText: "This time was let go before it was booked.", finishBooking: "Finish booking",
  // cancel
  cancelQ: (d: string, x: string) => `Cancel ${low(d)} ${x}?`, itIsFree: (x: string, d: string) => `It is free until ${x} on ${d}.`, getsBack: (who: string) => `${who} gets the time back right away.`, preferDay: "Prefer another day?", moveInstead: "Move it instead", keep: "Keep my visit", cancelIt: "Cancel it", cancelPay: (x: string) => `Cancel and pay ${x}`, feeNow: (fee: string, n: string) => `It is late to cancel, so ${n} charges ${fee}. You pay it at the shop.`, cancelRequest: "He has not answered yet, so it costs nothing.",
  cancelledFree: "Cancelled, no charge", cancelledFee: (x: string) => `Cancelled, ${x} to pay`, hasBack: (who: string) => `${who} has the time back.`, countStays: (n: string, c: number) => `Your count at ${n} stays at ${c}.`, bookAnother: "Book another time", backTo: (n: string) => `Back to ${n}`,
  // rate
  rateWords: ["", "Not right", "Some of it", "Fine", "Nearly there", "Exactly right"], cut: "Cut", beard: "Beard", service: "Service", anythingToSay: "Anything to say?", whatChange: (who: string) => `What should ${who} change?`, bothRead: (who: string) => `${who} and the owner read this. It can show on his page with your first name.`, send: "Send", thanks: "Thank you", ratedAlready: "You rated this visit.",
  // receipt
  receipt: "Receipt", paidBy: (x: string) => `Paid by ${x}`, methods: { cash: "cash", card: "card", transfer: "transfer", other: "other", gift_card: "gift card", mixed: "more than one way" } as Record<string, string>, taxIn: (l: string, p: number) => `${l} ${p}%, included`, taxNo: "Tax number", receiptNo: (n: string) => `Receipt ${n}`, refunded: "Refunded", visitNo: (n: number) => `Visit ${n}.`, moreCloses: (n: number) => (n === 0 ? "That closes a five." : n === 1 ? "One more closes the five." : `${n} more close the five.`), bookNext: "Book the next one", shareReceipt: "Share receipt", noReceipt: "The receipt is ready once the visit is paid at the shop.", line: {} as Record<string, string>, simplified: "",
  // cut
  share: "Share", savedBy: (who: string, d: string) => `Saved by ${who} on ${d}`, neck: "Neck", sides: "Sides", top: "Top", mm: (x: string) => `${x} mm`, bookCut: "Book this cut again", noCut: "No cut saved yet", noCutText: "After a visit your barber can save the lengths here, so any barber can repeat them.", olderCuts: "Before", copied: "Copied. Paste it where you want.",
  // packs
  comeOften: "Come often? Pay less.", yourPacks: "Your packs", leftOf: (l: number, n: number) => `${l} of ${n} left`, useBy: (d: string) => `Use by ${d}`, once: (days: number) => (days >= 360 ? "once, use them within a year" : `once, use them within ${en1(days, "day", "days")}`), each: (a: string, b: string) => `${a} a visit, not ${b}`, eachOnly: (a: string) => `${a} a visit`, buyAtShop: "Packs are sold at the shop. Ask when you pay.", giftAtShop: "Gift cards are sold at the shop too, and used when paying there.", noPacks: "No packs here yet", noPacksText: "This salon does not sell packs.",
  // line
  joinLine: "Join the line", minutesAbout: "minutes, about", aboutThen: (x: string) => `about, a wait of ${x}`, peopleAhead: (n: number): string => (n === 1 ? "person ahead" : "people ahead"), whoseChair: "Whose chair?", firstFree: "First free chair", aheadOf: (n: number) => (n === 0 ? "Nobody ahead of you" : `${n} ahead of you`), waitAnywhere: "Wait anywhere. We text you when one person is left.", holdPlace: "Hold my place", lineClosed: "The line is closed", lineClosedText: "Nobody can take a walk-in right now. You can still book a time.", inLine: (n: number) => (n === 0 ? "in line. A chair is free." : `in line. About ${n > 90 ? spanEn(n) : minEn(n)}.`), brightYou: "The dark strokes are ahead of you. The bright one is you.", lineSub: (s: string, w: string) => `${s}, ${w}`, amAtDoor: "I am at the door", atDoorDone: "The shop knows you are here.", letOne: "Let one go first", leaveLine: "Leave the line", leaveQ: "Leave the line? You lose your place.", stay: "Stay in line", leftLine: "You left the line", seated: (who: string) => `${who} is ready for you`, seatedText: "Go to the chair.", skipped: "You were passed over", skippedText: "Your turn came and you were not there. You can join again.", joinAgain: "Join again", expectedTitle: "In the chair",
  // waitlist
  waitTitle: (d: string) => `Wait for ${d}`, peopleCancel: "People do cancel. Say when you could come and we text you, first come, first served.", iCouldCome: "I could come", win: { morning: "Morning", midday: "Midday", afternoon: "Afternoon", evening: "Evening", any: "Any time" } as Record<string, string>, winSpan: (a: string, b: string) => `${a} to ${b}`, anotherFine: "Another barber is fine", putMe: "Put me on the list", seeInstead: (d: string) => `See ${d} instead`, onList: (d: string) => `You are on the list for ${d}`, aheadList: (n: number) => (n === 0 ? "You are first on the list." : `${en1(n, "person is", "people are")} ahead of you.`), leaveList: "Leave the list", weText: "We text you when a time opens. Then you have 15 minutes to take it.", yoursFor: (n: number) => `Yours for ${n} more ${n === 1 ? "minute" : "minutes"}, then the next person gets it.`, withDone: (who: string, what: string, x: string) => `With ${who}, ${what}, done by ${x}`, take: (x: string) => `Take ${x}`, pass: "Pass, keep me on the list",
  // group
  whoComing: "Who is coming?", you2: "You", addSomeone: "Add someone", remove: "Remove", done: "Done", together: "Together or one after the other?", sameTime: "Same time", backToBack: "Back to back", noGroup: "No time that day fits everyone. Try another day.", groupSeat: (n: string, x: string) => `${n} done ${x}`, holdChairs: (n: number, together: boolean) => (!together ? `Hold ${n} times` : n === 2 ? "Hold both chairs" : `Hold ${n} chairs`), groupName: "Their name", and: " and ", comma: ", ", twoPlus: "Add at least one more person.",
  // barber
  ratings: "Ratings", fromVisits: (n: number) => `From ${en1(n, "visit", "visits")}.`, ratingsLater: (n: number) => `Ratings show after five reviews.${n ? ` ${n} so far.` : ""}`, lastReviews: "Last reviews", bookWho: (who: string) => `Book ${who}`, homeWithin: (km: number, fee: string) => `Comes to you within ${km} km. Travel ${fee}.`, replied: (who: string) => `${who} answered`,
  noSalon: "No salon here",
};
export type Words = typeof en;

const ar: Words = {
  otherLanguage: "English",
  home: "الرئيسية", visits: "زياراتي", account: "حسابي", tryAgain: "حاول مرة أخرى",
  today: "اليوم", tomorrow: "غدًا", wentWrong: "حدث خطأ. حاول مرة أخرى.",
  minutes: minAr, min: (n) => rl(`${n} د`),
  span: spanAr,
  from: (x) => rl(`من ${x}`), range: (a, b) => rl(`${a} إلى ${b}`),
  withWho: (what, who) => `${what} مع ${who}`,
  any: "أي", anyone: "أي حلاق",
  openUntil: (x) => `مفتوح حتى ${x}`, opensAt: (x) => `يفتح ${x}`, closedToday: "مغلق اليوم",
  same: "مثل المرة السابقة؟", bookIt: "احجز الآن", yourUsual: (who) => `المعتاد، مع ${who}`,
  noUsualTimes: (who) => `لا يوجد وقت متاح مع ${who} خلال أسبوعين.`, anotherTime: "وقت آخر",
  paysAfter: "الدفع في الصالون بعد الزيارة.",
  walkIn: (n) => (n === 0 ? "بدون حجز، لا أحد أمامك" : `بدون حجز، أمامك ${pplAr(n)}`), chairBy: (x) => `دورك نحو الساعة ${x}`,
  youAreInLine: (n) => `أنت رقم ${n} في الدور`,
  somethingElse: "خدمات أخرى", allServices: "كل الخدمات", bringFamily: "مع العائلة", atMyPlace: "في منزلي", atSalon: "في الصالون",
  nextVisit: "زيارتك القادمة", seeVisit: "عرض الزيارة", spotOpen: (d) => `توفر وقت يوم ${d}`,
  nextFree: "أقرب كرسي متاح", freeWho: (who, day) => `${who}، ${day}`, tallToday: "الخطوط الطويلة أوقات متاحة.",
  barbers: "الحلاقون", bookChair: "احجز كرسيًا", walkInShort: "بدون حجز", noTimesSoon: "لا أوقات متاحة في الأيام القادمة",
  closedOn: (d) => `مغلق يوم ${d}.`, openNext: (d, x) => `نفتح ${d} الساعة ${x}.`, stillOpen: (d, n) => `يوم ${d} فيه ${ar1(n, "وقت متاح واحد", "وقتان متاحان", "أوقات متاحة", "وقتًا متاحًا")}.`, bookFor: (d) => `احجز ليوم ${d}`,
  freeFirst: (d) => `الأقرب، ${d}`, nextFreeShort: (d) => `أقرب وقت، ${d}`, anyoneNow: "أي حلاق، بدون حجز",
  nextChairs: "الكراسي القادمة", pickDay: "اختر يومًا", inMin: (x) => `بعد ${x}`,
  iAmFree: "أقرب وقت عندي الساعة", iCanCome: "أستطيع الوصول إليك الساعة", posterWith: (who) => `أقرب وقت مع ${who}`, posterLine: (d, what, price) => `${d}. ${what}، ${price}.`,
  posterHomeLine: (d, what, price, fee) => `${d}. ${what}، ${price}، مع ${fee} للوصول إليك.`, otherTimes: "أوقات أخرى", anotherDay: "يوم آخر",
  yesCome: (x) => `نعم، تعال ${x}`, yesBook: (x) => `احجز ${x}`, prices: "الأسعار", myCuts: "قصاتي", callMe: "اتصل بي", callSalon: (n) => `اتصل بـ ${n}`,
  extras: "إضافات", services: "الخدمات", bookMore: "احجز لأكثر من شخص", packs: "الباقات", yourCut: "قصتك",
  whatDoing: "ماذا تريد اليوم؟", add: "أضف", who: "مع من؟", pickTime: "اختر الوقت", pickService: "اختر خدمة", needsMain: (x) => `${x} تُضاف إلى قصة. اختر قصة أولًا.`,
  doesNotOffer: "لا يقدم هذه الخدمة", noService: "لا توجد خدمات في هذا الصالون بعد.",
  whereCome: "إلى أين يأتي؟", address: "العنوان", addressHint: "الشارع، الرقم، الشقة", forDoor: "للوصول إلى الباب", doorHint: "يراه حلاقك فقط.",
  useLocation: "استخدم موقعي الحالي", locationSet: "تم تحديد المكان. حدده من جديد", findPlace: "ابحث عن هذا العنوان", locationWhy: "نحتاج المكان على الخريطة لنعرف من يستطيع الوصول إليك.",
  locationDenied: "الموقع مغلق. اسمح به لهذا التطبيق ثم حاول مرة أخرى.", notFound: "لم نجد هذا العنوان. أضف رقم الشارع والمدينة.",
  total: "المجموع", answersIn: "حلاقك يقبل أو يعتذر. لا تدفع شيئًا إن اعتذر.",
  when: "متى يناسبك؟", moveWhen: "إلى أي وقت؟", hint: "الخطوط الطويلة أوقات متاحة. الملونة لك. اختر يومًا أو وقتًا.", morning: "صباحًا", afternoon: "بعد الظهر", evening: "مساءً",
  hold: (x) => `احجز ${x}`, tapTime: "اختر وقتًا", sameSame: "الحلاق نفسه والسعر نفسه.", moveTo: (d, x) => `انقل إلى ${d} ${x}`, closed: "مغلق", taken: "محجوز",
  dayFull: (d) => `يوم ${d} ممتلئ`, joinWaitlist: "انضم إلى قائمة الانتظار", fullWaitlist: "ممتلئ، قائمة الانتظار", nothingLeft: (d) => `لا أوقات متاحة يوم ${d}.`, noBarberThere: "لا يصل أي حلاق إلى هذا العنوان. جرّب الصالون.",
  someoneQuicker: "سبقك أحدهم", wentWhile: (x) => `حُجزت الساعة ${x} وأنت تختار. هذه أقرب الأوقات.`, wentNone: (x) => `حُجزت الساعة ${x} وأنت تختار.`, minEarlier: (n) => `قبلها بـ ${minAr(n)}`, minLater: (n) => `بعدها بـ ${minAr(n)}`, sameOther: "الوقت نفسه، كرسي آخر", seeAll: "كل الأوقات",
  sideBySide: (d) => `${d}، جنبًا إلى جنب`, whoAt: (who, x) => `${who} الساعة ${x}`, tapDrag: "اختر وقتًا", takenBlock: "محجوز", openBlock: (a, b) => `متاح، ${a} إلى ${b}`, you: (n) => `أنت، ${minAr(n)}`,
  whichDay: "أي يوم؟", dayAt: (d, x) => `${d} الساعة ${x}`, bookDay: (d, x) => `احجز ${d} ${x}`, combLabel: (d, n) => `${d} على مدار اليوم، ${n} وقت متاح`, noServicePicked: "اختر خدمة أولًا.",
  right: "هل كل شيء صحيح؟", doneBy: (d, x) => `${d}، تنتهي ${x}`, change: "تغيير", payAfter: "الدفع بعد الزيارة", atShop: "الدفع في الصالون، نقدًا أو بالبطاقة. لا يقبل التطبيق الدفع.", atDoor: "تدفع لحلاقك بعد الزيارة. لا يقبل التطبيق الدفع.",
  callout: "الوصول إليك", bookWith: (x, who) => `احجز ${x} مع ${who}`, sendRequest: (who) => `اطلب حضور ${who}`, heldFor: (x) => `محجوز لك لمدة ${x}`,
  holdOver: "انتهت مدة الحجز المؤقت", holdOverText: (x) => `احتفظنا بالساعة ${x} خمس دقائق ثم أتحناها. ربما ما زالت متاحة.`, pickAgain: "اختر الوقت من جديد", alreadyBooked: "لم يعد هذا الموعد بانتظار التأكيد", homeAfter: (who) => `${who} يرد على طلبك، ولا يرى عنوانك إلا بعد القبول.`,
  bookAll: (n) => (n === 2 ? "احجز الكرسيين" : `احجز ${n} كراسٍ`),
  freeUntil: (x, d) => `النقل والإلغاء مجانًا حتى ${x} يوم ${d}.`, thenFee: (n, fee) => `بعد ذلك يأخذ ${n} مبلغ ${fee} عند الإلغاء.`, thenNoMove: "بعد ذلك يمكنك الإلغاء، لكن لا يمكن النقل من هنا.",
  insideFee: (h, n, fee) => `بقي أقل من ${hourAr(h)}. يأخذ ${n} مبلغ ${fee} عند الإلغاء.`, insideFree: (h) => `بقي أقل من ${hourAr(h)}، فلا يمكن النقل من هنا. الإلغاء ما زال مجانًا.`, freeAlways: "الإلغاء مجاني حتى يبدأ الموعد.",
  seeYou: (d) => `نراك ${d}`, waitingFor: (who) => `بانتظار رد ${who}`, answersBy: (who, x) => `يرد ${who} قبل ${x}. إن لم يستطع الحضور يُلغى الوقت ولا تدفع شيئًا.`,
  visitCount: (n, name) => (ORD_AR[n] ? stop(`زيارتك ${ORD_AR[n]} إلى ${name}`) : stop(`زيارتك رقم ${n} إلى ${name}`)), closesFive: "بها تكتمل الخمس.", nextCloses: "الزيارة التالية تكمل الخمس.",
  addCalendar: "أضف إلى التقويم", moveOrCancel: "نقل أو إلغاء", hasYou: (who) => `${who} بانتظارك`, onBoard: "اسمك على اللوحة", sitAt: "تجلس الساعة", barber: "الحلاق", upAt: "تنتهي", lookingForward: (who) => `${who} يتطلع إلى رؤيتك يوم`, sendFriend: "أرسل إلى صديق", seeYouName: (d, n) => `نراك ${d} يا ${n}.`,
  yourVisits: "زياراتك", next: "القادمة", before: "السابقة", youRated: (n) => `تقييمك ${n}`, notRated: "لم تقيّمها بعد", rate: "قيّم", countAt: (n) => `العدد في ${n}`, moreClose: (n) => (n === 0 ? "اكتملت الخمس." : n === 1 ? "زيارة واحدة وتكتمل الخمس." : n === 2 ? "زيارتان وتكتمل الخمس." : `${n} زيارات وتكتمل الخمس.`), ofFive: (n) => `${n} من 5`,
  nothingYet: "لا زيارات بعد", firstStroke: "زيارتك الأولى ترسم الخط الأول.", signInVisits: "سجّل الدخول لترى زياراتك", signInText: "رقم هاتفك يكفي.", signIn: "تسجيل الدخول",
  noConnection: (x) => `لا يوجد اتصال. نسخة محفوظة من ${x}.`, savedNote: "قد تكون تغيرت. يعود النقل والإلغاء عندما يعود الاتصال.", waitlisted: "على قائمة الانتظار", cancelled: "ملغاة", noShow: "لم تحضر", declined: "اعتذر الحلاق", expired: "لم تُحجز", requested: (who) => `بانتظار رد ${who}`, inChair: "على الكرسي", forGuest: (n) => `لـ ${n}`,
  openMaps: "افتح في الخرائط", noteFor: (who) => `ملاحظة لـ ${who}`, noteHint: "ماذا يجب أن يعرف؟", saveNote: "احفظ الملاحظة", noteSaved: "حُفظت", moveVisit: "انقل الموعد", cancelVisit: "ألغِ الموعد", detailDur: (what, n) => `${what}، ${minAr(n)}`,
  minutesToChair: () => "دقيقة حتى موعدك", minutesToDoor: () => "دقيقة حتى يصل", startingNow: "حان موعدك", redLine: "الخط الأحمر هو الآن.",
  onMyWay: "أنا في الطريق", iWillBe: "نعم، سأحضر", knows: (who) => `${who} يعرف أنك قادم.`, late: "ستتأخر؟ اتصل بالصالون",
  inTheChair: "على الكرسي", checkedIn: "تم تسجيل وصولك", takeSeat: (who) => `تفضل بالجلوس. ${who} يناديك.`, payHere: "ادفع في الصالون عند الانتهاء", payHereText: "نقدًا أو بالبطاقة عند الاستقبال. لا يقبل التطبيق الدفع. تختار الإكرامية هناك.",
  doneTitle: "انتهت", feeDue: (x) => `على هذه الزيارة رسم ${x}. تدفعه في الصالون.`, rateVisit: (who) => `كيف كان ${who}؟`, bookAgain: "احجزها من جديد", notPaid: "لم تُسدد بعد. الدفع في الصالون.",
  missedText: "سجّل الصالون أنك لم تحضر.", declinedText: (who) => `لم يستطع ${who} قبول هذه الزيارة. لا تدفع شيئًا.`, expiredText: "أُتيح هذا الوقت قبل أن يُحجز.", finishBooking: "أكمل الحجز",
  cancelQ: (d, x) => `إلغاء موعد ${d} ${x}؟`, itIsFree: (x, d) => `الإلغاء مجاني حتى ${x} يوم ${d}.`, getsBack: (who) => `يعود الوقت إلى ${who} فورًا.`, preferDay: "تفضل يومًا آخر؟", moveInstead: "انقل الموعد بدلًا من ذلك", keep: "أبقِ موعدي", cancelIt: "ألغِه", cancelPay: (x) => `ألغِ وادفع ${x}`, feeNow: (fee, n) => `الإلغاء متأخر، لذلك يأخذ ${n} مبلغ ${fee}. تدفعه في الصالون.`, cancelRequest: "لم يرد بعد، فلا تدفع شيئًا.",
  cancelledFree: "أُلغي بدون رسوم", cancelledFee: (x) => `أُلغي، عليك ${x}`, hasBack: (who) => `عاد الوقت إلى ${who}.`, countStays: (n, c) => `عددك في ${n} يبقى ${c}.`, bookAnother: "احجز وقتًا آخر", backTo: (n) => `العودة إلى ${n}`,
  rateWords: ["", "ليست كما أريد", "بعضها جيد", "جيدة", "قريبة جدًا", "تمامًا كما أردت"], cut: "القص", beard: "اللحية", service: "الخدمة", anythingToSay: "هل تريد أن تقول شيئًا؟", whatChange: (who) => `ماذا يغيّر ${who}؟`, bothRead: (who) => `يقرؤها ${who} والمالك. قد تظهر في صفحته باسمك الأول.`, send: "أرسل", thanks: "شكرًا لك", ratedAlready: "قيّمت هذه الزيارة.",
  receipt: "الإيصال", paidBy: (x) => `المدفوع ${x}`, methods: { cash: "نقدًا", card: "بالبطاقة", transfer: "بالتحويل", other: "بطريقة أخرى", gift_card: "ببطاقة هدية", mixed: "بأكثر من طريقة" }, taxIn: (l, p) => `${/vat/i.test(l) ? "ضريبة القيمة المضافة" : l} ${p}%، مشمولة`, taxNo: "الرقم الضريبي", receiptNo: (n) => `إيصال ${n}`, refunded: "المسترد", visitNo: (n) => `الزيارة رقم ${n}.`, moreCloses: (n) => (n === 0 ? "اكتملت الخمس." : n === 1 ? "زيارة واحدة وتكتمل الخمس." : n === 2 ? "زيارتان وتكتمل الخمس." : `${n} زيارات وتكتمل الخمس.`), bookNext: "احجز الموعد القادم", shareReceipt: "مشاركة الإيصال", noReceipt: "يظهر الإيصال بعد الدفع في الصالون.", line: { discount: "خصم", tip: "إكرامية", callout: "الوصول إليك", pack: "من باقتك" }, simplified: "فاتورة ضريبية مبسطة",
  share: "مشاركة", savedBy: (who, d) => `حفظها ${who} يوم ${d}`, neck: "الرقبة", sides: "الجوانب", top: "الأعلى", mm: (x) => rl(`${x} مم`), bookCut: "احجز هذه القصة من جديد", noCut: "لا قصة محفوظة بعد", noCutText: "بعد الزيارة يستطيع حلاقك حفظ الأطوال هنا، ليكررها أي حلاق.", olderCuts: "السابقة", copied: "نُسخ. الصقه حيث تريد.",
  comeOften: "تأتي كثيرًا؟ ادفع أقل.", yourPacks: "باقاتك", leftOf: (l, n) => `بقي ${l} من ${n}`, useBy: (d) => `صالحة حتى ${d}`, once: (days) => (days >= 360 ? "مرة واحدة، صالحة لسنة" : `مرة واحدة، صالحة ${ar1(days, "يومًا", "يومين", "أيام", "يومًا")}`), each: (a, b) => `${a} للزيارة بدل ${b}`, eachOnly: (a) => `${a} للزيارة`, buyAtShop: "الباقات تُباع في الصالون. اطلبها عند الدفع.", giftAtShop: "بطاقات الهدايا تُباع في الصالون أيضًا، وتُستخدم عند الدفع هناك.", noPacks: "لا باقات هنا بعد", noPacksText: "لا يبيع هذا الصالون باقات.",
  joinLine: "انضم إلى الدور", minutesAbout: "دقيقة تقريبًا", aboutThen: (x) => `تقريبًا، انتظار ${x}`, peopleAhead: () => "أمامك في الدور", whoseChair: "كرسي من؟", firstFree: "أول كرسي متاح", aheadOf: (n) => (n === 0 ? "لا أحد أمامك" : `أمامك ${pplAr(n)}`), waitAnywhere: "انتظر حيث تشاء. نرسل لك رسالة عندما يبقى شخص واحد.", holdPlace: "احجز دوري", lineClosed: "الدور مغلق", lineClosedText: "لا أحد يستقبل بدون حجز الآن. ما زال بإمكانك حجز موعد.", inLine: (n) => (n === 0 ? "في الدور. الكرسي متاح." : `في الدور. نحو ${n > 90 ? spanAr(n) : minAr(n)}.`), brightYou: "الخطوط الأخرى أمامك. الملوّن أنت.", lineSub: (s, w) => `${s}، ${w}`, amAtDoor: "أنا عند الباب", atDoorDone: "يعرف الصالون أنك هنا.", letOne: "دع واحدًا يسبقك", leaveLine: "اترك الدور", leaveQ: "تترك الدور؟ ستفقد مكانك.", stay: "ابقَ في الدور", leftLine: "تركت الدور", seated: (who) => `${who} جاهز لك`, seatedText: "تفضل إلى الكرسي.", skipped: "تم تجاوز دورك", skippedText: "جاء دورك ولم تكن موجودًا. يمكنك الانضمام من جديد.", joinAgain: "انضم من جديد", expectedTitle: "على الكرسي",
  waitTitle: (d) => `انتظار يوم ${d}`, peopleCancel: "بعض الناس يلغون. قل متى تستطيع الحضور ونرسل لك رسالة، الأول فالأول.", iCouldCome: "أستطيع الحضور", win: { morning: "صباحًا", midday: "ظهرًا", afternoon: "عصرًا", evening: "مساءً", any: "أي وقت" }, winSpan: (a, b) => rl(`${a} إلى ${b}`), anotherFine: "أي حلاق آخر يناسبني", putMe: "أضفني إلى القائمة", seeInstead: (d) => `شاهد ${d} بدلًا منه`, onList: (d) => `أنت على قائمة ${d}`, aheadList: (n) => (n === 0 ? "أنت الأول في القائمة." : `أمامك ${pplAr(n)}.`), leaveList: "اترك القائمة", weText: "نرسل لك رسالة عندما يتوفر وقت. لديك بعدها 15 دقيقة لأخذه.", yoursFor: (n) => `لك لمدة ${minAr(n)}، ثم ينتقل إلى التالي.`, withDone: (who, what, x) => `مع ${who}، ${what}، تنتهي ${x}`, take: (x) => `خذ ${x}`, pass: "لا، أبقني على القائمة",
  whoComing: "من سيأتي؟", you2: "أنت", addSomeone: "أضف شخصًا", remove: "إزالة", done: "تم", together: "معًا أم واحدًا بعد الآخر؟", sameTime: "الوقت نفسه", backToBack: "بالتتابع", noGroup: "لا وقت يناسب الجميع في هذا اليوم. جرّب يومًا آخر.", groupSeat: (n, x) => `${n} ينتهي ${x}`, holdChairs: (n, together) => (!together ? "احجز المواعيد" : n === 2 ? "احجز الكرسيين" : `احجز ${n} كراسٍ`), groupName: "الاسم", and: " و", comma: "، ", twoPlus: "أضف شخصًا آخر على الأقل.",
  ratings: "التقييم", fromVisits: (n) => `من ${ar1(n, "زيارة واحدة", "زيارتين", "زيارات", "زيارة")}.`, ratingsLater: (n) => `يظهر التقييم بعد خمس مراجعات.${n ? ` حتى الآن ${n}.` : ""}`, lastReviews: "آخر المراجعات", bookWho: (who) => `احجز مع ${who}`, homeWithin: (km, fee) => `يأتي إليك ضمن ${km} كم. الوصول ${fee}.`, replied: (who) => `رد ${who}`,
  noSalon: "لا يوجد صالون هنا",
};

/** Server errors a customer can meet, in Arabic. Others get a plain fallback. */
export const ERRORS_AR: Record<string, string> = {
  offline: "لا يمكن الوصول إلى الصالون. تحقق من الاتصال.",
  slot_unavailable: "لم يعد هذا الوقت متاحًا. اختر وقتًا آخر.",
  slot_taken: "لم يعد هذا الوقت متاحًا. اختر وقتًا آخر.",
  already_taken: "هذا الوقت محجوز لك بالفعل.",
  already_waiting: "أنت على قائمة هذا اليوم بالفعل.",
  too_many: "أنت على عشر قوائم. اترك واحدة أولًا.",
  closed_day: "لا أحد يعمل في هذا الوقت. اختر يومًا آخر.",
  line_closed: "الدور مغلق الآن.",
  no_chair_today: "لا يتاح كرسي آخر اليوم.",
  nobody_behind: "لا أحد خلفك في الدور.",
  not_in_line: "انتهى مكانك في الدور.",
  offer_expired: "انتقل هذا الوقت إلى التالي. ما زلت على القائمة.",
  invalid_status: "لم يعد هذا ممكنًا لهذه الزيارة.",
  hold_expired: "انتهت مدة الحجز المؤقت. اختر الوقت من جديد.",
  not_held: "هذا الموعد مؤكد أو مغلق.",
  too_late: "اقترب الموعد كثيرًا، لا يمكن نقله من هنا. اتصل بالصالون.",
  already_in_line: "لديك مكان في الدور بالفعل.",
  already_reviewed: "قيّمت هذه الزيارة من قبل.",
  forbidden: "هذا غير متاح لهذا الحساب. اتصل بالصالون.",
  unauthorized: "سجّل الدخول أولًا.",
  below_min_order: "للزيارات المنزلية حد أدنى للطلب.",
  not_found: "لم نجد ما تبحث عنه.",
};

export function formatter(language: Language, zone: string) {
  const n = language === "ar" ? AR : EN;
  const w = language === "ar" ? ar : en;
  const clockM = (iso: string) => `${clock(iso, zone)} ${inZone(iso, zone).hour < 12 ? n.am : n.pm}`;
  return {
    /** A name in another alphabet keeps its own order, its full stop included. */
    iso: (s: string) => (language === "ar" && s ? `\u2068${s}\u2069` : s),
    w, zone, language, names: n,
    clock: (iso: string) => clock(iso, zone),
    /** "5:15 PM", where the half of the day matters. */
    clockM,
    /** "10" or "10:30" from "10:00" */
    hm: (v: string) => {
      const [h, m] = v.split(":").map(Number) as [number, number];
      return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""}`;
    },
    day: (iso: string) => n.days[inZone(iso, zone).weekday - 1]!,
    dayShort: (iso: string) => n.daysShort[inZone(iso, zone).weekday - 1]!,
    /** "17 December" */
    dayMonth: (iso: string) => { const d = inZone(iso, zone); return `${d.day} ${n.months[d.month - 1]}`; },
    dayMonthShort: (iso: string) => { const d = inZone(iso, zone); return `${d.day} ${n.monthsShort[d.month - 1]}`; },
    /** "Thursday 17 December" */
    date: (iso: string) => { const d = inZone(iso, zone); return `${n.days[d.weekday - 1]} ${d.day} ${n.months[d.month - 1]}`; },
    month: (iso: string) => n.months[inZone(iso, zone).month - 1]!,
    /** Today, Tomorrow, or the weekday. */
    near: (iso: string) => {
      const d = inZone(iso, zone).startOf("day");
      const diff = Math.round(d.diff(inZone(new Date().toISOString(), zone).startOf("day"), "days").days);
      return diff === 0 ? w.today : diff === 1 ? w.tomorrow : n.days[d.weekday - 1]!;
    },
    /** Parts of a line, with the comma of the language. */
    list: (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(w.comma),
    money: (minor: number, currency: string) => {
      const sign = language === "ar" ? LOCAL_SIGNS[currency] : undefined;
      return sign ? `${formatMoney(minor, currency).replace(/[^\d.,-]/g, "")} ${sign}` : language === "ar" ? `\u2066${formatMoney(minor, currency)}\u2069` : formatMoney(minor, currency);
    },
  };
}
export type Fmt = ReturnType<typeof formatter> & { rtl: boolean };

/** Words and formats for one salon's customer screens. */
export function useWords(zone = "UTC"): Fmt {
  const { language, rtl } = useLanguage();
  return useMemo(() => ({ ...formatter(language, zone), rtl }), [language, rtl, zone]);
}
