import type { Slot } from "../tms/types.ts";
import type { Lang } from "./text.ts";

type Dict = Record<string, string>;

const en: Dict = {
  greet_CUSTOMER_NOT_REACHABLE: "Hi {name}, this is Dellivery about your order {awb}. We could not reach you for delivery. When should we try again? Reply with a day (tomorrow or day after tomorrow) and a time (morning, afternoon or evening).",
  greet_ADDRESS_ISSUE: "Hi {name}, we could not deliver order {awb} because the address needs a fix. Please send your house or flat number, area, landmark and 6-digit pincode.",
  greet_FUTURE_DELIVERY_REQUESTED: "Hi {name}, you asked us to deliver order {awb} later. Which day and time suit you? Tomorrow or day after tomorrow, and morning, afternoon or evening.",
  greet_CUSTOMER_REFUSED: "Hi {name}, delivery of order {awb} could not be completed. Would you like a new delivery date, or should we cancel and return the order?",
  greet_COD_NOT_READY: "Hi {name}, we could not deliver order {awb} because cash was not ready. You can pay online with a payment link, or choose a new delivery date. Which do you prefer?",
  askWhen: "Which day and time should we come? Tomorrow or day after tomorrow, and morning, afternoon or evening.",
  askDay: "Which day? Tomorrow or day after tomorrow?",
  askSlot: "Which time? Morning, afternoon or evening?",
  confirmWhen: "We will re-attempt delivery on {date}, {slot}. Shall I book it? Reply yes to confirm.",
  reattemptDone: "Done. Your delivery is booked for {date}, {slot}.",
  askAddress: "Please send your house or flat number, area, landmark and 6-digit pincode.",
  addrMissing: "Thanks. I still need: {missing}.",
  w_line: "house or flat number and area",
  w_pin: "the 6-digit pincode",
  pinShort: "That pincode has only 5 digits. Please send the full 6-digit pincode.",
  pinNotServed: "Sorry, we do not deliver to pincode {pin}. Please check it and send the correct pincode.",
  confirmAddr: "Please confirm the address: {line1}, landmark {landmark}, pincode {pin}. Is this correct?",
  addrSaved: "Address updated.",
  askWhenAfter: "When should we deliver? Tomorrow or day after tomorrow, and morning, afternoon or evening.",
  askPayment: "Would you like to pay online with a link, or choose a new delivery date?",
  rtoConfirm: "Understood. Shall I cancel the order and mark it for return? Reply yes to confirm, or tell me a new delivery date.",
  rtoDone: "Thank you. Your order has been marked for return.",
  prepaidSent: "Please pay online using this link: {link}. Delivery will go ahead once payment is done.",
  prepaidNoLink: "We will send you the payment link shortly.",
  noPromise: "We cannot offer discounts or refunds. You can choose a new delivery date or return the order.",
  redirect: "I can only help with your delivery.",
  reminder: "Hi {name}, just checking. Could you reply so we can sort out delivery of order {awb}? Reply STOP to stop these messages.",
  handoff: "Thanks. Our team will contact you shortly to help.",
  unknown: "Sorry, I did not understand.",
  optOut: "You will not get any more messages about this order. Thank you.",
  close: "Thank you. We will not message you further about this order. Have a good day.",
  conflict: "A delivery is already booked for this order. Our team will check and contact you.",
  writeFailed: "We could not update this right now. Our team will contact you shortly.",
};

const hinglish: Dict = {
  greet_CUSTOMER_NOT_REACHABLE: "Namaste {name}, Dellivery se baat ho rahi hai, order {awb} ke baare mein. Aapse delivery ke liye sampark nahi ho paaya. Hum dobara kab aayein? Din (kal ya parso) aur time (subah, dopahar ya shaam) bataiye.",
  greet_ADDRESS_ISSUE: "Namaste {name}, order {awb} ka address theek karna hai taaki delivery ho sake. Kripya ghar/flat number, area, landmark aur 6-digit pincode bhejiye.",
  greet_FUTURE_DELIVERY_REQUESTED: "Namaste {name}, aapne order {awb} ki delivery baad mein maangi thi. Kaun sa din aur time theek hai? Kal ya parso, aur subah, dopahar ya shaam.",
  greet_CUSTOMER_REFUSED: "Namaste {name}, order {awb} ki delivery nahi ho payi. Kya aap naya delivery date chahte hain, ya order cancel karke wapas bhej dein?",
  greet_COD_NOT_READY: "Namaste {name}, order {awb} cash na hone ki wajah se deliver nahi ho paya. Aap online payment link se pay kar sakte hain, ya naya delivery date chun sakte hain. Aap kya chahte hain?",
  askWhen: "Kis din aur kis time par aayein? Kal ya parso, aur subah, dopahar ya shaam.",
  askDay: "Kis din? Kal ya parso?",
  askSlot: "Kis time par? Subah, dopahar ya shaam?",
  confirmWhen: "Hum {date}, {slot} ko dobara delivery karenge. Kya book kar dein? Confirm karne ke liye haan likhiye.",
  reattemptDone: "Ho gaya. Aapki delivery {date}, {slot} ke liye book ho gayi hai.",
  askAddress: "Kripya ghar/flat number, area, landmark aur 6-digit pincode bhejiye.",
  addrMissing: "Dhanyavaad. Abhi ye aur chahiye: {missing}.",
  w_line: "ghar/flat number aur area",
  w_pin: "6-digit pincode",
  pinShort: "Is pincode mein sirf 5 ank hain. Kripya poora 6-digit pincode bhejiye.",
  pinNotServed: "Maafi chahte hain, hum pincode {pin} par delivery nahi karte. Kripya check karke sahi pincode bhejiye.",
  confirmAddr: "Kripya address confirm kijiye: {line1}, landmark {landmark}, pincode {pin}. Kya ye sahi hai?",
  addrSaved: "Address update ho gaya.",
  askWhenAfter: "Delivery kab karein? Kal ya parso, aur subah, dopahar ya shaam.",
  askPayment: "Aap online link se pay karna chahenge, ya naya delivery date chunenge?",
  rtoConfirm: "Theek hai. Kya order cancel karke wapas bhej dein? Confirm karne ke liye haan likhiye, ya naya delivery date bataiye.",
  rtoDone: "Dhanyavaad. Aapka order wapas bhejne ke liye mark kar diya gaya hai.",
  prepaidSent: "Kripya is link se online payment kijiye: {link}. Payment hote hi delivery aage badhegi.",
  prepaidNoLink: "Hum jaldi hi aapko payment link bhejenge.",
  noPromise: "Hum discount ya refund nahi de sakte. Aap naya delivery date chun sakte hain ya order wapas kar sakte hain.",
  redirect: "Main sirf aapki delivery mein madad kar sakta hoon.",
  reminder: "Namaste {name}, bas check kar rahe hain. Kya aap reply kar sakte hain taaki order {awb} ki delivery ho sake? Ye messages band karne ke liye STOP likhiye.",
  handoff: "Dhanyavaad. Hamari team jaldi hi aapse contact karegi.",
  unknown: "Maaf kijiye, samajh nahi aaya.",
  optOut: "Is order ke baare mein aapko aur message nahi milenge. Dhanyavaad.",
  close: "Dhanyavaad. Is order ke baare mein hum aur message nahi karenge. Aapka din achha ho.",
  conflict: "Is order ki delivery pehle se book hai. Hamari team check karke aapse contact karegi.",
  writeFailed: "Abhi ye update nahi ho pa raha. Hamari team jaldi hi aapse contact karegi.",
};

const hi: Dict = {
  greet_CUSTOMER_NOT_REACHABLE: "नमस्ते {name}, डेलिवरी से बात हो रही है, ऑर्डर {awb} के बारे में। आपसे डिलीवरी के लिए संपर्क नहीं हो पाया। हम दोबारा कब आएं? दिन (कल या परसों) और समय (सुबह, दोपहर या शाम) बताइए।",
  greet_ADDRESS_ISSUE: "नमस्ते {name}, ऑर्डर {awb} का पता ठीक करना है ताकि डिलीवरी हो सके। कृपया घर/फ़्लैट नंबर, इलाका, लैंडमार्क और 6 अंकों का पिनकोड भेजिए।",
  greet_FUTURE_DELIVERY_REQUESTED: "नमस्ते {name}, आपने ऑर्डर {awb} की डिलीवरी बाद में मांगी थी। कौन सा दिन और समय ठीक है? कल या परसों, और सुबह, दोपहर या शाम।",
  greet_CUSTOMER_REFUSED: "नमस्ते {name}, ऑर्डर {awb} की डिलीवरी नहीं हो पाई। क्या आप नई डिलीवरी तारीख चाहते हैं, या ऑर्डर रद्द करके वापस भेज दें?",
  greet_COD_NOT_READY: "नमस्ते {name}, ऑर्डर {awb} नकद तैयार न होने की वजह से डिलीवर नहीं हो पाया। आप ऑनलाइन भुगतान लिंक से भुगतान कर सकते हैं, या नई डिलीवरी तारीख चुन सकते हैं। आप क्या चाहेंगे?",
  askWhen: "किस दिन और किस समय आएं? कल या परसों, और सुबह, दोपहर या शाम।",
  askDay: "किस दिन? कल या परसों?",
  askSlot: "किस समय? सुबह, दोपहर या शाम?",
  confirmWhen: "हम {date}, {slot} को दोबारा डिलीवरी करेंगे। क्या बुक कर दें? पुष्टि के लिए हाँ लिखिए।",
  reattemptDone: "हो गया। आपकी डिलीवरी {date}, {slot} के लिए बुक हो गई है।",
  askAddress: "कृपया घर/फ़्लैट नंबर, इलाका, लैंडमार्क और 6 अंकों का पिनकोड भेजिए।",
  addrMissing: "धन्यवाद। अभी ये और चाहिए: {missing}।",
  w_line: "घर/फ़्लैट नंबर और इलाका",
  w_pin: "6 अंकों का पिनकोड",
  pinShort: "इस पिनकोड में सिर्फ 5 अंक हैं। कृपया पूरा 6 अंकों का पिनकोड भेजिए।",
  pinNotServed: "क्षमा करें, हम पिनकोड {pin} पर डिलीवरी नहीं करते। कृपया जांचकर सही पिनकोड भेजिए।",
  confirmAddr: "कृपया पता पुष्टि करें: {line1}, लैंडमार्क {landmark}, पिनकोड {pin}। क्या यह सही है?",
  addrSaved: "पता अपडेट हो गया।",
  askWhenAfter: "डिलीवरी कब करें? कल या परसों, और सुबह, दोपहर या शाम।",
  askPayment: "क्या आप लिंक से ऑनलाइन भुगतान करना चाहेंगे, या नई डिलीवरी तारीख चुनेंगे?",
  rtoConfirm: "ठीक है। क्या ऑर्डर रद्द करके वापस भेज दें? पुष्टि के लिए हाँ लिखिए, या नई डिलीवरी तारीख बताइए।",
  rtoDone: "धन्यवाद। आपका ऑर्डर वापस भेजने के लिए चिह्नित कर दिया गया है।",
  prepaidSent: "कृपया इस लिंक से ऑनलाइन भुगतान करें: {link}। भुगतान होते ही डिलीवरी आगे बढ़ेगी।",
  prepaidNoLink: "हम आपको जल्द ही भुगतान लिंक भेजेंगे।",
  noPromise: "हम छूट या रिफंड नहीं दे सकते। आप नई डिलीवरी तारीख चुन सकते हैं या ऑर्डर वापस कर सकते हैं।",
  redirect: "मैं सिर्फ आपकी डिलीवरी में मदद कर सकता हूँ।",
  reminder: "नमस्ते {name}, बस जांच रहे हैं। क्या आप जवाब दे सकते हैं ताकि ऑर्डर {awb} की डिलीवरी हो सके? ये संदेश बंद करने के लिए STOP लिखिए।",
  handoff: "धन्यवाद। हमारी टीम जल्द ही आपसे संपर्क करेगी।",
  unknown: "क्षमा करें, मैं समझ नहीं पाया।",
  optOut: "इस ऑर्डर के बारे में आपको और संदेश नहीं मिलेंगे। धन्यवाद।",
  close: "धन्यवाद। इस ऑर्डर के बारे में हम आपको और संदेश नहीं भेजेंगे। आपका दिन शुभ हो।",
  conflict: "इस ऑर्डर की डिलीवरी पहले से बुक है। हमारी टीम जांच कर आपसे संपर्क करेगी।",
  writeFailed: "अभी यह अपडेट नहीं हो पा रहा। हमारी टीम जल्द ही आपसे संपर्क करेगी।",
};

const ta: Dict = {
  greet_CUSTOMER_NOT_REACHABLE: "வணக்கம் {name}, Dellivery-யிலிருந்து பேசுகிறோம், ஆர்டர் {awb} பற்றி. டெலிவரிக்காக உங்களை தொடர்பு கொள்ள முடியவில்லை. மீண்டும் எப்போது வரட்டும்? நாள் (நாளை அல்லது நாளை மறுநாள்) மற்றும் நேரம் (காலை, மதியம் அல்லது மாலை) சொல்லுங்கள்.",
  greet_ADDRESS_ISSUE: "வணக்கம் {name}, ஆர்டர் {awb} டெலிவரி செய்ய முகவரியை சரி செய்ய வேண்டும். வீடு/ஃப்ளாட் எண், பகுதி, அருகிலுள்ள அடையாளம் மற்றும் 6 இலக்க பின்கோடு அனுப்புங்கள்.",
  greet_FUTURE_DELIVERY_REQUESTED: "வணக்கம் {name}, ஆர்டர் {awb} டெலிவரியை பின்னர் கேட்டிருந்தீர்கள். எந்த நாள் மற்றும் நேரம் வசதியாக இருக்கும்? நாளை அல்லது நாளை மறுநாள், காலை, மதியம் அல்லது மாலை.",
  greet_CUSTOMER_REFUSED: "வணக்கம் {name}, ஆர்டர் {awb} டெலிவரி முடியவில்லை. புதிய டெலிவரி நாளை விரும்புகிறீர்களா, அல்லது ஆர்டரை ரத்து செய்து திருப்பி அனுப்பட்டுமா?",
  greet_COD_NOT_READY: "வணக்கம் {name}, ஆர்டர் {awb} பணம் தயாராக இல்லாததால் டெலிவரி முடியவில்லை. ஆன்லைன் பணம் செலுத்தும் இணைப்பு மூலம் செலுத்தலாம், அல்லது புதிய டெலிவரி நாளை தேர்வு செய்யலாம். எது வேண்டும்?",
  askWhen: "எந்த நாள் மற்றும் நேரத்தில் வரட்டும்? நாளை அல்லது நாளை மறுநாள், காலை, மதியம் அல்லது மாலை.",
  askDay: "எந்த நாள்? நாளை அல்லது நாளை மறுநாளா?",
  askSlot: "எந்த நேரம்? காலை, மதியம் அல்லது மாலையா?",
  confirmWhen: "{date}, {slot} அன்று மீண்டும் டெலிவரி செய்கிறோம். பதிவு செய்யட்டுமா? உறுதிப்படுத்த ஆம் என்று சொல்லுங்கள்.",
  reattemptDone: "முடிந்தது. உங்கள் டெலிவரி {date}, {slot} அன்று பதிவு செய்யப்பட்டது.",
  askAddress: "வீடு/ஃப்ளாட் எண், பகுதி, அருகிலுள்ள அடையாளம் மற்றும் 6 இலக்க பின்கோடு அனுப்புங்கள்.",
  addrMissing: "நன்றி. இன்னும் தேவை: {missing}.",
  w_line: "வீடு/ஃப்ளாட் எண் மற்றும் பகுதி",
  w_pin: "6 இலக்க பின்கோடு",
  pinShort: "இந்த பின்கோடில் 5 இலக்கங்கள் மட்டுமே உள்ளன. முழு 6 இலக்க பின்கோடை அனுப்புங்கள்.",
  pinNotServed: "மன்னிக்கவும், பின்கோடு {pin} இல் நாங்கள் டெலிவரி செய்வதில்லை. சரிபார்த்து சரியான பின்கோடை அனுப்புங்கள்.",
  confirmAddr: "முகவரியை உறுதிப்படுத்துங்கள்: {line1}, அருகிலுள்ள அடையாளம் {landmark}, பின்கோடு {pin}. இது சரியா?",
  addrSaved: "முகவரி புதுப்பிக்கப்பட்டது.",
  askWhenAfter: "எப்போது டெலிவரி செய்யட்டும்? நாளை அல்லது நாளை மறுநாள், காலை, மதியம் அல்லது மாலை.",
  askPayment: "இணைப்பு மூலம் ஆன்லைனில் செலுத்த விரும்புகிறீர்களா, அல்லது புதிய டெலிவரி நாளை தேர்வு செய்கிறீர்களா?",
  rtoConfirm: "சரி. ஆர்டரை ரத்து செய்து திருப்பி அனுப்பட்டுமா? உறுதிப்படுத்த ஆம் என்று சொல்லுங்கள், அல்லது புதிய டெலிவரி நாளை சொல்லுங்கள்.",
  rtoDone: "நன்றி. உங்கள் ஆர்டர் திருப்பி அனுப்ப குறிக்கப்பட்டுள்ளது.",
  prepaidSent: "இந்த இணைப்பு மூலம் ஆன்லைனில் செலுத்துங்கள்: {link}. பணம் செலுத்தியவுடன் டெலிவரி தொடரும்.",
  prepaidNoLink: "பணம் செலுத்தும் இணைப்பை விரைவில் அனுப்புவோம்.",
  noPromise: "தள்ளுபடியோ பணத்தைத் திரும்பத் தருவதோ எங்களால் முடியாது. புதிய டெலிவரி நாளைத் தேர்வு செய்யலாம் அல்லது ஆர்டரைத் திருப்பி அனுப்பலாம்.",
  redirect: "உங்கள் டெலிவரி பற்றி மட்டுமே என்னால் உதவ முடியும்.",
  reminder: "வணக்கம் {name}, ஒரு சோதனை. ஆர்டர் {awb} டெலிவரிக்காக பதில் சொல்ல முடியுமா? இந்த செய்திகளை நிறுத்த STOP என்று எழுதுங்கள்.",
  handoff: "நன்றி. எங்கள் குழு விரைவில் உங்களை தொடர்பு கொள்ளும்.",
  unknown: "மன்னிக்கவும், புரியவில்லை.",
  optOut: "இந்த ஆர்டர் பற்றி இனி செய்திகள் வராது. நன்றி.",
  close: "நன்றி. இந்த ஆர்டர் பற்றி இனி செய்திகள் அனுப்ப மாட்டோம். நல்ல நாள் அமையட்டும்.",
  conflict: "இந்த ஆர்டருக்கு டெலிவரி ஏற்கனவே பதிவாகியுள்ளது. எங்கள் குழு சரிபார்த்து தொடர்பு கொள்ளும்.",
  writeFailed: "இப்போது இதை புதுப்பிக்க முடியவில்லை. எங்கள் குழு விரைவில் உங்களை தொடர்பு கொள்ளும்.",
};

const DICTS: Record<Lang, Dict> = { en, hinglish, hi, ta };

const SLOTS: Record<Lang, Record<Slot, string>> = {
  en: { morning: "morning", afternoon: "afternoon", evening: "evening" },
  hinglish: { morning: "subah", afternoon: "dopahar", evening: "shaam" },
  hi: { morning: "सुबह", afternoon: "दोपहर", evening: "शाम" },
  ta: { morning: "காலை", afternoon: "மதியம்", evening: "மாலை" },
};

const LOCALES: Record<Lang, string> = { en: "en-IN", hinglish: "en-IN", hi: "hi-IN", ta: "ta-IN" };

export function tr(lang: Lang, key: string, vars: Record<string, string> = {}): string {
  const text = DICTS[lang][key] ?? en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");
}

export function slotName(lang: Lang, slot: Slot): string {
  return SLOTS[lang][slot];
}

export function fmtDate(ymd: string, lang: Lang): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString(LOCALES[lang], { day: "numeric", month: "short", timeZone: "UTC" });
}
