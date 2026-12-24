import type { SpeechLanguage } from '../types';

const HINGLISH_PATTERN =
  /\b(hai|hain|kya|kaise|kaisa|kaisi|nahi|nahin|mujhe|tum|aap|mera|meri|mere|karo|karna|raha|rahi|rahe|bhai|yaar|accha|achha|theek|thik|bolo|batao|sunao|hoon|hun|tha|thi|kyun|kyu|kab|kahan|kaun|bohot|bahut|thoda|zyada|abhi|kal|aaj|shukriya|dhanyavaad|namaste|samjhao|matlab|chahiye|hoga|hogi|honge|sakte|sakti)\b/i;

const WAKE_WORD_REGEX =
  /(?:^|[\s,.!?])(?:hey|he|hei|hay|hi|okay|ok|oh)?\s*(?:syno|sino|cyno|saino|signo|synow|sinoh|सीनो|साइनो|सिनो|हे\s*सीनो|हे\s*साइनो|हे\s*सिनो)(?:[\s,.!?]|$)/i;

const WAKE_PREFIX_STRIP_REGEX =
  /^.*?(?:hey|he|hei|hay|hi|okay|ok|oh)?\s*(?:syno|sino|cyno|saino|signo|synow|sinoh|सीनो|साइनो|सिनो|हे\s*सीनो|हे\s*साइनो|हे\s*सिनो)[\s,.!?:-]*/i;

export function detectWakeWord(transcript: string): {
  matched: boolean;
  remainder: string;
} {
  const normalized = transcript.trim();
  if (!normalized || !WAKE_WORD_REGEX.test(normalized)) {
    return { matched: false, remainder: '' };
  }
  const remainder = normalized.replace(WAKE_PREFIX_STRIP_REGEX, '').trim();
  return { matched: true, remainder };
}

export function detectTextLanguage(text: string): 'hi' | 'en' | 'hinglish' {
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (HINGLISH_PATTERN.test(text)) return 'hinglish';
  return 'en';
}

export function getRecognitionLocale(lang: SpeechLanguage): string {
  switch (lang) {
    case 'hindi':
      return 'hi-IN';
    case 'english':
      return 'en-US';
    case 'hinglish':
    case 'auto':
    default:
      return 'en-IN';
  }
}

export function getSpeechLocale(detected: 'hi' | 'en' | 'hinglish'): string {
  if (detected === 'hi') return 'hi-IN';
  if (detected === 'hinglish') return 'en-IN';
  return 'en-US';
}

export function cleanTextForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/[#_~>]+/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s*[-•]\s+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractSpeakableSentence(buffer: string): {
  sentence: string | null;
  rest: string;
} {
  const match = buffer.match(/^(.*?[.!?।])(\s+|$)/s);
  if (!match) {
    if (buffer.length > 140) {
      const clause = buffer.match(/^(.*?[,;:])\s+/s);
      if (clause) {
        return {
          sentence: clause[1].trim(),
          rest: buffer.slice(clause[0].length),
        };
      }
    }
    return { sentence: null, rest: buffer };
  }
  const candidate = match[1].trim();
  const rest = buffer.slice(match[0].length);
  if (candidate.length < 10 && rest.length < 1) {
    return { sentence: null, rest: buffer };
  }
  return { sentence: candidate, rest };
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
