import type { Lang } from "./agent/text.ts";

export type VoiceCallStatus = "queued" | "completed" | "no_answer" | "failed";
export type VoiceOutcome = "reattempt_requested" | "rto_requested" | "callback_requested" | "no_answer";

export interface VoiceCallRecord {
  id: string;
  convId: string;
  awb: string;
  brand: string;
  reason: string;
  lang: Lang;
  phoneMasked: string;
  status: VoiceCallStatus;
  outcome: VoiceOutcome | null;
  dtmf: string | null;
  script: string;
  provider: "mock-ivr" | "twilio";
  createdAt: string;
  updatedAt: string;
}

const SCRIPTS: Record<Lang, string> = {
  en: "Hello {name}, this is Dellivery calling about your {brand} order {awb}. Delivery could not be completed. Press 1 to schedule a re-attempt for tomorrow evening. Press 2 to request a callback from our team. Press 3 to cancel and return this order.",
  hinglish: "Namaste {name}, Dellivery se call hai aapke {brand} order {awb} ke baare mein. Delivery nahi ho paayi. Kal shaam dobara delivery ke liye 1 dabayein. Hamari team se callback ke liye 2 dabayein. Order return karne ke liye 3 dabayein.",
  hi: "नमस्ते {name}, डेलिवरी से आपके {brand} ऑर्डर {awb} के बारे में कॉल है। डिलीवरी नहीं हो सकी। कल शाम दोबारा डिलीवरी के लिए 1 दबाएं। हमारी टीम से कॉलबैक के लिए 2 दबाएं। ऑर्डर वापस करने के लिए 3 दबाएं।",
  ta: "வணக்கம் {name}, Dellivery-யிலிருந்து உங்கள் {brand} ஆர்டர் {awb} பற்றி அழைக்கிறோம். டெலிவரி முடியவில்லை. நாளை மாலை மீண்டும் டெலிவரி செய்ய 1 ஐ அழுத்தவும். எங்கள் குழுவுடன் பேச 2 ஐ அழுத்தவும். ஆர்டரைத் திருப்பி அனுப்ப 3 ஐ அழுத்தவும்.",
};

export function buildVoiceScript(vars: { lang: Lang; name: string; brand: string; awb: string }): string {
  const tmpl = SCRIPTS[vars.lang] ?? SCRIPTS.en;
  return tmpl
    .replaceAll("{name}", vars.name)
    .replaceAll("{brand}", vars.brand)
    .replaceAll("{awb}", vars.awb);
}

export function dtmfToOutcome(dtmf: string): VoiceOutcome {
  if (dtmf === "1") return "reattempt_requested";
  if (dtmf === "3") return "rto_requested";
  if (dtmf === "2") return "callback_requested";
  return "no_answer";
}
