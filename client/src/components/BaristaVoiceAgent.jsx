import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import { idOf, money } from '../lib/constants.js';
import { resolveFavoritePhoto } from '../lib/coffeeImages.js';
import { GREETING_LINE, parseNaturalIntent, runBaristaBrain } from '../lib/baristaBrain.js';
import { Barista3DCanvas } from './Barista3DCanvas.jsx';

const HASAN_GREETING_AUDIO_URL = '/audio/hasan-greeting.mp3?v=3';
// Tiny 1-sample silent WAV used to unlock HTMLAudioElement inside user tap gestures on mobile Safari/Chrome
const SILENT_UNLOCK_WAV = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
// Snappy 520ms silence debounce after latest speech transcript -> instant handoff once guest stops talking!
const SPEECH_PAUSE_COMMIT_MS = 520;

const BANNER_PROMPTS = [
  { kicker: 'WHAT TO ORDER?', text: 'Tap & ask Hasan by voice' },
  { kicker: 'NOT SURE YET?', text: 'Tell Hasan your mood' },
  { kicker: 'COFFEE OR BITE?', text: 'Speak to Hasan for picks' },
];

let sharedFxCtx = null;
let hasUserAudioGesture = false;

function canStartWebAudio() {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.userActivation) {
    return navigator.userActivation.hasBeenActive || hasUserAudioGesture;
  }
  return hasUserAudioGesture;
}

function playBeep(freq = 640, dur = 0.07) {
  try {
    if (!canStartWebAudio()) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.045, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.01);
    window.setTimeout(() => ctx.close().catch(() => {}), 240);
  } catch { /* ignore */ }
}

function getFxAudioContext() {
  if (typeof window === 'undefined' || !canStartWebAudio()) return null;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedFxCtx || sharedFxCtx.state === 'closed') {
      sharedFxCtx = new AudioCtx();
    }
    if (sharedFxCtx.state === 'suspended') {
      sharedFxCtx.resume().catch(() => {});
    }
    return sharedFxCtx;
  } catch {
    return null;
  }
}

/**
 * Realistic, un-damped physical sound effects for Hasan's sky-drop, feet-first café floor landing & walk steps:
 *  - `playSoftDropWhoosh`: crisp accelerating air-rush + high breeze shimmer + subtle gravity sweep (1.05s)
 *  - `playSoftLandingSfx`: punchy 4-layer hardwood café floor impact (weight thump + crisp sole slap + floorboard resonance + staggered 2nd-foot scuff)
 *  - `playWalkStepSfx`: light alternating left/right café shoe taps synced to Hasan's bipedal stride
 */
function playSoftDropWhoosh() {
  try {
    const ctx = getFxAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 1.04;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }

    // 1. Accelerating air-rush Doppler bandpass sweep (420 Hz -> 1650 Hz -> 520 Hz)
    const rushSrc = ctx.createBufferSource();
    rushSrc.buffer = buffer;
    const rushFilter = ctx.createBiquadFilter();
    rushFilter.type = 'bandpass';
    rushFilter.Q.value = 1.15;
    rushFilter.frequency.setValueAtTime(420, now);
    rushFilter.frequency.exponentialRampToValueAtTime(1650, now + dur * 0.78);
    rushFilter.frequency.exponentialRampToValueAtTime(520, now + dur);

    const rushGain = ctx.createGain();
    rushGain.gain.setValueAtTime(0.0001, now);
    rushGain.gain.linearRampToValueAtTime(0.16, now + dur * 0.65);
    rushGain.gain.linearRampToValueAtTime(0.22, now + dur * 0.92);
    rushGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    rushSrc.connect(rushFilter);
    rushFilter.connect(rushGain);
    rushGain.connect(ctx.destination);
    rushSrc.start(now);
    rushSrc.stop(now + dur + 0.02);

    // 2. Crisp open-air breeze shimmer (highpass 1800 Hz — zero muddy damping!)
    const airSrc = ctx.createBufferSource();
    airSrc.buffer = buffer;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'highpass';
    airFilter.frequency.setValueAtTime(1800, now);
    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.0001, now);
    airGain.gain.linearRampToValueAtTime(0.055, now + dur * 0.76);
    airGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    airSrc.connect(airFilter);
    airFilter.connect(airGain);
    airGain.connect(ctx.destination);
    airSrc.start(now);
    airSrc.stop(now + dur + 0.02);

    // 3. Subtle gravity-descent pitch whistle (builds anticipation into impact!)
    const sweepOsc = ctx.createOscillator();
    const sweepGain = ctx.createGain();
    sweepOsc.type = 'triangle';
    sweepOsc.frequency.setValueAtTime(340, now);
    sweepOsc.frequency.exponentialRampToValueAtTime(115, now + dur);
    sweepGain.gain.setValueAtTime(0.0001, now);
    sweepGain.gain.linearRampToValueAtTime(0.042, now + 0.16);
    sweepGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    sweepOsc.connect(sweepGain);
    sweepGain.connect(ctx.destination);
    sweepOsc.start(now);
    sweepOsc.stop(now + dur + 0.02);
  } catch { /* ignore autoplay restrictions */ }
}

function playSoftLandingSfx() {
  try {
    const ctx = getFxAudioContext();
    if (!ctx) return false;
    const now = ctx.currentTime;

    // 1. Punchy full-bodied weight impact thump (175 Hz -> 42 Hz, open 1100 Hz filter — NOT damped!)
    const thumpOsc = ctx.createOscillator();
    const thumpFilter = ctx.createBiquadFilter();
    const thumpGain = ctx.createGain();
    thumpOsc.type = 'triangle';
    thumpOsc.frequency.setValueAtTime(175, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(42, now + 0.15);

    thumpFilter.type = 'lowpass';
    thumpFilter.frequency.setValueAtTime(1100, now);

    thumpGain.gain.setValueAtTime(0.001, now);
    thumpGain.gain.linearRampToValueAtTime(0.48, now + 0.008);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    thumpOsc.connect(thumpFilter);
    thumpFilter.connect(thumpGain);
    thumpGain.connect(ctx.destination);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.24);

    // 2. Crisp shoe-sole / heel impact slap transient (bright percussive floor contact!)
    const slapDur = 0.048;
    const slapBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * slapDur), ctx.sampleRate);
    const slapCh = slapBuf.getChannelData(0);
    for (let i = 0; i < slapCh.length; i += 1) {
      const env = Math.pow(1 - i / slapCh.length, 2.2);
      slapCh[i] = (Math.random() * 2 - 1) * env;
    }
    const slapSrc = ctx.createBufferSource();
    slapSrc.buffer = slapBuf;
    const slapFilter = ctx.createBiquadFilter();
    slapFilter.type = 'bandpass';
    slapFilter.frequency.setValueAtTime(1650, now);
    slapFilter.Q.value = 0.8;
    const slapGain = ctx.createGain();
    slapGain.gain.setValueAtTime(0.36, now);
    slapGain.gain.exponentialRampToValueAtTime(0.0001, now + slapDur);

    slapSrc.connect(slapFilter);
    slapFilter.connect(slapGain);
    slapGain.connect(ctx.destination);
    slapSrc.start(now);
    slapSrc.stop(now + slapDur + 0.01);

    // 3. Hardwood café floorboard resonance (dual woody body modes at 265 Hz & 440 Hz)
    [
      { freq: 265, end: 190, vol: 0.14, decay: 0.11 },
      { freq: 440, end: 320, vol: 0.085, decay: 0.075 },
    ].forEach(({ freq, end, vol, decay }) => {
      const wOsc = ctx.createOscillator();
      const wGain = ctx.createGain();
      wOsc.type = 'sine';
      wOsc.frequency.setValueAtTime(freq, now);
      wOsc.frequency.exponentialRampToValueAtTime(end, now + decay);
      wGain.gain.setValueAtTime(vol, now);
      wGain.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      wOsc.connect(wGain);
      wGain.connect(ctx.destination);
      wOsc.start(now);
      wOsc.stop(now + decay + 0.01);
    });

    // 4. Staggered second-foot plant (52ms later) + crisp rubber-sole floor scuff
    const t2 = now + 0.052;
    const step2Osc = ctx.createOscillator();
    const step2Gain = ctx.createGain();
    step2Osc.type = 'triangle';
    step2Osc.frequency.setValueAtTime(145, t2);
    step2Osc.frequency.exponentialRampToValueAtTime(52, t2 + 0.11);
    step2Gain.gain.setValueAtTime(0.0001, t2);
    step2Gain.gain.linearRampToValueAtTime(0.24, t2 + 0.008);
    step2Gain.gain.exponentialRampToValueAtTime(0.0001, t2 + 0.14);
    step2Osc.connect(step2Gain);
    step2Gain.connect(ctx.destination);
    step2Osc.start(t2);
    step2Osc.stop(t2 + 0.15);

    const scuffDur = 0.095;
    const scuffBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * scuffDur), ctx.sampleRate);
    const scuffCh = scuffBuf.getChannelData(0);
    for (let i = 0; i < scuffCh.length; i += 1) {
      scuffCh[i] = (Math.random() * 2 - 1) * (1 - i / scuffCh.length);
    }
    const scuffSrc = ctx.createBufferSource();
    scuffSrc.buffer = scuffBuf;
    const scuffFilter = ctx.createBiquadFilter();
    scuffFilter.type = 'bandpass';
    scuffFilter.frequency.setValueAtTime(1150, t2);
    scuffFilter.Q.value = 1.0;
    const scuffGain = ctx.createGain();
    scuffGain.gain.setValueAtTime(0.14, t2);
    scuffGain.gain.exponentialRampToValueAtTime(0.0001, t2 + scuffDur);

    scuffSrc.connect(scuffFilter);
    scuffFilter.connect(scuffGain);
    scuffGain.connect(ctx.destination);
    scuffSrc.start(t2);
    scuffSrc.stop(t2 + scuffDur + 0.01);

    return true;
  } catch {
    return false;
  }
}

function playWalkStepSfx(isLeft = true) {
  try {
    const ctx = sharedFxCtx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    // Soft, crisp woody heel tap alternating slightly in pitch for left/right realism
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const base = isLeft ? 168 : 154;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.055);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);

    // Subtle sole click
    const dur = 0.025;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i += 1) ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(isLeft ? 1450 : 1280, now);
    flt.Q.value = 1.2;
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.045, now);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(flt);
    flt.connect(g2);
    g2.connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.01);
  } catch { /* ignore */ }
}

const URDU_CHAR_DETECT_RE = /[\u0600-\u06FF]/g;
const DEVANAGARI_DETECT_RE = /[\u0900-\u097F]/;

// Converts stray Hindi Devanagari words that Android Chrome Web Speech API injects
// when a user speaks Urdu while the mic language is set to EN (e.g. "kya हाल-चाल hai" -> "kya haal-chaal hai").
const COMMON_DEVANAGARI_TO_ROMAN_URDU = [
  [/हाल[\s-]*चाल/g, 'haal-chaal'],
  [/हाल/g, 'haal'],
  [/चाल/g, 'chaal'],
  [/कैसे/g, 'kaise'],
  [/कैसा/g, 'kaisa'],
  [/कैसी/g, 'kaisi'],
  [/क्या/g, 'kya'],
  [/और/g, 'aur'],
  [/सुनाओ/g, 'sunao'],
  [/बताओ/g, 'batao'],
  [/बताइए/g, 'bataiye'],
  [/ठीक/g, 'theek'],
  [/अच्छा/g, 'achha'],
  [/शुक्रिया/g, 'shukriya'],
  [/सलाम/g, 'salam'],
  [/मुझे/g, 'mujhe'],
  [/चाहिए/g, 'chahiye'],
  [/कॉफी|कॉफ़ी/g, 'coffee'],
  [/कैफे|कैफ़े/g, 'cafe'],
  [/चाय/g, 'chai'],
  [/ठंडी/g, 'thandi'],
  [/ठंडा/g, 'thanda'],
  [/गर्म|गरम/g, 'garam'],
  [/खाना/g, 'khana'],
  [/भूख/g, 'bhook'],
  [/मीठा/g, 'meetha'],
  [/मेनू/g, 'menu'],
  [/बिल/g, 'bill'],
  [/हैं/g, 'hain'],
  [/है/g, 'hai'],
  [/हो/g, 'ho'],
  [/हूँ|हूं/g, 'hoon'],
  [/नहीं/g, 'nahi'],
  [/हाँ|हां/g, 'haan'],
  [/कुछ/g, 'kuch'],
  [/मेरा/g, 'mera'],
  [/मेरी/g, 'meri'],
  [/आप/g, 'aap'],
  [/तुम/g, 'tum'],
  [/यार/g, 'yaar'],
  [/भाई/g, 'bhai'],
];

const DEV_VOWELS = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo',
  'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऋ': 'ri',
};
const DEV_MATRAS = {
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ं': 'n', 'ँ': 'n', 'ः': 'h', '्': '',
};
const DEV_CONSONANTS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'w',
  'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
  'क़': 'q', 'ख़': 'kh', 'ग़': 'gh', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f',
};

function cleanSpeechTranscript(raw) {
  let out = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!out || !DEVANAGARI_DETECT_RE.test(out)) return out;
  for (const [re, rep] of COMMON_DEVANAGARI_TO_ROMAN_URDU) {
    out = out.replace(re, rep);
  }
  if (!DEVANAGARI_DETECT_RE.test(out)) return out.replace(/\s+/g, ' ').trim();
  let res = '';
  for (let i = 0; i < out.length; i += 1) {
    const pair = out.slice(i, i + 2);
    const ch = out[i];
    if (DEV_CONSONANTS[pair]) {
      const next = out[i + 2];
      res += DEV_CONSONANTS[pair];
      if (next && DEV_MATRAS[next] !== undefined) {
        res += DEV_MATRAS[next];
        i += 2;
      } else {
        if (next && DEVANAGARI_DETECT_RE.test(next)) res += 'a';
        i += 1;
      }
    } else if (DEV_CONSONANTS[ch]) {
      const next = out[i + 1];
      res += DEV_CONSONANTS[ch];
      if (next && DEV_MATRAS[next] !== undefined) {
        res += DEV_MATRAS[next];
        i += 1;
      } else if (next && DEVANAGARI_DETECT_RE.test(next)) {
        res += 'a';
      }
    } else if (DEV_VOWELS[ch]) {
      res += DEV_VOWELS[ch];
    } else if (DEV_MATRAS[ch] !== undefined) {
      res += DEV_MATRAS[ch];
    } else if (ch === '़') {
      // ignore stray nukta
    } else {
      res += ch;
    }
  }
  return res.replace(/\s+/g, ' ').trim();
}

function isUrduSpeechText(rawText, langHint = '') {
  const hint = String(langHint || '').trim().toLowerCase();
  if (hint.startsWith('ur')) return true;
  const strippedGreeting = String(rawText || '')
    .replace(/(?:السلام\s*عل[یي]کم|وعل[یي]کم\s*السلام|الحمد\s*لل[ہه])/g, '')
    .trim();
  const matches = strippedGreeting.match(URDU_CHAR_DETECT_RE) || [];
  return matches.length >= 4;
}

function sanitizeForSpeech(rawText, isUrdu = false) {
  const base = String(rawText || '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/[()[\]{}"'`#_~]/g, ' ')
    .replace(/\+/g, '')
    .replace(/[✓★☕🔥🧾📌📱]/g, '');

  if (isUrdu) {
    return base
      .replace(/ك/g, 'ک')
      .replace(/ي/g, 'ی')
      .replace(/ة/g, 'ہ')
      .replace(/\$\s*([\d,]+(?:\.\d{1,2})?)/g, (_, digits) => `${String(digits).replace(/,/g, '')} روپے`)
      .replace(/(?:Rs\.?|PKR)\s*([\d,]+)/gi, (_, digits) => `${String(digits).replace(/,/g, '')} روپے`)
      .replace(/([\d,]+)\s*rupees?\b/gi, (_, digits) => `${String(digits).replace(/,/g, '')} روپے`)
      .replace(/\b(?:US\s+)?dollars?\b/gi, 'روپے')
      .replace(/&/g, ' اور ')
      .replace(/[—–·•]/g, '، ')
      .replace(/\s+-\s+/g, '، ')
      .replace(/\s+،/g, '،')
      .replace(/\s+/g, ' ')
      .trim();
  }

  return base
    .replace(/\$\s*([\d,]+(?:\.\d{1,2})?)/g, (_, digits) => `${String(digits).replace(/,/g, '')} rupees`)
    .replace(/(?:Rs\.?|PKR)\s*([\d,]+)/gi, (_, digits) => `${String(digits).replace(/,/g, '')} rupees`)
    .replace(/\b(?:US\s+)?dollars?\b/gi, 'rupees')
    .replace(/&/g, ' and ')
    .replace(/[—–·•]/g, ', ')
    .replace(/\s+-\s+/g, ', ')
    .replace(/\s+,/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickBestMaleBrowserVoice(voices = [], isUrdu = false) {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  if (isUrdu) {
    const urduVoices = voices.filter((v) => /^ur/i.test(v.lang || '') || /urdu|asad|salman/i.test(v.name || ''));
    if (urduVoices.length > 0) {
      const scoredUr = urduVoices
        .map((v) => {
          const n = String(v.name || '');
          const l = String(v.lang || '');
          let score = 20;
          if (/ur-pk/i.test(l)) score += 60;
          if (/asad|salman|male/i.test(n)) score += 50;
          if (/natural|neural|online/i.test(n)) score += 45;
          if (/uzma|gul|female/i.test(n)) score -= 40;
          return { v, score };
        })
        .sort((a, b) => b.score - a.score);
      return scoredUr[0]?.v || urduVoices[0];
    }
    return null;
  }
  const femaleRe = /zira|aria|jenny|samantha|hazel|victoria|karen|moira|emma|ava|sonia|libby|susan|heera|female|google us english|linda|catherine|tessa|fiona/i;
  const maleRe = /brian|andrew|guy|christopher|ryan|davis|daniel|aaron|alex|arthur|oliver|george|james|richard|david|mark|male/i;
  const scored = voices
    .filter((v) => /^en/i.test(v.lang || ''))
    .map((v) => {
      const n = String(v.name || '');
      let score = 10;
      if (maleRe.test(n)) score += 70;
      if (femaleRe.test(n)) score -= 120;
      if (/natural|neural/i.test(n) && !femaleRe.test(n)) score += 90;
      if (/google uk english male/i.test(n)) score += 85;
      if (/daniel|aaron|alex|brian|andrew|guy|ryan/i.test(n)) score += 45;
      if (/espeak/i.test(n)) score -= 40;
      return { v, score };
    })
    .sort((a, b) => b.score - a.score);
  return scored[0]?.v || voices[0];
}

export function BaristaVoiceAgent({
  items = [],
  onQuickAdd,
  onCustomise,
  onOpenBasket,
  onOpenWifi,
  onCallWaiter,
  onRequestBill,
  wifiSsid = 'BrewHouse_Guest_5G',
  wifiPass = 'FreshBeans2026',
  basketCount = 0,
  basketTotal = 0,
  hasBasketBar = false,
  hidden = false,
}) {
  const [panelOpen, setPanelOpen] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const [action, setAction] = useState('idle'); // 'idle' | 'falling' | 'squat_land' | 'recover_smile' | 'walking' | 'waving' | 'listening' | 'thinking' | 'speaking' | 'celebrating'
  const [walkX, setWalkX] = useState(0);
  const [facing, setFacing] = useState(1);
  const [showCornerHint, setShowCornerHint] = useState(false);
  const [hintIdx, setHintIdx] = useState(0);
  const [hintDismissed, setHintDismissed] = useState(false);
  const [voiceLang, setVoiceLang] = useState('en-US');
  const [voiceOutputOn, setVoiceOutputOn] = useState(true);
  const [voiceEngineTag, setVoiceEngineTag] = useState('Fish Audio');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [typedInput, setTypedInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [micNote, setMicNote] = useState('');
  const [micError, setMicError] = useState('');
  const [addedKey, setAddedKey] = useState('');
  const [prefs, setPrefs] = useState({ mood: null, temp: 'any', flavor: 'any', extras: [] });
  const [messages, setMessages] = useState(() => [
    {
      id: 'greet-0',
      role: 'assistant',
      intent: 'small_talk',
      show_barista_pick: false,
      text: GREETING_LINE,
      ui_cards: [],
      pairing: null,
    },
  ]);

  const isPresent = useIsPresent();
  const chatFeedRef = useRef(null);
  const lastTurnRef = useRef(null);
  const historyRef = useRef([{ role: 'assistant', content: GREETING_LINE }]);
  const turnCountRef = useRef(0);
  const profanityCountRef = useRef(0);
  const interimSubmitTimerRef = useRef(null);
  const walkTimersRef = useRef([]);
  const voiceLevelRef = useRef(0);
  const audioRef = useRef(null);
  const audioUnlockedRef = useRef(false);
  const lipRafRef = useRef(null);
  const audioQueueRef = useRef([]);
  const isPlayingAudioRef = useRef(false);
  const audioPlayingNowRef = useRef(false);
  const pendingRevealRef = useRef(null);
  const pendingRevealTimerRef = useRef(null);
  const chatAbortRef = useRef(null);
  const ttsWarmedRef = useRef(false);
  const isStaticPagesHost = typeof window !== 'undefined' && /\.github\.io$/i.test(window.location.hostname || '');
  const ttsStreamAvailableRef = useRef(!isStaticPagesHost);
  const ttsUrduFishAvailableRef = useRef(!isStaticPagesHost);
  const ttsProviderTagRef = useRef('v1');
  const nodeTtsAvailableRef = useRef(!isStaticPagesHost);
  const useUnifiedNodeTtsRef = useRef(false);
  const ttsFallbackNotifiedRef = useRef(false);
  const llmAvailableRef = useRef(true);
  const micPermittedRef = useRef(false);
  const recognitionRef = useRef(null);
  const recSessionIdRef = useRef(0);
  const heardRef = useRef('');
  const submittedRef = useRef(false);
  const speakSessionRef = useRef(0);
  const voicesRef = useRef([]);
  const prefsRef = useRef(prefs);
  const actionRef = useRef(action);
  const panelOpenRef = useRef(panelOpen);
  const handleCharacterClickRef = useRef(null);
  const lastTapAtRef = useRef(0);

  useEffect(() => { prefsRef.current = prefs; }, [prefs]);
  useEffect(() => { actionRef.current = action; }, [action]);
  useEffect(() => { panelOpenRef.current = panelOpen; }, [panelOpen]);

  // Auto-unlock shared Web Audio FX context on first user tap/click so fall & landing FX play crisply without autoplay warnings!
  useEffect(() => {
    const unlock = () => {
      hasUserAudioGesture = true;
      if (sharedFxCtx && sharedFxCtx.state === 'suspended') {
        sharedFxCtx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Exact 3-beat Mixamo-style sky-drop -> feet-first cushioned landing (+ realistic hardwood floor impact SFX!) -> smooth stand-up onto feet!
  // 0.00s: 'falling' (wide arms out, tucked knees, torso pitched forward -> feet extend right before touchdown)
  // 1.08s: 'squat_land' (lands cleanly on both feet + soft realistic landing sound!)
  // 1.56s: 'recover_smile' (rises cleanly back up onto his feet with warm smile + café banner pops in!)
  // 2.40s: 'idle'
  useEffect(() => {
    if (!modelReady) return undefined;
    if (!panelOpenRef.current) {
      setAction('falling');
      playSoftDropWhoosh();
    }
    const tSquat = window.setTimeout(() => {
      if (!panelOpenRef.current) {
        setAction('squat_land');
        playSoftLandingSfx();
      }
    }, 1080);
    const tRecover = window.setTimeout(() => {
      if (!panelOpenRef.current) {
        setAction('recover_smile');
        setShowCornerHint(true);
      }
    }, 1560);
    const tIdle = window.setTimeout(() => {
      if (actionRef.current === 'recover_smile') setAction('idle');
    }, 2420);
    return () => {
      window.clearTimeout(tSquat);
      window.clearTimeout(tRecover);
      window.clearTimeout(tIdle);
    };
  }, [modelReady]);

  // Gently rotate banner prompt copy so guests clearly understand they can ask Hasan what to order
  useEffect(() => {
    if (!modelReady || !showCornerHint || panelOpen || hintDismissed) return undefined;
    const id = window.setInterval(() => {
      if (!document.hidden) setHintIdx((i) => (i + 1) % BANNER_PROMPTS.length);
    }, 5200);
    return () => window.clearInterval(id);
  }, [modelReady, showCornerHint, panelOpen, hintDismissed]);

  // Smart auto-scroll: shows the start of Bruno's newest reply + its suggestion cards cleanly!
  useEffect(() => {
    if (!panelOpen) return;
    window.requestAnimationFrame(() => {
      const feed = chatFeedRef.current;
      const lastTurn = lastTurnRef.current;
      if (lastTurn && feed) {
        lastTurn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else if (feed) {
        feed.scrollTop = feed.scrollHeight;
      }
    });
  }, [messages, isThinking, liveTranscript, panelOpen]);

  const speechSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }, []);

  const clearInterimTimer = useCallback(() => {
    if (interimSubmitTimerRef.current) {
      window.clearTimeout(interimSubmitTimerRef.current);
      interimSubmitTimerRef.current = null;
    }
  }, []);

  const clearWalkTimers = useCallback(() => {
    walkTimersRef.current.forEach((id) => window.clearTimeout(id));
    walkTimersRef.current = [];
  }, []);

  // Warm TTS Edge endpoint & LLM ONCE on mount (zero duplicate warm calls on chat open!)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const loadVoices = () => {
      const list = window.speechSynthesis?.getVoices?.() || [];
      if (list.length > 0) voicesRef.current = list;
    };
    loadVoices();
    window.speechSynthesis?.addEventListener?.('voiceschanged', loadVoices);

    navigator.permissions?.query?.({ name: 'microphone' }).then((st) => {
      if (st.state === 'granted') micPermittedRef.current = true;
    }).catch(() => {});

    if (!ttsWarmedRef.current) {
      ttsWarmedRef.current = true;
      fetch('/api/tts/stream?warm=1')
        .then((r) => {
          if (r.status === 404 || r.status === 405) {
            ttsStreamAvailableRef.current = false;
            ttsUrduFishAvailableRef.current = false;
            return null;
          }
          return r.ok && (r.headers.get('content-type') || '').includes('application/json') ? r.json() : null;
        })
        .then((info) => {
          if (!info) return;
          if (info.fallback || info.hasFishKey === false) {
            ttsStreamAvailableRef.current = false;
            ttsUrduFishAvailableRef.current = false;
          } else if (info.ok) {
            ttsStreamAvailableRef.current = true;
            // Use the exact same neural voice across BOTH English and Urdu (ElevenLabs primary -> Fish Audio fallback)
            ttsUrduFishAvailableRef.current = info.hasUrduFishVoice !== false;
            const pTag = `${info.provider || 'tts'}-${String(info.voiceId || 'default').slice(0, 6)}`;
            ttsProviderTagRef.current = pTag;
            if (!ttsFallbackNotifiedRef.current) {
              ttsFallbackNotifiedRef.current = true;
              console.info(`[Hasan Voice] Unified bilingual voice active (${info.engine || 'neural'}) across English & Urdu.`);
            }
            // Background-warm the opening greeting audio into Vercel Edge CDN + browser HTTP cache
            // while Hasan performs his sky-drop animation so opening chat plays in <150ms!
            const cleanGreet = sanitizeForSpeech(GREETING_LINE, false);
            if (cleanGreet) {
              fetch(`/api/tts/stream?text=${encodeURIComponent(cleanGreet)}&lang=en-US&v=${encodeURIComponent(pTag)}`).catch(() => {});
            }
          }
        })
        .catch(() => {});
      fetch('/api/tts?warm=1')
        .then((r) => {
          if (r.status === 404 || r.status === 405) {
            nodeTtsAvailableRef.current = false;
            return null;
          }
          return r.ok && (r.headers.get('content-type') || '').includes('application/json') ? r.json() : null;
        })
        .then((info) => {
          if (info?.ok) {
            nodeTtsAvailableRef.current = true;
            useUnifiedNodeTtsRef.current = Boolean(info.useUnifiedNodeTts);
            if (!ttsFallbackNotifiedRef.current && info.useUnifiedNodeTts) {
              ttsFallbackNotifiedRef.current = true;
              console.info(`[Hasan Voice] Fallback neural voice active (${info.primaryVoice || 'ms-neural'}).`);
            }
          }
        })
        .catch(() => {});
      fetch('/api/barista-chat')
        .then((r) => (r.ok && (r.headers.get('content-type') || '').includes('application/json') ? r.json() : null))
        .then((d) => {
          if (d && d.available === false) llmAvailableRef.current = false;
        })
        .catch(() => {});
    }

    return () => window.speechSynthesis?.removeEventListener?.('voiceschanged', loadVoices);
  }, []);

  const setVoiceLevel = useCallback((amount) => {
    voiceLevelRef.current = amount;
  }, []);

  const stopLipSync = useCallback(() => {
    if (lipRafRef.current) {
      window.cancelAnimationFrame(lipRafRef.current);
      lipRafRef.current = null;
    }
    setVoiceLevel(0);
  }, [setVoiceLevel]);

  // Flush any held assistant chat bubble cleanly (triggered on audio.onplaying OR after 300ms hold!)
  const flushPendingReveal = useCallback(() => {
    if (pendingRevealTimerRef.current) {
      window.clearTimeout(pendingRevealTimerRef.current);
      pendingRevealTimerRef.current = null;
    }
    const fn = pendingRevealRef.current;
    if (fn) {
      pendingRevealRef.current = null;
      fn();
    }
  }, []);

  // Reuse & unlock ONE native <audio> element directly to speakers (NO WebAudio MediaElementSource
  // hijacking — eliminates suspended AudioContext silence & CORS zero-silencing on mobile/desktop!)
  const getSharedAudioElement = useCallback((unlockNow = false) => {
    if (typeof window === 'undefined') return null;
    if (!audioRef.current) {
      const el = new Audio();
      el.preload = 'auto';
      el.playsInline = true;
      audioRef.current = el;
    }
    const el = audioRef.current;
    if (unlockNow && !audioUnlockedRef.current && !audioPlayingNowRef.current) {
      try {
        el.muted = true;
        el.src = SILENT_UNLOCK_WAV;
        const p = el.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (el.src === SILENT_UNLOCK_WAV) {
              el.pause();
            }
            el.muted = false;
            el.volume = 1;
            audioUnlockedRef.current = true;
          }).catch(() => {
            el.muted = false;
            el.volume = 1;
          });
        } else {
          el.muted = false;
          el.volume = 1;
          audioUnlockedRef.current = true;
        }
      } catch {
        el.muted = false;
        el.volume = 1;
      }
    }
    return el;
  }, []);

  // Immediate barge-in cleanup: pauses shared <audio> WITHOUT calling removeAttribute/load (which breaks mobile autoplay unlock!)
  const stopSpeaking = useCallback((abortChat = false) => {
    speakSessionRef.current += 1;
    audioQueueRef.current = [];
    isPlayingAudioRef.current = false;
    audioPlayingNowRef.current = false;
    if (pendingRevealTimerRef.current) {
      window.clearTimeout(pendingRevealTimerRef.current);
      pendingRevealTimerRef.current = null;
    }
    pendingRevealRef.current = null;
    stopLipSync();
    if (abortChat && chatAbortRef.current) {
      try { chatAbortRef.current.abort(); } catch { /* ignore */ }
      chatAbortRef.current = null;
    }
    if (audioRef.current) {
      try {
        audioRef.current.onplaying = null;
        audioRef.current.onplay = null;
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.pause();
      } catch { /* ignore */ }
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
  }, [stopLipSync]);

  // Smooth 60fps 3D lip-sync synced directly to native <audio> playback state (never blocks or silences speaker output)
  const startAudioLipSync = useCallback((audioEl, sessionId) => {
    stopLipSync();
    let t = 0;
    const tickLip = () => {
      if (speakSessionRef.current !== sessionId || audioEl.paused || audioEl.ended) {
        setVoiceLevel(0);
        return;
      }
      t += 0.24;
      const wave = Math.min(1, Math.max(0.08, Math.sin(t) * 0.48 + Math.sin(t * 2.35) * 0.34 + 0.18));
      setVoiceLevel(wave);
      lipRafRef.current = window.requestAnimationFrame(tickLip);
    };
    lipRafRef.current = window.requestAnimationFrame(tickLip);
  }, [setVoiceLevel, stopLipSync]);

  // Plays next item on the single pre-unlocked <audio> element (CDN-cacheable URL -> <100ms repeat playback!)
  const playNextQueuedAudio = useCallback((sessionId, afterAction = 'idle') => {
    if (speakSessionRef.current !== sessionId) return;
    const nextItem = audioQueueRef.current.shift();
    if (!nextItem) {
      isPlayingAudioRef.current = false;
      audioPlayingNowRef.current = false;
      stopLipSync();
      setAction(afterAction);
      return;
    }

    isPlayingAudioRef.current = true;
    const { src, fallbackUrl = '', fallbackText, isStatic, isUrdu = false } = nextItem;

    const finishItem = () => {
      if (speakSessionRef.current !== sessionId) return;
      if (audioQueueRef.current.length > 0) {
        playNextQueuedAudio(sessionId, afterAction);
      } else {
        isPlayingAudioRef.current = false;
        audioPlayingNowRef.current = false;
        stopLipSync();
        setAction(afterAction);
      }
    };

    const playMaleBrowserFallback = (textToSpeak, urduFlag) => {
      if (speakSessionRef.current !== sessionId) return;
      flushPendingReveal();
      if (!window.speechSynthesis || !textToSpeak) {
        finishItem();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(textToSpeak);
        const voices = voicesRef.current.length ? voicesRef.current : (window.speechSynthesis.getVoices?.() || []);
        const bestVoice = pickBestMaleBrowserVoice(voices, urduFlag);
        if (bestVoice) utter.voice = bestVoice;
        utter.lang = urduFlag ? (bestVoice?.lang || 'ur-PK') : (bestVoice?.lang || 'en-US');
        utter.rate = 0.98;
        utter.pitch = 0.96;
        setVoiceEngineTag(urduFlag ? 'Browser Urdu' : 'Browser Voice');
        let t = 0;
        utter.onstart = () => {
          if (speakSessionRef.current !== sessionId) return;
          audioPlayingNowRef.current = true;
          flushPendingReveal();
          setAction('speaking');
          const tick = () => {
            if (speakSessionRef.current !== sessionId || !window.speechSynthesis.speaking) {
              setVoiceLevel(0);
              return;
            }
            t += 0.24;
            setVoiceLevel(Math.max(0.15, Math.sin(t) * 0.55 + Math.sin(t * 2.1) * 0.35));
            lipRafRef.current = window.requestAnimationFrame(tick);
          };
          lipRafRef.current = window.requestAnimationFrame(tick);
        };
        utter.onend = finishItem;
        utter.onerror = finishItem;
        window.speechSynthesis.speak(utter);
      } catch {
        finishItem();
      }
    };

    if (!src) {
      playMaleBrowserFallback(fallbackText, isUrdu);
      return;
    }

    try {
      const audio = getSharedAudioElement();
      if (!audio) {
        playMaleBrowserFallback(fallbackText, isUrdu);
        return;
      }
      setVoiceEngineTag(src.includes('/api/tts/stream') ? 'Fish Audio' : (isUrdu ? 'Urdu Neural' : 'Neural Voice'));

      let started = false;

      audio.onplaying = () => {
        if (speakSessionRef.current !== sessionId) return;
        started = true;
        audioPlayingNowRef.current = true;
        flushPendingReveal(); // Reveal synced assistant text bubble the exact ms voice starts!
        setAction('speaking');
        startAudioLipSync(audio, sessionId);
      };

      audio.onended = finishItem;

      audio.onerror = () => {
        if (speakSessionRef.current !== sessionId) return;
        if (started) {
          finishItem();
          return;
        }
        if (fallbackUrl) {
          audioQueueRef.current.unshift({ src: fallbackUrl, fallbackUrl: '', fallbackText, isStatic: false, isUrdu });
          playNextQueuedAudio(sessionId, afterAction);
          return;
        }
        if (isStatic && fallbackText) {
          const liveUrl = ttsStreamAvailableRef.current
            ? `/api/tts/stream?text=${encodeURIComponent(fallbackText)}&lang=en-US&v=${encodeURIComponent(ttsProviderTagRef.current)}`
            : (nodeTtsAvailableRef.current ? `/api/tts?text=${encodeURIComponent(fallbackText)}&lang=en-US` : '');
          if (liveUrl) {
            audioQueueRef.current.unshift({ src: liveUrl, fallbackUrl: '', fallbackText, isStatic: false, isUrdu: false });
            playNextQueuedAudio(sessionId, afterAction);
            return;
          }
        }
        playMaleBrowserFallback(fallbackText, isUrdu);
      };

      audio.muted = false;
      audio.volume = 1;
      audio.src = src;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          if (speakSessionRef.current === sessionId && !started) {
            if (fallbackUrl) {
              audioQueueRef.current.unshift({ src: fallbackUrl, fallbackUrl: '', fallbackText, isStatic: false, isUrdu });
              playNextQueuedAudio(sessionId, afterAction);
            } else {
              playMaleBrowserFallback(fallbackText, isUrdu);
            }
          }
        });
      }
    } catch {
      if (speakSessionRef.current === sessionId) {
        playMaleBrowserFallback(fallbackText, isUrdu);
      }
    }
  }, [flushPendingReveal, getSharedAudioElement, setVoiceLevel, startAudioLipSync, stopLipSync]);

  // Enqueues a bilingual reply using ONE unified Fish Audio voice & calm monotonic tone across BOTH English & Urdu:
  // - Primary: `/api/tts/stream` (Fish Audio voice `99b6780ba37c4e75ae7aa1cb16d054b4`) for BOTH
  //   English and Urdu so pitch/tone stays smooth and consistent across languages.
  // - Failover: `/api/tts` (Fish Audio Node stream -> Edge Neural -> Google TTS), then browser speech.
  const enqueueSpeechChunk = useCallback((sentence, sessionId, afterAction = 'idle', langHint = '') => {
    const isUrdu = isUrduSpeechText(sentence, langHint);
    const clean = sanitizeForSpeech(sentence, isUrdu);
    if (!clean || !voiceOutputOn || typeof window === 'undefined') return;
    if (speakSessionRef.current !== sessionId) return;

    const langParam = isUrdu ? 'ur-PK' : 'en-US';
    const voiceTag = `${isUrdu ? 'ur' : 'en'}-${ttsProviderTagRef.current}`;
    const fishUrl = `/api/tts/stream?text=${encodeURIComponent(clean)}&lang=${langParam}&v=${encodeURIComponent(voiceTag)}`;
    const nodeUrl = nodeTtsAvailableRef.current
      ? `/api/tts?text=${encodeURIComponent(clean)}&lang=${langParam}`
      : '';

    let primarySrc = '';
    let fallbackUrl = '';

    if (ttsStreamAvailableRef.current && (!isUrdu || ttsUrduFishAvailableRef.current)) {
      primarySrc = fishUrl;
      fallbackUrl = nodeUrl;
    } else if (nodeUrl) {
      primarySrc = nodeUrl;
    }

    audioQueueRef.current.push({ src: primarySrc, fallbackUrl, fallbackText: clean, isStatic: false, isUrdu });
    if (!isPlayingAudioRef.current) {
      playNextQueuedAudio(sessionId, afterAction);
    }
  }, [playNextQueuedAudio, voiceOutputOn]);

  // Opening greeting playback: uses CDN-cached live Fish Audio stream (same voice `99b6780ba37c4e75ae7aa1cb16d054b4`)
  // when Fish Audio is active so greeting, English, and Urdu all share ONE identical voice; falls back to
  // static `/audio/hasan-greeting.mp3` on static-only hosts (e.g. GitHub Pages).
  const playStaticGreeting = useCallback(() => {
    if (!voiceOutputOn || typeof window === 'undefined') return;
    stopSpeaking(false);
    const sessionId = speakSessionRef.current;
    const cleanGreeting = sanitizeForSpeech(GREETING_LINE, false);
    if (ttsStreamAvailableRef.current) {
      const greetingFishUrl = `/api/tts/stream?text=${encodeURIComponent(cleanGreeting)}&lang=en-US&v=${encodeURIComponent(ttsProviderTagRef.current)}`;
      audioQueueRef.current.push({
        src: greetingFishUrl,
        fallbackUrl: HASAN_GREETING_AUDIO_URL,
        fallbackText: cleanGreeting,
        isStatic: false,
        isUrdu: false,
      });
    } else {
      audioQueueRef.current.push({
        src: HASAN_GREETING_AUDIO_URL,
        fallbackUrl: '',
        fallbackText: cleanGreeting,
        isStatic: true,
        isUrdu: false,
      });
    }
    playNextQueuedAudio(sessionId, 'idle');
  }, [playNextQueuedAudio, stopSpeaking, voiceOutputOn]);

  // Direct zero-buffer streaming speech helper for non-streamed / fallback replies
  const speakText = useCallback((text, afterAction = 'idle', langHint = '') => {
    const isUrdu = isUrduSpeechText(text, langHint);
    const clean = sanitizeForSpeech(text, isUrdu);
    if (!clean || !voiceOutputOn || typeof window === 'undefined') {
      stopLipSync();
      setAction(afterAction);
      return;
    }
    stopSpeaking(false);
    const sessionId = speakSessionRef.current;
    enqueueSpeechChunk(clean, sessionId, afterAction, langHint);
  }, [enqueueSpeechChunk, stopLipSync, stopSpeaking, voiceOutputOn]);

  // Smooth bipedal corner walk patrol (only triggers from true idle so special animations are never interrupted)
  const triggerWalkCycle = useCallback(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (actionRef.current !== 'idle') return;
    clearWalkTimers();
    const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
    const dist = isMobile ? 14 : -64;
    setAction('walking');
    setFacing(isMobile ? -1 : 1);
    setWalkX(dist);
    walkTimersRef.current.push(
      window.setTimeout(() => {
        if (actionRef.current !== 'walking' || document.hidden) return;
        setFacing(isMobile ? 1 : -1);
        setWalkX(0);
      }, 2100),
      window.setTimeout(() => {
        if (actionRef.current !== 'walking' || document.hidden) return;
        setFacing(1);
        setAction('waving');
      }, 4200),
      window.setTimeout(() => {
        if (actionRef.current === 'waving') setAction('idle');
      }, 5600),
    );
  }, [clearWalkTimers]);

  useEffect(() => {
    if (panelOpen) {
      clearWalkTimers();
      return undefined;
    }

    let firstTimer = null;
    let interval = null;

    const startPatrol = (initialDelay = 2600) => {
      if (firstTimer) window.clearTimeout(firstTimer);
      if (interval) window.clearInterval(interval);
      firstTimer = window.setTimeout(triggerWalkCycle, initialDelay);
      interval = window.setInterval(triggerWalkCycle, 14000);
    };

    const stopPatrol = () => {
      if (firstTimer) { window.clearTimeout(firstTimer); firstTimer = null; }
      if (interval) { window.clearInterval(interval); interval = null; }
      clearWalkTimers();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopPatrol();
        setWalkX(0);
        setFacing(1);
        if (actionRef.current === 'walking' || actionRef.current === 'waving') {
          setAction('idle');
        }
      } else {
        startPatrol(3200);
      }
    };

    if (!document.hidden) startPatrol(7600);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stopPatrol();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [panelOpen, triggerWalkCycle, clearWalkTimers]);

  useEffect(() => {
    const onOpenEvent = () => handleCharacterClickRef.current?.();
    window.addEventListener('brew-house:open-barista', onOpenEvent);
    return () => window.removeEventListener('brew-house:open-barista', onOpenEvent);
  }, []);

  const handleProximityWave = useCallback(() => {
    if (panelOpenRef.current || actionRef.current !== 'idle') return;
    if (Date.now() - lastTapAtRef.current < 2500) return;
    setAction('waving');
    window.setTimeout(() => {
      if (actionRef.current === 'waving') setAction('idle');
    }, 1050);
  }, []);

  useEffect(() => {
    if (!isPresent) {
      clearInterimTimer();
      clearWalkTimers();
      stopSpeaking();
      try { recognitionRef.current?.abort(); } catch { /* ignore */ }
    }
  }, [isPresent, clearInterimTimer, clearWalkTimers, stopSpeaking]);

  useEffect(() => () => {
    clearInterimTimer();
    clearWalkTimers();
    stopSpeaking(true);
    try { recognitionRef.current?.abort(); } catch { /* ignore */ }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    analyserRef.current = null;
    sourceNodeRef.current = null;
  }, [clearInterimTimer, clearWalkTimers, stopSpeaking]);

  // Process customer's spoken/typed message -> show user chat bubble immediately -> fetch Groq/local -> append Bruno chat bubble with inline suggestion cards & speak!
  const processUserMessage = useCallback(async (rawText) => {
    const cleaned = String(rawText || '').trim();
    if (!cleaned) return;

    clearInterimTimer();
    stopSpeaking(true); // Immediate barge-in cleanup of any prior audio AND in-flight chat stream!
    const mySpeakSession = speakSessionRef.current;
    setMicError('');
    setMicNote('');
    setPanelOpen(true);
    setWalkX(0);
    setFacing(1);

    const turnId = turnCountRef.current + 1;
    turnCountRef.current = turnId;

    // 1. Immediately append customer's spoken bubble + enter 'thinking' pose (gentle head tilt, zero dead gap!)
    setMessages((prev) => [
      ...prev.slice(-14),
      { id: `u-${turnId}`, role: 'user', text: cleaned },
    ]);
    setIsThinking(true);
    setAction('thinking');

    const prevInferred = prefsRef.current;
    const parsedNow = parseNaturalIntent(cleaned, prevInferred);
    const shouldRotate = Boolean(parsedNow.wantsAnother);
    const nextOffset = shouldRotate ? (turnId % 5) + 1 : 0;

    // Local structured fallback brain (used only if LLM is offline/unavailable)
    let rec = runBaristaBrain(items, prevInferred, cleaned, {
      offset: nextOffset,
      turnSeed: turnId,
      isPresetMoodTap: false,
      wifiSsid,
      wifiPass,
      basketCount,
      basketTotal,
      profanityCount: profanityCountRef.current,
      voiceLang,
    });

    let streamedSentenceCount = 0;

    // 2. Overlap LLM + Fish Audio: stream /api/barista-chat via SSE so Sentence 1 hits /api/tts/stream BEFORE ui_cards finish!
    if (llmAvailableRef.current) {
      const controller = new AbortController();
      chatAbortRef.current = controller;
      const timer = window.setTimeout(() => controller.abort(), 8500);
      try {
        const resp = await fetch('/api/barista-chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
          },
          signal: controller.signal,
          body: JSON.stringify({
            message: cleaned,
            stream: true,
            prefs: rec.inferred,
            history: historyRef.current.slice(-20),
            profanityCount: profanityCountRef.current,
            voiceLang,
            tableContext: { wifiSsid, wifiPass, basketCount, basketTotal },
            menuSummary: items.map((i) => ({
              id: String(idOf(i) || i.name),
              name: i.name,
              price: Number(i.price || i.basePrice || 0),
              description: String(i.description || '').slice(0, 110),
              category: i.categoryName || i.category?.name || (typeof i.category === 'string' ? i.category : 'Menu'),
            })),
          }),
        });
        window.clearTimeout(timer);

        let finalData = null;
        const ctype = (resp.headers.get('content-type') || '').toLowerCase();

        if (resp.ok && ctype.includes('text/event-stream') && resp.body) {
          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let buf = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              if (buf.trim()) {
                const lines = buf.split('\n');
                let evName = 'message';
                let dataStr = '';
                for (const line of lines) {
                  if (line.startsWith('event:')) evName = line.slice(6).trim();
                  else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
                }
                if (dataStr) {
                  try {
                    const parsedEvt = JSON.parse(dataStr);
                    if (evName === 'final') finalData = parsedEvt;
                  } catch { /* ignore trailing partial frame */ }
                }
              }
              break;
            }
            if (speakSessionRef.current !== mySpeakSession) {
              reader.cancel().catch(() => {});
              return;
            }
            buf += decoder.decode(value, { stream: true });
            const blocks = buf.split('\n\n');
            buf = blocks.pop() || '';
            for (const block of blocks) {
              const lines = block.split('\n');
              let evName = 'message';
              let dataStr = '';
              for (const line of lines) {
                if (line.startsWith('event:')) evName = line.slice(6).trim();
                else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
              }
              if (!dataStr) continue;
              try {
                const parsedEvt = JSON.parse(dataStr);
                if (evName === 'speech_chunk' && parsedEvt?.sentence) {
                  // barista-chat emits ONE full spoken_reply chunk the millisecond it closes (400–600ms before `final`!).
                  // Firing Fish Audio immediately overlaps TTS TTFB with ui_cards streaming with ZERO tone jumps!
                  streamedSentenceCount += 1;
                  enqueueSpeechChunk(parsedEvt.sentence, mySpeakSession, 'idle', parsedEvt.lang || '');
                } else if (evName === 'final') {
                  finalData = parsedEvt;
                }
              } catch { /* ignore partial frame */ }
            }
          }
        } else if (resp.ok) {
          finalData = await resp.json();
        }

        if (speakSessionRef.current !== mySpeakSession) return;

        if (finalData) {
          if (finalData?.reason === 'no_key') {
            llmAvailableRef.current = false;
          } else if (!finalData?.fallback && (finalData?.spoken_reply || finalData?.reply)) {
            const intent = String(finalData.intent || 'small_talk');
            const blockedIntent =
              intent === 'small_talk'
              || intent === 'playful_or_troll'
              || intent === 'abusive_or_profanity'
              || intent === 'unclear_audio';
            const rawCards = Array.isArray(finalData.ui_cards) ? finalData.ui_cards : [];
            const allowCards = !blockedIntent && rawCards.length > 0 && (
              finalData.show_barista_pick === true || intent === 'menu_question' || intent === 'order'
            );
            const showPick = intent === 'recommendation' && finalData.show_barista_pick === true && rawCards.length > 0;

            rec = {
              ...rec,
              intent,
              replyLang: finalData.replyLang || rec.replyLang || '',
              show_barista_pick: showPick,
              spoken_reply: String(finalData.spoken_reply || finalData.reply || '').trim(),
              ui_cards: allowCards ? rawCards.slice(0, 2) : [],
              pairing: showPick && finalData.pairing?.name ? finalData.pairing : null,
              action: finalData.action || rec.action || 'none',
              skip_tts: Boolean(finalData.skip_tts),
            };

            if (finalData.addToCart) {
              const toAdd = items.find((i) => String(i.name || '').toLowerCase() === String(finalData.addToCart || '').toLowerCase());
              if (toAdd) {
                const rawOpts = finalData.options || finalData.smartOptions || {};
                const qLow = cleaned.toLowerCase();
                const parsedOpts = {
                  size: rawOpts.size || (/\b(large|grande|big|bara)\b/i.test(qLow) ? 'Large' : ''),
                  milk: rawOpts.milk || (/\boat\b/i.test(qLow) ? 'Oat' : /\balmond\b/i.test(qLow) ? 'Almond' : /\bsoy\b/i.test(qLow) ? 'Soy' : ''),
                  extraShot: Boolean(rawOpts.extraShot || /\b(extra shot|double shot|add shot)\b/i.test(qLow)),
                  syrup: rawOpts.syrup || (/\bvanilla\b/i.test(qLow) ? 'Vanilla' : /\bcaramel\b/i.test(qLow) ? 'Caramel' : /\bhazelnut\b/i.test(qLow) ? 'Hazelnut' : ''),
                  itemNote: rawOpts.itemNote || '',
                };
                const hasAnyOpt = Boolean(parsedOpts.size || parsedOpts.milk || parsedOpts.extraShot || parsedOpts.syrup || parsedOpts.itemNote);
                onQuickAdd?.(toAdd, hasAnyOpt ? parsedOpts : null);
              }
            }
          }
        }
      } catch {
        if (speakSessionRef.current !== mySpeakSession) return;
      } finally {
        window.clearTimeout(timer);
        if (chatAbortRef.current === controller) chatAbortRef.current = null;
      }
    }

    if (speakSessionRef.current !== mySpeakSession) return;

    // Final strict client-side intent & profanity gatekeeper
    const isAbusive = rec.intent === 'abusive_or_profanity';
    if (isAbusive) {
      profanityCountRef.current += 1;
    }
    const skipTts = isAbusive && (Boolean(rec.skip_tts) || profanityCountRef.current >= 2);

    const blockedIntent = ['small_talk', 'playful_or_troll', 'abusive_or_profanity', 'unclear_audio'].includes(rec.intent);
    const safeCards = !blockedIntent && Array.isArray(rec.ui_cards) ? rec.ui_cards : [];
    const safeShowPick = rec.intent === 'recommendation' && rec.show_barista_pick === true && safeCards.length > 0;
    const spokenReply = String(rec.spoken_reply || 'How can I help you with the menu today?').trim();

    if (!isAbusive) {
      if (rec.action === 'call_waiter') onCallWaiter?.();
      else if (rec.action === 'request_bill') onRequestBill?.();
      else if (rec.action === 'open_basket') onOpenBasket?.();
      else if (rec.action === 'open_wifi') onOpenWifi?.();
    }

    if (!skipTts) {
      historyRef.current = [
        ...historyRef.current.slice(-18),
        { role: 'user', content: cleaned },
        { role: 'assistant', content: spokenReply },
      ];
    }

    setPrefs({
      mood: rec.inferred.mood,
      temp: rec.inferred.temp,
      flavor: rec.inferred.flavor,
      extras: rec.inferred.extras,
    });

    const revealAssistantBubble = () => {
      if (speakSessionRef.current !== mySpeakSession) return;
      setIsThinking(false);
      setMessages((prev) => [
        ...prev.slice(-14),
        {
          id: `a-${turnId}`,
          role: 'assistant',
          intent: rec.intent,
          show_barista_pick: safeShowPick,
          text: spokenReply,
          ui_cards: safeCards,
          pairing: safeShowPick ? (rec.pairing || null) : null,
        },
      ]);
    };

    if (skipTts || !voiceOutputOn) {
      stopSpeaking(false);
      setAction('idle');
      setIsThinking(false);
      setMessages((prev) => [
        ...prev.slice(-14),
        {
          id: `a-${turnId}`,
          role: 'assistant',
          intent: rec.intent,
          show_barista_pick: safeShowPick,
          text: spokenReply,
          ui_cards: safeCards,
          pairing: safeShowPick ? (rec.pairing || null) : null,
        },
      ]);
    } else {
      if (streamedSentenceCount === 0) {
        enqueueSpeechChunk(spokenReply, mySpeakSession, 'idle', rec.replyLang || '');
      }
      // Tight voice-text sync: show bubble immediately if audio is already playing,
      // otherwise reveal within 120ms so guest sees Hasan's reply right away while voice buffers!
      if (audioPlayingNowRef.current) {
        revealAssistantBubble();
      } else {
        pendingRevealRef.current = revealAssistantBubble;
        pendingRevealTimerRef.current = window.setTimeout(flushPendingReveal, 120);
      }
    }
  }, [basketCount, basketTotal, clearInterimTimer, enqueueSpeechChunk, flushPendingReveal, items, onCallWaiter, onOpenBasket, onOpenWifi, onQuickAdd, onRequestBill, stopSpeaking, voiceLang, voiceOutputOn, wifiPass, wifiSsid]);

  function handleCharacterClick() {
    const now = Date.now();
    if (now - lastTapAtRef.current < 350) return;
    lastTapAtRef.current = now;

    clearWalkTimers();
    setShowCornerHint(false);
    setWalkX(0);
    setFacing(1);

    if (!panelOpenRef.current) {
      setPanelOpen(true);
      playBeep(700, 0.055);
      // Pre-create persistent native <audio> right inside the user's tap gesture (playStaticGreeting plays immediately)
      getSharedAudioElement(false);
      // Play 0ms cached static greeting (/audio/hasan-greeting.mp3) — ZERO duplicate ?warm=1 call!
      playStaticGreeting();
    } else if (actionRef.current === 'speaking') {
      stopSpeaking(true);
      setAction('idle');
    } else {
      setAction('waving');
      window.setTimeout(() => {
        if (actionRef.current === 'waving') setAction('idle');
      }, 950);
    }
  }
  handleCharacterClickRef.current = handleCharacterClick;

  async function toggleListening() {
    setMicError('');
    setMicNote('');
    // Pre-unlock persistent <audio> right inside the user's Mic tap gesture
    getSharedAudioElement(true);

    if (actionRef.current === 'listening') {
      clearInterimTimer();
      recSessionIdRef.current += 1;
      try { recognitionRef.current?.abort(); } catch { /* ignore */ }
      if (heardRef.current.trim() && !submittedRef.current) {
        submittedRef.current = true;
        const text = heardRef.current.trim();
        heardRef.current = '';
        setLiveTranscript('');
        setTypedInput('');
        playBeep(520, 0.06);
        processUserMessage(text);
      } else {
        setLiveTranscript('');
        setAction('idle');
      }
      return;
    }

    // Immediate barge-in: stop Hasan & abort any in-flight stream the instant mic is clicked!
    stopSpeaking(true);
    clearInterimTimer();

    if (!speechSupported) {
      setMicError('Voice mic needs Chrome, Edge, or Safari — you can type below.');
      return;
    }

    if (!micPermittedRef.current && navigator.mediaDevices?.getUserMedia) {
      try {
        setMicNote('Allowing microphone…');
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        micPermittedRef.current = true;
      } catch (err) {
        setMicNote('');
        setAction('idle');
        setMicError(
          err?.name === 'NotAllowedError'
            ? 'Microphone blocked — allow mic permission or type below.'
            : 'No microphone detected — you can type below.',
        );
        return;
      }
    }

    try {
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      const isMobileBrowser = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
      const rec = new SpeechRec();
      const mySession = recSessionIdRef.current + 1;
      recSessionIdRef.current = mySession;

      rec.lang = voiceLang;
      // Android Chrome repeats overlapping chunks when continuous=true; single-utterance mode is rock-solid on mobile!
      rec.continuous = !isMobileBrowser;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      heardRef.current = '';
      submittedRef.current = false;

      const commitSpoken = () => {
        clearInterimTimer();
        if (mySession !== recSessionIdRef.current) return;
        if (!heardRef.current.trim() || submittedRef.current) return;
        submittedRef.current = true;
        recSessionIdRef.current += 1; // invalidate any trailing Android Chrome onresult/onend callbacks!
        const spoken = heardRef.current.trim();
        heardRef.current = '';
        try { rec.abort(); } catch { /* ignore */ }
        setMicNote('');
        setLiveTranscript('');
        setTypedInput('');
        playBeep(560, 0.06);
        processUserMessage(spoken);
      };

      rec.onstart = () => {
        if (mySession !== recSessionIdRef.current) return;
        playBeep(760, 0.07);
        setAction('listening');
        setLiveTranscript('');
        setMicNote('Listening — speak naturally, Hasan will reply right after you finish.');
      };
      rec.onspeechstart = () => {
        if (mySession !== recSessionIdRef.current) return;
        stopSpeaking(true); // Barge-in: immediately stop Hasan & abort any in-flight stream
        setMicNote('Listening…');
      };
      rec.onresult = (event) => {
        // Hard guard: never accept stale trailing results after commit or mic stop!
        if (mySession !== recSessionIdRef.current || submittedRef.current) return;

        // Deduplicate Android Chrome's overlapping cumulative speech chunks cleanly
        let combined = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const piece = String(event.results[i]?.[0]?.transcript || '').replace(/\s+/g, ' ').trim();
          if (!piece) continue;
          const prevLow = combined.toLowerCase();
          const pieceLow = piece.toLowerCase();
          if (!combined) {
            combined = piece;
          } else if (pieceLow.startsWith(prevLow)) {
            combined = piece;
          } else if (!prevLow.endsWith(pieceLow)) {
            combined = `${combined} ${piece}`;
          }
        }
        const trimmed = cleanSpeechTranscript(combined);
        if (!trimmed) return;

        heardRef.current = trimmed;
        setLiveTranscript(trimmed);

        clearInterimTimer();
        if (trimmed.length >= 2) {
          interimSubmitTimerRef.current = window.setTimeout(commitSpoken, SPEECH_PAUSE_COMMIT_MS);
        }
      };
      rec.onerror = (ev) => {
        if (mySession !== recSessionIdRef.current) return;
        clearInterimTimer();
        setMicNote('');
        setLiveTranscript('');
        if (actionRef.current === 'listening') setAction('idle');
        if (ev.error === 'no-speech') {
          setMicError('Didn’t hear anything — tap the mic and speak again.');
        } else if (ev.error === 'network') {
          setMicError('Browser speech service unavailable — type in the bar below.');
        } else if (ev.error === 'not-allowed') {
          setMicError('Mic blocked — enable microphone permission or type below.');
        } else if (ev.error !== 'aborted') {
          setMicError('Could not access mic — tap mic again or type below.');
        }
      };
      rec.onend = () => {
        if (mySession !== recSessionIdRef.current) return;
        clearInterimTimer();
        setMicNote('');
        if (heardRef.current.trim() && !submittedRef.current) {
          commitSpoken();
        } else {
          setLiveTranscript('');
          if (actionRef.current === 'listening') setAction('idle');
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      setAction('idle');
      setMicError('Voice recognition could not start — you can type below.');
    }
  }

  function handleTextSubmit(e) {
    e.preventDefault();
    const cleaned = typedInput.trim();
    if (!cleaned) return;
    // Pre-unlock persistent <audio> right inside user's Send button tap gesture
    getSharedAudioElement(true);
    setTypedInput('');
    processUserMessage(cleaned);
  }

  function resolveCardToMenuItem(card) {
    if (!card || (!card.id && !card.name)) return null;
    const byId = card.id
      ? items.find((i) => String(idOf(i) || '').toLowerCase() === String(card.id).toLowerCase())
      : null;
    if (byId) return byId;
    const byName = card.name
      ? items.find((i) => String(i.name || '').toLowerCase() === String(card.name).toLowerCase())
      : null;
    if (byName) return byName;
    return {
      _id: card.id || card.name,
      id: card.id || card.name,
      name: card.name,
      price: Number(card.price) || 0,
      description: card.description || '',
    };
  }

  function handleAddCard(card) {
    const resolvedItem = resolveCardToMenuItem(card);
    if (!resolvedItem) return;
    onQuickAdd?.(resolvedItem, null);
    const k = String(idOf(resolvedItem) || resolvedItem.name);
    setAddedKey(k);
    setAction('celebrating');
    window.setTimeout(() => {
      setAddedKey((cur) => (cur === k ? '' : cur));
      if (actionRef.current === 'celebrating') setAction('idle');
    }, 1100);
  }

  function closePanel() {
    clearInterimTimer();
    stopSpeaking(true);
    recSessionIdRef.current += 1;
    submittedRef.current = true;
    heardRef.current = '';
    try { recognitionRef.current?.abort(); } catch { /* ignore */ }
    setPanelOpen(false);
    setIsThinking(false);
    setLiveTranscript('');
    setMicNote('');
    setMicError('');
    setAction('idle');
  }

  const statusSub = action === 'listening'
    ? 'Listening…'
    : isThinking
      ? 'Thinking…'
      : action === 'speaking'
        ? 'Speaking…'
        : 'AI Voice Barista';

  const isVisible = isPresent && !hidden;

  const shell = (
    <motion.div
      className={`hb-bruno-corner-shell ${hasBasketBar ? 'has-basket' : ''} ${panelOpen ? 'is-panel-open' : ''}`}
      initial={{ opacity: 0, y: 18, scale: 0.92 }}
      animate={isVisible ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: 16, scale: 0.88 }}
      transition={isVisible
        ? { type: 'spring', stiffness: 320, damping: 24, delay: 0.16 }
        : { duration: 0.16, ease: [0.4, 0, 1, 1] }}
      style={isVisible ? undefined : { pointerEvents: 'none', visibility: 'hidden' }}
      aria-hidden={hidden || undefined}
    >
      {/* Dimmed mobile backdrop so chat bottom-sheet never visually clashes with menu rows behind it */}
      <AnimatePresence>
        {panelOpen && (
          <motion.div
            className="hb-v3-backdrop"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={closePanel}
          />
        )}
      </AnimatePresence>

      {/* Clean, Airy Floating Voice Chat Board (Optimized for Desktop & Phone) */}
      <AnimatePresence>
        {panelOpen && (
          <motion.section
            className="hb-bruno-tab-card is-chat-v3"
            role="dialog"
            aria-label="Hasan Voice AI Barista chat"
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* Minimal Clean Header */}
            <header className="hb-v3-head">
              <div className="hb-v3-head-id">
                <span className={`hb-v3-live-dot is-${isThinking ? 'listening' : action}`} aria-hidden="true" />
                <div>
                  <strong>Hasan</strong>
                  <span>{statusSub}</span>
                </div>
              </div>
              <div className="hb-v3-head-actions">
                <button
                  type="button"
                  className={`hb-v3-icon-btn ${voiceOutputOn ? '' : 'is-muted'}`}
                  aria-label={voiceOutputOn ? 'Mute voice' : 'Unmute voice'}
                  title={voiceOutputOn ? 'Mute voice' : 'Unmute voice'}
                  onClick={() => {
                    if (voiceOutputOn) stopSpeaking();
                    setVoiceOutputOn((v) => !v);
                  }}
                >
                  {voiceOutputOn ? (
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                      <line x1="22" y1="9" x2="16" y2="15" />
                      <line x1="16" y1="9" x2="22" y2="15" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  className="hb-v3-icon-btn"
                  onClick={closePanel}
                  aria-label="Close Hasan chat"
                  title="Close"
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </header>

            {/* Clean Scrollable Chat Feed */}
            <div className="hb-v3-feed" ref={chatFeedRef} aria-live="polite">
              {messages.map((msg, idx) => {
                const isLast = idx === messages.length - 1;
                const cards = Array.isArray(msg.ui_cards) ? msg.ui_cards : [];
                const blocked = ['small_talk', 'playful_or_troll', 'abusive_or_profanity', 'unclear_audio'].includes(msg.intent);
                const showCards = msg.role === 'assistant' && !blocked && cards.length > 0;
                const showBaristaPickPill = showCards && msg.intent === 'recommendation' && msg.show_barista_pick === true;
                const showMenuItemPill = showCards && msg.intent === 'menu_question';
                return (
                  <div
                    key={msg.id}
                    ref={isLast ? lastTurnRef : undefined}
                    className={`hb-v3-turn is-${msg.role}`}
                  >
                    <div className={`hb-v3-bubble is-${msg.role}`} dir="auto">
                      {showBaristaPickPill && (
                        <span className="hb-v3-pick-badge">BARISTA PICK</span>
                      )}
                      {showMenuItemPill && (
                        <span className="hb-v3-pick-badge is-menu-item">MENU ITEM</span>
                      )}
                      <p>{msg.text}</p>
                    </div>

                    {showCards && (
                      <div className="hb-v3-rec-list">
                        {cards.map((card) => {
                          const resolved = resolveCardToMenuItem(card);
                          const key = String(idOf(resolved) || card.id || card.name);
                          const photo = resolved?.imageUrl || resolved?.image || resolveFavoritePhoto(card.name) || '/images/card-iced-latte.jpg';
                          const isAdded = addedKey === key;
                          return (
                            <article key={key} className="hb-v3-rec-card">
                              <img
                                src={photo}
                                alt={card.name}
                                className="hb-v3-rec-img"
                                loading="lazy"
                                onClick={() => resolved && onCustomise?.(resolved)}
                              />
                              <div className="hb-v3-rec-info">
                                <strong>{card.name}</strong>
                                <span>{money(card.price || resolved?.price || resolved?.basePrice || 0)}</span>
                                {card.description && (
                                  <small className="hb-v3-rec-desc">{card.description}</small>
                                )}
                              </div>
                              <button
                                type="button"
                                className={`hb-v3-add-pill ${isAdded ? 'is-added' : ''}`}
                                onClick={() => handleAddCard(card)}
                              >
                                {isAdded ? '✓ Added' : '+ Add'}
                              </button>
                            </article>
                          );
                        })}

                        {msg.pairing?.name && (() => {
                          const resolvedPair = resolveCardToMenuItem(msg.pairing);
                          const pairKey = String(idOf(resolvedPair) || resolvedPair?.name || msg.pairing.id || msg.pairing.name);
                          const isPairAdded = addedKey === pairKey;
                          return (
                            <div className="hb-v3-pair-card">
                              <span>
                                <b>Pairs well:</b> {msg.pairing.name} · {money(msg.pairing.price || 0)}
                              </span>
                              <button
                                type="button"
                                className={`hb-v3-add-pill is-subtle ${isPairAdded ? 'is-added' : ''}`}
                                onClick={() => handleAddCard(msg.pairing)}
                              >
                                {isPairAdded ? '✓ Added' : '+ Add'}
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                );
              })}

              {isThinking && (
                <div className="hb-v3-turn is-assistant">
                  <div className="hb-v3-bubble is-assistant is-thinking" aria-label="Hasan is thinking">
                    <span className="hb-thinking-dots"><i /><i /><i /></span>
                  </div>
                </div>
              )}
            </div>

            {/* Clean, Spacious Bottom Voice Bar + 1-Tap Mood Chips */}
            <div className="hb-v3-dock">
              <div className="hb-v3-mood-strip" role="group" aria-label="Quick barista suggestions">
                {[
                  { label: 'Strong coffee', prompt: 'Recommend a strong hot coffee' },
                  { label: 'Iced & sweet', prompt: 'Recommend something iced and sweet' },
                  { label: 'Warm pastry', prompt: 'Recommend a pastry to pair with coffee' },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    className="hb-v3-mood-chip"
                    disabled={isThinking}
                    onClick={() => {
                      getSharedAudioElement(true);
                      processUserMessage(chip.prompt);
                    }}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <form className="hb-v3-composer" onSubmit={handleTextSubmit}>
                <button
                  type="button"
                  className={`hb-v3-mic-btn is-${action}`}
                  onClick={toggleListening}
                  aria-label={action === 'listening' ? 'Stop listening and send' : 'Tap to speak to Hasan'}
                  title={action === 'listening' ? 'Tap to send' : 'Tap to speak'}
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                    <line x1="12" y1="19" x2="12" y2="22" />
                  </svg>
                </button>

                <input
                  id="hasan-chat-input"
                  name="hasanMessage"
                  type="text"
                  className="hb-v3-input"
                  value={action === 'listening' ? liveTranscript : typedInput}
                  onChange={(e) => setTypedInput(e.target.value)}
                  placeholder={action === 'listening' ? 'Listening…' : 'Ask or tap mic…'}
                  aria-label="Speak or type to Hasan"
                  readOnly={action === 'listening'}
                />

                <button
                  type="button"
                  className="hb-v3-lang-btn"
                  title="Switch mic language"
                  onClick={() => setVoiceLang((l) => (l === 'en-US' ? 'ur-PK' : 'en-US'))}
                >
                  {voiceLang === 'en-US' ? 'EN' : 'اردو'}
                </button>

                {action === 'listening' ? (
                  <button type="button" className="hb-v3-send-btn is-live" onClick={toggleListening}>Send</button>
                ) : (
                  <button type="submit" className="hb-v3-send-btn" disabled={!typedInput.trim()}>Send</button>
                )}
              </form>

              {(micError || micNote) && (
                <p className={`hb-v3-hint ${micError ? 'is-err' : ''}`}>
                  {micError || micNote}
                </p>
              )}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* FREE-STANDING 60fps 3D BARISTA ("HASAN") — GRAVITY FREE-FALL (WIDE ARMS & TUCKED KNEES) -> FEET-FIRST LANDING + SFX -> STAND UP! */}
      <motion.div
        className="hb-bruno-drop-stage"
        initial={{ y: '-88vh', opacity: 0 }}
        animate={modelReady ? { y: 0, opacity: 1 } : { y: '-88vh', opacity: 0 }}
        transition={{
          y: { duration: 1.08, ease: [0.55, 0.02, 0.92, 0.98] },
          opacity: { duration: 0.14 },
        }}
      >
        <div
          className="hb-bruno-walker"
          style={walkX !== 0 ? { transform: `translate3d(${walkX}px, 0, 0)` } : undefined}
        >
          <AnimatePresence>
            {modelReady && !panelOpen && showCornerHint && !hintDismissed && (
              <motion.div
                className="hb-hasan-banner"
                initial={{ opacity: 0, y: -14, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.88 }}
                transition={{ type: 'spring', stiffness: 320, damping: 20, delay: 0.12 }}
              >
                <button
                  type="button"
                  className="hb-hasan-banner-btn"
                  onClick={handleCharacterClick}
                  aria-label="Ask Hasan what to order by voice"
                >
                  <span className="hb-hasan-banner-mic" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                      <line x1="12" y1="19" x2="12" y2="22" />
                    </svg>
                  </span>
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={hintIdx}
                      className="hb-hasan-banner-text"
                      initial={{ opacity: 0, y: 3 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -3 }}
                      transition={{ duration: 0.2 }}
                    >
                      <span className="hb-hasan-banner-kicker">{BANNER_PROMPTS[hintIdx].kicker}</span>
                      <strong>{BANNER_PROMPTS[hintIdx].text}</strong>
                    </motion.span>
                  </AnimatePresence>
                </button>
                <button
                  type="button"
                  className="hb-hasan-banner-close"
                  aria-label="Hide banner"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHintDismissed(true);
                  }}
                >
                  ×
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <Barista3DCanvas
            action={action}
            facing={facing}
            voiceLevelRef={voiceLevelRef}
            onTap={handleCharacterClick}
            onProximityWave={handleProximityWave}
            onReady={() => setModelReady(true)}
          />
        </div>
      </motion.div>
    </motion.div>
  );

  return typeof document !== 'undefined' ? createPortal(shell, document.body) : shell;
}
