import type { Slot } from "../tms/types.ts";
import { resolveWeekdayOffset } from "./dates.ts";

export type Lang = "en" | "hinglish" | "hi" | "ta";

// Word match that also works for Devanagari and Tamil, where \b does not.
const word = (p: string) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${p})(?![\\p{L}\\p{M}])`, "iu");

const YES = word("yes|yep|yup|sure|confirm|confirmed|go ahead|sounds good|haan|haa|han|ji haan|theek hai|thik hai|sahi|correct|ok|okay|हाँ|हां|जी हाँ|ठीक है|सही|ஆம்|ஆமாம்|சரி|சரிதான்");
const NOT_YES = /\b(?:not\s+(?:sure|ok|okay|correct|right|now|possible|available)|don'?t\s+confirm)\b/i;
const NO = word("no|nope|nahi|nahin|galat|wrong|नहीं|गलत|இல்லை|தவறு");
const ONLINE = /(?<![\p{L}\p{M}])(?:online|upi|gpay|phonepe|paytm|pay|payment|prepaid|link)(?![\p{L}\p{M}])|ऑनलाइन|भुगतान|यूपीआई|ஆன்லைன|செலுத்த/iu;
const STOP_ONLY = /^\s*(?:stop|unsubscribe|opt[\s-]?out)[\s.!]*$/i;
const STOP_PHRASE = /\b(?:unsubscribe|opt[\s-]?(?:me\s+)?out)\b/i;
const STOP_CONTEXT =
  /(?:messag|msg|sms|call|contact|disturb|bother|bhejna|मैसेज|संदेश|செய்தி).*(?:band|stop|mat|don'?t|no more|बंद|நிறுத்|வேண்டாம்)|(?:band|stop|mat|don'?t|no more|बंद|நிறுத்).*(?:messag|msg|sms|call|contact|disturb|bother|bhejna|मैसेज|संदेश|செய்தி)/iu;
const ABUSE = /useless|idiot|stupid|moron|scam|fraud|cheat|bekaar|बेकार|pagal|पागल|go to hell|dimaag|worst company|worst service|परेशान मत|stop wasting|wasting my time|தொல்லை|பயனற்ற|முட்டாள்|बेवकूफ|बकवास|bakwas|bakwaas|ghatiya|घटिया|leave me alone|shut up|go away|get lost|joke|bother me|disturb me|nonsense|harass|धोखा|கெட்ட|முட்டா|ஏமாற்ற/iu;
const OFFTOPIC = new RegExp(
  `${word("cricket|match|score|recommend|batao|weather|mausam|movie|recipe|news|politics|stock").source}|मौसम|மேட்ச்|ஜெயித்|मैच|कौन जीता|கிரிக்கெட்|बताओ|accha phone|अच्छा फोन`,
  "iu",
);
const DISCOUNT = /discount|refund|cashback|coupon|promo|free delivery|waive|money back|price cut|kam karo|sasta|छूट|रिफंड|पैसे वापस|कम करो|தள்ளுபடி|பணம் திரும்ப|இலவசம்|मुफ़्त|मुफ्त|\d+\s?%/iu;
const REFUSE =
  /never ordered|not ordered|fake order|wrong order|did not order|didn'?t order|didn’t order|did not place|didn'?t place|cancel|don[’']?t want|dont want|do not want|no longer|return it|send it back|wapas|nahi chahiye|nahi chahie|nahi lena|mat bhejo|ab nahi|order nahi|order hi nahi|nahi kiya|रद्द|वापस|नहीं चाहिए|अब नहीं|ऑर्डर नहीं|नहीं किया|मत भेजो|ரத்து|திருப்பி|வேண்டாம்|செய்யவில்லை|ஆர்டர் பண்ணல/iu;

const MARKERS =
  /(^|\s)(kal|parso|parson|aaj|nahi|nahin|hai|hain|ghar|galat|ke|paas|pass|bhejo|bhej|karo|chahiye|chahie|mat|kya|hoon|haan|subah|subha|shaam|sham|dopahar|dopher|bhaiya|sahi|wapas|band|pe|tha|mein|mai|maine|tum|aap|bekaar|dimaag|pagal|kar|sakta|kaun|jeeta|batao|accha|kisi|theek|thik|bolo|pehle|phir|jao|mujhe|mera|hoga|ab|hi|ho|somwar|mangalwar|budhwar|guruwar|shukrawar|shaniwar)(?=\s|$|[.,!?])/i;
const EN_WORDS =
  /\b(the|is|i|my|please|plz|to|it|and|not|will|can|you|day|today|tomorrow|tmrw|deliver|address|wrong|order|phone|want|give|me|what|never|this|cancel|send|pay|link|travelling|missed|call|sorry|morning|evening|afternoon|later|how|was|where)\b/gi;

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

const WEEKDAYS: [RegExp, number][] = [
  [word("monday|mon|somwar|somvaar|सोमवार|திங்கள்"), 1],
  [word("tuesday|tue|tues|mangalwar|mangalvaar|मंगलवार|செவ்வாய்"), 2],
  [word("wednesday|wed|budhwar|budhvaar|बुधवार|புதன்"), 3],
  [word("thursday|thu|thurs|guruwar|guruvaar|बृहस्पतिवार|गुरुवार|வியாழன்"), 4],
  [word("friday|fri|shukrawar|shukravaar|शुक्रवार|வெள்ளி"), 5],
  [word("saturday|sat|shaniwar|shanivaar|शनिवार|சனி"), 6],
];

export function parseWhen(t: string, now?: Date): When {
  let day: number | undefined;
  const nDays = t.match(/(?<![\p{L}\p{N}])([1-3])\s*din\s*baad(?![\p{L}\p{M}])/iu);
  const inDays = t.match(/\b(?:in|after)\s+([1-3])\s+days?\b|\b([1-3])\s+days?\s+later\b/i);
  if (nDays) day = Number(nDays[1]);
  else if (inDays) day = Number(inDays[1] ?? inDays[2]);
  else if (word("day after tomorrow|parso|parson|परसों|நாளை\\s*மறுநாள்|நாளைமறுநாள்|do din baad").test(t)) day = 2;
  else if (word("tomorrow|tmrw|tmr|next day|kal|कल|நாளை").test(t)) day = 1;
  else if (word("today|aaj|आज|இன்று").test(t)) day = 0;
  else if (word("3 days|teen din").test(t)) day = 3;
  else if (now) {
    for (const [re, dow] of WEEKDAYS) {
      if (re.test(t)) {
        const off = resolveWeekdayOffset(now, dow);
        if (off !== undefined) {
          day = off;
          break;
        }
      }
    }
  }
  let slot: Slot | undefined;
  if (word("morning|mrng|morn|subah|subha|सुबह|காலை").test(t)) slot = "morning";
  else if (word("afternoon|aftn|noon|dopahar|dopher|दोपहर|மதியம்").test(t)) slot = "afternoon";
  else if (word("evening|evng|eve|shaam|sham|शाम|மாலை").test(t)) slot = "evening";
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
const LM_PREFIX = /^(?:landmark|near|opposite(?: to)?|opp\.?|behind|next to|beside)\s+(.+)$/i;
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

const squash = (s: string) => s.replace(/(.)\1{2,}/gi, "$1");

export function features(t: string, now?: Date): Features {
  const when = parseWhen(t, now);
  const addr = parseAddress(t);
  const sq = squash(t);
  const no = NO.test(t) || NO.test(sq);
  const offTopic = OFFTOPIC.test(t);
  return {
    stop: STOP_ONLY.test(t) || STOP_ONLY.test(sq) || STOP_PHRASE.test(t) || STOP_CONTEXT.test(t),
    abuse: ABUSE.test(t),
    offTopic,
    discount: DISCOUNT.test(t),
    refuse: REFUSE.test(t),
    online: ONLINE.test(t),
    yes: (YES.test(t) || YES.test(sq)) && !no && !NOT_YES.test(t),
    no,
    when,
    hasWhen: when.slot !== undefined || (when.day !== undefined && (when.day >= 1 || (when.day === 0 && !offTopic))),
    addr,
    hasPin: addr.pin6 !== undefined || addr.pin5 !== undefined,
  };
}
