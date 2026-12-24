/** The door tablet speaks two languages. Everything a customer reads there is here. */
export const WORDS = {
  en: {
    title: "Booked, or\nwalking in?", booked: "I have a booking", join: "Join the line", noWait: "no wait", min: "min", closed: "The line is shut",
    next: "Next in the chair", with: "with", nobody: "Nobody is booked next.", other: "العربية", bigger: "Bigger text", smaller: "Normal text",
    phone: "Your phone number", phoneHint: "The one you booked with. We only use it to find your booking.", find: "I am here", back: "Back", over: "Start over", erase: "Erase",
    name: "Your name", nameHint: "First name is enough", what: "What would you like?", who: "Who with?", any: "First free chair", phoneOpt: "Phone, optional", phoneOptHint: "To text you when you are next",
    hello: "Welcome", helloText: "Take a seat. We told {who} you are here.", at: "Booked for {time}",
    inLine: "You are in the line", place: "Your place", about: "About {n} minutes", now: "Almost no wait", stay: "Stay close. We call your name.",
    done: "Done", asleep: "Starting over in {n}", none: "No booking today for that number. Check it, or join the line.",
    onPhone: "Join on your phone", onPhoneText: "Open Closeout on your phone and find this shop with the code below. Or ask at the desk.", offline: "Can't reach the shop's system right now. Ask at the desk.",
  },
  ar: {
    title: "لديك حجز،\nأم جئت الآن؟", booked: "لدي حجز", join: "انضم إلى الدور", noWait: "بلا انتظار", min: "دقيقة", closed: "الدور مغلق",
    next: "التالي على الكرسي", with: "مع", nobody: "لا أحد محجوز بعد.", other: "English", bigger: "نص أكبر", smaller: "نص عادي",
    phone: "رقم هاتفك", phoneHint: "الرقم الذي حجزت به. نستخدمه فقط لإيجاد حجزك.", find: "وصلت", back: "رجوع", over: "ابدأ من جديد", erase: "امسح",
    name: "اسمك", nameHint: "الاسم الأول يكفي", what: "ماذا تريد؟", who: "مع من؟", any: "أول كرسي فارغ", phoneOpt: "الهاتف، اختياري", phoneOptHint: "لنرسل لك رسالة قبل دورك",
    hello: "أهلاً", helloText: "تفضل بالجلوس. أخبرنا {who} أنك هنا.", at: "حجزك الساعة {time}",
    inLine: "أنت في الدور", place: "مكانك", about: "حوالي {n} دقيقة", now: "لا انتظار تقريباً", stay: "ابق قريباً. سننادي اسمك.",
    done: "تم", asleep: "نبدأ من جديد بعد {n}", none: "لا يوجد حجز اليوم بهذا الرقم. تأكد منه أو انضم إلى الدور.",
    onPhone: "انضم من هاتفك", onPhoneText: "افتح Closeout على هاتفك وابحث عن المحل بالرمز أدناه. أو اسأل عند المكتب.", offline: "لا يمكن الاتصال بنظام المحل الآن. اسأل عند المكتب.",
  },
} as const;
export type KioskWords = { [K in keyof (typeof WORDS)["en"]]: string };

/** Country code shown on the phone pad, from the money the shop uses. It can be erased. */
export const DIAL: Record<string, string> = { USD: "+1", CAD: "+1", GBP: "+44", AED: "+971", SAR: "+966", QAR: "+974", KWD: "+965", BHD: "+973", OMR: "+968", JOD: "+962", EGP: "+20", TRY: "+90", INR: "+91", AUD: "+61", NZD: "+64", CHF: "+41", SEK: "+46", NOK: "+47", DKK: "+45", PLN: "+48" };
