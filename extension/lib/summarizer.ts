/**
 * Deterministic extractive summarizer (spec D2). Sentence split, term-frequency
 * sentence ranking, top-k returned in original document order. Pure TypeScript,
 * zero dependencies, no randomness — identical input always yields identical
 * output. Runs in the background service worker; Ollama polish is a later,
 * opt-in layer (loopback only, off by default).
 */

const STOPWORDS = new Set([
  'a', 'about', 'also', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'but',
  'by', 'can', 'could', 'did', 'do', 'does', 'for', 'from', 'had', 'has',
  'have', 'he', 'her', 'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it',
  'its', 'just', 'may', 'me', 'might', 'more', 'most', 'my', 'no', 'not',
  'of', 'on', 'or', 'our', 'she', 'should', 'so', 'some', 'than', 'that',
  'the', 'their', 'them', 'then', 'there', 'these', 'they', 'this', 'to',
  'too', 'up', 'was', 'we', 'were', 'what', 'when', 'which', 'who', 'will',
  'with', 'would', 'you', 'your',
]);

/** Split text into sentences on terminal punctuation followed by a capital. */
export function splitSentences(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  return normalized
    .split(/(?<=[.!?])\s+(?=["'([]?[A-Z0-9])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function contentTokens(sentence: string): string[] {
  return (sentence.toLowerCase().match(/[a-z0-9']+/g) ?? []).filter(
    (token) => token.length > 1 && !STOPWORDS.has(token),
  );
}

/**
 * Rank sentences by term frequency (length-normalized so long sentences don't
 * win by containing more tokens), take the top `maxSentences`, and return them
 * in their original order. Ties break by sentence index — fully deterministic.
 */
export function summarize(text: string, maxSentences = 3): string {
  const sentences = splitSentences(text);
  if (sentences.length <= maxSentences) return sentences.join(' ');

  const tf = new Map<string, number>();
  for (const token of contentTokens(text)) {
    tf.set(token, (tf.get(token) ?? 0) + 1);
  }

  const scored = sentences.map((sentence, index) => {
    const tokens = contentTokens(sentence);
    const raw = tokens.reduce((sum, token) => sum + (tf.get(token) ?? 0), 0);
    const score = tokens.length === 0 ? 0 : raw / Math.sqrt(tokens.length);
    return { index, sentence, score };
  });

  const top = scored
    .slice()
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, maxSentences);
  top.sort((a, b) => a.index - b.index);
  return top.map((s) => s.sentence).join(' ');
}
