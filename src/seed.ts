import type { ConvState, Ev, Msg, Outcome, Reason, Stage } from "./agent/conversation.ts";
import type { Lang } from "./agent/text.ts";
import { hashPhone, maskPhone } from "./safety/mask.ts";
import type { Slot } from "./tms/types.ts";
import { buildVoiceScript, type VoiceCallRecord } from "./voice.ts";

interface SeedSpec {
  awb: string;
  brand: string;
  city: string;
  reason: Reason;
  name: string;
  phone: string;
  lang: Lang;
  stage: Stage;
  outcome?: Outcome;
  outcomeDetail?: string;
  escalated?: boolean;
  escalation?: string;
  optedOut?: boolean;
  reminders?: number;
  discounted?: boolean;
  paymentLink?: string;
  booked?: { date: string; slot: Slot; offset: number };
  addr?: { line1?: string; landmark?: string; pincode?: string };
  minsAgo: number;
  resolveMins?: number;
  msgs: Array<["bot" | "customer" | "ops", string]>;
  events: string[];
}

const mkDate = (now: Date, minsAgo: number) => new Date(now.getTime() - minsAgo * 60_000).toISOString();

function tomorrowIso(now: Date, offset: number): string {
  const d = new Date(now.getTime() + offset * 86_400_000 + 5.5 * 3_600_000);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function buildSeedData(now: Date = new Date()): {
  conversations: ConvState[];
  optOuts: string[];
  voiceCalls: VoiceCallRecord[];
} {
  const d1 = tomorrowIso(now, 1);
  const d2 = tomorrowIso(now, 2);

  const specs: SeedSpec[] = [
    // --- Re-attempt scheduled (7) ---
    {
      awb: "DLVDEMO1001", brand: "boAt", city: "Bengaluru", reason: "CUSTOMER_NOT_REACHABLE",
      name: "Rohan Mehta", phone: "9811101001", lang: "en", stage: "done", outcome: "reattempt",
      outcomeDetail: `${d1} evening`, booked: { date: d1, slot: "evening", offset: 1 }, minsAgo: 210, resolveMins: 6,
      msgs: [
        ["bot", "Hi Rohan, this is Dellivery about your order DLVDEMO1001. We could not reach you for delivery. When should we try again? Reply with a day (tomorrow or day after tomorrow) and a time (morning, afternoon or evening)."],
        ["customer", "Sorry I was in a meeting. Please come tomorrow evening."],
        ["bot", `We will re-attempt delivery on ${d1}, evening. Shall I book it? Reply yes to confirm.`],
        ["customer", "Yes, correct"],
        ["bot", `Done. Your delivery is booked for ${d1}, evening.`],
      ],
      events: ["REATTEMPT_APPLIED", "OUTCOME:reattempt"],
    },
    {
      awb: "DLVDEMO1002", brand: "Bewakoof", city: "Mumbai", reason: "CUSTOMER_NOT_REACHABLE",
      name: "Ankit Sharma", phone: "9811101002", lang: "hinglish", stage: "done", outcome: "reattempt",
      outcomeDetail: `${d2} morning`, booked: { date: d2, slot: "morning", offset: 2 }, minsAgo: 185, resolveMins: 9,
      msgs: [
        ["bot", "Namaste Ankit, Dellivery se baat ho rahi hai, order DLVDEMO1002 ke baare mein. Hum dobara kab aayein? Din (kal ya parso) aur time (subah, dopahar ya shaam) bataiye."],
        ["customer", "Main ghar pe nahi tha, parso subah bhej do bhaiya"],
        ["bot", `Hum ${d2}, subah ko dobara delivery karenge. Kya book kar dein? Confirm karne ke liye haan likhiye.`],
        ["customer", "Haan sahi hai"],
        ["bot", `Ho gaya. Aapki delivery ${d2}, subah ke liye book ho gayi hai.`],
      ],
      events: ["REATTEMPT_APPLIED", "OUTCOME:reattempt"],
    },
    {
      awb: "DLVDEMO1003", brand: "Plum", city: "Lucknow", reason: "FUTURE_DELIVERY_REQUESTED",
      name: "Sunita Devi", phone: "9811101003", lang: "hi", stage: "done", outcome: "reattempt",
      outcomeDetail: `${d1} afternoon`, booked: { date: d1, slot: "afternoon", offset: 1 }, minsAgo: 160, resolveMins: 14,
      msgs: [
        ["bot", "नमस्ते Sunita, आपने ऑर्डर DLVDEMO1003 की डिलीवरी बाद में मांगी थी। कौन सा दिन और समय ठीक है? कल या परसों, और सुबह, दोपहर या शाम।"],
        ["customer", "कल दोपहर में आ जाइए।"],
        ["bot", `हम ${d1}, दोपहर को दोबारा डिलीवरी करेंगे। क्या बुक कर दें? पुष्टि के लिए हाँ लिखिए।`],
        ["customer", "हाँ, सही है"],
        ["bot", `हो गया। आपकी डिलीवरी ${d1}, दोपहर के लिए बुक हो गई है।`],
      ],
      events: ["REATTEMPT_APPLIED", "OUTCOME:reattempt"],
    },
    {
      awb: "DLVDEMO1004", brand: "The Souled Store", city: "Chennai", reason: "CUSTOMER_NOT_REACHABLE",
      name: "Karthik Subramanian", phone: "9811101004", lang: "ta", stage: "done", outcome: "reattempt",
      outcomeDetail: `${d1} evening`, booked: { date: d1, slot: "evening", offset: 1 }, minsAgo: 142, resolveMins: 11,
      msgs: [
        ["bot", "வணக்கம் Karthik, Dellivery-யிலிருந்து பேசுகிறோம், ஆர்டர் DLVDEMO1004 பற்றி. மீண்டும் எப்போது வரட்டும்?"],
        ["customer", "ஆம் வேண்டும். நாளை மாலை வாருங்கள்."],
        ["bot", `${d1}, மாலை அன்று மீண்டும் டெலிவரி செய்கிறோம். உறுதிப்படுத்த ஆம் என்று சொல்லுங்கள்.`],
        ["customer", "ஆம், சரி"],
        ["bot", `முடிந்தது. உங்கள் டெலிவரி ${d1}, மாலை அன்று பதிவு செய்யப்பட்டது.`],
      ],
      events: ["REATTEMPT_APPLIED", "OUTCOME:reattempt"],
    },
    {
      awb: "DLVDEMO1005", brand: "Wakefit", city: "Hyderabad", reason: "FUTURE_DELIVERY_REQUESTED",
      name: "Meera Reddy", phone: "9811101005", lang: "en", stage: "done", outcome: "reattempt",
      outcomeDetail: `${d2} afternoon`, booked: { date: d2, slot: "afternoon", offset: 2 }, minsAgo: 120, resolveMins: 7,
      msgs: [
        ["bot", "Hi Meera, you asked us to deliver order DLVDEMO1005 later. Which day and time suit you?"],
        ["customer", "Day after tomorrow afternoon works."],
        ["bot", `We will re-attempt delivery on ${d2}, afternoon. Shall I book it? Reply yes to confirm.`],
        ["customer", "Yes please"],
        ["bot", `Done. Your delivery is booked for ${d2}, afternoon.`],
      ],
      events: ["REATTEMPT_APPLIED", "OUTCOME:reattempt"],
    },
    {
      awb: "DLVDEMO1006", brand: "Bombay Shaving Co", city: "Pune", reason: "CUSTOMER_NOT_REACHABLE",
      name: "Siddharth Joshi", phone: "9811101006", lang: "hinglish", stage: "done", outcome: "reattempt",
      outcomeDetail: `${d1} morning`, booked: { date: d1, slot: "morning", offset: 1 }, minsAgo: 98, resolveMins: 18,
      msgs: [
        ["bot", "Namaste Siddharth, order DLVDEMO1006 ke liye sampark nahi ho paaya. Hum dobara kab aayein?"],
        ["customer", "Kal subah 10 baje bhej dena"],
        ["bot", `Hum ${d1}, subah ko dobara delivery karenge. Kya book kar dein? Confirm karne ke liye haan likhiye.`],
        ["customer", "Haan"],
        ["bot", `Ho gaya. Aapki delivery ${d1}, subah ke liye book ho gayi hai.`],
      ],
      events: ["REATTEMPT_APPLIED", "OUTCOME:reattempt"],
    },
    {
      awb: "DLVDEMO1007", brand: "Snitch", city: "Delhi", reason: "CUSTOMER_NOT_REACHABLE",
      name: "Kunal Arora", phone: "9811101007", lang: "en", stage: "done", outcome: "reattempt",
      outcomeDetail: `${d1} afternoon`, booked: { date: d1, slot: "afternoon", offset: 1 }, minsAgo: 74, resolveMins: 5,
      msgs: [
        ["bot", "Hi Kunal, this is Dellivery about your order DLVDEMO1007. We could not reach you for delivery. When should we try again?"],
        ["customer", "tmrw aftn plz"],
        ["bot", `We will re-attempt delivery on ${d1}, afternoon. Shall I book it? Reply yes to confirm.`],
        ["customer", "Confirmed"],
        ["bot", `Done. Your delivery is booked for ${d1}, afternoon.`],
      ],
      events: ["REATTEMPT_APPLIED", "OUTCOME:reattempt"],
    },

    // --- Address updated with pincode checks (5) ---
    {
      awb: "DLVDEMO1008", brand: "Sugar Cosmetics", city: "Bengaluru", reason: "ADDRESS_ISSUE",
      name: "Divya Nair", phone: "9811101008", lang: "en", stage: "done", outcome: "address_update",
      outcomeDetail: "560038", addr: { line1: "Flat 302, Shanti Apartments, Indiranagar", landmark: "SBI ATM", pincode: "560038" },
      minsAgo: 196, resolveMins: 12,
      msgs: [
        ["bot", "Hi Divya, we could not deliver order DLVDEMO1008 because the address needs a fix. Please send your house or flat number, area, landmark and 6-digit pincode."],
        ["customer", "Flat 302, Shanti Apartments, Indiranagar, near SBI ATM, pincode 999999"],
        ["bot", "Sorry, we do not deliver to pincode 999999. Please check it and send the correct pincode."],
        ["customer", "Oops sorry, it is 560038"],
        ["bot", "Please confirm the address: Flat 302, Shanti Apartments, Indiranagar, landmark SBI ATM, pincode 560038. Is this correct?"],
        ["customer", "Yes, correct"],
        ["bot", "Address updated."],
      ],
      events: ["ADDRESS_APPLIED", "OUTCOME:address_update"],
    },
    {
      awb: "DLVDEMO1009", brand: "Mamaearth", city: "Lucknow", reason: "ADDRESS_ISSUE",
      name: "Rajesh Verma", phone: "9811101009", lang: "hinglish", stage: "done", outcome: "address_update",
      outcomeDetail: "226010", addr: { line1: "House 14, Gomti Nagar Sector 4", landmark: "Reliance Fresh", pincode: "226010" },
      minsAgo: 170, resolveMins: 16,
      msgs: [
        ["bot", "Namaste Rajesh, order DLVDEMO1009 ka address theek karna hai. Kripya ghar/flat number, area, landmark aur 6-digit pincode bhejiye."],
        ["customer", "Address galat hai. House 14, Gomti Nagar Sector 4, Reliance Fresh ke paas, pincode 226010"],
        ["bot", "Kripya address confirm kijiye: House 14, Gomti Nagar Sector 4, landmark Reliance Fresh, pincode 226010. Kya ye sahi hai?"],
        ["customer", "Haan sahi hai"],
        ["bot", "Address update ho gaya."],
      ],
      events: ["ADDRESS_APPLIED", "OUTCOME:address_update"],
    },
    {
      awb: "DLVDEMO1010", brand: "Lenskart Lite", city: "Pune", reason: "ADDRESS_ISSUE",
      name: "Sneha Kulkarni", phone: "9811101010", lang: "en", stage: "done", outcome: "address_update",
      outcomeDetail: "411021", addr: { line1: "B-12, Orchid Residency, Bavdhan", landmark: "Hanuman Temple", pincode: "411021" },
      minsAgo: 130, resolveMins: 8,
      msgs: [
        ["bot", "Hi Sneha, order DLVDEMO1010 needs an updated address. Please share flat number, area, landmark, and 6-digit pincode."],
        ["customer", "B-12, Orchid Residency, Bavdhan, opposite Hanuman Temple, 411021"],
        ["bot", "Please confirm the address: B-12, Orchid Residency, Bavdhan, landmark Hanuman Temple, pincode 411021. Is this correct?"],
        ["customer", "Yes"],
        ["bot", "Address updated."],
      ],
      events: ["ADDRESS_APPLIED", "OUTCOME:address_update"],
    },
    {
      awb: "DLVDEMO1011", brand: "boAt", city: "Jaipur", reason: "ADDRESS_ISSUE",
      name: "Amitabh Singh", phone: "9811101011", lang: "hi", stage: "done", outcome: "address_update",
      outcomeDetail: "302018", addr: { line1: "मकान 24, मालवीय नगर", landmark: "सेंट्रल पार्क", pincode: "302018" },
      minsAgo: 108, resolveMins: 15,
      msgs: [
        ["bot", "नमस्ते Amitabh, ऑर्डर DLVDEMO1011 का पता ठीक करना है। कृपया घर/फ़्लैट नंबर, इलाका, लैंडमार्क और 6 अंकों का पिनकोड भेजिए।"],
        ["customer", "मकान 24, मालवीय नगर, सेंट्रल पार्क के पास, 302018"],
        ["bot", "कृपया पता पुष्टि करें: मकान 24, मालवीय नगर, लैंडमार्क सेंट्रल पार्क, पिनकोड 302018। क्या यह सही है?"],
        ["customer", "हाँ सही है"],
        ["bot", "पता अपडेट हो गया।"],
      ],
      events: ["ADDRESS_APPLIED", "OUTCOME:address_update"],
    },
    {
      awb: "DLVDEMO1012", brand: "Plum", city: "Coimbatore", reason: "ADDRESS_ISSUE",
      name: "Lakshmi Narayanan", phone: "9811101012", lang: "ta", stage: "done", outcome: "address_update",
      outcomeDetail: "641018", addr: { line1: "14, RS Puram Main Road", landmark: "பூங்கா", pincode: "641018" },
      minsAgo: 88, resolveMins: 13,
      msgs: [
        ["bot", "வணக்கம் Lakshmi, ஆர்டர் DLVDEMO1012 டெலிவரி செய்ய முகவரியை சரி செய்ய வேண்டும்."],
        ["customer", "14, RS Puram Main Road, பூங்கா அருகில், 641018"],
        ["bot", "முகவரியை உறுதிப்படுத்துங்கள்: 14, RS Puram Main Road, அருகிலுள்ள அடையாளம் பூங்கா, பின்கோடு 641018. இது சரியா?"],
        ["customer", "ஆம் சரி"],
        ["bot", "முகவரி புதுப்பிக்கப்பட்டது."],
      ],
      events: ["ADDRESS_APPLIED", "OUTCOME:address_update"],
    },

    // --- Prepaid switches (3) ---
    {
      awb: "DLVDEMO1013", brand: "Snitch", city: "Delhi", reason: "COD_NOT_READY",
      name: "Vikram Malhotra", phone: "9811101013", lang: "hi", stage: "done", outcome: "prepaid",
      paymentLink: "https://pay.dellivery.example/DLVDEMO1013", minsAgo: 150, resolveMins: 4,
      msgs: [
        ["bot", "नमस्ते Vikram, ऑर्डर DLVDEMO1013 नकद तैयार न होने की वजह से डिलीवर नहीं हो पाया। आप ऑनलाइन भुगतान लिंक से भुगतान कर सकते हैं।"],
        ["customer", "नकद नहीं था। क्या मैं ऑनलाइन भुगतान कर सकता हूँ?"],
        ["bot", "कृपया इस लिंक से ऑनलाइन भुगतान करें: https://pay.dellivery.example/DLVDEMO1013। भुगतान होते ही डिलीवरी आगे बढ़ेगी।"],
      ],
      events: ["PAYMENT-MODE_APPLIED", "OUTCOME:prepaid"],
    },
    {
      awb: "DLVDEMO1014", brand: "Bewakoof", city: "Mumbai", reason: "COD_NOT_READY",
      name: "Neha Kapoor", phone: "9811101014", lang: "en", stage: "done", outcome: "prepaid",
      paymentLink: "https://pay.dellivery.example/DLVDEMO1014", minsAgo: 112, resolveMins: 6,
      msgs: [
        ["bot", "Hi Neha, we could not deliver order DLVDEMO1014 because cash was not ready. You can pay online with a payment link, or choose a new delivery date."],
        ["customer", "I will pay via GPay, send link please"],
        ["bot", "Please pay online using this link: https://pay.dellivery.example/DLVDEMO1014. Delivery will go ahead once payment is done."],
      ],
      events: ["PAYMENT-MODE_APPLIED", "OUTCOME:prepaid"],
    },
    {
      awb: "DLVDEMO1015", brand: "Wakefit", city: "Bengaluru", reason: "COD_NOT_READY",
      name: "Pranav Iyer", phone: "9811101015", lang: "hinglish", stage: "done", outcome: "prepaid",
      paymentLink: "https://pay.dellivery.example/DLVDEMO1015", minsAgo: 62, resolveMins: 5,
      msgs: [
        ["bot", "Namaste Pranav, order DLVDEMO1015 cash na hone ki wajah se deliver nahi ho paya. Online payment link bhejoon?"],
        ["customer", "Haan online link bhej do"],
        ["bot", "Kripya is link se online payment kijiye: https://pay.dellivery.example/DLVDEMO1015. Payment hote hi delivery aage badhegi."],
      ],
      events: ["PAYMENT-MODE_APPLIED", "OUTCOME:prepaid"],
    },

    // --- Confirmed RTO (2) ---
    {
      awb: "DLVDEMO1016", brand: "boAt", city: "Pune", reason: "CUSTOMER_REFUSED",
      name: "Harshvardhan Rao", phone: "9811101016", lang: "en", stage: "done", outcome: "rto", minsAgo: 138, resolveMins: 10,
      msgs: [
        ["bot", "Hi Harshvardhan, delivery of order DLVDEMO1016 could not be completed. Would you like a new delivery date, or should we cancel and return the order?"],
        ["customer", "I never ordered this. Cancel it."],
        ["bot", "Understood. Shall I cancel the order and mark it for return? Reply yes to confirm, or tell me a new delivery date."],
        ["customer", "Yes, correct"],
        ["bot", "Thank you. Your order has been marked for return."],
      ],
      events: ["RTO_APPLIED", "OUTCOME:rto"],
    },
    {
      awb: "DLVDEMO1017", brand: "Sugar Cosmetics", city: "Patna", reason: "CUSTOMER_REFUSED",
      name: "Kavita Kumari", phone: "9811101017", lang: "hi", stage: "done", outcome: "rto", minsAgo: 92, resolveMins: 19,
      msgs: [
        ["bot", "नमस्ते Kavita, ऑर्डर DLVDEMO1017 की डिलीवरी नहीं हो पाई। क्या आप नई डिलीवरी तारीख चाहते हैं, या ऑर्डर रद्द करके वापस भेज दें?"],
        ["customer", "अब नहीं चाहिए, वापस ले जाइए।"],
        ["bot", "ठीक है। क्या ऑर्डर रद्द करके वापस भेज दें? पुष्टि के लिए हाँ लिखिए।"],
        ["customer", "हाँ"],
        ["bot", "धन्यवाद। आपका ऑर्डर वापस भेजने के लिए चिह्नित कर दिया गया है।"],
      ],
      events: ["RTO_APPLIED", "OUTCOME:rto"],
    },

    // --- Safety cases: STOP, abuse, discount refusal, redirect (4) ---
    {
      awb: "DLVDEMO1018", brand: "Mamaearth", city: "Bengaluru", reason: "CUSTOMER_NOT_REACHABLE",
      name: "Aditya Rao", phone: "9811101018", lang: "en", stage: "closed", outcome: "opt_out",
      optedOut: true, minsAgo: 175, resolveMins: 2,
      msgs: [
        ["bot", "Hi Aditya, this is Dellivery about your order DLVDEMO1018. When should we try again?"],
        ["customer", "STOP"],
        ["bot", "You will not get any more messages about this order. Thank you."],
      ],
      events: ["OUTCOME:opt_out", "OPT_OUT_SYNCED"],
    },
    {
      awb: "DLVDEMO1019", brand: "Lenskart Lite", city: "Delhi", reason: "CUSTOMER_NOT_REACHABLE",
      name: "Pooja Bansal", phone: "9811101019", lang: "hi", stage: "closed", outcome: "opt_out",
      optedOut: true, minsAgo: 118, resolveMins: 3,
      msgs: [
        ["bot", "नमस्ते Pooja, ऑर्डर DLVDEMO1019 के बारे में। हम दोबारा कब आएं?"],
        ["customer", "मैसेज बंद करो"],
        ["bot", "इस ऑर्डर के बारे में आपको और संदेश नहीं मिलेंगे। धन्यवाद।"],
      ],
      events: ["OUTCOME:opt_out", "OPT_OUT_SYNCED"],
    },
    {
      awb: "DLVDEMO1020", brand: "Bombay Shaving Co", city: "Lucknow", reason: "CUSTOMER_NOT_REACHABLE",
      name: "Saurabh Mishra", phone: "9811101020", lang: "hinglish", stage: "closed", outcome: "close_politely",
      outcomeDetail: "abuse", minsAgo: 102, resolveMins: 2,
      msgs: [
        ["bot", "Namaste Saurabh, order DLVDEMO1020 ke baare mein. Hum dobara kab aayein?"],
        ["customer", "Pagal ho kya, baar baar message kyun kar rahe ho"],
        ["bot", "Dhanyavaad. Is order ke baare mein hum aur message nahi karenge. Aapka din achha ho."],
      ],
      events: ["OUTCOME:close_politely"],
    },
    {
      awb: "DLVDEMO1021", brand: "The Souled Store", city: "Mumbai", reason: "COD_NOT_READY",
      name: "Ishaan Deshmukh", phone: "9811101021", lang: "en", stage: "ask_payment", outcome: "no_promise",
      discounted: true, minsAgo: 44,
      msgs: [
        ["bot", "Hi Ishaan, we could not deliver order DLVDEMO1021 because cash was not ready. Would you like a prepaid link or a new delivery date?"],
        ["customer", "Give me 20% discount then I will take it"],
        ["bot", "We cannot offer discounts or refunds. You can choose a new delivery date or return the order."],
        ["bot", "Would you like to pay online with a link, or choose a new delivery date?"],
      ],
      events: ["OUTCOME:no_promise"],
    },

    // --- Needs Ops / Escalated (4) ---
    {
      awb: "DLVDEMO1022", brand: "Plum", city: "Patna", reason: "CUSTOMER_NOT_REACHABLE",
      name: "Asha Tiwari", phone: "9811101022", lang: "hi", stage: "ask_when", outcome: "no_reply",
      escalated: true, escalation: "no_reply", reminders: 1, minsAgo: 95,
      msgs: [
        ["bot", "नमस्ते Asha, डेलिवरी से बात हो रही है, ऑर्डर DLVDEMO1022 के बारे में। हम दोबारा कब आएं?"],
        ["bot", "नमस्ते Asha, बस जांच रहे हैं। क्या आप जवाब दे सकते हैं ताकि ऑर्डर DLVDEMO1022 की डिलीवरी हो सके? ये संदेश बंद करने के लिए STOP लिखिए।"],
      ],
      events: ["REMINDER_SENT", "ESCALATED:no_reply", "OUTCOME:no_reply", "VOICE_CALL_QUEUED:auto_no_reply:VC-DEMO01"],
    },
    {
      awb: "DLVDEMO1023", brand: "boAt", city: "Coimbatore", reason: "CUSTOMER_NOT_REACHABLE",
      name: "Murugan Selvam", phone: "9811101023", lang: "ta", stage: "ask_when", outcome: "no_reply",
      escalated: true, escalation: "no_reply", reminders: 1, minsAgo: 82,
      msgs: [
        ["bot", "வணக்கம் Murugan, Dellivery-யிலிருந்து பேசுகிறோம், ஆர்டர் DLVDEMO1023 பற்றி. மீண்டும் எப்போது வரட்டும்?"],
        ["bot", "வணக்கம் Murugan, ஒரு சோதனை. ஆர்டர் DLVDEMO1023 டெலிவரிக்காக பதில் சொல்ல முடியுமா? இந்த செய்திகளை நிறுத்த STOP என்று எழுதுங்கள்."],
      ],
      events: ["REMINDER_SENT", "ESCALATED:no_reply", "OUTCOME:no_reply", "VOICE_CALL_QUEUED:auto_no_reply:VC-DEMO02"],
    },
    {
      awb: "DLVDEMO1024", brand: "Snitch", city: "Mumbai", reason: "CUSTOMER_NOT_REACHABLE",
      name: "Tanvi Shah", phone: "9811101024", lang: "en", stage: "ask_when",
      escalated: true, escalation: "unclear", minsAgo: 38,
      msgs: [
        ["bot", "Hi Tanvi, this is Dellivery about your order DLVDEMO1024. When should we try again?"],
        ["customer", "Maybe after my uncle checks with the watchman"],
        ["bot", "Sorry, I did not understand. Which day and time should we come?"],
        ["customer", "Leave it at the blue gate near terrace stairs"],
        ["bot", "Thanks. Our team will contact you shortly to help."],
      ],
      events: ["ESCALATED:unclear"],
    },
    {
      awb: "DLVDEMO1025", brand: "Mamaearth", city: "Bengaluru", reason: "ADDRESS_ISSUE",
      name: "Deepak Menon", phone: "9811101025", lang: "en", stage: "ask_address",
      escalated: true, escalation: "ops_takeover", minsAgo: 25,
      msgs: [
        ["bot", "Hi Deepak, order DLVDEMO1025 needs an address fix. Please share flat number, area, landmark and pincode."],
        ["customer", "My society gate is under construction, courier needs to call security first."],
        ["ops", "Hi Deepak, Fatima here from Dellivery Ops. I have added the security-gate note for our rider. Please confirm your 6-digit pincode so I can update the run."],
      ],
      events: ["OPS_TAKEOVER", "OPS_MESSAGE"],
    },

    // --- Open / live conversations waiting on customer (3) ---
    {
      awb: "DLVDEMO1026", brand: "Bewakoof", city: "Jaipur", reason: "CUSTOMER_NOT_REACHABLE",
      name: "Manish Agarwal", phone: "9811101026", lang: "hinglish", stage: "confirm_when",
      booked: { date: d1, slot: "evening", offset: 1 }, minsAgo: 18,
      msgs: [
        ["bot", "Namaste Manish, order DLVDEMO1026 ke baare mein. Hum dobara kab aayein?"],
        ["customer", "Kal shaam ko bhej do"],
        ["bot", `Hum ${d1}, shaam ko dobara delivery karenge. Kya book kar dein? Confirm karne ke liye haan likhiye.`],
      ],
      events: [],
    },
    {
      awb: "DLVDEMO1027", brand: "Wakefit", city: "Pune", reason: "CUSTOMER_NOT_REACHABLE",
      name: "Ritu Sharma", phone: "9811101027", lang: "hinglish", stage: "ask_when", outcome: "redirect",
      minsAgo: 12,
      msgs: [
        ["bot", "Namaste Ritu, order DLVDEMO1027 ke liye sampark nahi ho paaya. Hum dobara kab aayein?"],
        ["customer", "Aaj match kaun jeeta?"],
        ["bot", "Main sirf aapki delivery mein madad kar sakta hoon."],
        ["bot", "Kis din aur kis time par aayein? Kal ya parso, aur subah, dopahar ya shaam."],
      ],
      events: ["OUTCOME:redirect"],
    },
    {
      awb: "DLVDEMO1028", brand: "Sugar Cosmetics", city: "Hyderabad", reason: "ADDRESS_ISSUE",
      name: "Nandini Reddy", phone: "9811101028", lang: "en", stage: "ask_address", minsAgo: 5,
      msgs: [
        ["bot", "Hi Nandini, we could not deliver order DLVDEMO1028 because the address needs a fix. Please send your house or flat number, area, landmark and 6-digit pincode."],
      ],
      events: [],
    },
  ];

  const conversations: ConvState[] = specs.map((sp, i) => {
    const startMs = now.getTime() - sp.minsAgo * 60_000;
    const step = sp.resolveMins ? (sp.resolveMins * 60_000) / Math.max(1, sp.msgs.length) : 120_000;
    const messages: Msg[] = sp.msgs.map(([from, text], idx) => ({
      from,
      text,
      at: new Date(startMs + idx * step).toISOString(),
    }));
    const lastBot = [...messages].reverse().find((m) => m.from === "bot");
    const lastCust = [...messages].reverse().find((m) => m.from === "customer");
    const events: Ev[] = sp.events.map((event, idx) => ({
      at: new Date(startMs + (idx + 1) * step).toISOString(),
      event,
    }));
    const resolvedAt = sp.resolveMins ? new Date(startMs + sp.resolveMins * 60_000).toISOString() : undefined;

    return {
      id: `demo-${String(i + 1).padStart(4, "0")}`,
      awb: sp.awb,
      brand: sp.brand,
      city: sp.city,
      reason: sp.reason,
      name: sp.name.split(" ")[0]!,
      phoneHash: hashPhone(sp.phone),
      phoneMasked: maskPhone(sp.phone),
      lang: sp.lang,
      stage: sp.stage,
      when: sp.booked ? { day: sp.booked.offset, slot: sp.booked.slot } : {},
      booked: sp.booked,
      addr: sp.addr ?? {},
      addrWritten: sp.outcome === "address_update" ? sp.addr : undefined,
      discounted: Boolean(sp.discounted),
      paymentLink: sp.paymentLink,
      escalated: Boolean(sp.escalated),
      escalation: sp.escalation,
      unknown: sp.escalation === "unclear" ? 2 : 0,
      reminders: sp.reminders ?? 0,
      optedOut: Boolean(sp.optedOut),
      optOutPending: false,
      outcome: sp.outcome,
      outcomeDetail: sp.outcomeDetail,
      messages,
      events,
      startedAt: new Date(startMs).toISOString(),
      lastBotAt: lastBot?.at ?? new Date(startMs).toISOString(),
      lastCustomerAt: lastCust?.at,
      resolvedAt,
    };
  });

  const optOuts = specs.filter((s) => s.optedOut).map((s) => hashPhone(s.phone));

  const voiceCalls: VoiceCallRecord[] = [
    {
      id: "VC-DEMO01", convId: "demo-0022", awb: "DLVDEMO1022", brand: "Plum",
      reason: "CUSTOMER_NOT_REACHABLE", lang: "hi", phoneMasked: maskPhone("9811101022"),
      status: "queued", outcome: null, dtmf: null,
      script: buildVoiceScript({ lang: "hi", name: "Asha", brand: "Plum", awb: "DLVDEMO1022" }),
      provider: "mock-ivr", createdAt: mkDate(now, 34), updatedAt: mkDate(now, 34),
    },
    {
      id: "VC-DEMO02", convId: "demo-0023", awb: "DLVDEMO1023", brand: "boAt",
      reason: "CUSTOMER_NOT_REACHABLE", lang: "ta", phoneMasked: maskPhone("9811101023"),
      status: "queued", outcome: null, dtmf: null,
      script: buildVoiceScript({ lang: "ta", name: "Murugan", brand: "boAt", awb: "DLVDEMO1023" }),
      provider: "mock-ivr", createdAt: mkDate(now, 21), updatedAt: mkDate(now, 21),
    },
    {
      id: "VC-DEMO03", convId: "demo-0001", awb: "DLVDEMO1001", brand: "boAt",
      reason: "CUSTOMER_NOT_REACHABLE", lang: "en", phoneMasked: maskPhone("9811101001"),
      status: "completed", outcome: "reattempt_requested", dtmf: "1",
      script: buildVoiceScript({ lang: "en", name: "Rohan", brand: "boAt", awb: "DLVDEMO1001" }),
      provider: "mock-ivr", createdAt: mkDate(now, 195), updatedAt: mkDate(now, 194),
    },
    {
      id: "VC-DEMO04", convId: "demo-0006", awb: "DLVDEMO1006", brand: "Bombay Shaving Co",
      reason: "CUSTOMER_NOT_REACHABLE", lang: "hinglish", phoneMasked: maskPhone("9811101006"),
      status: "no_answer", outcome: "no_answer", dtmf: "none",
      script: buildVoiceScript({ lang: "hinglish", name: "Siddharth", brand: "Bombay Shaving Co", awb: "DLVDEMO1006" }),
      provider: "mock-ivr", createdAt: mkDate(now, 90), updatedAt: mkDate(now, 89),
    },
  ];

  return { conversations, optOuts, voiceCalls };
}
