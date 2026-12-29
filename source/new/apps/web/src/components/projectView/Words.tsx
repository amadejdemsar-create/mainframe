/** Longer than any card shows; the rest is read in the session itself. */
const LONGEST_REST = 420;
const LAST_WORD_MS = 900;
const WORD_MS = 26;

const ENDS = /[.!?…:;,]$/;

/**
 * The text of an answer in one paragraph, without its marks, code and tables: a heading ends as a
 * sentence does, and the points of a list stand side by side.
 */
function plainOf(markdown: string): string {
  let text = "";
  let inList = false;
  for (const raw of markdown.replace(/```[\s\S]*?(```|$)/g, "\n").split("\n")) {
    const line = raw
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .trim();
    if (line === "" || line.startsWith("|") || /^([-*_]\s*){3,}$/.test(line)) continue;
    const [, mark = "", words = line] = /^(#{1,6}|>|[-*+]|\d+[.)])\s+(.*)$/.exec(line) ?? [];
    const isPoint = /^([-*+]|\d+[.)])$/.test(mark);
    // A point after a point, or whatever comes after the last one.
    const before = !inList || ENDS.test(text) ? " " : isPoint ? " · " : ". ";
    text += (text === "" ? "" : before) + words;
    if (mark.startsWith("#") && !ENDS.test(words)) text += ".";
    inList = isPoint;
  }
  return (
    text
      .replace(/\s+/g, " ")
      // A date such as 4. 1. 2027 stays in one piece.
      .replace(/(\d{1,2}\.) (?=\d{1,2}\.|\d{4})/g, "$1\u00a0")
      .trim()
  );
}

/** Its first sentence, or what it sets in bold at the start, and the rest. */
export function splitWords(markdown: string): readonly [first: string, rest: string] {
  const text = plainOf(markdown);
  const [, bold, after] = /^\*\*(.+?)\*\*\s*(.*)$/.exec(text) ?? [];
  if (bold !== undefined) return [bold, (after ?? "").slice(0, LONGEST_REST)];
  const [, first, rest] = /^(.{12,170}?[.!?…])\s+(.*)$/.exec(text) ?? [];
  return first === undefined ? [text, ""] : [first, (rest ?? "").slice(0, LONGEST_REST)];
}

/** Code, bold words and numbers. */
const STANDS_OUT =
  /`([^`]+)`|\*\*(.+?)\*\*|(?<=^|[\s(+])([+\u2212-]?\d[\d.,:\u00a0]*(?:\s?%)?)(?=[\s.,;:)!?]|$)/g;

interface Piece {
  readonly text: string;
  readonly kind: "plain" | "code" | "strong";
}

function piecesOf(text: string): ReadonlyArray<Piece> {
  const pieces: Piece[] = [];
  let at = 0;
  for (const match of text.matchAll(STANDS_OUT)) {
    if (match.index > at) pieces.push({ text: text.slice(at, match.index), kind: "plain" });
    const [whole, code, strong, number] = match;
    pieces.push({ text: code ?? strong ?? number ?? whole, kind: code ? "code" : "strong" });
    at = match.index + whole.length;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), kind: "plain" });
  return pieces;
}

const wordsOf = (text: string): ReadonlyArray<string> => text.match(/\S+\s*|\s+/g) ?? [];

/**
 * Text in which code, bold words and numbers stand out. A message that has just come is written out
 * word by word, from the given word on.
 */
export function StyledWords({
  text,
  arrivesFrom,
}: {
  readonly text: string;
  readonly arrivesFrom?: number | undefined;
}) {
  const pieces = piecesOf(text);
  return pieces.map((piece, index) => {
    const before = pieces.slice(0, index).reduce((sum, { text }) => sum + wordsOf(text).length, 0);
    const written =
      arrivesFrom === undefined
        ? piece.text
        : wordsOf(piece.text).map((word, at) => (
            <span
              // oxlint-disable-next-line react/no-array-index-key -- the same word can come twice
              key={at}
              className="pv-word"
              style={{
                animationDelay: `${Math.min((arrivesFrom + before + at) * WORD_MS, LAST_WORD_MS)}ms`,
              }}
            >
              {word}
            </span>
          ));
    const Tag = piece.kind === "code" ? "code" : piece.kind === "strong" ? "strong" : "span";
    // oxlint-disable-next-line react/no-array-index-key -- pieces have no name of their own
    return <Tag key={index}>{written}</Tag>;
  });
}

export const countWords = (text: string): number => wordsOf(text).length;
