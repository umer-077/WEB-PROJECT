/**
 * Urdu Pronunciation Refinement Pipeline for Neural TTS (`ur-PK-AsadNeural` / `ur-IN-SalmanNeural`)
 *
 * Techniques applied purely at TTS synthesis time (visual chat text stays clean):
 *  1. Exact Pakistani Urdu number-to-words conversion (`650 روپے` -> `چھ سو پچاس روپے`)
 *     so neural TTS never stumbles or switches cadence on ASCII digits.
 *  2. Stray English café loanword transliteration to smooth Urdu phonetics.
 *  3. Targeted Pakistani Urdu diacritics (aerab: zabar/zer/pesh) and compound word splitting
 *     to prevent common neural TTS misreadings:
 *       - `ملک` (*mulk* = country) -> `مِلک` (*milk*)
 *       - `بل` (*bal* = twist) -> `بِل` (*bill*)
 *       - `پستہ` (*pasta*) -> `پِستہ` (*pista*)
 *       - `مینو` (*meenu*) -> `مَینیو` (*menu*)
 *       - `پاسورڈ` (*paasoorad*) -> `پاس وَرڈ` (*password*)
 *       - `آئسڈ` (*aa-i-sad*) -> `آئس` (*iced*)
 *       - `بریو ہاؤس` (*bariyo*) -> `برِیو ہاؤس` (*Brew House*)
 *       - `گلبرگ` (*galberg*) -> `گُلبرگ` (*Gulberg*)
 *  4. Native Urdu Unicode & punctuation normalization (`،` `۔` `؟`) for authentic sentence intonation.
 *  5. Safe XML escaping for SSML synthesis.
 */

const URDU_0_TO_99 = [
  'صفر', 'ایک', 'دو', 'تین', 'چار', 'پانچ', 'چھ', 'سات', 'آٹھ', 'نو',
  'دس', 'گیارہ', 'بارہ', 'تیرہ', 'چودہ', 'پندرہ', 'سولہ', 'سترہ', 'اٹھارہ', 'انیس',
  'بیس', 'اکیس', 'بائیس', 'تئیس', 'چوبیس', 'پچیس', 'چھبیس', 'ستائیس', 'اٹھائیس', 'انتیس',
  'تیس', 'اکتیس', 'بتیس', 'تینتیس', 'چونتیس', 'پینتیس', 'چھتیس', 'سینتیس', 'اڑتیس', 'انتالیس',
  'چالیس', 'اکتالیس', 'بیالیس', 'تینتالیس', 'چوالیس', 'پینتالیس', 'چھیالیس', 'سینتالیس', 'اڑتالیس', 'انچاس',
  'پچاس', 'اکیاون', 'باون', 'ترپن', 'چون', 'پچپن', 'چھپن', 'ستاون', 'اٹھاون', 'انسٹھ',
  'ساٹھ', 'اکسٹھ', 'باسٹھ', 'تریسٹھ', 'چونسٹھ', 'پینسٹھ', 'چھیاسٹھ', 'سڑسٹھ', 'اڑسٹھ', 'انہتر',
  'ستر', 'اکہتر', 'بہتر', 'تہتر', 'چوہتر', 'پچہتر', 'چھہتر', 'ستتر', 'اٹھتر', 'اناسی',
  'اسی', 'اکیاسی', 'بیاسی', 'تراسی', 'چوراسی', 'پچاسی', 'چھیاسی', 'ستاسی', 'اٹھاسی', 'نواسی',
  'نوے', 'اکانوے', 'بانوے', 'ترانوے', 'چورانوے', 'پچانوے', 'چھیانوے', 'ستانوے', 'اٹھانوے', 'ننانوے',
];

export function numberToUrduWords(rawNum) {
  const n = Math.floor(Math.abs(Number(rawNum)));
  if (!Number.isFinite(n)) return '';
  if (n < 100) return URDU_0_TO_99[n];

  if (n < 1000) {
    const hundreds = Math.floor(n / 100);
    const rem = n % 100;
    const hWord = hundreds === 1 ? 'ایک سو' : `${URDU_0_TO_99[hundreds]} سو`;
    return rem === 0 ? hWord : `${hWord} ${URDU_0_TO_99[rem]}`;
  }

  if (n < 100000) {
    const thousands = Math.floor(n / 1000);
    const rem = n % 1000;
    const tWord = thousands === 1 ? 'ایک ہزار' : `${numberToUrduWords(thousands)} ہزار`;
    return rem === 0 ? tWord : `${tWord} ${numberToUrduWords(rem)}`;
  }

  return String(n);
}

const ENGLISH_CAFE_PHRASES_TO_URDU = [
  [/\bbrew\s*house\b/gi, 'برِیو ہاؤس'],
  [/\bcaf[eé]\b/gi, 'کَیفے'],
  [/\bmm\s*alam\b/gi, 'ایم، ایم عالم'],
  [/\bgulberg\s*(?:iii|3|three)\b/gi, 'گُلبرگ تھری'],
  [/\bgulberg\b/gi, 'گُلبرگ'],
  [/\blahore\b/gi, 'لاہور'],
  [/\biced\s+spanish\s+latte\b/gi, 'آئس اِسپینِش لاٹے'],
  [/\biced\s+caramel\s+coffee\b/gi, 'آئس کَیرامل کافی'],
  [/\biced\s+matcha\s+latte\b/gi, 'آئس ماچا لاٹے'],
  [/\biced\s+latte\b/gi, 'آئس لاٹے'],
  [/\bvanilla\s+cold\s+brew\b/gi, 'وَنِیلا کولڈ برِیو'],
  [/\bpistachio\s+latte\b/gi, 'پِستہ لاٹے'],
  [/\bsalted\s+caramel\s+latte\b/gi, 'سالٹڈ کَیرامل لاٹے'],
  [/\bflat\s+white\b/gi, 'فلَیٹ وائٹ'],
  [/\birish\s+coffee\b/gi, 'آئرِش کافی'],
  [/\bvienna\s+coffee\b/gi, 'ویانا کافی'],
  [/\bcappuccino\b/gi, 'کَیپوچینو'],
  [/\bespresso\b/gi, 'اِیسپریسو'],
  [/\bamericano\b/gi, 'امریکانو'],
  [/\bkarak\s+chai\b/gi, 'کَڑَک چائے'],
  [/\bkashmiri\s+pink\s+tea\b/gi, 'کشمیری گلابی چائے'],
  [/\bchicken\s+club\s+sandwich\b/gi, 'چِکن کَلب سَینڈوِچ'],
  [/\bchicken\s+pesto\s+panini\b/gi, 'چِکن پَیسٹو پَینینی'],
  [/\bgrilled\s+chicken\s*(?:&|and)\s*cheese\s+sandwich\b/gi, 'گرلڈ چِکن اور چیز سَینڈوِچ'],
  [/\bsmoked\s+turkey\s*(?:&|and)\s*swiss\s+sandwich\b/gi, 'اسموکڈ ٹرکی اور سوئس سَینڈوِچ'],
  [/\bavocado\s*(?:&|and)\s*egg\s+toast\b/gi, 'اَیووکاڈو اور ایگ ٹوسٹ'],
  [/\bbutter\s+croissant\b/gi, 'بَٹر کروسانٹ'],
  [/\balmond\s+croissant\b/gi, 'آلمنڈ کروسانٹ'],
  [/\bchocolate\s+fudge\s+brownie\b/gi, 'چاکلیٹ فج براؤنی'],
  [/\bnew\s+york\s+cheesecake\b/gi, 'نیویارک چیز کیک'],
  [/\bwi-?fi\b/gi, 'وائی فائی'],
  [/\bcoffee\b/gi, 'کافی'],
  [/\blatte\b/gi, 'لاٹے'],
  [/\bchai\b/gi, 'چائے'],
  [/\bsandwich(?:es)?\b/gi, 'سَینڈوِچ'],
  [/\bcroissant\b/gi, 'کروسانٹ'],
  [/\bbrownie\b/gi, 'براؤنی'],
  [/\bcheesecake\b/gi, 'چیز کیک'],
  [/\bmenu\b/gi, 'مَینیو'],
  [/\bwaiter\b/gi, 'وِیٹر'],
  [/\bbasket\b/gi, 'باسکِٹ'],
  [/\bbill\b/gi, 'بِل'],
];

const URDU_PHONETIC_FIXES = [
  // Normalize Arabic variants -> Pakistani Urdu Nastaliq codepoints
  [/ك/g, 'ک'],
  [/ي/g, 'ی'],
  [/ى/g, 'ی'],
  [/ة/g, 'ہ'],
  [/السلام\s*علیکم/g, 'السلامُ علیکم'],
  [/وعلیکم\s*السلام/g, 'وعلیکمُ السلام'],
  [/الحمد\s*للہ|الحمدللہ/g, 'الحمدُ للہ'],

  // Compound loanwords & ambiguous Urdu homographs (aerab prevents tweaked/wrong words!)
  [/کافے|کافہ/g, 'کَیفے'],
  [/کیفے/g, 'کَیفے'],
  [/شادی\s+شادی/g, 'خوب رونق'],
  [/آپ\s+کو\s+کچھ\s+پینے\s+کو\s+دل\s+کر\s+رہا/g, 'آپ کا کچھ پینے کا دل کر رہا'],
  [/آپ\s+کو\s+کچھ\s+کھانے\s+کو\s+دل\s+کر\s+رہا/g, 'آپ کا کچھ کھانے کا دل کر رہا'],
  [/بریو\s+ہاوس/g, 'برِیو ہاؤس'],
  [/پاسورڈ/g, 'پاس وَرڈ'],
  [/اوٹ\s+ملک/g, 'اوٹ مِلک'],
  [/آلمنڈ\s+ملک/g, 'آلمنڈ مِلک'],
  [/سویا\s+ملک/g, 'سویا مِلک'],
  [/بریو\s+ہاؤس/g, 'برِیو ہاؤس'],
  [/ایم\s+ایم\s+عالم/g, 'ایم، ایم عالم'],
  [/گلبرگ/g, 'گُلبرگ'],
  [/آئسڈ/g, 'آئس'],
  [/اسپینش/g, 'اِسپینِش'],
  [/ایسپریسو/g, 'اِیسپریسو'],
  [/کیپوچینو/g, 'کَیپوچینو'],
  [/فلیٹ\s+وائٹ/g, 'فلَیٹ وائٹ'],
  [/کیرامل/g, 'کَیرامل'],
  [/ونیلا/g, 'وَنِیلا'],
  [/پستہ/g, 'پِستہ'],
  [/کرواساں/g, 'کروسانٹ'],
  [/پینینی/g, 'پَینینی'],
  [/ایووکاڈو/g, 'اَیووکاڈو'],
  [/سینڈوچز/g, 'سَینڈوِچز'],
  [/سینڈوچ/g, 'سَینڈوِچ'],
  [/چکن\s+کلب/g, 'چِکن کَلب'],
  [/کڑک/g, 'کَڑَک'],
  [/مینو/g, 'مَینیو'],
  [/ویٹر/g, 'وِیٹر'],
  [/کیشیئر/g, 'کَیشیئر'],
  [/باسکٹ/g, 'باسکِٹ'],
  [/بٹن/g, 'بَٹن'],
  [/ٹرائی/g, 'ٹرائے'],
  // Standalone "بل" (bill) -> "بِل" with zer so TTS never pronounces it as "bal"
  [/(^|[\s،۔؟!])بل(?=$|[\s،۔؟!])/g, '$1بِل'],
];

/**
 * Normalizes LLM-generated Urdu text for BOTH visual chat bubbles and TTS:
 * fixes common LLM typos/calques (`کافے` -> `کیفے`, `شادی شادی` -> `خوب رونق`),
 * Arabic->Urdu codepoints, awkward grammar, and removes any stray Devanagari.
 */
export function normalizeUrduDisplayText(raw) {
  return String(raw || '')
    .replace(/[\u0900-\u097F]+/g, '')
    .replace(/ك/g, 'ک')
    .replace(/ي/g, 'ی')
    .replace(/ى/g, 'ی')
    .replace(/ة/g, 'ہ')
    .replace(/کافے|کافہ/g, 'کیفے')
    .replace(/شادی\s+شادی/g, 'خوب رونق')
    .replace(/آپ\s+کو\s+کچھ\s+پینے\s+کو\s+دل\s+کر\s+رہا/g, 'آپ کا کچھ پینے کا دل کر رہا')
    .replace(/آپ\s+کو\s+کچھ\s+کھانے\s+کو\s+دل\s+کر\s+رہا/g, 'آپ کا کچھ کھانے کا دل کر رہا')
    .replace(/بریو\s+ہاوس/g, 'بریو ہاؤس')
    .replace(/پاسورڈ/g, 'پاس ورڈ')
    .replace(/کرواساں/g, 'کروسانٹ')
    .replace(/آئسڈ/g, 'آئس')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Refines Pakistani Urdu text for ultra-clear, natural neural TTS articulation.
 */
export function refineUrduForTts(raw) {
  let out = normalizeUrduDisplayText(raw)
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/[`#_~<>[\](){}"']/g, ' ')
    .replace(/[✓★☕🔥🧾📌📱]/g, '');

  // Convert Romanized Arabic greetings first
  out = out
    .replace(/\bwa[\s-]*a?la[iy]kum[\s-]*as[\s-]*salaa?m\b/gi, 'وعلیکم السلام')
    .replace(/\bwala[iy]kum[\s-]*as[\s-]*salaa?m\b/gi, 'وعلیکم السلام')
    .replace(/\bas[\s-]*salaa?m[\s-]*(?:o|u|al)?[\s-]*a?la[iy]kum\b/gi, 'السلام علیکم')
    .replace(/\bassalam[\s-]*(?:o|u)?[\s-]*alaikum\b/gi, 'السلام علیکم')
    .replace(/\balhamdulillah\b/gi, 'الحمدللہ');

  // Convert currency & prices to natural spoken Pakistani Urdu words (`650 روپے` -> `چھ سو پچاس روپے`)
  out = out
    .replace(/\$\s*([\d,]+)(?:\.\d{1,2})?/g, (_, digits) => `${numberToUrduWords(digits.replace(/,/g, ''))} روپے`)
    .replace(/(?:Rs\.?|PKR)\s*([\d,]+)/gi, (_, digits) => `${numberToUrduWords(digits.replace(/,/g, ''))} روپے`)
    .replace(/([\d,]+)\s*(?:rupees?|روپے)/gi, (_, digits) => `${numberToUrduWords(digits.replace(/,/g, ''))} روپے`)
    .replace(/\b(?:US\s+)?dollars?\b/gi, 'روپے')
    // Convert remaining standalone numbers (1-5 digits) into natural Urdu words
    .replace(/\b(\d{1,5})\b/g, (_, digits) => numberToUrduWords(digits));

  // Transliterate any stray English café words into smooth Urdu phonetics
  for (const [re, replacement] of ENGLISH_CAFE_PHRASES_TO_URDU) {
    out = out.replace(re, replacement);
  }

  // Apply Urdu aerab (short vowels), codepoint normalization, and homograph disambiguation
  for (const [re, replacement] of URDU_PHONETIC_FIXES) {
    out = out.replace(re, replacement);
  }

  // Convert ASCII punctuation to authentic Urdu punctuation for natural sentence cadence
  out = out
    .replace(/&/g, ' اور ')
    .replace(/[—–·•]/g, '، ')
    .replace(/\s+-\s+/g, '، ')
    .replace(/,/g, '،')
    .replace(/\?/g, '؟')
    .replace(/\./g, '۔')
    .replace(/؛/g, '،')
    .replace(/،\s*،+/g, '، ')
    .replace(/۔\s*۔+/g, '۔ ')
    .replace(/\s+([،۔؟!])/g, '$1')
    .replace(/([،۔؟!])([^\s،۔؟!])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();

  return out;
}

/**
 * Refines Pakistani Urdu text specifically for Fish Audio neural TTS (`s3-pro` / `s2.1-pro-free` / `s2-pro`).
 * Applies full Urdu number-to-words, café loanword transliteration, Arabic->Urdu codepoint normalization,
 * compound splitting, and native Urdu punctuation, then removes heavy Arabic combining aerab marks
 * (`\u064B-\u0652`, `\u0670`) that can fragment multilingual neural BPE tokenizers and cause tweaked syllables.
 */
export function refineUrduForFishAudio(raw) {
  return refineUrduForTts(raw)
    .replace(/[\u064B-\u0652\u0670]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function escapeXmlForSsml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
