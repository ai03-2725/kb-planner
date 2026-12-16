import type { LegendPlacement } from "./exportCommon";

export const LEGEND_LINE_HEIGHT_RATIO = 1.18;

/**
 * Normalizes line breaks in a legend string: handles both actual newlines
 * (`\r\n`, `\n`) and literal typed `\n` escape sequences.
 */
export function normalizeLegendNewlines(rawText: string): string {
  return rawText.replace(/\r\n/g, "\n").replace(/\\n/g, "\n");
}

/**
 * Wraps legend text to fit within `maxWidth` using CSS `overflow-wrap: break-word`
 * semantics, respecting explicit `\n` line breaks:
 *  - Wraps at word boundaries whenever possible.
 *  - Only breaks mid-word across characters (Unicode-codepoint safe) if a single
 *    word exceeds `maxWidth` on its own line.
 */
export function wrapLegendText(
  rawText: string,
  maxWidth: number,
  measureWidth: (text: string) => number,
): string[] {
  const normalized = normalizeLegendNewlines(rawText);
  const paragraphs = normalized.split("\n");
  const limit = Math.max(0.5, maxWidth);
  const allLines: string[] = [];

  for (const para of paragraphs) {
    if (para.length === 0) {
      allLines.push("");
      continue;
    }

    const tokens = para.match(/\S+|\s+/g) ?? [];
    let currentLine = "";
    let pendingSpace = "";

    const pushOversizedWord = (word: string) => {
      const chars = Array.from(word);
      let chunk = "";
      for (const ch of chars) {
        const next = chunk + ch;
        if (chunk.length > 0 && measureWidth(next) > limit) {
          allLines.push(chunk);
          chunk = ch;
        } else {
          chunk = next;
        }
      }
      currentLine = chunk;
    };

    for (const token of tokens) {
      if (/^\s+$/.test(token)) {
        if (currentLine.length > 0) {
          pendingSpace += token;
        }
        continue;
      }

      if (currentLine.length === 0) {
        if (measureWidth(token) <= limit) {
          currentLine = token;
        } else {
          pushOversizedWord(token);
        }
      } else {
        const candidate = currentLine + pendingSpace + token;
        if (measureWidth(candidate) <= limit) {
          currentLine = candidate;
          pendingSpace = "";
        } else {
          allLines.push(currentLine);
          pendingSpace = "";
          if (measureWidth(token) <= limit) {
            currentLine = token;
          } else {
            pushOversizedWord(token);
          }
        }
      }
    }

    if (currentLine.length > 0) {
      allLines.push(currentLine);
    }
  }

  return allLines.length > 0 ? allLines : [""];
}

/**
 * Computes the Y anchor coordinate for each wrapped line according to the
 * legend slot's vertical alignment (`top` grows down, `middle` centers block,
 * `bottom` grows up).
 */
export function computeWrappedLineYs(
  placement: Pick<LegendPlacement, "y" | "baseline" | "fontSizeMm">,
  lineCount: number,
): number[] {
  const lineHeight = placement.fontSizeMm * LEGEND_LINE_HEIGHT_RATIO;
  const ys: number[] = [];

  for (let i = 0; i < lineCount; i += 1) {
    if (placement.baseline === "top") {
      ys.push(placement.y + i * lineHeight);
    } else if (placement.baseline === "bottom") {
      ys.push(placement.y - (lineCount - 1 - i) * lineHeight);
    } else {
      ys.push(placement.y + (i - (lineCount - 1) / 2) * lineHeight);
    }
  }

  return ys;
}
