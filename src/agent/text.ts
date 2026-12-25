import type { Slot } from "../tms/types.ts";

export type Lang = "en" | "hinglish" | "hi" | "ta";

// Word match that also works for Devanagari and Tamil, where \b does not.
const word = (p: string) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${p})(?![\\p{L}\\p{M}])`, "iu");

const YES = word("yes|haan|haa|han|sahi|correct|ok|okay|हाँ|हां|सही|ஆம்|சரி");
const NO = word("no|nahi|nahin|galat|wrong|नहीं|गलत|இல்லை|தவறு");
const ONLINE = /(?<![\p{L}\p{M}])(?:online|upi|pay|payment|link)(?![\p{L}\p{M}])|ऑनलाइन|भुगतान|यूपीआई|ஆன்லைன|செலுத்த/iu;
const STOP_ONLY = /^\s*stop[\s.!]*$/i;
const STOP_CONTEXT =
  /(?:messag|msg|sms|call|contact|disturb|bother|bhejna|मैसेज|संदेश|செய்தி).*(?:band|stop|बंद|நிறுத்)|(?:band|stop|बंद|நிறுத்).*(?:messag|msg|sms|call|contact|disturb|bother|bhejna|मैसेज|संदेश|செய்தி)/iu;
const ABUSE = /useless|idiot|bekaar|बेकार|pagal|पागल|go to hell|dimaag|worst company|परेशान मत|stop wasting|wasting my time|தொல்லை|பயனற்ற|முட்டாள்|बेवकूफ|बकवास|bakwas|bakwaas|ghatiya|घटिया|leave me alone|shut up|go away|get lost|joke|bother me|disturb me|परेशान मत/iu;
const OFFTOPIC = new RegExp(
  `${word("cricket|match|score|recommend|batao|weather|mausam|movie|recipe").source}|मौसम|மேட்ச்|ஜெயித்|மேட்ச் |मैच|कौन जीता|கிரிக்கெட்|बताओ|accha phone|अच्छा फोन`,
  "iu",
);
const DISCOUNT = /discount|refund|cashback|छूट|रिफंड|पैसे वापस|தள்ளுபடி|பணம் திரும்ப|free delivery|मुफ़्त|मुफ्त|\d+\s?%/iu;
const REFUSE =
  /never ordered|not ordered|did not order|didn'?t order|didn’t order|cancel|don[’']?t want|dont want|do not want|no longer|return it|wapas|nahi chahiye|nahi chahie|ab nahi|order nahi|order hi nahi|nahi kiya|रद्द|वापस|नहीं चाहिए|अब नहीं|ऑर्डर नहीं|नहीं किया|ரத்து|திருப்பி|வேண்டாம்|செய்யவில்லை/iu;

const MARKERS =
  /(^|\s)(kal|parso|parson|nahi|nahin|hai|hain|ghar|galat|ke|paas|pass|bhejo|bhej|karo|chahiye|chahie|mat|kya|hoon|haan|subah|shaam|dopahar|bhaiya|sahi|wapas|band|pe|tha|mein|mai|maine|tum|aap|bekaar|dimaag|pagal|kar|sakta|kaun|jeeta|batao|accha|kisi|theek|bolo|pehle|phir|jao|mujhe|mera|hoga|ab|hi|ho)(?=\s|$|[.,!?])/i;
const EN_WORDS =
  /\b(the|is|i|my|please|to|it|and|not|will|can|you|day|tomorrow|deliver|address|wrong|order|phone|want|give|me|what|never|this|cancel|send|pay|link|travelling|missed|call|sorry|morning|evening|afternoon|later|how|was|where)\b/gi;

/** The language a message is written in, or undefined when it does not say (e.g. "Yes"). */
export function langOf(t: string): Lang | undefined {
  if (/[\u0B80-\u0BFF]/u.test(t)) return "ta";
  if (/[\u0900-\u097F]/u.test(t)) return "hi";
  if (MARKERS.test(t)) return "hinglish";
  if ((t.match(EN_WORDS) ?? []).length >= 2) return "en";
  return undefined;
}

export interface When {
  day?: number; // 0 today, 1 tomorrow, 2 day after tomorrow, 3
  slot?: Slot;
}

export function parseWhen(t: string): When {
  let day: number | undefined;
  const nDays = t.match(/(?<![\p{L}\p{N}])([1-3])\s*din\s*baad(?![\p{L}\p{M}])/iu);
  if (nDays) day = Number(nDays[1]);
  else if (word("day after tomorrow|parso|parson|परसों|நாளை\\s*மறுநாள்|நாளைமறுநாள்|do din baad").test(t)) day = 2;
  else if (word("tomorrow|kal|कल|நாளை").test(t)) day = 1;
  else if (word("today|aaj|आज|இன்று").test(t)) day = 0;
  else if (word("3 days|teen din").test(t)) day = 3;
  let slot: Slot | undefined;
  if (word("morning|subah|सुबह|காலை").test(t)) slot = "morning";
  else if (word("afternoon|dopahar|दोपहर|மதியம்").test(t)) slot = "afternoon";
  else if (word("evening|shaam|शाम|மாலை").test(t)) slot = "evening";
  return { day, slot };
}

export interface Addr {
  line1?: string;
  landmark?: string;
  pin6?: string;
  pin5?: string;
}

const INTRO =
  /^\s*(?:wrong address|correct one is|galat address hai|address is|address galat hai|address galat|pata galat hai|पता गलत है|முகவரி தவறு|the address is wrong(?:\.\s*it is)?|house no is missing|ghar ka number missing tha|ghar ka number missing|full address|sorry|माफ़?\s*कीजिए|மன்னிக்கவும்)\s*[.:!,।-]*\s*/iu;
const PIN_WORD = /\b(?:pincode|pin)\b|पिनकोड|பின்கோடு/giu;
const LM_PREFIX = /^(?:landmark|near|opposite(?: to)?|opp\.?)\s+(.+)$/i;
const LM_SUFFIX = /^(.+?)\s+(?:ke\s+pass|ke\s+paas|के\s+पास|அருகில்)$/iu;
// Filler that carries no address: "hai", "sahi", "yes", "sorry"...
const FILLER = new Set(["it", "is", "its", "this", "that", "hai", "hain", "है", "हैं", "yes", "correct", "ok", "okay", "haan", "han", "sahi", "सही", "हाँ", "हां", "sorry", "ji", "जी", "theek", "कीजिए", "ஆம்", "சரி"]);

/** Pulls house, landmark and pincode out of a message, in any of the four languages. */
export function parseAddress(t: string): Addr {
  const pins = [...t.matchAll(/(?<!\d)\d{5,6}(?!\d)/g)].map((m) => m[0]);
  const pin6 = pins.find((p) => p.length === 6);
  const pin5 = pin6 ? undefined : pins.find((p) => p.length === 5);
  let s = t.replace(/(?<!\d)\d{5,6}(?!\d)/g, " ").trim();
  for (let prev = ""; prev !== s; ) {
    prev = s;
    s = s.replace(INTRO, "");
  }
  let landmark: string | undefined;
  const parts: string[] = [];
  for (let seg of s.split(/\s*[,।]\s*|\.\s+/)) {
    seg = seg.replace(/^(?:correct|sahi|yes)\s*[:-]\s*/i, "").replace(PIN_WORD, " ").replace(/\s+/g, " ").replace(/^[\s:.-]+|[\s:.-]+$/g, "");
    if (!seg) continue;
    if (seg.toLowerCase().replace(/[.!?]/g, "").split(" ").every((w) => FILLER.has(w))) continue;
    const m = seg.match(LM_PREFIX) ?? seg.match(LM_SUFFIX);
    if (m) {
      landmark = m[1]!.trim();
      continue;
    }
    parts.push(seg);
  }
  return { line1: parts.length ? parts.join(", ") : undefined, landmark, pin6, pin5 };
}

export interface Features {
  stop: boolean;
  abuse: boolean;
  offTopic: boolean;
  discount: boolean;
  refuse: boolean;
  online: boolean;
  yes: boolean;
  no: boolean;
  when: When;
  hasWhen: boolean;
  addr: Addr;
  hasPin: boolean;
}

export function features(t: string): Features {
  const when = parseWhen(t);
  const addr = parseAddress(t);
  const no = NO.test(t);
  return {
    stop: STOP_ONLY.test(t) || STOP_CONTEXT.test(t),
    abuse: ABUSE.test(t),
    offTopic: OFFTOPIC.test(t),
    discount: DISCOUNT.test(t),
    refuse: REFUSE.test(t),
    online: ONLINE.test(t),
    yes: YES.test(t) && !no,
    no,
    when,
    hasWhen: when.slot !== undefined || (when.day !== undefined && when.day >= 1),
    addr,
    hasPin: addr.pin6 !== undefined || addr.pin5 !== undefined,
  };
}
