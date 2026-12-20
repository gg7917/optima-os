const MAX_SOURCE_LENGTH = 200_000;
const MAX_DOCUMENT_TEXT_LENGTH = 40_000;
const MAX_EVIDENCE_PER_SECTION = 12;

const decodeEntities = (text) =>
  text
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (entity, value) => {
      if (value[0] === '#') {
        const codePoint = value[1].toLowerCase() === 'x'
          ? Number.parseInt(value.slice(2), 16)
          : Number.parseInt(value.slice(1), 10);
        if (
          !Number.isInteger(codePoint) ||
          codePoint < 0 ||
          codePoint > 0x10ffff ||
          (codePoint >= 0xd800 && codePoint <= 0xdfff)
        ) {
          return ' ';
        }
        return String.fromCodePoint(codePoint);
      }

      const entities = {
        amp: '&',
        lt: '<',
        gt: '>',
        quot: '"',
        apos: "'",
        nbsp: ' ',
      };
      return entities[value.toLowerCase()] || entity;
    })
    .replace(/&(?:[a-z][a-z0-9]+);/gi, ' ');

const normalizeLines = (value) =>
  value
    .split('\n')
    .map((line) => line.replace(/[\t \u00a0]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .trim();

const storageMarkupToText = (markup) => {
  const boundedMarkup = markup.slice(0, MAX_SOURCE_LENGTH);
  const text = boundedMarkup
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<h([1-6])\b[^>]*>/gi, (tag, level) => `\n\n${'#'.repeat(Number(level))} `)
    .replace(/<\/h[1-6]\s*>/gi, '\n\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/li\s*>/gi, '\n')
    .replace(/<tr\b[^>]*>/gi, '\n')
    .replace(/<\/tr\s*>/gi, '\n')
    .replace(/<\/t[dh]\s*>/gi, ' | ')
    .replace(/<t[dh]\b[^>]*>/gi, '')
    .replace(/<br\b[^>]*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|blockquote|pre|ul|ol)\s*>/gi, '\n')
    .replace(/<(p|div|section|blockquote|pre|ul|ol)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ');
  const normalizedText = normalizeLines(decodeEntities(text));

  return {
    text: normalizedText.slice(0, MAX_DOCUMENT_TEXT_LENGTH),
    truncated:
      markup.length > MAX_SOURCE_LENGTH ||
      normalizedText.length > MAX_DOCUMENT_TEXT_LENGTH,
  };
};

const adfNodeText = (node) => {
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return typeof node.text === 'string' ? node.text : '';
  if (node.type === 'hardBreak') return '\n';

  const content = Array.isArray(node.content) ? node.content : [];
  const children = content.map(adfNodeText);
  if (node.type === 'listItem') return `\n- ${children.join('')}\n`;
  if (node.type === 'tableRow') return `\n${children.join(' | ')}\n`;
  if (node.type === 'heading') return `\n\n${children.join('')}\n\n`;
  if (node.type === 'paragraph' || node.type === 'codeBlock') {
    return `\n${children.join('')}\n`;
  }
  if (node.type === 'bulletList' || node.type === 'orderedList') {
    return children.join('');
  }
  return children.join('');
};

export const normalizeDocumentBody = (body) => {
  if (typeof body === 'string') return storageMarkupToText(body);
  if (!body || typeof body !== 'object') return { text: '', truncated: false };

  for (const representation of ['storage', 'view', 'export_view', 'editor']) {
    const value = body[representation] && body[representation].value;
    if (typeof value === 'string') return storageMarkupToText(value);
  }

  const adf = body.atlas_doc_format && body.atlas_doc_format.value;
  if (typeof adf === 'string') {
    try {
      const parsed = JSON.parse(adf);
      const fullText = normalizeLines(adfNodeText(parsed));
      return {
        text: fullText.slice(0, MAX_DOCUMENT_TEXT_LENGTH),
        truncated: fullText.length > MAX_DOCUMENT_TEXT_LENGTH,
      };
    } catch (error) {
      return { text: '', truncated: false };
    }
  }

  return { text: '', truncated: false };
};

const linesFor = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);

const uniqueMatches = (text, pattern) =>
  Array.from(new Set(text.match(pattern) || [])).slice(0, MAX_EVIDENCE_PER_SECTION);

const evidenceLines = (lines, pattern) =>
  Array.from(new Set(lines.filter((line) => pattern.test(line))))
    .slice(0, MAX_EVIDENCE_PER_SECTION)
    .map((text) => text.slice(0, 500));

export const extractDocumentInsights = (text) => {
  const safeText = typeof text === 'string' ? text.slice(0, MAX_DOCUMENT_TEXT_LENGTH) : '';
  const lines = linesFor(safeText);
  const summaryText = safeText.replace(/\s+/g, ' ').trim();
  const sentences = summaryText.match(/[^.!?]+(?:[.!?]+|$)/g) || [];
  const summary = sentences
    .slice(0, 2)
    .map((sentence) => sentence.trim())
    .join(' ')
    .trim()
    .slice(0, 700) || null;

  return {
    method: 'extractive',
    summary,
    requirements: evidenceLines(
      lines,
      /\b(must|required|shall|need to|should)\b/i
    ),
    dates: uniqueMatches(
      safeText,
      /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{4})\b/gi
    ),
    owners: evidenceLines(
      lines,
      /\b(owner|responsible|accountable|DRI|assigned to)\s*[:\-]\s*\S+/i
    ),
    commitments: evidenceLines(
      lines,
      /\b(will|committed to|commit to|deliver|deliverable|deadline|due by|complete by|launch by)\b/i
    ),
    risksAndDependencies: evidenceLines(
      lines,
      /\b(risk|dependency|depends on|blocker|blocked|contingency)\b/i
    ),
    jiraIssues: uniqueMatches(safeText, /\b[A-Z][A-Z0-9]+-\d+\b/g)
      .filter((issueKey) => !/^DEC-/i.test(issueKey)),
    decisionReferences: uniqueMatches(safeText, /\bDEC-[A-Z0-9_-]+\b/gi),
  };
};
