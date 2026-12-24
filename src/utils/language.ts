import type { SpeechLanguage } from '../types';

const HINGLISH_PATTERN =
  /\b(hai|hain|kya|kaise|kaisa|kaisi|nahi|nahin|mujhe|tum|aap|mera|meri|mere|karo|karna|karte|karti|raha|rahi|rahe|bhai|yaar|accha|achha|theek|thik|bolo|batao|sunao|hoon|hun|tha|thi|kyun|kyu|kab|kahan|kaun|bohot|bahut|thoda|zyada|abhi|kal|aaj|shukriya|dhanyavaad|namaste|samjhao|matlab|chahiye|hoga|hogi|honge|sakte|sakti|bilkul|seekhna|sikho|madad|zaroor|haan|han|chalo|dekho|suno|samajh|shuru|batana|kuch|sab|lekin|phir|yeh|woh|mein)\b/gi;

// Fuzzy foreground wake-word matcher covering common English/Indian-English/Hindi ASR variants
const WAKE_WORD_REGEX =
  /(?:^|[\s,.!?])(?:hey|he|hei|hay|hi|okay|ok|oh)?\s*(?:syno|sino|cyno|saino|signo|synow|sinoh|सीनो|साइनो|सिनो|हे\s*सीनो|हे\s*साइनो|हे\s*सिनो)(?:[\s,.!?]|$)/i;

const WAKE_PREFIX_STRIP_REGEX =
  /^.*?(?:hey|he|hei|hay|hi|okay|ok|oh)?\s*(?:syno|sino|cyno|saino|signo|synow|sinoh|सीनो|साइनो|सिनो|हे\s*सीनो|हे\s*साइनो|हे\s*सिनो)[\s,.!?:-]*/i;

export function detectWakeWord(transcript: string): {
  matched: boolean;
  remainder: string;
} {
  const normalized = transcript.trim();
  if (!normalized) return { matched: false, remainder: '' };

  if (!WAKE_WORD_REGEX.test(normalized)) {
    return { matched: false, remainder: '' };
  }

  // Require either "hey/hi/ok" or direct "syno/सीनो"
  const remainder = normalized.replace(WAKE_PREFIX_STRIP_REGEX, '').trim();
  return { matched: true, remainder };
}

// Strict end-of-conversation phrases (avoids false matches inside normal questions like "how to stop hiccups?")
const STOP_CONVERSATION_PATTERNS: RegExp[] = [
  /^(?:(?:hey|hi|ok|okay)\s+)?(?:syno|sino|cyno|saino|signo|सीनो|साइनो|सिनो)[,\s]+(?:please\s+)?(?:stop|end|close|exit|band|bye|goodbye)(?:\s+(?:the\s+)?(?:conversation|chat|session|listening|voice(?:\s+mode)?|karo|kardo|kar\s+do))?[.!?।]*$/i,
  /^(?:please\s+)?(?:stop|end|exit|close|disconnect)\s+(?:the\s+)?(?:conversation|chat|voice\s+mode|session|listening|call)(?:\s+(?:now|please|syno|sino|cyno))?[.!?।]*$/i,
  /^(?:conversation|chat|session|baat|call|voice\s+mode|listening)\s+(?:band\s+karo|band\s+kardo|band\s+kar\s+do|end\s+karo|end\s+kardo|end\s+kar\s+do|khatam\s+karo|roko|stop\s+karo|disconnect|kaat\s+do|katt\s+do)(?:\s+(?:please|syno|sino|cyno))?[.!?।]*$/i,
  /^(?:(?:haan|han|ha|hmm|acha|accha|theek\s+hai|thik\s+hai|ok|okay|chalo)[,\s]+)*(?:bas(?:[,\s]+ab)?|ab)\s+(?:ho\s+gaya|hogaya|band\s+karo|band\s+kardo|band\s+kar\s+do|khatam)(?:[,\s]+(?:bye(?:\s*bye)?|goodbye|syno|sino))?[.!?।]*$/i,
  /^(?:(?:haan|han|ha|hmm|acha|accha|theek\s+hai|thik\s+hai|ok|okay|chalo|bas|bas\s+ab)[,\s]+)*(?:(?:ab\s+)?(?:ho\s+gaya|hogaya|bas\s+ho\s+gaya|khatam|band\s+karo)[,\s]+)*(?:bye(?:\s*bye)?|goodbye|alvida|disconnect|kaat\s+do|katt\s+do)(?:\s+(?:syno|sino|cyno))?[.!?।]*$/i,
  /^(?:(?:हां|हाँ|हा|अच्छा|ठीक\s+है|चलो|बस|बस\s+अब)[,\s]+)*(?:(?:हो\s+गया|खत्म|बंद\s+करो|काट\s+दो)[,\s]+)*(?:बाय(?:\s*बाय)?|अलविदा|डिस्कनेक्ट|काट\s+दो)(?:\s+(?:सीनो|साइनो|सिनो))?[.!?।]*$/i,
  /^(?:call\s+)?(?:disconnect|kaat\s+do|katt\s+do|disconnect\s+kar\s+do|phone\s+kaat\s+do)(?:\s+(?:karo|kardo|please|syno))?[.!?।]*$/i,
  /^(?:काट\s+दो|डिस्कनेक्ट\s+कर\s+दो|फोन\s+काट\s+दो|बात\s+खत्म|बंद\s+करो)(?:\s+(?:करो|please|सीनो))?[.!?।]*$/i,
  /^(?:bye|goodbye|stop\s+listening|end\s+conversation|disconnect)(?:\s+(?:syno|sino))?[.!?।]*$/i,
];

export function detectStopPhrase(transcript: string): boolean {
  const normalized = transcript
    .replace(/[“”"'’]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized || normalized.length > 72) return false;
  return STOP_CONVERSATION_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function countHinglishMarkers(text: string): number {
  const matches = text.match(HINGLISH_PATTERN);
  return matches ? matches.length : 0;
}

export function detectTextLanguage(text: string): 'hi' | 'en' | 'hinglish' {
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (countHinglishMarkers(text) > 0) return 'hinglish';
  return 'en';
}

export function getRecognitionLocale(lang: SpeechLanguage): string {
  switch (lang) {
    case 'hindi':
      return 'hi-IN';
    case 'english':
      return 'en-IN';
    case 'hinglish':
    case 'auto':
    default:
      return 'en-IN';
  }
}

export function cleanTextForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/[#_~>]+/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s*[-•*]\s+/gm, '')
    .replace(/[—–]+/g, ', ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Splits a complete answer into natural, bounded sentence chunks (<= maxChunkChars)
 * so browser SpeechSynthesis never cuts off midway or skips paragraphs on long answers.
 */
export function splitTextForSpeech(text: string, maxChunkChars = 190): string[] {
  const cleaned = cleanTextForSpeech(text);
  if (!cleaned) return [];

  const paragraphs = cleaned
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];

  const splitOversized = (segment: string): string[] => {
    const out: string[] = [];
    let remaining = segment.trim();
    while (remaining.length > maxChunkChars) {
      const windowSlice = remaining.slice(0, maxChunkChars + 1);
      // Prefer clause boundary (, ; : —), otherwise last word boundary
      let cut = -1;
      for (let i = windowSlice.length - 1; i >= Math.floor(maxChunkChars * 0.45); i--) {
        if (windowSlice[i] === ',' || windowSlice[i] === ';' || windowSlice[i] === ':' || windowSlice[i] === '—') {
          cut = i + 1;
          break;
        }
      }
      if (cut === -1) {
        const lastSpace = windowSlice.lastIndexOf(' ');
        cut = lastSpace > 0 ? lastSpace : maxChunkChars;
      }
      const piece = remaining.slice(0, cut).trim();
      if (piece) out.push(piece);
      remaining = remaining.slice(cut).trim();
    }
    if (remaining) out.push(remaining);
    return out;
  };

  for (const para of paragraphs) {
    // Keep sentence-ending punctuation intact (English . ! ? and Hindi danda ।)
    const sentences = para.match(/[^.!?।]+[.!?।]+|[^.!?।]+$/g) ?? [para];
    let current = '';

    for (const rawSentence of sentences) {
      const sentence = rawSentence.trim();
      if (!sentence) continue;

      if (sentence.length > maxChunkChars) {
        if (current) {
          chunks.push(current);
          current = '';
        }
        chunks.push(...splitOversized(sentence));
        continue;
      }

      if (!current) {
        current = sentence;
      } else if (current.length + 1 + sentence.length <= maxChunkChars) {
        current = `${current} ${sentence}`;
      } else {
        chunks.push(current);
        current = sentence;
      }
    }

    if (current) {
      chunks.push(current);
    }
  }

  return chunks;
}

const INDIAN_FEMALE_VOICE_REGEX =
  /female|woman|neerja|swara|heera|veena|lekha|isha|sangeeta|kiyara|kalpana|aditi|kajal|raveena|ananya|shruti|priya|kavya|neha|hia|hic|ena|enc|ene|efl|hfl/i;

const INDIAN_MALE_VOICE_REGEX =
  /\bmale\b|\bman\b|rishi|ravi|prabhat|madhur|hemant|arjun|hid|hie|end|ahp/i;

const NATURAL_VOICE_REGEX =
  /natural|neural|online|expressive|google|siri|enhanced|premium|network/i;

export function isIndianVoice(v: SpeechSynthesisVoice): boolean {
  const lang = v.lang.toLowerCase();
  const label = `${v.name} ${v.voiceURI}`.toLowerCase();
  return (
    lang === 'hi-in' ||
    lang.startsWith('hi') ||
    lang === 'en-in' ||
    /\bindia\b|\bindian\b|\bhindi\b|neerja|swara|heera|veena|lekha|kiyara|kalpana|rishi|prabhat|madhur/i.test(
      label,
    )
  );
}

function scoreIndianVoice(
  v: SpeechSynthesisVoice,
  detected: 'hi' | 'en' | 'hinglish',
  hinglishMarkerCount: number,
): number {
  const lang = v.lang.toLowerCase();
  const label = `${v.name} ${v.voiceURI}`.toLowerCase();
  let score = 0;

  if (detected === 'hi') {
    if (lang === 'hi-in') score += 120;
    else if (lang.startsWith('hi')) score += 100;
    else if (lang === 'en-in') score += 45;
    else if (/\bhindi\b|\bindia\b/i.test(label)) score += 35;
    else return -1000;
  } else if (detected === 'hinglish') {
    // Rich Hinglish sentences sound much more natural with hi-IN (reads Hindi words natively + English cleanly)
    const preferHindiFirst = hinglishMarkerCount >= 2;
    if (lang === 'hi-in') score += preferHindiFirst ? 120 : 95;
    else if (lang === 'en-in') score += preferHindiFirst ? 95 : 120;
    else if (lang.startsWith('hi')) score += 85;
    else if (/\bindia\b|\bhindi\b/i.test(label)) score += 40;
    else return -1000;
  } else {
    // English: strongly require Indian English (en-IN) — never prefer en-US/en-GB over Indian voice
    if (lang === 'en-in') score += 120;
    else if (/\bindia\b|\bindian\b|neerja|heera|veena|isha|sangeeta|rishi/i.test(label)) score += 90;
    else if (lang === 'hi-in') score += 20;
    else return -1000;
  }

  if (NATURAL_VOICE_REGEX.test(label)) score += 30;
  if (INDIAN_FEMALE_VOICE_REGEX.test(label)) score += 45;
  if (INDIAN_MALE_VOICE_REGEX.test(label)) score -= 35;
  // Prefer offline/local Google voices on Android Chrome for low latency when online natural voice isn't required
  if (v.localService && /android|google|hi-in-x-|en-in-x-/i.test(label)) score += 10;

  return score;
}

export function hasSuitableIndianVoice(
  voices: SpeechSynthesisVoice[],
  detected: 'hi' | 'en' | 'hinglish',
  sampleText = '',
): boolean {
  if (!voices.length) return false;
  const markers = countHinglishMarkers(sampleText);
  return voices.some((v) => scoreIndianVoice(v, detected, markers) > 0);
}

export function pickBestVoice(
  voices: SpeechSynthesisVoice[],
  detected: 'hi' | 'en' | 'hinglish',
  preferredVoiceURI?: string,
  sampleText = '',
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;

  if (preferredVoiceURI) {
    const exact = voices.find((v) => v.voiceURI === preferredVoiceURI);
    if (exact) return exact;
  }

  const markers = countHinglishMarkers(sampleText);
  let bestIndian: SpeechSynthesisVoice | null = null;
  let bestScore = 0;

  for (const voice of voices) {
    const score = scoreIndianVoice(voice, detected, markers);
    if (score > bestScore) {
      bestScore = score;
      bestIndian = voice;
    }
  }

  if (bestIndian) return bestIndian;

  // Fallback only if device has zero Indian voices
  if (detected === 'hi') {
    return voices.find((v) => v.lang.toLowerCase().startsWith('hi')) ?? voices[0];
  }
  return (
    voices.find((v) => v.lang.toLowerCase().startsWith('en-in')) ??
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ??
    voices[0]
  );
}

const ABBREVIATION_END_REGEX =
  /(?:^|\s)(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|e\.g|i\.e|no|vol|fig|approx|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|[a-z])\.$/i;

export function extractSpeakableSentence(
  buffer: string,
  maxSoftChars = 160,
): {
  sentence: string | null;
  rest: string;
} {
  // 1. Prefer a clean paragraph break if we already have enough text
  const paraBreak = buffer.match(/^([^\n]{12,}?)\n{2,}/);
  if (paraBreak) {
    return {
      sentence: paraBreak[1].trim(),
      rest: buffer.slice(paraBreak[0].length),
    };
  }

  // 2. Scan sentence-ending punctuation (. ! ? ।) skipping abbreviations & decimals
  for (let i = 0; i < buffer.length; i++) {
    const ch = buffer[i];
    if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== '।') continue;

    // Require whitespace/newline after punctuation so we don't split mid-token or decimals like 3.14
    const next = buffer[i + 1];
    if (next !== undefined && next !== ' ' && next !== '\n' && next !== '\t' && next !== '\r' && next !== '"' && next !== '”' && next !== ')') {
      continue;
    }

    // Consume closing quotes/parens if present right after punctuation
    let endIdx = i + 1;
    while (endIdx < buffer.length && (buffer[endIdx] === '"' || buffer[endIdx] === '”' || buffer[endIdx] === ')' || buffer[endIdx] === '\'')) {
      endIdx++;
    }

    // Wait until we have whitespace/newline after closing quotes so token is complete
    if (endIdx >= buffer.length) {
      break;
    }
    const after = buffer[endIdx];
    if (after !== ' ' && after !== '\n' && after !== '\t' && after !== '\r') {
      continue;
    }

    const candidate = buffer.slice(0, endIdx).trim();
    if (ch === '.' && ABBREVIATION_END_REGEX.test(candidate)) {
      continue;
    }
    // Avoid emitting tiny fragments like "1." or "Hi." alone before more context arrives
    if (candidate.length < 14) {
      continue;
    }

    let restStart = endIdx;
    while (restStart < buffer.length && /\s/.test(buffer[restStart])) {
      restStart++;
    }
    return {
      sentence: candidate,
      rest: buffer.slice(restStart),
    };
  }

  // 3. Soft clause break if a single sentence is very long (keeps first-audio latency low)
  if (buffer.length >= maxSoftChars) {
    const searchSlice = buffer.slice(0, maxSoftChars);
    let cut = -1;
    for (let i = searchSlice.length - 1; i >= Math.floor(maxSoftChars * 0.45); i--) {
      const c = searchSlice[i];
      const next = buffer[i + 1];
      if ((c === ',' || c === ';' || c === ':' || c === '—') && next === ' ') {
        cut = i + 1;
        break;
      }
    }
    if (cut > 0) {
      return {
        sentence: buffer.slice(0, cut).trim(),
        rest: buffer.slice(cut).trimStart(),
      };
    }
  }

  return { sentence: null, rest: buffer };
}

export function formatLatency(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms)) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatThreadDate(ts: number): string {
  const target = new Date(ts);
  const now = new Date();
  const timeStr = target.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86_400_000);

  if (diffDays === 0) return `Today · ${timeStr}`;
  if (diffDays === 1) return `Yesterday · ${timeStr}`;
  const dateStr = target.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${dateStr} · ${timeStr}`;
}

/** Plays a crisp subtle two-tone activation chime when "Hey SYNO" triggers */
export function playWakeChime() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(523.25, now); // C5
    osc2.frequency.setValueAtTime(783.99, now + 0.08); // G5

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc1.stop(now + 0.12);
    osc2.start(now + 0.08);
    osc2.stop(now + 0.26);

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // AudioContext blocked or unsupported
  }
}
