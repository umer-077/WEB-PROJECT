import { idOf } from './constants.js';
import { buildAbuseResponse, containsProfanityOrAbuse } from '../../lib/profanityGuard.js';

export const GREETING_LINE =
  'Assalamu Alaikum! My name is Hasan, and I can help you pick a great coffee or bite at Brew House. What are you in the mood for today?';

const FOOD_CAT_RE = /sandwich|toast|panini|breakfast|savory|kitchen|food|meal/i;
const BAKERY_CAT_RE = /dessert|bakery|pastry|cake|sweet|cookie|brownie/i;
const TEA_CAT_RE = /tea|chai|matcha/i;
const COLD_NON_COFFEE_RE = /cold drinks|shakes|smoothie|lemonade|margarita|mojito|refresh/i;
const COFFEE_CAT_RE = /coffee|espresso|latte|brew|signature|specialty/i;

const SENSORY_NOTES = [
  { re: /spanish latte/i, note: 'Velvety sweet condensed milk swirled with double espresso over ice.' },
  { re: /pistachio/i, note: 'Creamy roasted pistachio folded into silky milk and smooth espresso.' },
  { re: /tonkotsu ramen/i, note: 'Slow-simmered savory broth with springy noodles, egg, and garlic oil.' },
  { re: /spicy miso ramen/i, note: 'Warming umami miso broth with a gentle chili kick and toasted sesame.' },
  { re: /ramen/i, note: 'Steaming aromatic broth with springy noodles served piping hot.' },
  { re: /dim sum|dumpling|gyoza|bao/i, note: 'Handcrafted steaming dumplings served hot with house dipping sauce.' },
  { re: /karak chai/i, note: 'Slow-brewed strong tea simmered with creamy milk and crushed cardamom.' },
  { re: /masala chai/i, note: 'Warming spiced tea infused with ginger, cinnamon, and cardamom.' },
  { re: /kashmiri/i, note: 'Creamy blush-pink tea topped with crushed pistachios and almonds.' },
  { re: /doodh patti/i, note: 'Rich slow-simmered milk tea, cozy and comforting in every sip.' },
  { re: /iced americano|cold brew|nitro/i, note: 'Crisp, smooth dark-roast coffee over ice with clean energy.' },
  { re: /double espresso|espresso|cortado/i, note: 'Rich syrupy crema and bold roasted depth for an instant lift.' },
  { re: /flat white/i, note: 'Silky micro-foamed milk folded into a balanced double shot.' },
  { re: /cappuccino/i, note: 'Classic airy steamed foam over bold house espresso.' },
  { re: /salted caramel|caramel/i, note: 'Buttery golden caramel with sea salt balancing fresh espresso.' },
  { re: /mocha|chocolate/i, note: 'Rich dark cocoa melted into velvety milk and fresh espresso.' },
  { re: /vanilla latte/i, note: 'Smooth espresso softened with fragrant vanilla and creamy milk.' },
  { re: /vienna|irish|saffron|cinnamon honey|rose cardamom/i, note: 'Signature house creation with warm aromatic spice and velvety sweetness.' },
  { re: /brownie/i, note: 'Warm fudgy dark-chocolate center with a crisp crackly top.' },
  { re: /cheesecake/i, note: 'Silky baked cheesecake on a buttery biscuit base.' },
  { re: /croissant/i, note: 'Baked golden every morning with delicate flaky butter layers.' },
  { re: /cinnamon/i, note: 'Warm pillowy pastry swirled with cinnamon and vanilla glaze.' },
  { re: /burger|smash/i, note: 'Juicy seared smash patty with melted cheese and house sauce.' },
  { re: /club sandwich|sandwich|wrap|panini/i, note: 'Toasted golden and packed with fresh seasoned fillings.' },
  { re: /pasta|alfredo/i, note: 'Creamy garlic parmesan sauce tossed with tender pasta.' },
  { re: /mint margarita|lemonade|mojito/i, note: 'Ice-cold freshly squeezed citrus with crisp garden mint.' },
  { re: /shake|milkshake|oreo|frappe/i, note: 'Thick, frosty, and creamy house treat.' },
];

const URDU_SCRIPT_RE = /[\u0600-\u06FF\u0900-\u097F]/;
const ROMAN_URDU_RE = /\b(?:tum|aap|yaar|bhai|bhaar|jao|karo|kya|kia|hai|hain|ho|hoon|hun|nahi|nai|mujhe|mera|meri|teri|tera|chahiye|chahie|batao|bataiye|dikhao|theek|kuch|mein|aur|sunao|halchal|haal|kaisa|kaisi|kaise|kese|thanda|thandi|garam|pilao|peena|peene|khana|khane|bhook|bhookh|thak|gaya|gayi|acha|achha|shukriya|shukria|jazakallah|salam|assalam|walaikum|wsalam|scene|haan|hanji|bilkul|dafa|bakwas|chalo|abhi|bohat|bahut|lagta|meetha|meethi|kitne|kitna|kitnay|qeemat|sasta|sasti|bulao|mangwana|mangwa|le\s*aao|allah\s*hafiz|khuda\s*hafiz|nashta|kahan|kidhar)\b/i;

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

function spokenRupees(price, isUrdu = false) {
  const n = Math.round(Number(price) || 0);
  return isUrdu ? `${n} روپے` : `${n} rupees`;
}

function detectLocalReplyUrdu(cleaned, voiceLang = 'en-US') {
  if (URDU_SCRIPT_RE.test(cleaned)) return true;
  if (ROMAN_URDU_RE.test(cleaned)) return true;
  return String(voiceLang || '').trim().toLowerCase().startsWith('ur');
}

function itemCat(it) {
  return String(it?.categoryName || it?.category?.name || it?.category || '');
}

export function describeItemSensory(item) {
  const name = String(item?.name || '');
  const rawDesc = String(item?.description || '').trim();
  if (rawDesc && !/^freshly prepared\b/i.test(rawDesc) && rawDesc.length > 18) {
    return rawDesc;
  }
  const hit = SENSORY_NOTES.find((s) => s.re.test(name));
  if (hit) return hit.note;
  return `Freshly made from our ${itemCat(item) || 'house'} menu.`;
}

function toUiCard(item) {
  return {
    id: String(idOf(item) || item.name),
    name: String(item.name || 'Menu Item'),
    price: Number(item.price ?? item.basePrice ?? 0),
    description: describeItemSensory(item),
  };
}

// Playful / joke / troll patterns — deflected warmly in 1 sentence with ZERO cards and ZERO dish names
// (Explicit profanity/abuse is handled FIRST by profanityGuard.js!)
const PLAYFUL_OR_TROLL_RE = /(?:^\s*(?:meow+|woof+|bark+|moo+|quack+|oink+|hehe+|haha+|lmao+|lol+|bruh|bro+|yo+|sus|skibidi|sigma|rizz|69|420)\s*[!?.]*$|\b(?:eat\s+you|eat\s+me|eat\s+hasan|bite\s+you|marry\s+me|kiss\s+me|love\s+you|date\s+me|are\s+you\s+(?:real|human|single|alive|a\s+robot)|you\s+look\s+tasty|cook\s+yourself|fight\s+me|kill\s+you|punch\s+you|meow+|woof+)\b)/i;

const UNCLEAR_AUDIO_RE = /^(?:[\s.,!?؟۔…\-_]+|u+h+|u+m+|h+m+|a+h+|e+r+|o+h+|[a-z])$/i;

const SYNONYM_GROUPS = [
  { trigger: /\b(chai|chaye|tea|doodh patti|karak|kashmiri|green tea|earl grey)\b|چائے|کڑک|کشمیری/i, tags: ['tea', 'chai', 'karak', 'kashmiri', 'earl grey', 'matcha', 'masala'] },
  { trigger: /\b(ramen|noodles|noodle|soup|asian|japanese|broth|tonkotsu|miso|dim sum|dumpling|gyoza|bao)\b|رامین|نوڈلز|سوپ/i, tags: ['ramen', 'asian', 'tonkotsu', 'miso', 'dim sum', 'dumpling', 'gyoza', 'bao', 'noodle'] },
  { trigger: /\b(burger|burgers|smash|patty)\b|برگر/i, tags: ['burger', 'smash'] },
  { trigger: /\b(sandwich|sandwiches|club|panini|toast|wrap|wraps)\b|سینڈوچ|ریپ/i, tags: ['sandwich', 'club', 'wrap', 'panini', 'toast'] },
  { trigger: /\b(pasta|alfredo|penne|mac|spaghetti)\b|پاستا/i, tags: ['pasta', 'alfredo', 'penne'] },
  { trigger: /\b(fries|loaded|wings|nuggets|snack|snacks|starter|sides)\b|فرائز/i, tags: ['fries', 'sides', 'wings', 'dim sum', 'sandwich'] },
  { trigger: /\b(croissant|croissants|pastry|pastries|bakery|bun|roll|cinnamon roll)\b|کرواساں|بیکری|پیسٹری/i, tags: ['croissant', 'cinnamon', 'bakery', 'pastry', 'roll'] },
  { trigger: /\b(cake|cheesecake|brownie|cookie|cookies|dessert|desserts|tiramisu|sweet bite)\b|کیک|براؤنی|میٹھا|چیز کیک/i, tags: ['cheesecake', 'cake', 'brownie', 'cookie', 'tiramisu', 'dessert', 'bakery'] },
  { trigger: /\b(shake|milkshake|smoothie|oreo|frappe)\b|شیک|ملک شیک/i, tags: ['shake', 'milkshake', 'oreo', 'frappe', 'smoothie'] },
  { trigger: /\b(lemonade|margarita|mint|mojito|cooler|soda|juice)\b|لیمونیڈ|مارگریٹا/i, tags: ['lemonade', 'margarita', 'mint', 'mojito', 'cooler'] },
  { trigger: /\b(chocolate|choco|mocha|cocoa)\b|چاکلیٹ|موکا/i, tags: ['mocha', 'chocolate', 'brownie', 'hot chocolate'] },
  { trigger: /\b(pistachio|pista)\b|پستہ/i, tags: ['pistachio'] },
  { trigger: /\b(caramel|salted caramel)\b|کیرامل/i, tags: ['caramel'] },
  { trigger: /\b(vanilla)\b|ونیلا/i, tags: ['vanilla'] },
  { trigger: /\b(spanish)\b|اسپینش|سپینش/i, tags: ['spanish'] },
  { trigger: /\b(matcha)\b|ماچا/i, tags: ['matcha'] },
  { trigger: /\b(espresso|americano|cortado|lungo|black coffee|pour over|cold brew|nitro)\b|بلیک کافی|ایسپریسو|امریکانو/i, tags: ['espresso', 'americano', 'cortado', 'lungo', 'pour over', 'cold brew', 'nitro'] },
  { trigger: /\b(latte|cappuccino|flat white|macchiato)\b|لاٹے|کیپوچینو/i, tags: ['latte', 'cappuccino', 'flat white', 'macchiato'] },
  { trigger: /\b(spicy|teekha|masala|masaledar)\b|چٹپٹا|تیکھا|مصالحہ/i, tags: ['spicy', 'chili', 'chilli', 'masala', 'ramen', 'tikka', 'jalapeno', 'peri'] },
  { trigger: /\b(breakfast|nashta|morning|omelette|eggs|pancake|waffle)\b|ناشتہ/i, tags: ['breakfast', 'croissant', 'egg', 'omelette', 'pancake', 'waffle', 'toast'] },
];

const KNOWN_OFF_MENU = [
  { re: /\b(chinese|ramen|dim sum|dumpling|dumplings|sushi|fried rice|chow\s*mein|noodles)\b|چائنیز|رامین|نوڈلز|سوشی/i, name: 'Chinese or Asian dishes', suggestCat: FOOD_CAT_RE },
  { re: /\b(pizza)\b|پیزا/i, name: 'pizza', suggestCat: FOOD_CAT_RE },
  { re: /\b(biryani|pulao|karahi|nihari|haleem|kebab|kabab|tikka boti|naan|roti)\b|بریانی|کڑاہی/i, name: 'desi main dishes', suggestCat: FOOD_CAT_RE },
  { re: /\b(shawarma)\b|شوارما/i, name: 'shawarma', suggestCat: /sandwich|toast|panini/i },
];

function isIcedItem(it) {
  const txt = `${it?.name || ''} ${itemCat(it)}`.toLowerCase();
  return /\b(iced|ice|cold|nitro|frappe|lemonade|margarita|lassi|shake|smoothie|mojito|affogato|cooler)\b/.test(txt);
}

function tokenizeQuery(q) {
  const stop = new Set([
    'i', 'me', 'my', 'want', 'need', 'give', 'show', 'get', 'can', 'you', 'please', 'pls', 'some', 'something',
    'a', 'an', 'the', 'of', 'for', 'to', 'in', 'on', 'is', 'are', 'do', 'have', 'any', 'what', 'which', 'how',
    'much', 'does', 'cost', 'price', 'tell', 'about', 'recommend', 'suggest', 'best', 'good', 'nice', 'like',
    'bhai', 'yaar', 'mujhe', 'chahiye', 'de', 'dena', 'batao', 'bata', 'dikhao', 'kuch', 'koi', 'ek', 'aur',
    'mein', 'ka', 'ki', 'ke', 'hai', 'hain', 'ho', 'he', 'wo', 'ye', 'se', 'sath', 'bhi', 'plz', 'sir', 'bro',
    'actually', 'feeling', 'feel', 'today', 'right', 'now', 'kar', 'personally', 'eat',
  ]);
  return String(q || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stop.has(w));
}

export function parseNaturalIntent(text, basePrefs = {}) {
  const raw = String(text || '').trim();
  const q = raw.toLowerCase();
  const extras = new Set(basePrefs.extras || []);

  const isPlayfulOrTroll = PLAYFUL_OR_TROLL_RE.test(q);
  const isUnclearAudio = !raw || UNCLEAR_AUDIO_RE.test(q);

  const next = {
    mood: basePrefs.mood || null,
    temp: basePrefs.temp || 'any',
    flavor: basePrefs.flavor || 'any',
    extras,
    isPlayfulOrTroll,
    isUnclearAudio,
    isWaSalam: false,
    isSalam: false,
    isGreeting: false,
    isHowAreYou: false,
    isWhoAreYou: false,
    isThanksOrBye: false,
    isAffirmative: /^(yes(\s+please|\s+add\s+it|\s+sure)?|yeah|yep|yup|sure|please|go ahead|do it|sounds good|perfect|haan|han|hanji|ji|bilkul|kar do|add kar do|theek hai)[\s!.,?؟۔]*$/i.test(q),
    isNegative: /^(no|nope|nah|not now|nahi|nai|na|choro|rehne do)[\s!.,?؟۔]*$/i.test(q),
    isPersonalPick: /\b(your favou?rite|what\s+(?:would|do)\s+you\s+(?:personally\s+)?(?:recommend|suggest)|surprise me|trust you|apni pasand|kuch acha batao|best thing here|chef special|barista pick)\b/i.test(q),
    isWifiQuery: /\b(wi-?fi|internet|password|net)\b|وائی فائی|پاسورڈ/i.test(q),
    isHoursQuery: /\b(open|close|closing|opening|timing|timings|hours|kab khul|kab band)\b|ٹائمنگ|وقت/i.test(q),
    isLocationQuery: /\b(where|address|location|directions|map|gulberg|mm alam|kidhar|kahan)\b|ایڈریس|لوکیشن/i.test(q),
    isAllergenQuery: /\b(allerg|allergy|nuts?|gluten|vegan|lactose|dairy.?free|halal|ingredients?)\b|الرجی|حلال/i.test(q),
    wantsCallWaiter: /\b(call\s*waiter|call\s*server|need\s*waiter|send\s*someone|waiter\s*bulao)\b|ویٹر کو بلا|ویٹر بلا/i.test(q),
    wantsRequestBill: /\b(request\s*bill|get\s*bill|bring\s*bill|my\s*bill|check\s*please|bill\s*le\s*aao)\b|بل لے آ|بل منگوا/i.test(q),
    wantsOpenBasket: /\b(open\s*(basket|cart)|show\s*(my\s*)?(basket|cart|order)|checkout|basket\s*dikhao)\b|باسکٹ دکھا|باسکٹ کھول/i.test(q),
    isMenuOverview: /\b(what do you (have|serve|sell)|show.*menu|full menu|all items|categories|menu mein kya|kya kya hai)\b|کیا کیا ہے|مینو میں کیا/i.test(q),
    isPriceQuery: /\b(price|prices|cost|how much|kitne ka|kitnay ka|kitna|rate|rates|qeemat)\b|قیمت|کتنے کا/i.test(q),
    wantsCheap: /\b(cheap|cheapest|affordable|budget|lowest|under\s*\d+|sast|sasta|sasti|kam\s*price)\b|سستا|سستی/i.test(q),
    wantsPopular: /\b(best|best\s*seller|popular|famous|top|signature|special|favou?rite|most ordered|mashoor)\b|مشہور|اسپیشل/i.test(q),
    wantsAnother: /\b(another|different|something else|other option|more options|aur dikhao|koi aur|dusra dikhao)\b|کوئی اور|اور دکھاؤ/i.test(q),
    // NOTE: Deliberately NO bare "eat" keyword — prevents troll phrases like "i want to eat you" from forcing food picks!
    wantsFood: !isPlayfulOrTroll && /\b(hungry|starving|food|something\s+to\s+eat|bite\s+to\s+eat|meal|lunch|dinner|breakfast|ramen|burger|sandwich|pasta|wrap|fries|noodles|dim sum|bhook|bhookh|khana|khaana|nashta)\b|بھوک|کھانا|ناشتہ|رامین|برگر|سینڈوچ|پاستا/i.test(q),
    wantsBakery: !isPlayfulOrTroll && /\b(bakery|pastry|croissant|cake|cheesecake|brownie|cookie|cookies|dessert|desserts|cinnamon roll|sweet bite)\b|بیکری|کیک|براؤنی|کرواساں/i.test(q),
    wantsCoffee: !isPlayfulOrTroll && /\b(coffee|espresso|latte|cappuccino|americano|mocha|flat white|cortado|cold brew|nitro|frappe)\b|کافی|لاٹے|ایسپریسو/i.test(q),
    wantsTea: !isPlayfulOrTroll && /\b(tea|chai|chaye|karak|kashmiri|matcha|earl grey)\b|چائے|کڑک|کشمیری/i.test(q),
    maxPrice: (() => {
      const m = q.match(/(?:under|below|less than|max|within)\s*(?:rs\.?|pkr)?\s*(\d{3,4})/);
      return m ? Number(m[1]) : null;
    })(),
    explicitMood: null,
    explicitTemp: null,
    explicitFlavor: null,
  };

  if (!isPlayfulOrTroll && !isUnclearAudio) {
    if (/\b(tired|sleepy|exhausted|wake|energy|long day|neend|thak|thaka|groggy)\b|نیند|تھک/i.test(q)) next.explicitMood = 'tired';
    else if (/\b(stress|stressed|anxious|calm|relax|sooth|headache|tension|sad|bad day|overwhelmed)\b|پریشان|سکون/i.test(q)) next.explicitMood = 'stressed';
    else if (/\b(happy|celebrat|treat|party|khush|excited)\b|خوش|پارٹی/i.test(q)) next.explicitMood = 'happy';
    else if (/\b(cozy|rain|rainy|chill weather|barish|mausam|comfort)\b|بارش|موسم|سردی/i.test(q)) next.explicitMood = 'cozy';
    else if (/\b(work|study|focus|focused|meeting|coding|laptop|exam)\b|پڑھائی|فوکس/i.test(q)) next.explicitMood = 'focused';
    else if (/\b(hungry|starving|bhook|bhookh)\b|بھوک/i.test(q)) { next.explicitMood = 'hungry'; next.wantsFood = true; }

    if (next.explicitMood) next.mood = next.explicitMood;

    if (/\b(iced|ice|cold|chilled|refresh|refreshing|summer|thanda|thandi)\b|ٹھنڈا|ٹھنڈی|آئسڈ/i.test(q)) {
      next.explicitTemp = 'iced';
      next.temp = 'iced';
    } else if (/\b(hot|warm|steaming|garam)\b|گرم/i.test(q)) {
      next.explicitTemp = 'hot';
      next.temp = 'hot';
    }

    if (/\b(no coffee|without coffee|decaf|non.?coffee|tea|chai|lemonade|shake|margarita|mojito|smoothie)\b|چائے|کافی نہیں/i.test(q)) {
      next.explicitFlavor = 'noncoffee';
      next.flavor = 'noncoffee';
    } else if (/\b(strong|bold|black|espresso|bitter|intense|tez|kadak)\b|تیز|کڑک/i.test(q)) {
      next.explicitFlavor = 'strong';
      next.flavor = 'strong';
    } else if (/\b(sweet|creamy|caramel|vanilla|mocha|chocolate|pistachio|spanish|meetha|meethi)\b|میٹھا|میٹھی/i.test(q)) {
      next.explicitFlavor = 'sweet';
      next.flavor = 'sweet';
    } else if (/\b(smooth|balanced|light|mild)\b|ہلکا|ہلکی/i.test(q)) {
      next.explicitFlavor = 'balanced';
      next.flavor = 'balanced';
    }

    if (/\b(oat|oat milk)\b/i.test(q)) extras.add('oat');
    if (/\b(almond|almond milk)\b/i.test(q)) extras.add('almond');
    if (/\b(less sugar|low sugar|no sugar|sugar.?free|not too sweet|kam meetha)\b/i.test(q)) extras.add('lessSugar');
    if (/\b(extra shot|double shot|strongest)\b/i.test(q)) extras.add('extraShot');
  }

  const hasMenuOrActionRequest = Boolean(
    next.explicitMood || next.explicitTemp || next.explicitFlavor ||
    next.wantsFood || next.wantsBakery || next.wantsCoffee || next.wantsTea ||
    next.wantsCheap || next.wantsPopular || next.wantsAnother ||
    next.wantsCallWaiter || next.wantsRequestBill || next.wantsOpenBasket ||
    next.isPriceQuery || next.isMenuOverview || next.isPersonalPick || next.maxPrice ||
    SYNONYM_GROUPS.some((g) => g.trigger.test(q)),
  );

  if (!isPlayfulOrTroll && !isUnclearAudio && !hasMenuOrActionRequest && !next.isAffirmative && !next.isNegative) {
    if (/(wa[\s-]*a?la[iy]kum|wala[iy]kum|وعلیکم\s*السلام)/i.test(q)) {
      next.isWaSalam = true;
    } else if (/(assalam[\s-]*[ou]?[\s-]*alaikum|aslam[\s-]*[ou]?[\s-]*alaikum|\bsalaa?m\b|\baoa\b|السلام\s*علیکم)/i.test(q)) {
      next.isSalam = true;
    } else if (/(kya\s*haal|kia\s*hal|kaise\s*ho|kese\s*ho|theek\s*ho|how\s*are\s*you|how\s*r\s*u|what['’]?s\s*up|کیا\s*حال|کیسے\s*ہو)/i.test(q)) {
      next.isHowAreYou = true;
    } else if (/^(hi|hey|hello|helo|hii+|good\s*(morning|afternoon|evening|night)|ہیلو)[\s!.,?؟۔]*$/i.test(q)) {
      next.isGreeting = true;
    } else if (/(who\s*are\s*you|your\s*name|what\s*can\s*you\s*do|tum\s*kaun|aap\s*kaun|kaun\s*ho)/i.test(q)) {
      next.isWhoAreYou = true;
    } else if (/\b(thanks?|thank\s*you|thx|ty|shukriya|shukria|jazak\s*allah|great|awesome|cool|nice|good\s*job|bye|goodbye|allah\s*hafiz)\b|شکریہ|اللہ حافظ/i.test(q)) {
      next.isThanksOrBye = true;
    }
  }

  return { ...next, extras: Array.from(extras) };
}

export function runBaristaBrain(items = [], prefs = {}, rawPrompt = '', context = {}) {
  const available = (items || []).filter((it) => it.available !== false && it.isAvailable !== false);
  const {
    offset = 0,
    basketCount = 0,
    basketTotal = 0,
    profanityCount = 0,
    voiceLang = 'en-US',
  } = context;
  const cleaned = String(rawPrompt || '').trim();
  const q = cleaned.toLowerCase();
  const inferred = parseNaturalIntent(cleaned, prefs);
  const isUrdu = detectLocalReplyUrdu(cleaned, voiceLang);
  const replyLang = isUrdu ? 'ur' : 'en';
  const menuName = (it) => (isUrdu ? toUrduMenuName(it?.name) : String(it?.name || ''));

  const chatOnly = (intent, spoken_reply, action = 'none') => ({
    intent,
    show_barista_pick: false,
    replyLang,
    spoken_reply,
    ui_cards: [],
    pairing: null,
    addToCart: null,
    action,
    skip_tts: false,
    inferred,
  });

  // =========================================================================
  // 0. PROFANITY & ABUSE GUARDRAIL (English, Urdu, Roman Urdu)
  // =========================================================================
  if (containsProfanityOrAbuse(cleaned)) {
    return {
      ...buildAbuseResponse({ profanityCount, voiceLang, userText: cleaned }),
      inferred,
    };
  }

  // =========================================================================
  // 1. STRICT GATEKEEPER: PLAYFUL/TROLL & UNCLEAR AUDIO (ZERO CARDS / DISHES)
  // =========================================================================
  if (inferred.isUnclearAudio) {
    return chatOnly(
      'unclear_audio',
      isUrdu
        ? 'معذرت، مجھے ٹھیک سے سنائی نہیں دیا۔ کیا آپ دوبارہ بتا دیں گے کہ آپ کیا لینا چاہیں گے؟'
        : 'Sorry, I did not quite catch that. Could you repeat what you are in the mood for?'
    );
  }

  if (inferred.isPlayfulOrTroll) {
    const reply = isUrdu
      ? 'ہا ہا، مزہ آ گیا! جب آپ آرڈر کے لیے تیار ہوں تو بس بتا دیں کہ کافی یا کھانے میں کیا موڈ ہے۔'
      : /\b(meow+|woof+|bark+)\b/i.test(q)
        ? 'Haha, fluent café chatter right there! Whenever you are ready, just tell me what you feel like ordering.'
        : /\b(eat\s+you|bite\s+you|you\s+look\s+tasty)\b/i.test(q)
          ? 'Haha, I am much better at pouring coffee than being on the menu! Let me know what drink or treat you feel like today.'
          : 'Haha, I love the energy! Whenever you are ready, just tell me what kind of flavor you are in the mood for.';
    return chatOnly('playful_or_troll', reply);
  }

  // =========================================================================
  // 2. LIVE TABLE ACTIONS & SMALL TALK (show_barista_pick: false)
  // =========================================================================
  if (inferred.wantsCallWaiter) {
    return chatOnly(
      'order',
      isUrdu
        ? 'جی بالکل! میں نے آپ کی ٹیبل پر ویٹر کو بلا دیا ہے، وہ ابھی پہنچ رہے ہیں۔'
        : 'Right away! I have called a server straight to your table.',
      'call_waiter'
    );
  }
  if (inferred.wantsRequestBill) {
    return chatOnly(
      'order',
      isUrdu
        ? 'جی ضرور! میں نے آپ کی ٹیبل کا بل منگوا دیا ہے، ابھی لے آتے ہیں۔'
        : 'Of course! I have requested your table bill and our team is bringing it over.',
      'request_bill'
    );
  }
  if (inferred.wantsOpenBasket) {
    return chatOnly(
      'order',
      isUrdu
        ? (basketCount > 0
            ? `میں نے آپ کی باسکٹ کھول دی ہے، اس میں ${basketCount} آئٹمز ہیں اور کل بل ${spokenRupees(basketTotal, true)} ہے۔`
            : 'آپ کی باسکٹ ابھی خالی ہے۔ بتائیں کیا موڈ ہے، میں بہترین انتخاب بتاتا ہوں!')
        : (basketCount > 0
            ? `I opened your basket with ${basketCount} item${basketCount > 1 ? 's' : ''} totaling ${spokenRupees(basketTotal)}.`
            : 'Your basket is empty right now. Tell me what you feel like and I will help you pick!'),
      'open_basket'
    );
  }
  if (inferred.isWifiQuery) {
    return chatOnly(
      'menu_question',
      isUrdu
        ? 'میں نے فری وائی فائی آپ کی اسکرین پر کھول دیا ہے، آپ آسانی سے پاس ورڈ کاپی کر سکتے ہیں۔'
        : 'I opened our free Wi-Fi card on your screen so you can copy the password in one tap.',
      'open_wifi'
    );
  }

  if (inferred.isWaSalam || inferred.isSalam) {
    return chatOnly(
      'small_talk',
      isUrdu
        ? 'السلام علیکم! بریو ہاؤس میں خوش آمدید۔ بتائیں آج کافی، چائے یا کھانے میں کیا لینا پسند کریں گے؟'
        : 'So glad to have you at Brew House! What kind of coffee or bite are you in the mood for today?'
    );
  }
  if (inferred.isHowAreYou) {
    return chatOnly(
      'small_talk',
      isUrdu
        ? 'الحمدللہ، بالکل ٹھیک ہوں! آپ آرام سے بیٹھیں اور بتائیں آج کیا پینا یا کھانا پسند کریں گے۔'
        : 'Alhamdulillah, doing wonderfully! Settle in and let me know what you feel like having today.'
    );
  }
  if (inferred.isGreeting) {
    return chatOnly(
      'small_talk',
      isUrdu
        ? 'ہیلو، بریو ہاؤس میں خوش آمدید! بتائیں کافی، چائے یا کچن سے کچھ گرم منگوانا پسند کریں گے؟'
        : 'Hello and welcome to Brew House! Tell me if you feel like coffee, chai, or something from the kitchen.'
    );
  }
  if (inferred.isWhoAreYou) {
    return chatOnly(
      'small_talk',
      isUrdu
        ? 'میرا نام حسن ہے، میں بریو ہاؤس کا وائس بریسٹا ہوں! بس اپنا موڈ بتائیں، میں آپ کے لیے بہترین کافی چن دوں گا۔'
        : 'My name is Hasan, your voice barista at Brew House! Tell me your mood and I will find your perfect cup.'
    );
  }
  if (inferred.isThanksOrBye) {
    return chatOnly(
      'small_talk',
      isUrdu
        ? 'آپ کا بہت شکریہ! آرام سے لطف اٹھائیں، جب بھی کچھ اور چاہیے ہو بس مجھے ٹیپ کر دیجیے گا۔'
        : 'My pleasure! Relax and tap me anytime you need another cup or your bill.'
    );
  }
  if (inferred.isNegative) {
    return chatOnly(
      'small_talk',
      isUrdu
        ? 'کوئی جلدی نہیں! آرام سے مینو دیکھ لیں، جب بھی تیار ہوں مجھے بتا دیجیے گا۔'
        : 'No rush at all! Take your time and let me know whenever you are ready.'
    );
  }
  if (inferred.isHoursQuery) {
    return chatOnly(
      'menu_question',
      isUrdu
        ? 'بریو ہاؤس روزانہ صبح آٹھ بجے سے رات ساڑھے گیارہ بجے تک کھلا رہتا ہے۔'
        : 'Brew House is open every day from 8 AM until 11:30 PM.'
    );
  }
  if (inferred.isLocationQuery) {
    return chatOnly(
      'menu_question',
      isUrdu
        ? 'آپ اس وقت ایم ایم عالم روڈ، گلبرگ تھری لاہور میں بریو ہاؤس کیفے پر موجود ہیں۔'
        : 'You are right here with us at Brew House on MM Alam Road, Gulberg Three, Lahore.'
    );
  }
  if (inferred.isAllergenQuery && !inferred.wantsCoffee && !inferred.wantsFood && !inferred.wantsBakery) {
    return chatOnly(
      'menu_question',
      isUrdu
        ? 'ہمارے پاس اوٹ ملک، بادام کا دودھ، اور کم چینی کے آپشنز موجود ہیں۔ نوٹ کر لیں کہ کچن میں نٹس، ڈیری اور گلوٹن استعمال ہوتے ہیں۔'
        : 'We offer oat and almond milk, plus decaf and less-sugar options. Note our kitchen handles nuts, dairy, wheat, and soy.'
    );
  }
  if (inferred.isMenuOverview && !inferred.wantsFood && !inferred.wantsCoffee && !inferred.wantsTea && !inferred.wantsBakery) {
    return chatOnly(
      'menu_question',
      isUrdu
        ? `ہمارے مینو میں ${available.length} تازہ کیفے آئٹمز ہیں، جن میں اسپیشلٹی کافی، ٹھنڈی کافی، چائے، سینڈوچز اور بیکری پیسٹریز شامل ہیں۔ آپ کیا پسند کریں گے؟`
        : `We serve ${available.length} fresh café items across specialty coffee, iced coffee, chai, artisan sandwiches, and bakery pastries. What sounds good right now?`
    );
  }

  if (available.length === 0) {
    return chatOnly(
      'menu_question',
      isUrdu
        ? 'ہمارا مینو ابھی لوڈ ہو رہا ہے، بس ایک لمحہ انتظار فرمائیں!'
        : 'Our baristas are refreshing the live menu right now. Give us just a second!'
    );
  }

  // =========================================================================
  // 3. OFF-MENU HONESTY
  // =========================================================================
  const offMenuHit = KNOWN_OFF_MENU.find((o) => o.re.test(q));
  if (offMenuHit) {
    const altPool = available.filter((it) => offMenuHit.suggestCat.test(itemCat(it)) || offMenuHit.suggestCat.test(it.name || ''));
    const alts = (altPool.length > 0 ? altPool : available).slice(0, 2);
    const lead = alts[0];
    return {
      intent: 'recommendation',
      show_barista_pick: Boolean(lead),
      replyLang,
      spoken_reply: isUrdu
        ? `معذرت، یہ ہمارے مینو میں نہیں ہے، لیکن ہمارا ${menuName(lead)} ${spokenRupees(lead.price, true)} میں سب کو بہت پسند ہے۔ کیا آپ یہ آزمانا چاہیں گے؟`
        : `We do not serve ${offMenuHit.name} here, but our ${lead.name} for ${spokenRupees(lead.price)} is a guest favorite. Want to try it?`,
      ui_cards: alts.map(toUiCard),
      pairing: null,
      addToCart: null,
      action: 'none',
      inferred,
    };
  }

  // =========================================================================
  // 4. PERSONAL BARISTA PICK
  // =========================================================================
  if (inferred.isPersonalPick && !inferred.wantsFood && !inferred.wantsTea && !inferred.wantsBakery) {
    const heroNames = [/iced spanish latte/i, /pistachio/i, /flat white/i, /salted caramel/i];
    const picks = [];
    for (const re of heroNames) {
      const m = available.find((it) => re.test(it.name || ''));
      if (m && !picks.includes(m)) picks.push(m);
      if (picks.length === 2) break;
    }
    const chosen = picks.length > 0 ? picks : available.slice(0, 2);
    const lead = chosen[0];
    return {
      intent: 'recommendation',
      show_barista_pick: true,
      replyLang,
      spoken_reply: isUrdu
        ? `میری آج کی خاص پسند ${menuName(lead)} ہے، جو ${spokenRupees(lead.price, true)} کی ہے اور سب کو بہت پسند آتی ہے۔ کیا باسکٹ میں شامل کر دوں؟`
        : `My top pick today is our ${lead.name} for ${spokenRupees(lead.price)}, smooth and crowd-favorite. Shall I add it?`,
      ui_cards: chosen.map(toUiCard),
      pairing: null,
      addToCart: null,
      action: 'none',
      inferred,
    };
  }

  // =========================================================================
  // 5. EXACT & FUZZY LIVE MENU MATCHING
  // =========================================================================
  const genericPreferenceWords = new Set([
    'coffee', 'drink', 'drinks', 'iced', 'ice', 'cold', 'hot', 'warm', 'strong', 'sweet', 'smooth', 'mild',
    'light', 'milk', 'oat', 'almond', 'soy', 'sugar', 'less', 'extra', 'shot', 'with', 'without', 'and', 'for',
    'cheap', 'cheapest', 'under', 'below', 'budget', 'best', 'popular', 'special', 'signature', 'food',
    'hungry', 'tired', 'stressed', 'cozy', 'happy', 'focused', 'calm', 'energy', 'thanda', 'thandi', 'garam',
    'meetha', 'meethi', 'tez', 'kadak', 'sasta', 'sasti', 'kam',
  ]);
  const queryTokens = tokenizeQuery(cleaned);
  const specificTokens = queryTokens.filter((w) => !genericPreferenceWords.has(w));
  const expandedTags = new Set(specificTokens);
  SYNONYM_GROUPS.forEach((g) => {
    if (g.trigger.test(q)) g.tags.forEach((t) => expandedTags.add(t));
  });

  const exactMatches = cleaned.length >= 2 && expandedTags.size > 0
    ? available
      .map((it) => {
        const nameLow = String(it.name || '').toLowerCase();
        const catLow = itemCat(it).toLowerCase();
        let hitScore = 0;

        if (nameLow.length >= 4 && new RegExp(`\\b${nameLow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(q)) {
          hitScore += 140;
        } else {
          const nameWords = nameLow.split(/\s+/).filter((w) => w.length >= 3 && !genericPreferenceWords.has(w));
          let matchedWords = 0;
          nameWords.forEach((w) => {
            const wordRe = new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
            if (wordRe.test(q) || expandedTags.has(w)) {
              matchedWords += 1;
              hitScore += 48;
            }
          });
          if (nameWords.length >= 2 && matchedWords === nameWords.length) hitScore += 55;
        }

        expandedTags.forEach((tag) => {
          if (tag.length < 3 || genericPreferenceWords.has(tag)) return;
          const tagRe = new RegExp(`\\b${tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
          if (tagRe.test(nameLow)) hitScore += 34;
          else if (tagRe.test(catLow)) hitScore += 24;
        });

        if (inferred.maxPrice && Number(it.price || 0) > inferred.maxPrice) hitScore -= 90;
        if (inferred.explicitTemp === 'iced') hitScore += isIcedItem(it) ? 24 : -26;
        if (inferred.explicitTemp === 'hot') hitScore += !isIcedItem(it) ? 22 : -26;

        return { item: it, hitScore };
      })
      .filter((x) => x.hitScore >= 34)
      .sort((a, b) => (inferred.wantsCheap ? Number(a.item.price || 0) - Number(b.item.price || 0) : b.hitScore - a.hitScore))
    : [];

  if (exactMatches.length > 0) {
    const safeOff = exactMatches.length > 2 ? (offset % Math.max(1, exactMatches.length - 1)) : 0;
    const picked = exactMatches.slice(safeOff, safeOff + 2).map((x) => x.item);
    const lead = picked[0];
    const second = picked[1];
    const spoken_reply = isUrdu
      ? (inferred.isPriceQuery
          ? `ہمارا ${menuName(lead)} ${spokenRupees(lead.price, true)} کا ہے${second ? ` اور ${menuName(second)} ${spokenRupees(second.price, true)} کا ہے` : ''}۔ کیا شامل کر دوں؟`
          : `بہترین انتخاب! میں ${menuName(lead)} تجویز کروں گا جو ${spokenRupees(lead.price, true)} کا ہے${second ? `، یا پھر ${menuName(second)} بھی ضرور آزمائیں` : ''}۔`)
      : (inferred.isPriceQuery
          ? `Our ${lead.name} is ${spokenRupees(lead.price)}${second ? ` and ${second.name} is ${spokenRupees(second.price)}` : ''}. Want me to add one?`
          : `Great choice! I recommend our ${lead.name} for ${spokenRupees(lead.price)}${second ? `, or try the ${second.name}` : ''}. Shall I add it?`);

    return {
      intent: inferred.isPriceQuery ? 'menu_question' : 'recommendation',
      show_barista_pick: !inferred.isPriceQuery,
      replyLang,
      spoken_reply,
      ui_cards: picked.map(toUiCard),
      pairing: null,
      addToCart: null,
      action: 'none',
      skip_tts: false,
      inferred,
    };
  }

  const hasAnyPreferenceSignal = Boolean(
    inferred.explicitMood ||
    inferred.explicitTemp ||
    inferred.explicitFlavor ||
    inferred.wantsFood ||
    inferred.wantsBakery ||
    inferred.wantsCoffee ||
    inferred.wantsTea ||
    inferred.wantsCheap ||
    inferred.wantsPopular ||
    inferred.wantsAnother ||
    inferred.maxPrice,
  );

  if (!hasAnyPreferenceSignal) {
    return chatOnly(
      'small_talk',
      isUrdu
        ? 'جی ضرور! بتائیں آج کچھ گرم پینا چاہیں گے، ٹھنڈی کافی، یا کچن سے کچھ تازہ کھانا؟'
        : 'I would love to help! Are you in the mood for something hot, iced, or a fresh bite from the kitchen?'
    );
  }

  // =========================================================================
  // 6. MOOD & PREFERENCE ENGINE (STRICTLY WHEN USER EXPRESSED A REAL PREFERENCE)
  // =========================================================================
  const wantFoodPrimary = inferred.wantsFood || inferred.mood === 'hungry';
  const wantBakeryPrimary = inferred.wantsBakery && !inferred.wantsCoffee && !inferred.wantsTea;

  const pool = available.filter((it) => {
    const cat = itemCat(it);
    if (inferred.maxPrice && Number(it.price || 0) > inferred.maxPrice) return false;
    if (wantFoodPrimary) return FOOD_CAT_RE.test(cat);
    if (wantBakeryPrimary) return BAKERY_CAT_RE.test(cat);
    if (inferred.wantsTea) return TEA_CAT_RE.test(cat);
    if (inferred.flavor === 'noncoffee') return TEA_CAT_RE.test(cat) || COLD_NON_COFFEE_RE.test(cat);
    return COFFEE_CAT_RE.test(cat) || TEA_CAT_RE.test(cat) || COLD_NON_COFFEE_RE.test(cat);
  });

  const activePool = pool.length > 0 ? pool : available;
  const scored = activePool
    .map((item) => {
      const name = String(item.name || '').toLowerCase();
      const cat = itemCat(item).toLowerCase();
      let score = 52;
      if (inferred.temp === 'iced') score += isIcedItem(item) ? 32 : -24;
      else if (inferred.temp === 'hot') score += !isIcedItem(item) ? 28 : -24;
      if (inferred.flavor === 'noncoffee') score += (TEA_CAT_RE.test(cat) || COLD_NON_COFFEE_RE.test(cat)) ? 36 : -35;
      else if (inferred.flavor === 'strong' && /espresso|americano|nitro|cold brew|cortado|karak/.test(name)) score += 34;
      else if (inferred.flavor === 'sweet' && /spanish|caramel|mocha|vanilla|pistachio|vienna|cheesecake|brownie/.test(name)) score += 34;
      else if (inferred.flavor === 'balanced' && /flat white|latte|cappuccino|iced latte/.test(name)) score += 28;
      if (inferred.mood === 'tired' && /double espresso|iced americano|flat white|iced spanish|espresso|karak/.test(name)) score += 30;
      if (inferred.mood === 'stressed' && /cinnamon|kashmiri|vanilla latte|flat white|chai|matcha/.test(name)) score += 30;
      if (inferred.mood === 'hungry' && /ramen|burger|club sandwich|alfredo|dim sum/.test(name)) score += 28;
      if (inferred.wantsPopular && item.featured) score += 24;
      if (inferred.wantsCheap) score += Math.max(0, Math.round((900 - Number(item.price || 600)) / 14));
      return { item, score };
    })
    .sort((a, b) => (inferred.wantsCheap ? Number(a.item.price || 0) - Number(b.item.price || 0) : b.score - a.score));

  const safeOffset = scored.length > 2 ? (offset % Math.max(1, scored.length - 1)) : 0;
  const picked = scored.slice(safeOffset, safeOffset + 2).map((x) => x.item);
  const lead = picked[0];

  return {
    intent: 'recommendation',
    show_barista_pick: Boolean(lead),
    replyLang,
    spoken_reply: lead
      ? (isUrdu
          ? `آپ کو ہماری ${menuName(lead)} ضرور پسند آئے گی، قیمت ${spokenRupees(lead.price, true)} ہے۔ نیچے شامل کریں کا بٹن دبا دیں۔`
          : `You will love our ${lead.name} for ${spokenRupees(lead.price)}. Tap Add below whenever you are ready!`)
      : (isUrdu
          ? 'بتائیں آپ کو کیسا ذائقہ پسند ہے، میں آپ کے لیے بہترین آئٹم تجویز کر دیتا ہوں۔'
          : 'Tell me what flavor or drink you feel like and I will pick the best match.'),
    ui_cards: picked.map(toUiCard),
    pairing: null,
    addToCart: null,
    action: 'none',
    inferred,
  };
}
