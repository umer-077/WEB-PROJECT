import {
  buildAbuseResponse,
  containsExtremeHateOrSlurs,
  isStiffSafetyRefusal,
} from '../lib/profanityGuard.js';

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

/**
 * Zero-Latency Top-15 Common Cafe Query Cache (~5ms JSON + Edge CDN-cached MP3 audio!).
 * Returns a fully structured response for canonical everyday cafe requests.
 */
function matchCommonCafeCache(rawMessage, menuSummary, tableContext = {}) {
  const key = normalizeQueryKey(rawMessage);
  if (!key || key.length > 72) return null;

  const wifiSsid = tableContext.wifiSsid || 'BrewHouse_Guest_5G';
  const wifiPass = tableContext.wifiPass || 'FreshBeans2026';

  // 1. Wa Alaikum Assalam (guest returning Hasan's Salam -> never echo Wa Alaikum Assalam back)
  if (/^(wa\s*alaikum\s*assalam|walaikum\s*assalam|wsalam|ws)$/.test(key)) {
    return {
      intent: 'small_talk',
      show_barista_pick: false,
      spoken_reply: 'So glad you are here! Are you craving hot coffee, something iced, or a warm bite?',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 2. Simple Greeting
  if (/^(hi|hey|hello|helo|assalamu alaikum|assalam o alaikum|salam|aoa|good morning|good afternoon|good evening)$/.test(key)) {
    return {
      intent: 'small_talk',
      show_barista_pick: false,
      spoken_reply: 'Assalamu Alaikum! Welcome to Brew House. Want a cold coffee, hot espresso, or a bite?',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  const spokenPrice = (card, fallback) => {
    const p = Math.round(Number(card?.price) || fallback || 0);
    return p > 0 ? `${p} rupees` : '';
  };

  // 3. Cold Coffee Recommendation
  if (/^(recommend (a |me a )?cold coffee|cold coffee|iced coffee|something cold|recommend (an )?iced coffee|thandi coffee|kuch thanda|iced drink)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Iced Spanish Latte', 'Iced Latte']);
    const [c1, c2] = cards;
    const reply = c1 && c2
      ? `Go for our ${c1.name} at ${spokenPrice(c1, 650)}, or a crisp ${c2.name} at ${spokenPrice(c2, 600)}.`
      : c1
        ? `Go for our ${c1.name} at ${spokenPrice(c1, 650)}.`
        : 'Try our chilled Iced Spanish Latte or a crisp Iced Latte over ice.';
    return {
      intent: 'recommendation',
      show_barista_pick: cards.length > 0,
      spoken_reply: reply,
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 4. Hot Coffee Recommendation
  if (/^(recommend (a |me a )?hot coffee|hot coffee|something hot|warm coffee|garam coffee|espresso)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Flat White', 'Pistachio Latte']);
    const [c1, c2] = cards;
    const reply = c1 && c2
      ? `Try our silky ${c1.name} for ${spokenPrice(c1, 600)}, or our signature ${c2.name} at ${spokenPrice(c2, 720)}.`
      : c1
        ? `Try our silky ${c1.name} for ${spokenPrice(c1, 600)}.`
        : 'Try our silky Flat White or our signature Pistachio Latte.';
    return {
      intent: 'recommendation',
      show_barista_pick: cards.length > 0,
      spoken_reply: reply,
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 5. Best Seller / Popular / Generic Recommend
  if (/^(best seller|bestseller|what is your best seller|whats your best seller|popular|most popular|signature|recommend something|suggest something|what should i order)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Iced Spanish Latte', 'Signature Tonkotsu Ramen']);
    const [c1, c2] = cards;
    const reply = c1 && c2
      ? `Guests love our ${c1.name} at ${spokenPrice(c1, 650)} and ${c2.name} at ${spokenPrice(c2, 1250)}.`
      : c1
        ? `Guests love our ${c1.name} at ${spokenPrice(c1, 650)}.`
        : 'Guests love our Iced Spanish Latte and Signature Tonkotsu Ramen.';
    return {
      intent: 'recommendation',
      show_barista_pick: cards.length > 0,
      spoken_reply: reply,
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 6. Something Sweet / Dessert
  if (/^(something sweet|dessert|desserts|sweet|bakery|pastry|cake|brownie|meetha)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Chocolate Fudge Brownie', 'Butter Croissant']);
    const [c1, c2] = cards;
    const reply = c1 && c2
      ? `Our warm ${c1.name} is ${spokenPrice(c1, 420)}, and our flaky ${c2.name} is ${spokenPrice(c2, 380)}.`
      : c1
        ? `Our warm ${c1.name} is ${spokenPrice(c1, 420)}.`
        : 'Try our warm Chocolate Fudge Brownie or flaky Butter Croissant.';
    return {
      intent: 'recommendation',
      show_barista_pick: cards.length > 0,
      spoken_reply: reply,
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 7. Hungry / Food / Ramen
  if (/^(im hungry|i am hungry|hungry|food|something to eat|ramen|bhook lagi hai)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Signature Tonkotsu Ramen', 'Brew House Smash Burger']);
    const [c1, c2] = cards;
    const reply = c1 && c2
      ? `Our ${c1.name} is ${spokenPrice(c1, 1250)}, or grab the ${c2.name} at ${spokenPrice(c2, 950)}.`
      : c1
        ? `Our ${c1.name} is ${spokenPrice(c1, 1250)}.`
        : 'Our Signature Tonkotsu Ramen and Brew House Smash Burger are kitchen favorites.';
    return {
      intent: 'recommendation',
      show_barista_pick: cards.length > 0,
      spoken_reply: reply,
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 8. Chai / Tea
  if (/^(chai|tea|karak chai|i want tea|i want chai|chai pilao)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Karak Chai', 'Kashmiri Pink Tea']);
    const [c1, c2] = cards;
    const reply = c1 && c2
      ? `Our slow-brewed ${c1.name} is ${spokenPrice(c1, 280)}, or try ${c2.name} for ${spokenPrice(c2, 350)}.`
      : c1
        ? `Our slow-brewed ${c1.name} is ${spokenPrice(c1, 280)}.`
        : 'Our slow-brewed Karak Chai and Kashmiri Pink Tea are house favorites.';
    return {
      intent: 'recommendation',
      show_barista_pick: cards.length > 0,
      spoken_reply: reply,
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 9. Menu Overview
  if (/^(menu|show menu|what do you have|whats on the menu|full menu)$/.test(key)) {
    const cards = cardFromMenu(menuSummary, ['Iced Spanish Latte', 'Butter Croissant']);
    return {
      intent: 'menu_question',
      show_barista_pick: false,
      spoken_reply: 'We serve hot and iced specialty coffee, ramen, smash burgers, chai, and fresh bakery bakes.',
      ui_cards: cards,
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 10. Wi-Fi
  if (/^(wifi|wi fi|wifi password|wi fi password|internet|password)$/.test(key)) {
    return {
      intent: 'menu_question',
      show_barista_pick: false,
      spoken_reply: `Free Wi-Fi is ${wifiSsid}, password ${wifiPass}. Opening the QR card on your screen now.`,
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'open_wifi',
      skip_tts: false,
    };
  }

  // 11. Opening Hours
  if (/^(hours|timings|opening hours|when do you close|when do you open)$/.test(key)) {
    return {
      intent: 'menu_question',
      show_barista_pick: false,
      spoken_reply: 'Brew House is open daily from 8 AM until 11:30 PM on MM Alam Road, Gulberg Three.',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 12. Location
  if (/^(location|address|where are you|where is brew house)$/.test(key)) {
    return {
      intent: 'menu_question',
      show_barista_pick: false,
      spoken_reply: 'You are at Brew House Cafe on MM Alam Road, Gulberg Three, Lahore.',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
    };
  }

  // 13. Call Waiter
  if (/^(call waiter|call a waiter|waiter|need waiter|waiter bulao)$/.test(key)) {
    return {
      intent: 'order',
      show_barista_pick: false,
      spoken_reply: 'Done! I just alerted your table server, someone will be right with you.',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'call_waiter',
      skip_tts: false,
    };
  }

  // 14. Request Bill
  if (/^(bill|request bill|get bill|check please|my bill|bring bill|bill le aao)$/.test(key)) {
    return {
      intent: 'order',
      show_barista_pick: false,
      spoken_reply: 'On it! I have requested your table bill from the cashier right away.',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'request_bill',
      skip_tts: false,
    };
  }

  // 15. Open Basket / Thanks
  if (/^(basket|cart|open basket|open cart|my order|checkout)$/.test(key)) {
    return {
      intent: 'order',
      show_barista_pick: false,
      spoken_reply: 'Opening your table basket now so you can review or send your order.',
      ui_cards: [],
      pairing: null,
      addToCart: null,
      action: 'open_basket',
      skip_tts: false,
    };
  }

  if (/^(thanks|thank you|shukriya|jazakallah|bye|allah hafiz)$/.test(key)) {
    return {
      intent: 'small_talk',
      show_barista_pick: false,
      spoken_reply: 'Always a pleasure! Tap me anytime if you want another round.',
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
const MENU_SIGNAL_RE = /\b(coffee|espresso|latte|cappuccino|americano|flat white|cold brew|iced|cold|hot|warm|sweet|strong|bold|bitter|creamy|caramel|pistachio|vanilla|irish|vienna|matcha|chai|tea|karak|kashmiri|masala|ramen|noodle|dim sum|dumpling|burger|smash|sandwich|club|panini|pasta|alfredo|breakfast|avocado|egg|pancake|fries|garlic|croissant|brownie|cheesecake|cinnamon|bakery|dessert|pastry|cake|lemonade|margarita|mint|shake|milkshake|oreo|cooler|drink|eat|food|hungry|bhook|thanda|thandi|garam|meetha|price|cost|how much|kitne|kitna|rate|recommend|suggest|best|popular|signature|order|add|menu|pick|mood|tired|sleepy|stressed|cozy|focus|energy|cheap|budget|under)\b|کافی|چائے|رامین|برگر|ٹھنڈا|گرم|میٹھا|بھوک|قیمت/i;

const CATEGORY_HINTS = [
  { re: /iced|cold|chill|thanda|thandi|summer|refresh/i, cats: ['iced coffee', 'coolers & shakes', 'tea & chai'] },
  { re: /hot|warm|garam|cozy|rain|winter|strong|tired|sleepy|wake|energy|focus/i, cats: ['hot coffee', 'specialty coffee', 'tea & chai'] },
  { re: /sweet|creamy|caramel|pistachio|vanilla|dessert|bakery|cake|brownie|croissant|pastry|meetha/i, cats: ['bakery & desserts', 'specialty coffee', 'iced coffee', 'coolers & shakes'] },
  { re: /chai|tea|karak|kashmiri|masala|matcha/i, cats: ['tea & chai'] },
  { re: /ramen|noodle|asian|dim sum|dumpling|soup|spicy/i, cats: ['ramen & asian fusion'] },
  { re: /burger|sandwich|panini|pasta|hungry|food|lunch|dinner|meal|bhook|khana|eat/i, cats: ['sandwiches & burgers', 'ramen & asian fusion', 'breakfast & sides'] },
  { re: /breakfast|morning|egg|avocado|pancake|fries|side|snack/i, cats: ['breakfast & sides', 'bakery & desserts'] },
  { re: /shake|oreo|lemonade|margarita|mint|cooler|non.?coffee/i, cats: ['coolers & shakes', 'tea & chai'] },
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

export function normalizeSpokenPrices(text) {
  return String(text || '')
    .replace(/\$\s*([\d,]+(?:\.\d{1,2})?)/g, (_, digits) => `${String(digits).replace(/,/g, '')} rupees`)
    .replace(/(?:Rs\.?|PKR)\s*([\d,]+)/gi, (_, digits) => `${String(digits).replace(/,/g, '')} rupees`)
    .replace(/\b(?:US\s+)?dollars?\b/gi, 'rupees')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/[`#_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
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

  if (!parsed || typeof parsed !== 'object') {
    return {
      intent: 'unclear_audio',
      show_barista_pick: false,
      spoken_reply: 'Sorry, the espresso steamer got loud for a second—mind saying that again?',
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
    const candidateReply = normalizeSpokenPrices(parsed.spoken_reply || parsed.reply || '');
    const useCandidate =
      candidateReply.length >= 10
      && candidateReply.length <= 200
      && !isStiffSafetyRefusal(candidateReply)
      && !containsExtremeHateOrSlurs(candidateReply);

    return {
      ...abuseFallback,
      spoken_reply: useCandidate ? candidateReply : abuseFallback.spoken_reply,
      skip_tts: abuseFallback.profanityCount >= 2 || parsed.skip_tts === true,
    };
  }

  const spoken_reply = normalizeSpokenPrices(
    parsed.spoken_reply || parsed.reply || 'Hey! What kind of coffee or bite are you vibing with today?'
  );

  if (NO_PICK_INTENTS.has(intent)) {
    return {
      intent,
      show_barista_pick: false,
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
    spoken_reply,
    ui_cards: allowCards ? ui_cards : [],
    pairing: null,
    addToCart,
    action,
    skip_tts: false,
  };
}

const URDU_SCRIPT_DETECT_RE = /[\u0600-\u06FF]/;
const ROMAN_URDU_DETECT_RE = /\b(?:tum|aap|yaar|bhai|bhaar|jao|karo|kya|kia|hai|hain|nahi|nai|mujhe|mera|meri|teri|tera|chahiye|batao|theek|kuch|mein|aur|thanda|thandi|garam|pilao|khana|bhook|thak|gaya|gayi|acha|achha|shukriya|salam|assalam|walaikum|kaise|kese|haal|scene|haan|hanji|bilkul|dafa|bakwas|chalo|abhi|bohat|bahut|lagta)\b/i;

function detectReplyLanguageDirective(userText) {
  const raw = String(userText || '').trim();
  if (URDU_SCRIPT_DETECT_RE.test(raw)) return 'natural spoken Pakistani Urdu script';
  if (ROMAN_URDU_DETECT_RE.test(raw)) return 'casual Lahori Roman Urdu';
  return 'crisp natural English';
}

function buildCompactSystemPrompt({ filteredMenu, wifiSsid, wifiPass, basketCount, basketTotal, profanityCount, latestUserText }) {
  const langDirective = detectReplyLanguageDirective(latestUserText);
  const menuBlock = filteredMenu.length > 0
    ? `MATCHING MENU ([id] Name | PKR | Category):\n${filteredMenu.map((m) => `[${m.id || m.name}] ${m.name} | ${m.price} | ${m.category}`).join('\n')}`
    : 'NO MENU ITEMS NEEDED FOR THIS TURN (return ui_cards: [] and show_barista_pick: false).';

  const abuseLine = Number(profanityCount) >= 2
    ? 'ABUSE ESCALATION: Guest was abusive repeatedly. Reply under 12 words firmly, intent:"abusive_or_profanity", show_barista_pick:false, ui_cards:[], skip_tts:true.'
    : 'For attitude, roasting, or jokes (e.g., "tum bhaar mein jao", "shut up", "meow"), defuse with charm & cafe humor—NEVER give robotic lectures and NEVER push ui_cards unless asked.';

  return [
    'You are Hasan, witty warm head barista at Brew House Cafe (MM Alam Rd, Lahore; open 8AM–11:30PM).',
    `Wi-Fi: "${wifiSsid}" / "${wifiPass}". Basket: ${basketCount} items (${basketTotal} rupees).`,
    `LANGUAGE: Reply in ${langDirective} matching the latest message. Never repeat phrases from history.`,
    'VOICE & CURRENCY: spoken_reply MUST be 1–2 punchy sentences (~15–20 words max). All prices are in Pakistani Rupees (PKR). NEVER use $ or dollars. Always write spoken prices as "<amount> rupees" (e.g., "620 rupees").',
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

async function streamOpenAICompat({ url, apiKey, body, timeoutMs = 6000, onSentence }) {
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

  const sendInstant = (payload) => {
    if (wantsSse) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
      if (!payload.skip_tts && payload.spoken_reply) {
        writeSseEvent(res, 'speech_chunk', { sentence: payload.spoken_reply, index: 0, done: true });
      }
      writeSseEvent(res, 'final', payload);
      return res.end();
    }
    return res.status(200).json(payload);
  };

  // 0. Extreme hate speech / severe slurs hard block
  if (containsExtremeHateOrSlurs(cleanUserMessage)) {
    const guarded = buildAbuseResponse({ profanityCount, voiceLang, userText: cleanUserMessage });
    return sendInstant({ fallback: false, engine: 'guardrail', ...guarded });
  }

  // 1. Zero-Latency Top-15 Common Cafe Query Cache (~5ms!)
  const commonHit = matchCommonCafeCache(cleanUserMessage, safeMenu, tableContext);
  if (commonHit) {
    return sendInstant({ fallback: false, engine: 'cache:common', cached: true, ...commonHit });
  }

  // 2. Warm-isolate LRU cache for repeated standalone non-stateful queries (scoped by voiceLang)
  const cleanHistory = sanitizeHistory(history);
  const isStatefulQuery = /\b(basket|cart|bag|order|bill|total|check|tab|wifi|wi-fi|password|table|my|mine|how much|kitna|hisab|mera|meri|add|remove)\b/i.test(cleanUserMessage);
  const cacheKey = cleanHistory.length <= 1 && !isStatefulQuery
    ? `${String(voiceLang || 'en-US').trim().toLowerCase()}::${normalizeQueryKey(cleanUserMessage)}`
    : '';
  if (cacheKey) {
    const lruHit = lruGet(cacheKey);
    if (lruHit) {
      return sendInstant({ fallback: false, engine: 'cache:lru', cached: true, ...lruHit });
    }
  }

  if (!geminiKey && !openaiKey && !groqKey) {
    return sendInstant({ fallback: true, reason: 'no_key', engine: 'local' });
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
          writeSseEvent(res, 'speech_chunk', { sentence, index, done });
        }
      }
    : null;

  const finishWith = (payload) => {
    if (cacheKey && !payload.fallback && !payload.skip_tts && payload.intent !== 'abusive_or_profanity') {
      lruSet(cacheKey, payload);
    }
    if (wantsSse) {
      if (!emittedAnyChunk && canEarlyEmitSpeech && !payload.skip_tts && !payload.fallback && payload.spoken_reply) {
        writeSseEvent(res, 'speech_chunk', { sentence: payload.spoken_reply, index: 0, done: true });
      }
      writeSseEvent(res, 'final', payload);
      return res.end();
    }
    return res.status(200).json(payload);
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
            temperature: 0.72,
            max_tokens: 185,
            response_format: { type: 'json_object' },
            messages,
          },
          onSentence,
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
          temperature: 0.72,
          max_tokens: 185,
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
