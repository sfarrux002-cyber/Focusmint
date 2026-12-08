import 'server-only';
import { createHash } from 'node:crypto';

/** Normalise OCR text so trivial differences (case, punctuation, whitespace) can't bypass the duplicate check. */
export function normalizeText(text: string) {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function contentHash(text: string) {
  return createHash('sha256').update(normalizeText(text)).digest('hex');
}

export function countWords(text: string) {
  const m = text.trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu);
  return m ? m.length : 0;
}
