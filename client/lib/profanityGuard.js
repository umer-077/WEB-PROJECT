/**
 * Lightweight Extreme Hate-Speech & Severe Slur Pre-Check Guardrail
 * Supports English, Urdu script, and Roman Urdu.
 *
 * Design philosophy:
 * - ONLY hard-blocks extreme hate speech, racial/religious slurs, explicit violent threats,
 *   or severe obscene abuse BEFORE the LLM call (so provider safety filters never crash JSON parsing).
 * - Does NOT intercept jokes, playful roasting, slang, or mild rudeness (e.g., "tum bhaar mein jao",
 *   "shut up", "dafa ho", "bakwas", "stupid") — those go straight to Hasan's LLM so he can defuse
 *   them with genuine Lahori barista charm and wit!
 * - Escalates cleanly per session via `profanityCount`:
 *     1st hard block -> brief, calm, human barista boundary (zero corporate lecture, `skip_tts: false`)
 *     2nd+ relentless abuse -> short firm boundary + `skip_tts: true` (saves Fish Audio credits)
 */

// Extreme hate speech, severe slurs, and explicit violent/sexual abuse ONLY
const EXTREME_EN_RE = /\b(?:n+i+g+g+[ae]+r+s?|f+a+g+g+o+t+s?|k+i+k+e+s?|c+h+i+n+k+s?|k+y+s+|kill\s+your\s*self|r+a+p+e+\s+(?:you|her|him)|m+o+t+h+e+r+f+u+c+k+(?:er|ing)?|c+u+n+t+s?|f+u+c+k+\s+y+o+u+)\b/i;

// Extreme Roman Urdu sexual/family slurs ONLY (mild attitude like "tum bhaar mein jao", "dafa ho", "bakwas" goes to LLM!)
const EXTREME_ROMAN_URDU_RE = /\b(?:b+h?e+h?n\s*c+h+o+d+|b+h?n\s*c+h+o+d+|m+a+d+a+r\s*c+h+o+d+|m+a+a?\s*c+h+o+d+|b+h+o+s+d+i+(?:k+e+|w+a+l+a+)?|b+h+o+s+r+i+|c+h+u+t+i+y+[ae]+|g+a+a?n+d+u+|l+u+n+d+|h+a+r+a+m+z+a+d+[ae]+|t+e+r+i\s+(?:m+a+a?|b+e+h?n)\s+k+[ia])\b/i;

// Extreme Urdu script sexual/family slurs ONLY
const EXTREME_URDU_SCRIPT_RE = /(?:بہن\s*چود|مادر\s*چود|چوتی[اےئ]|حرام\s*زادہ|گانڈو|بھوسڑ[ییک]|تیری\s*ماں\s*کی|تیری\s*بہن\s*کی)/i;

const URDU_SCRIPT_RE = /[\u0600-\u06FF]/;
const ROMAN_URDU_HINT_RE = /\b(?:tum|aap|yaar|bhai|bhaar|jao|karo|kya|hai|hain|nahi|nai|mujhe|mera|teri|tera|chahiye|batao|theek|kuch|mein|aur)\b/i;

const STIFF_REFUSAL_RE = /\b(i cannot assist|i can't assist|i cannot help with that|as an ai|inappropriate language|against my guidelines|i am unable to|violates? policy|let['’]?s keep things respectful|please use polite language|please maintain respect)\b/i;

export function containsExtremeHateOrSlurs(text) {
  const raw = String(text || '').trim();
  if (!raw) return false;
  return (
    EXTREME_EN_RE.test(raw)
    || EXTREME_ROMAN_URDU_RE.test(raw)
    || EXTREME_URDU_SCRIPT_RE.test(raw)
  );
}

// Backwards-compatible alias
export function containsProfanityOrAbuse(text) {
  return containsExtremeHateOrSlurs(text);
}

export function isStiffSafetyRefusal(text) {
  return STIFF_REFUSAL_RE.test(String(text || ''));
}

export function buildAbuseResponse({ profanityCount = 0, voiceLang = 'en-US', userText = '' } = {}) {
  const nextCount = Math.max(0, Number(profanityCount) || 0) + 1;
  const raw = String(userText || '');
  const hasUrduScript = voiceLang === 'ur-PK' || URDU_SCRIPT_RE.test(raw);
  const hasRomanUrdu = !hasUrduScript && ROMAN_URDU_HINT_RE.test(raw);
  const skip_tts = nextCount >= 2;

  let spoken_reply;
  if (nextCount === 1) {
    if (hasUrduScript) {
      spoken_reply = 'بھائی، تھوڑا سانس لیں—میں یہاں صرف اچھی کافی پلانے بیٹھا ہوں۔ جب موڈ بہتر ہو تو بتا دیجیے گا۔';
    } else if (hasRomanUrdu) {
      spoken_reply = 'Yaar, thora easy ho jao—main sirf achi coffee pilane betha hoon. Jab mood set ho toh order bata dena.';
    } else {
      spoken_reply = "Easy there—I'm just here to pour good coffee. Whenever you want a drink or a bite, I've got you.";
    }
  } else if (hasUrduScript) {
    spoken_reply = 'میں صرف آرام اور تمیز سے آرڈر لینے کے لیے ہوں۔ جب کچھ منگوانا ہو تو بتا دیجیے گا۔';
  } else if (hasRomanUrdu) {
    spoken_reply = 'Main sirf aaram se order lene ke liye hoon. Jab kuch mangwana ho toh aaram se bata dena.';
  } else {
    spoken_reply = "I'm stepping back until we keep it civil. Ping me when you actually want something from the bar.";
  }

  return {
    intent: 'abusive_or_profanity',
    show_barista_pick: false,
    spoken_reply,
    ui_cards: [],
    pairing: null,
    addToCart: null,
    action: 'none',
    skip_tts,
    profanityCount: nextCount,
  };
}
