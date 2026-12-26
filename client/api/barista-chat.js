import {
  buildAbuseResponse,
  containsExtremeHateOrSlurs,
  isStiffSafetyRefusal,
} from '../lib/profanityGuard.js';
import { normalizeUrduDisplayText } from '../lib/urduPhonetics.js';

/**
 * Ultra-Low-Latency Streaming AI Voice Barista Endpoint for Hasan (Brew House Cafe)
 *
 * Performance architecture (~350–650ms live LLM, ~5ms cached common queries):
 *  1. Normalized Top-15 Common Cafe Query Cache + 10-min LRU cache -> near-instant JSON + Edge CDN-cached MP3!
 *  2. Local Menu Pre-Filter -> passes ONLY top 10–12 matching items (id, name, price, category — zero descriptions),
 *     and 0 items for greetings/small talk/jokes -> ~85% smaller prompt!
 *  3. Zero-thinking fastest models:
 *     - Gemini: gemini-2.5-flash-lite / gemini-2.5-flash with thinkingConfig: { thinkingBudget: 0 }
 *     - OpenAI: gpt-4.1-mini / gpt-4o-mini
 *     - Groq: qwen/qwen3.8-27b (reasoning_effort: 'none') -> openai/gpt-oss-20b -> openai/gpt-oss-120b
 *     all capped at max_tokens: 140 with spoken_reply emitted FIRST via SSE!
 */

const ALLOWED_INTENTS = new Set([
  'order',
  'recommendation',
  'menu_question',
  'small_talk',
  'playful_or_troll',
  'abusive_or_profanity',
  'unclear_audio',
]);

const NO_PICK_INTENTS = new Set([
  'small_talk',
  'playful_or_troll',
  'abusive_or_profanity',
  'unclear_audio',
]);

const ALLOWED_ACTIONS = new Set([
  'none',
  'open_basket',
  'call_waiter',
  'request_bill',
  'open_wifi',
]);

// Warm-isolate LRU cache for repeated single-turn queries (10-min TTL, max 64 entries)
const RESPONSE_LRU = new Map();
const LRU_TTL_MS = 10 * 60 * 1000;

function lruGet(key) {
  const hit = RESPONSE_LRU.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > LRU_TTL_MS) {
    RESPONSE_LRU.delete(key);
    return null;
  }
  return hit.value;
}

function lruSet(key, value) {
  if (RESPONSE_LRU.size >= 64) {
    const oldestKey = RESPONSE_LRU.keys().next().value;
    if (oldestKey) RESPONSE_LRU.delete(oldestKey);
  }
  RESPONSE_LRU.set(key, { at: Date.now(), value });
}

function normalizeQueryKey(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[?!.,'’"“”؟۔]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeParseJson(rawText) {
  if (typeof rawText !== 'string') return null;
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function findMenuItem(menuSummary, candidate) {
  if (!Array.isArray(menuSummary) || !candidate) return null;
  const candId = typeof candidate === 'object' ? String(candidate.id || '').trim().toLowerCase() : '';
  const candName = (typeof candidate === 'object' ? String(candidate.name || '') : String(candidate || ''))
    .trim()
    .toLowerCase();

  if (candId) {
    const byId = menuSummary.find((m) => String(m.id || '').trim().toLowerCase() === candId);
    if (byId) return byId;
  }
  if (candName) {
    const exact = menuSummary.find((m) => String(m.name || '').trim().toLowerCase() === candName);
    if (exact) return exact;
    const partial = menuSummary.find((m) => String(m.name || '').trim().toLowerCase().includes(candName));
    if (partial) return partial;
  }
  return null;
}

function cardFromMenu(menuSummary, names = []) {
  const cards = [];
  for (const name of names) {
    const hit = findMenuItem(menuSummary, name);
    if (hit && !cards.some((c) => c.name === hit.name)) {
      cards.push({
        id: String(hit.id || hit.name),
        name: String(hit.name),
        price: Number(hit.price) || 0,
        description: String(hit.description || 'Freshly prepared at Brew House.').slice(0, 140),
      });
    }
  }
  return cards.slice(0, 2);
}

const URDU_MENU_NAMES = [
  [/iced spanish latte/i, 'آئس اسپینش لاٹے'],
  [/iced latte/i, 'آئس لاٹے'],
  [/iced americano/i, 'آئس امریکانو'],
  [/cold brew/i, 'کولڈ بریو'],
  [/pistachio latte/i, 'پستہ لاٹے'],
  [/salted caramel latte/i, 'سالٹڈ کیرامل لاٹے'],
  [/flat white/i, 'فلیٹ وائٹ'],
  [/cappuccino/i, 'کیپوچینو'],
  [/double espresso/i, 'ڈبل ایسپریسو'],
  [/espresso/i, 'ایسپریسو'],
  [/americano/i, 'امریکانو'],
  [/cortado/i, 'کورٹاڈو'],
  [/vienna coffee/i, 'ویانا کافی'],
  [/irish coffee/i, 'آئرش کافی'],
  [/chicken club sandwich/i, 'چکن کلب سینڈوچ'],
  [/chicken pesto panini/i, 'چکن پیسٹو پینینی'],
  [/grilled chicken.*cheese sandwich/i, 'گرلڈ چکن اینڈ چیز سینڈوچ'],
  [/smoked turkey.*swiss sandwich/i, 'اسموکڈ ٹرکی اینڈ سوئس سینڈوچ'],
  [/avocado.*egg toast/i, 'ایووکاڈو اینڈ ایگ ٹوسٹ'],
  [/chocolate fudge brownie/i, 'چاکلیٹ فج براؤنی'],
  [/almond croissant/i, 'آلمنڈ کروسانٹ'],
  [/butter croissant/i, 'بٹر کروسانٹ'],
  [/new york cheesecake/i, 'نیویارک چیز کیک'],
  [/karak chai/i, 'کڑک چائے'],
  [/kashmiri pink tea/i, 'کشمیری گلابی چائے'],
  [/matcha/i, 'ماچا'],
  [/latte/i, 'لاٹے'],
];

function toUrduMenuName(name) {
  const raw = String(name || '').trim();
  for (const [re, urdu] of URDU_MENU_NAMES) {
    if (re.test(raw)) return urdu;
  }
  return raw;
}

const URDU_SCRIPT_DETECT_RE = /[\u0600-\u06FF]/;
const DEVANAGARI_DETECT_RE = /[\u0900-\u097F]/;
const ROMAN_URDU_DETECT_RE = /\b(?:tum|aap|yaar|bhai|bhaar|jao|karo|kya|kia|hai|hain|ho|hoon|hun|nahi|nai|mujhe|mera|meri|teri|tera|chahiye|chahie|batao|bataiye|dikhao|theek|kuch|mein|aur|sunao|halchal|haal|kaisa|kaisi|kaise|kese|thanda|thandi|garam|pilao|peena|peene|khana|khane|bhook|bhookh|thak|gaya|gayi|acha|achha|shukriya|shukria|jazakallah|salam|assalam|walaikum|wsalam|scene|haan|hanji|bilkul|dafa|bakwas|chalo|abhi|bohat|bahut|lagta|meetha|meethi|kitne|kitna|kitnay|qeemat|sasta|sasti|bulao|mangwana|mangwa|le\s*aao|allah\s*hafiz|khuda\s*hafiz|nashta|kahan|kidhar)\b/i;

function detectReplyLang(userText, voiceLang = 'en-US') {
  const raw = String(userText || '').trim();
  if (URDU_SCRIPT_DETECT_RE.test(raw)) return 'ur';
  if (DEVANAGARI_DETECT_RE.test(raw)) return 'ur';
  if (ROMAN_URDU_DETECT_RE.test(raw)) return 'ur';
  if (String(voiceLang || '').trim().toLowerCase().startsWith('ur')) return 'ur';
  return 'en';
}

/**
 * Zero-Latency Top-15 Common Cafe Query Cache (~5ms JSON + Edge CDN-cached MP3 audio!).
 * Returns a fully structured bilingual (natural English or natural Pakistani Urdu) response.
 */
function matchCommonCafeCache(rawMessage, menuSummary, tableContext = {}, voiceLang = 'en-US') {
  const key = normalizeQueryKey(rawMessage);
  if (!key || key.length > 72) return null;

  const replyLang = detectReplyLang(rawMessage, voiceLang);
  const isUrdu = replyLang === 'ur';
  const wifiSsid = tableContext.wifiSsid || 'BrewHouse_Guest_5G';
  const wifiPass = tableContext.wifiPass || 'FreshBeans2026';

  // 1. Wa Alaikum Assalam (guest returning Hasan's Salam -> never echo Wa Alaikum Assalam back)
  if (/^(wa\s*alaikum\s*assalam|walaikum\s*assalam|wsalam|ws|وعلیکم\s*السلام|وعليكم\s*السلام)$/.test(key)) {
    return {
      intent: 'small_talk',
      show_barista_pick: false,
      replyLang,
      spoken_reply: isUrdu
        ? 'خوش آمدید! بتائیں، آج گرم کافی لینا پسند کریں گے، کچھ ٹھنڈا، یا کھانے کے لیے کچھ منگوائیں؟'
        : 'So glad you are here! Are you craving hot coffee, something iced, or a warm bite?',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 2. Simple Greeting
  if (/^(hi|hey|hello|helo|assalamu alaikum|assalam o alaikum|salam|aoa|good morning|good afternoon|good evening|السلام\s*علیکم|اسلام\s*علیکم|السلام\s*عليكم|سلام|ہیلو)$/.test(key)) {
    return {
      intent: 'small_talk',
      show_barista_pick: false,
      replyLang,
      spoken_reply: isUrdu
        ? 'السلام علیکم! بریو ہاؤس میں خوش آمدید۔ آپ ٹھنڈی کافی لینا چاہیں گے، گرم ایسپریسو، یا کھانے کے لیے کچھ؟'
        : 'Assalamu Alaikum! Welcome to Brew House. Want a cold coffee, hot espresso, or a bite?',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 2b. Fast Small-Talk Cache (how are you / aur sunao / who are you / thanks -> ~5ms + CDN-cached voice!)
  if (/^(how are you|how r u|whats up|what is up|how is it going|aur sunao|kya haal hai|kya haal chaal hai|kya halchal hai|kaise ho|kese ho|aap kaise hain|کیسے ہو|آپ کیسے ہیں|کیا حال ہے|کیا حال چال ہے|اور سناؤ|اور سناؤ کیا حال چال ہے)$/.test(key)) {
    return {
      intent: 'small_talk',
      show_barista_pick: false,
      replyLang,
      spoken_reply: isUrdu
        ? 'الحمدللہ بالکل ٹھیک ہوں، آپ سنائیں؟ آج کیفے میں بڑی اچھی رونق ہے، کافی یا چائے لیں گے؟'
        : 'Doing great, thanks for asking! What can I pour for you today — coffee, chai, or a bite?',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  if (/^(who are you|what is your name|whats your name|aap ka naam kya hai|tumhara naam kya hai|آپ کا نام کیا ہے|تمہارا نام کیا ہے|آپ کون ہیں)$/.test(key)) {
    return {
      intent: 'small_talk',
      show_barista_pick: false,
      replyLang,
      spoken_reply: isUrdu
        ? 'میرا نام حسن ہے، میں بریو ہاؤس کیفے کا بارسٹا ہوں۔ بتائیے آج کیا لینا پسند کریں گے؟'
        : 'I am Hasan, head barista here at Brew House Cafe. What are you in the mood for today?',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  if (/^(thanks|thank you|thx|shukriya|shukria|jazakallah|شکریہ|جزاک اللہ)$/.test(key)) {
    return {
      intent: 'small_talk',
      show_barista_pick: false,
      replyLang,
      spoken_reply: isUrdu
        ? 'کوئی بات نہیں، خوشی ہوئی! کچھ اور چاہیے ہو تو ضرور بتائیے گا۔'
        : 'Always a pleasure! Just tap me anytime if you need another coffee or bite.',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  const spokenPrice = (card, fallback) => {
    const p = Math.round(Number(card?.price) || fallback || 0);
    if (p <= 0) return '';
    return isUrdu ? `${p} روپے` : `${p} rupees`;
  };

  // 3. Cold Coffee Recommendation
  if (/^(recommend (a |me a )?cold coffee|cold coffee|iced coffee|something cold|recommend (an )?iced coffee|thandi coffee|kuch thanda|iced drink|ٹھنڈی کافی|کچھ ٹھنڈا|آئسڈ کافی|کولڈ کافی)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Iced Spanish Latte', 'Iced Latte']);
    const [c1, c2] = cards;
    const reply = isUrdu
      ? (c1 && c2
          ? `ہماری ${toUrduMenuName(c1.name)} ${spokenPrice(c1, 650)} کی ہے، یا پھر ${toUrduMenuName(c2.name)} ${spokenPrice(c2, 600)} میں ضرور آزمائیں۔`
          : c1
            ? `ہماری ${toUrduMenuName(c1.name)} ${spokenPrice(c1, 650)} میں ضرور آزمائیں۔`
            : 'ہماری ٹھنڈی اسپینش لاٹے یا آئس لاٹے بہت پسند کی جاتی ہے۔')
      : (c1 && c2
          ? `Go for our ${c1.name} at ${spokenPrice(c1, 650)}, or a crisp ${c2.name} at ${spokenPrice(c2, 600)}.`
          : c1
            ? `Go for our ${c1.name} at ${spokenPrice(c1, 650)}.`
            : 'Try our chilled Iced Spanish Latte or a crisp Iced Latte over ice.');
    return {
      intent: 'recommendation',
      show_barista_pick: cards.length > 0,
      replyLang,
      spoken_reply: reply,
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 4. Hot Coffee Recommendation
  if (/^(recommend (a |me a )?hot coffee|hot coffee|something hot|warm coffee|garam coffee|espresso|گرم کافی|کچھ گرم|ایسپریسو)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Flat White', 'Pistachio Latte']);
    const [c1, c2] = cards;
    const reply = isUrdu
      ? (c1 && c2
          ? `ہماری ${toUrduMenuName(c1.name)} ${spokenPrice(c1, 600)} کی ہے، یا پھر اسپیشل ${toUrduMenuName(c2.name)} ${spokenPrice(c2, 720)} میں ضرور آزمائیں۔`
          : c1
            ? `ہماری ${toUrduMenuName(c1.name)} ${spokenPrice(c1, 600)} میں ضرور آزمائیں۔`
            : 'ہماری فلیٹ وائٹ یا پستہ لاٹے بہت شاندار ہیں۔')
      : (c1 && c2
          ? `Try our silky ${c1.name} for ${spokenPrice(c1, 600)}, or our signature ${c2.name} at ${spokenPrice(c2, 720)}.`
          : c1
            ? `Try our silky ${c1.name} for ${spokenPrice(c1, 600)}.`
            : 'Try our silky Flat White or our signature Pistachio Latte.');
    return {
      intent: 'recommendation',
      show_barista_pick: cards.length > 0,
      replyLang,
      spoken_reply: reply,
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 5. Best Seller / Popular / Generic Recommend
  if (/^(best seller|bestseller|what is your best seller|whats your best seller|popular|most popular|signature|recommend something|suggest something|what should i order|سب سے اچھا کیا ہے|مشہور کیا ہے|کیا آرڈر کروں|کچھ اچھا بتاؤ)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Iced Spanish Latte', 'Chicken Club Sandwich']);
    const [c1, c2] = cards;
    const reply = isUrdu
      ? (c1 && c2
          ? `ہمارے مہمان ${toUrduMenuName(c1.name)} ${spokenPrice(c1, 650)} میں اور ${toUrduMenuName(c2.name)} ${spokenPrice(c2, 790)} میں بہت شوق سے منگواتے ہیں۔`
          : c1
            ? `ہماری ${toUrduMenuName(c1.name)} ${spokenPrice(c1, 650)} میں سب سے زیادہ پسند کی جاتی ہے۔`
            : 'ہماری آئسڈ اسپینش لاٹے اور چکن کلب سینڈوچ سب سے زیادہ مشہور ہیں۔')
      : (c1 && c2
          ? `Guests love our ${c1.name} at ${spokenPrice(c1, 650)} and ${c2.name} at ${spokenPrice(c2, 790)}.`
          : c1
            ? `Guests love our ${c1.name} at ${spokenPrice(c1, 650)}.`
            : 'Guests love our Iced Spanish Latte and Chicken Club Sandwich.');
    return {
      intent: 'recommendation',
      show_barista_pick: cards.length > 0,
      replyLang,
      spoken_reply: reply,
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 6. Something Sweet / Dessert
  if (/^(something sweet|dessert|desserts|sweet|bakery|pastry|cake|brownie|meetha|میٹھا|کچھ میٹھا|کیک|براؤنی|بیکری)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Chocolate Fudge Brownie', 'Butter Croissant']);
    const [c1, c2] = cards;
    const reply = isUrdu
      ? (c1 && c2
          ? `ہماری گرم ${toUrduMenuName(c1.name)} ${spokenPrice(c1, 420)} کی ہے، اور تازہ ${toUrduMenuName(c2.name)} ${spokenPrice(c2, 380)} کا ہے۔`
          : c1
            ? `ہماری گرم ${toUrduMenuName(c1.name)} ${spokenPrice(c1, 420)} کی ہے۔`
            : 'ہماری گرم چاکلیٹ فج براؤنی یا تازہ بٹر کروسانٹ ضرور آزمائیں۔')
      : (c1 && c2
          ? `Our warm ${c1.name} is ${spokenPrice(c1, 420)}, and our flaky ${c2.name} is ${spokenPrice(c2, 380)}.`
          : c1
            ? `Our warm ${c1.name} is ${spokenPrice(c1, 420)}.`
            : 'Try our warm Chocolate Fudge Brownie or flaky Butter Croissant.');
    return {
      intent: 'recommendation',
      show_barista_pick: cards.length > 0,
      replyLang,
      spoken_reply: reply,
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 7. Hungry / Food / Sandwiches
  if (/^(im hungry|i am hungry|hungry|food|something to eat|sandwich|sandwiches|bhook lagi hai|بھوک لگی ہے|کھانا|کچھ کھانے کے لیے|سینڈوچ)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Chicken Club Sandwich', 'Chicken Pesto Panini']);
    const [c1, c2] = cards;
    const reply = isUrdu
      ? (c1 && c2
          ? `ہمارا ${toUrduMenuName(c1.name)} ${spokenPrice(c1, 790)} کا ہے، یا پھر ${toUrduMenuName(c2.name)} ${spokenPrice(c2, 820)} میں لے لیں۔`
          : c1
            ? `ہمارا ${toUrduMenuName(c1.name)} ${spokenPrice(c1, 790)} میں بہت مزیدار ہے۔`
            : 'ہمارا چکن کلب سینڈوچ اور چکن پیسٹو پینینی کچن کے سب سے بہترین آئٹمز ہیں۔')
      : (c1 && c2
          ? `Our ${c1.name} is ${spokenPrice(c1, 790)}, or grab the ${c2.name} at ${spokenPrice(c2, 820)}.`
          : c1
            ? `Our ${c1.name} is ${spokenPrice(c1, 790)}.`
            : 'Our Chicken Club Sandwich and Chicken Pesto Panini are café favorites.');
    return {
      intent: 'recommendation',
      show_barista_pick: cards.length > 0,
      replyLang,
      spoken_reply: reply,
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 8. Chai / Tea
  if (/^(chai|tea|karak chai|i want tea|i want chai|chai pilao|چائے|کڑک چائے|چائے پلاؤ|چائے چاہیے)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Karak Chai', 'Kashmiri Pink Tea']);
    const [c1, c2] = cards;
    const reply = isUrdu
      ? (c1 && c2
          ? `ہماری ${toUrduMenuName(c1.name)} ${spokenPrice(c1, 280)} کی ہے، یا پھر ${toUrduMenuName(c2.name)} ${spokenPrice(c2, 350)} میں ضرور پئیں۔`
          : c1
            ? `ہماری ${toUrduMenuName(c1.name)} ${spokenPrice(c1, 280)} کی ہے، بہت لاجواب بنتی ہے۔`
            : 'ہماری کڑک چائے اور کشمیری گلابی چائے بہت شوق سے پی جاتی ہیں۔')
      : (c1 && c2
          ? `Our slow-brewed ${c1.name} is ${spokenPrice(c1, 280)}, or try ${c2.name} for ${spokenPrice(c2, 350)}.`
          : c1
            ? `Our slow-brewed ${c1.name} is ${spokenPrice(c1, 280)}.`
            : 'Our slow-brewed Karak Chai and Kashmiri Pink Tea are house favorites.');
    return {
      intent: 'recommendation',
      show_barista_pick: cards.length > 0,
      replyLang,
      spoken_reply: reply,
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 9. Menu Overview
  if (/^(menu|show menu|what do you have|whats on the menu|full menu|مینو|مینو دکھاؤ|کیا کیا ہے)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Iced Spanish Latte', 'Butter Croissant']);
    return {
      intent: 'menu_question',
      show_barista_pick: false,
      replyLang,
      spoken_reply: isUrdu
        ? 'ہمارے پاس گرم اور ٹھنڈی اسپیشلٹی کافی، تازہ سینڈوچز اور ٹوسٹ، کڑک چائے اور بیکری پیسٹریز موجود ہیں۔'
        : 'We serve hot and iced specialty coffee, artisan sandwiches and toast, chai, and fresh bakery pastries.',
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 10. Wi-Fi
  if (/^(wifi|wi fi|wifi password|wi fi password|internet|password|وائی فائی|وائی فائی پاسورڈ|پاسورڈ)$/.test(key)) {
    return {
      intent: 'menu_question',
      show_barista_pick: false,
      replyLang,
      spoken_reply: isUrdu
        ? 'میں نے فری وائی فائی آپ کی اسکرین پر کھول دیا ہے، آپ آسانی سے پاس ورڈ کاپی کر سکتے ہیں۔'
        : `Free Wi-Fi is ${wifiSsid}, password ${wifiPass}. Opening the QR card on your screen now.`,
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'open_wifi',
      skip_tts: false,
    };
  }

  // 11. Opening Hours
  if (/^(hours|timings|opening hours|when do you close|when do you open|ٹائمنگ|کب کھلتا ہے|کب بند ہوتا ہے)$/.test(key)) {
    return {
      intent: 'menu_question',
      show_barista_pick: false,
      replyLang,
      spoken_reply: isUrdu
        ? 'بریو ہاؤس روزانہ صبح آٹھ بجے سے رات ساڑھے گیارہ بجے تک کھلا رہتا ہے۔'
        : 'Brew House is open daily from 8 AM until 11:30 PM on MM Alam Road, Gulberg Three.',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 12. Location
  if (/^(location|address|where are you|where is brew house|لوکیشن|ایڈریس|کہاں ہے)$/.test(key)) {
    return {
      intent: 'menu_question',
      show_barista_pick: false,
      replyLang,
      spoken_reply: isUrdu
        ? 'آپ اس وقت ایم ایم عالم روڈ، گلبرگ تھری لاہور میں بریو ہاؤس کیفے پر موجود ہیں۔'
        : 'You are at Brew House Cafe on MM Alam Road, Gulberg Three, Lahore.',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 13. Call Waiter
  if (/^(call waiter|call a waiter|waiter|need waiter|waiter bulao|ویٹر|ویٹر بلاؤ|ویٹر کو بلاؤ)$/.test(key)) {
    return {
      intent: 'order',
      show_barista_pick: false,
      replyLang,
      spoken_reply: isUrdu
        ? 'جی بالکل! میں نے آپ کی ٹیبل پر ویٹر کو بلا دیا ہے، وہ ابھی پہنچ رہے ہیں۔'
        : 'Done! I just alerted your table server, someone will be right with you.',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'call_waiter',
      skip_tts: false,
    };
  }

  // 14. Request Bill
  if (/^(bill|request bill|get bill|check please|my bill|bring bill|bill le aao|بل|بل لے آؤ|بل منگوا دو)$/.test(key)) {
    return {
      intent: 'order',
      show_barista_pick: false,
      replyLang,
      spoken_reply: isUrdu
        ? 'جی ضرور! میں نے کیشیئر سے آپ کی ٹیبل کا بل منگوا دیا ہے۔'
        : 'On it! I have requested your table bill from the cashier right away.',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'request_bill',
      skip_tts: false,
    };
  }

  // 15. Open Basket / Thanks
  if (/^(basket|cart|open basket|open cart|my order|checkout|باسکٹ|باسکٹ دکھاؤ|میرا آرڈر)$/.test(key)) {
    return {
      intent: 'order',
      show_barista_pick: false,
      replyLang,
      spoken_reply: isUrdu
        ? 'میں نے آپ کی ٹیبل باسکٹ کھول دی ہے تاکہ آپ اپنا آرڈر چیک کر کے بھیج سکیں۔'
        : 'Opening your table basket now so you can review or send your order.',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'open_basket',
      skip_tts: false,
    };
  }

  if (/^(thanks|thank you|shukriya|jazakallah|bye|allah hafiz|شکریہ|جزاک اللہ|اللہ حافظ)$/.test(key)) {
    return {
      intent: 'small_talk',
      show_barista_pick: false,
      replyLang,
      spoken_reply: isUrdu
        ? 'آپ کا بہت شکریہ! جب بھی کچھ اور منگوانا ہو، بس مجھے ٹیپ کر دیجیے گا۔'
        : 'Always a pleasure! Tap me anytime if you want another round.',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  return null;
}

/**
 * Lightweight local menu pre-filter:
 * - Passes 0 items for greetings, pure small talk, jokes, or unclear audio (~85% token reduction!)
 * - Passes ONLY the top 10–12 matching items (`id, name, price, category` — no long descriptions!)
 */
const MENU_SIGNAL_RE = /\b(coffee|espresso|latte|cappuccino|americano|flat white|cold brew|iced|cold|hot|warm|sweet|strong|bold|bitter|creamy|caramel|pistachio|vanilla|irish|vienna|matcha|chai|tea|karak|kashmiri|sandwich|club|panini|turkey|swiss|grilled|toast|avocado|egg|croissant|almond|brownie|cheesecake|bakery|dessert|pastry|cake|drink|eat|food|hungry|bhook|thanda|thandi|garam|meetha|price|cost|how much|kitne|kitna|rate|recommend|suggest|best|popular|signature|order|add|menu|pick|mood|tired|sleepy|stressed|cozy|focus|energy|cheap|budget|under)\b|کافی|چائے|سینڈوچ|پینینی|ٹوسٹ|کرواساں|براؤنی|چیز کیک|ٹھنڈا|گرم|میٹھا|بھوک|قیمت/i;

const CATEGORY_HINTS = [
  { re: /iced|cold|chill|thanda|thandi|summer|refresh/i, cats: ['iced coffee', 'tea & chai'] },
  { re: /hot|warm|garam|cozy|rain|winter|strong|tired|sleepy|wake|energy|focus/i, cats: ['hot coffee', 'specialty coffee', 'tea & chai'] },
  { re: /sweet|creamy|caramel|pistachio|vanilla|dessert|bakery|cake|brownie|croissant|almond|cheesecake|pastry|meetha/i, cats: ['bakery & pastries', 'specialty coffee', 'iced coffee'] },
  { re: /chai|tea|karak|kashmiri|matcha/i, cats: ['tea & chai'] },
  { re: /sandwich|club|panini|turkey|swiss|grilled|toast|avocado|egg|hungry|food|lunch|dinner|breakfast|morning|meal|snack|bhook|khana|eat/i, cats: ['sandwiches & toast', 'bakery & pastries'] },
  { re: /non.?coffee/i, cats: ['tea & chai', 'sandwiches & toast', 'bakery & pastries'] },
];

function selectRelevantMenuItems(userMessage, safeMenu, limit = 12) {
  if (!Array.isArray(safeMenu) || safeMenu.length === 0) return [];
  const raw = String(userMessage || '').trim();
  if (!raw || !MENU_SIGNAL_RE.test(raw)) {
    // 0 menu items for greetings, small talk, jokes, roasts, or unclear audio!
    return [];
  }

  const low = raw.toLowerCase();
  const tokens = low
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const boostedCats = new Set();
  for (const h of CATEGORY_HINTS) {
    if (h.re.test(low)) {
      h.cats.forEach((c) => boostedCats.add(c));
    }
  }

  const scored = safeMenu.map((item, idx) => {
    const nameLow = String(item.name || '').toLowerCase();
    const catLow = String(item.category || '').toLowerCase();
    let score = 0;

    if (low.includes(nameLow) && nameLow.length >= 4) score += 40;
    for (const tok of tokens) {
      if (nameLow.includes(tok)) score += 14;
      if (catLow.includes(tok)) score += 7;
    }
    if (boostedCats.has(catLow)) score += 9;
    // Slight signature priority for top items
    if (idx < 10) score += 2;
    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.item);
}

export function normalizeSpokenPrices(text, replyLang = 'en') {
  const isUrdu = replyLang === 'ur' || URDU_SCRIPT_DETECT_RE.test(String(text || '').replace(/(?:السلام\s*عل[یي]کم|وعل[یي]کم\s*السلام|الحمد\s*لل[ہه])/g, ''));
  const unit = isUrdu ? 'روپے' : 'rupees';
  let out = String(text || '')
    .replace(/\$\s*([\d,]+(?:\.\d{1,2})?)/g, (_, digits) => `${String(digits).replace(/,/g, '')} ${unit}`)
    .replace(/(?:Rs\.?|PKR)\s*([\d,]+)/gi, (_, digits) => `${String(digits).replace(/,/g, '')} ${unit}`)
    .replace(/\b(?:US\s+)?dollars?\b/gi, unit)
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/[`#_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (isUrdu) {
    out = normalizeUrduDisplayText(
      out.replace(/([\d,]+)\s*rupees?\b/gi, (_, digits) => `${String(digits).replace(/,/g, '')} روپے`)
    );
  }
  return out;
}

function sanitizeHistory(rawHistory) {
  if (!Array.isArray(rawHistory)) return [];
  // Keep last 8 turns (16 compact messages) for sharp context with minimal input tokens
  return rawHistory
    .slice(-16)
    .map((m) => ({
      role: m?.role === 'assistant' ? 'assistant' : 'user',
      content: String(m?.content || '').trim().slice(0, 220),
    }))
    .filter((m) => m.content.length > 0);
}

function extractPartialSpokenReply(rawBuf) {
  const m = rawBuf.match(/"spoken_reply"\s*:\s*"/);
  if (!m) return { text: '', complete: false };
  let i = m.index + m[0].length;
  let out = '';
  let complete = false;

  while (i < rawBuf.length) {
    const ch = rawBuf[i];
    if (ch === '\\') {
      if (i + 1 >= rawBuf.length) break;
      const nxt = rawBuf[i + 1];
      if (nxt === '"' || nxt === '\\' || nxt === '/') {
        out += nxt;
        i += 2;
      } else if (nxt === 'n' || nxt === 'r' || nxt === 't') {
        out += ' ';
        i += 2;
      } else if (nxt === 'u') {
        if (i + 6 > rawBuf.length) break;
        const code = parseInt(rawBuf.slice(i + 2, i + 6), 16);
        if (!Number.isNaN(code)) out += String.fromCharCode(code);
        i += 6;
      } else {
        out += nxt;
        i += 2;
      }
    } else if (ch === '"') {
      complete = true;
      break;
    } else {
      out += ch;
      i += 1;
    }
  }
  return { text: out, complete };
}

function normalizeStructuredResponse(parsed, menuSummary = [], opts = {}) {
  const { profanityCount = 0, voiceLang = 'en-US', userText = '' } = opts;
  const replyLang = detectReplyLang(userText, voiceLang);

  if (!parsed || typeof parsed !== 'object') {
    return {
      intent: 'unclear_audio',
      show_barista_pick: false,
      replyLang,
      spoken_reply: replyLang === 'ur'
        ? 'معذرت، آواز تھوڑی کم آئی—کیا آپ دوبارہ فرما دیں گے؟'
        : 'Sorry, the espresso steamer got loud for a second—mind saying that again?',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  const rawIntent = String(parsed.intent || '').trim().toLowerCase();
  const intent = ALLOWED_INTENTS.has(rawIntent) ? rawIntent : 'small_talk';
  const rawAction = String(parsed.action || 'none').trim().toLowerCase();
  const action = ALLOWED_ACTIONS.has(rawAction) ? rawAction : 'none';

  if (intent === 'abusive_or_profanity') {
    const abuseFallback = buildAbuseResponse({ profanityCount, voiceLang, userText });
    const candidateReply = normalizeSpokenPrices(parsed.spoken_reply || parsed.reply || '', replyLang);
    const useCandidate =
      candidateReply.length >= 10
      && candidateReply.length <= 200
      && !isStiffSafetyRefusal(candidateReply)
      && !containsExtremeHateOrSlurs(candidateReply);

    return {
      ...abuseFallback,
      replyLang,
      spoken_reply: useCandidate ? candidateReply : abuseFallback.spoken_reply,
      skip_tts: abuseFallback.profanityCount >= 2 || parsed.skip_tts === true,
    };
  }

  const spoken_reply = normalizeSpokenPrices(
    parsed.spoken_reply || parsed.reply || (replyLang === 'ur'
      ? 'السلام علیکم! بتائیں آج کافی یا کھانے میں کیا لینا پسند کریں گے؟'
      : 'Hey! What kind of coffee or bite are you vibing with today?'),
    replyLang
  );

  if (NO_PICK_INTENTS.has(intent)) {
    return {
      intent,
      show_barista_pick: false,
      replyLang,
      spoken_reply,
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action,
      skip_tts: false,
    };
  }

  const rawCards = Array.isArray(parsed.ui_cards) ? parsed.ui_cards : [];
  const seenIds = new Set();
  const ui_cards = [];

  for (const card of rawCards) {
    if (ui_cards.length >= 2) break;
    const matched = findMenuItem(menuSummary, card);
    if (!matched) continue;
    const id = String(matched.id || matched.name);
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    ui_cards.push({
      id,
      name: String(matched.name),
      price: Number(matched.price) || 0,
      description: String(
        (typeof card === 'object' && card?.description) || matched.description || 'Freshly made at Brew House.'
      ).slice(0, 120),
    });
  }

  const show_barista_pick = intent === 'recommendation' && parsed.show_barista_pick === true && ui_cards.length > 0;
  const allowCards = show_barista_pick || ((intent === 'menu_question' || intent === 'order') && ui_cards.length > 0);

  let addToCart = null;
  if (parsed.addToCart) {
    const matchedAdd = findMenuItem(menuSummary, parsed.addToCart);
    if (matchedAdd) addToCart = matchedAdd.name;
  }

  return {
    intent,
    show_barista_pick,
    replyLang,
    spoken_reply,
    ui_cards: allowCards ? ui_cards : [],
    pairing: null,
    addToCart,
    action,
    skip_tts: false,
  };
}

function buildCompactSystemPrompt({ filteredMenu, wifiSsid, wifiPass, basketCount, basketTotal, profanityCount, latestUserText, voiceLang }) {
  const replyLang = detectReplyLang(latestUserText, voiceLang);
  const langRules = replyLang === 'ur'
    ? [
        'LANGUAGE (STRICT): Write spoken_reply ONLY in fluent, natural everyday Pakistani Urdu script (اردو) — NEVER write Roman Urdu, NEVER write Devanagari/Hindi, and NEVER mix English letters inside Urdu sentences.',
        'If the guest transcript has stray Hindi/Devanagari letters (e.g. हाल-चाल), understand them as spoken Urdu and reply purely in natural Pakistani Urdu.',
        'SPELLING & NATURAL IDIOMS: ALWAYS spell café as "کیفے" (NEVER "کافے"). Use natural Lahore Urdu (آزمائیں، لیں، پئیں، منگوائیں، رونق ہے، بالکل ٹھیک ہوں) — NEVER write awkward calques like "شادی شادی", "ٹرائی کریں", or "آپ کو پینے کو دل کر رہا ہے".',
        'NEVER repeat or copy your previous reply from conversation history — vary your wording naturally on every turn.',
        'Example small-talk style: "الحمدللہ بالکل ٹھیک ہوں، آپ سنائیں؟ آج کیفے میں بڑی اچھی رونق ہے، کافی یا چائے لیں گے؟"',
        'Example menu style: "آپ ہماری آئس اسپینش لاٹے ضرور آزمائیں، قیمت 650 روپے ہے۔"',
        'Write menu names smoothly in Urdu script inside spoken_reply (e.g. آئس اسپینش لاٹے، فلیٹ وائٹ، کڑک چائے، چکن کلب سینڈوچ، بٹر کروسانٹ) while keeping exact English id & name in ui_cards and addToCart.',
        'Always write "پاس ورڈ" with a space, use proper Urdu punctuation (، ۔ ؟), and write all prices as "<amount> روپے" (e.g. "650 روپے"). NEVER use $ or dollars.',
      ].join('\n')
    : [
        'LANGUAGE (STRICT): Write spoken_reply in crisp, natural conversational English. Never repeat phrases from history.',
        'All prices are in Pakistani Rupees (PKR). NEVER use $ or dollars. Always write spoken prices as "<amount> rupees" (e.g., "620 rupees").',
      ].join('\n');

  const menuBlock = filteredMenu.length > 0
    ? `MATCHING MENU ([id] Name | PKR | Category):\n${filteredMenu.map((m) => `[${m.id || m.name}] ${m.name} | ${m.price} | ${m.category}`).join('\n')}`
    : 'NO MENU ITEMS NEEDED FOR THIS TURN (return ui_cards: [] and show_barista_pick: false).';

  const abuseLine = Number(profanityCount) >= 2
    ? 'ABUSE ESCALATION: Guest was abusive repeatedly. Reply under 12 words firmly, intent:"abusive_or_profanity", show_barista_pick:false, ui_cards:[], skip_tts:true.'
    : 'For attitude, roasting, or jokes (e.g., "tum bhaar mein jao", "shut up", "meow"), defuse with charm & cafe humor—NEVER give robotic lectures and NEVER push ui_cards unless asked.';

  return [
    'You are Hasan, witty warm head barista at Brew House Cafe (MM Alam Rd, Lahore; open 8AM–11:30PM).',
    `Wi-Fi: "${wifiSsid}" / "${wifiPass}". Basket: ${basketCount} items (${basketTotal} PKR).`,
    langRules,
    'LENGTH: spoken_reply MUST be 1 crisp, natural spoken sentence (~10–15 words max) for fast voice playback.',
    abuseLine,
    menuBlock,
    'Return STRICT JSON ONLY with "spoken_reply" FIRST:',
    '{"spoken_reply":"string","intent":"order|recommendation|menu_question|small_talk|playful_or_troll|abusive_or_profanity|unclear_audio","show_barista_pick":false,"ui_cards":[{"id":"string","name":"string","price":600}],"addToCart":null,"action":"none|open_basket|call_waiter|request_bill|open_wifi"}',
  ].join('\n');
}

function writeSseEvent(res, eventName, dataObj) {
  res.write(`event: ${eventName}\ndata: ${JSON.stringify(dataObj)}\n\n`);
  res.flush?.();
}

async function streamOpenAICompat({ url, apiKey, body, timeoutMs = 6000, onSentence, singleChunk = false }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...body, stream: true }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!r.ok || !r.body) return null;

    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let sseBuf = '';
    let contentBuf = '';
    let emittedOffset = 0;
    let chunkIdx = 0;

    const flushSentences = (forceFinal = false) => {
      if (!onSentence) return;
      const { text, complete } = extractPartialSpokenReply(contentBuf);
      if (!text || text.length <= emittedOffset) return;

      const remaining = text.slice(emittedOffset);
      if (complete || forceFinal) {
        const cleanRem = normalizeSpokenPrices(remaining);
        if (cleanRem) {
          onSentence(cleanRem, chunkIdx, true);
          chunkIdx += 1;
        }
        emittedOffset = text.length;
        return;
      }

      if (singleChunk) return;

      const boundary = remaining.match(/^([\s\S]{16,}?[.!?۔؟])\s+/);
      if (boundary) {
        const cleanSent = normalizeSpokenPrices(boundary[1]);
        if (cleanSent) {
          onSentence(cleanSent, chunkIdx, false);
          chunkIdx += 1;
        }
        emittedOffset += boundary[0].length;
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      sseBuf += decoder.decode(value, { stream: true });
      const lines = sseBuf.split('\n');
      sseBuf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const evt = JSON.parse(payload);
          const delta = evt?.choices?.[0]?.delta?.content;
          if (delta) {
            contentBuf += delta;
            flushSentences(false);
          }
        } catch { /* ignore */ }
      }
    }
    flushSentences(true);
    return contentBuf;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;

  if (req.method === 'GET') {
    return res.status(200).json({
      available: Boolean(geminiKey || openaiKey || groqKey),
      streaming: true,
      engine: geminiKey ? 'gemini' : openaiKey ? 'openai' : groqKey ? 'groq' : 'local',
    });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  let parsedBody = {};
  if (typeof req.body === 'string') {
    try {
      parsedBody = JSON.parse(req.body || '{}');
    } catch {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
  } else if (req.body && typeof req.body === 'object') {
    parsedBody = req.body;
  }
  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }

  const {
    message = '',
    menuSummary = [],
    history = [],
    tableContext = {},
    profanityCount = 0,
    voiceLang = 'en-US',
    stream = false,
  } = parsedBody;

  const wantsSse = Boolean(stream) || String(req.headers?.accept || '').includes('text/event-stream');
  const safeMenu = Array.isArray(menuSummary) ? menuSummary.slice(0, 120) : [];
  const cleanUserMessage = typeof message === 'string' ? message.trim().slice(0, 420) : '';

  const replyLang = detectReplyLang(cleanUserMessage, voiceLang);

  const sendInstant = (payload) => {
    const lang = payload.replyLang || replyLang;
    if (wantsSse) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
      if (!payload.skip_tts && payload.spoken_reply) {
        writeSseEvent(res, 'speech_chunk', { sentence: payload.spoken_reply, index: 0, done: true, lang });
      }
      writeSseEvent(res, 'final', { ...payload, replyLang: lang });
      return res.end();
    }
    return res.status(200).json({ ...payload, replyLang: lang });
  };

  // 0. Extreme hate speech / severe slurs hard block
  if (containsExtremeHateOrSlurs(cleanUserMessage)) {
    const guarded = buildAbuseResponse({ profanityCount, voiceLang, userText: cleanUserMessage });
    return sendInstant({ fallback: false, engine: 'guardrail', ...guarded });
  }

  // 1. Zero-Latency Top-15 Common Cafe Query Cache (~5ms!)
  const commonHit = matchCommonCafeCache(cleanUserMessage, safeMenu, tableContext, voiceLang);
  if (commonHit) {
    return sendInstant({ fallback: false, engine: 'cache:common', cached: true, ...commonHit });
  }

  // 2. Warm-isolate LRU cache for repeated standalone non-stateful queries (scoped by replyLang)
  const cleanHistory = sanitizeHistory(history);
  const isStatefulQuery = /\b(basket|cart|bag|order|bill|total|check|tab|wifi|wi-fi|password|table|my|mine|how much|kitna|hisab|mera|meri|add|remove)\b/i.test(cleanUserMessage);
  const cacheKey = cleanHistory.length <= 1 && !isStatefulQuery
    ? `${replyLang}::${normalizeQueryKey(cleanUserMessage)}`
    : '';
  if (cacheKey) {
    const lruHit = lruGet(cacheKey);
    if (lruHit) {
      return sendInstant({ fallback: false, engine: 'cache:lru', cached: true, ...lruHit });
    }
  }

  if (!geminiKey && !openaiKey && !groqKey) {
    return sendInstant({ fallback: true, reason: 'no_key', engine: 'local', replyLang });
  }

  const wifiSsid = tableContext.wifiSsid || 'BrewHouse_Guest_5G';
  const wifiPass = tableContext.wifiPass || 'FreshBeans2026';
  const basketCount = Number(tableContext.basketCount || 0);
  const basketTotal = Number(tableContext.basketTotal || 0);

  // 3. Pre-filter menu down to top 10–12 relevant items (or 0 items for small talk/jokes!)
  const filteredMenu = selectRelevantMenuItems(cleanUserMessage, safeMenu, 12);

  const systemPrompt = buildCompactSystemPrompt({
    filteredMenu,
    wifiSsid,
    wifiPass,
    basketCount,
    basketTotal,
    profanityCount,
    latestUserText: cleanUserMessage,
    voiceLang,
  });

  const canEarlyEmitSpeech = Number(profanityCount) < 2;

  if (wantsSse) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
  }

  let emittedAnyChunk = false;
  const onSentence = wantsSse && canEarlyEmitSpeech
    ? (sentence, index, done) => {
        if (!isStiffSafetyRefusal(sentence) && !containsExtremeHateOrSlurs(sentence)) {
          emittedAnyChunk = true;
          writeSseEvent(res, 'speech_chunk', { sentence: normalizeSpokenPrices(sentence, replyLang), index, done, lang: replyLang });
        }
      }
    : null;

  const finishWith = (payload) => {
    const lang = payload.replyLang || replyLang;
    const outPayload = { ...payload, replyLang: lang };
    if (cacheKey && !outPayload.fallback && !outPayload.skip_tts && outPayload.intent !== 'abusive_or_profanity') {
      lruSet(cacheKey, outPayload);
    }
    if (wantsSse) {
      if (!emittedAnyChunk && canEarlyEmitSpeech && !outPayload.skip_tts && !outPayload.fallback && outPayload.spoken_reply) {
        writeSseEvent(res, 'speech_chunk', { sentence: outPayload.spoken_reply, index: 0, done: true, lang });
      }
      writeSseEvent(res, 'final', outPayload);
      return res.end();
    }
    return res.status(200).json(outPayload);
  };

  try {
    // Provider 1: Gemini 2.5 Flash Lite / Flash with thinkingBudget: 0 (fastest zero-thinking mode)
    if (geminiKey) {
      const contents = [
        ...cleanHistory.map((h) => ({
          role: h.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: h.content }],
        })),
        { role: 'user', parts: [{ text: cleanUserMessage }] },
      ];
      for (const model of ['gemini-2.5-flash-lite', 'gemini-2.5-flash']) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5500);
        try {
          const r = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemPrompt }] },
                contents,
                generationConfig: {
                  responseMimeType: 'application/json',
                  temperature: 0.72,
                  maxOutputTokens: 185,
                  thinkingConfig: { thinkingBudget: 0 },
                },
              }),
              signal: controller.signal,
            },
          );
          clearTimeout(timer);
          if (r.ok) {
            const data = await r.json();
            const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
            const parsed = safeParseJson(txt);
            const normalized = normalizeStructuredResponse(parsed, safeMenu, {
              profanityCount,
              voiceLang,
              userText: cleanUserMessage,
            });
            return finishWith({ fallback: false, engine: model, ...normalized });
          }
        } catch {
          clearTimeout(timer);
        }
      }
    }

    // Provider 2: OpenAI gpt-4.1-mini / gpt-4o-mini (streamed, max_tokens: 140)
    if (openaiKey) {
      const messages = [
        { role: 'system', content: systemPrompt },
        ...cleanHistory,
        { role: 'user', content: cleanUserMessage },
      ];
      for (const model of ['gpt-4.1-mini', 'gpt-4o-mini']) {
        const rawContent = await streamOpenAICompat({
          url: 'https://api.openai.com/v1/chat/completions',
          apiKey: openaiKey,
          body: {
            model,
            temperature: 0.7,
            max_tokens: 145,
            response_format: { type: 'json_object' },
            messages,
          },
          onSentence,
          singleChunk: true,
        });
        if (rawContent) {
          const parsed = safeParseJson(rawContent);
          const normalized = normalizeStructuredResponse(parsed, safeMenu, {
            profanityCount,
            voiceLang,
            userText: cleanUserMessage,
          });
          return finishWith({ fallback: false, engine: `openai:${model}`, ...normalized });
        }
      }
    }

    // Provider 3: Groq Zero-Reasoning Streaming (qwen/qwen3.8-27b reasoning_effort: 'none' -> gpt-oss-20b -> gpt-oss-120b)
    if (groqKey) {
      const messages = [
        { role: 'system', content: systemPrompt },
        ...cleanHistory,
        { role: 'user', content: cleanUserMessage },
      ];
      for (const model of ['qwen/qwen3.8-27b', 'openai/gpt-oss-20b', 'openai/gpt-oss-120b']) {
        const body = {
          model,
          temperature: 0.7,
          max_tokens: 145,
          response_format: { type: 'json_object' },
          messages,
        };
        if (model.startsWith('qwen/')) body.reasoning_effort = 'none';
        else if (model.startsWith('openai/gpt-oss')) body.reasoning_effort = 'low';

        const rawContent = await streamOpenAICompat({
          url: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: groqKey,
          body,
          onSentence,
          singleChunk: true,
        });
        if (rawContent) {
          const parsed = safeParseJson(rawContent);
          const normalized = normalizeStructuredResponse(parsed, safeMenu, {
            profanityCount,
            voiceLang,
            userText: cleanUserMessage,
          });
          return finishWith({ fallback: false, engine: `groq:${model}`, ...normalized });
        }
      }
    }
  } catch {
    // Safe fallback below
  }

  return finishWith({ fallback: true, engine: 'local' });
}
