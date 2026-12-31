/**
 * Minimal, lossless KiCad 10 S-expression parser and canonical pretty-printer.
 * Handles quoted strings (with escapes), bare atoms, numbers, and KiCad 10
 * pipe-delimited embedded data blocks (`|...|`).
 */

export interface SExprAtom {
  kind: "atom";
  value: string;
}

export interface SExprString {
  kind: "string";
  value: string;
}

export interface SExprData {
  kind: "data";
  /** Raw multi-line content between `|` delimiters (excluding the outer `|` chars). */
  raw: string;
}

export interface SExprList {
  kind: "list";
  items: SExprNode[];
}

export type SExprNode = SExprAtom | SExprString | SExprData | SExprList;

export function atom(value: string): SExprAtom {
  return { kind: "atom", value };
}

export function str(value: string): SExprString {
  return { kind: "string", value };
}

export function list(...items: SExprNode[]): SExprList {
  return { kind: "list", items };
}

export function fmtNum(n: number): string {
  if (!Number.isFinite(n) || Math.abs(n) < 1e-9) return "0";
  const s = n.toFixed(6).replace(/\.?0+$/, "");
  return s === "-0" ? "0" : s;
}

export function numAtom(n: number): SExprAtom {
  return atom(fmtNum(n));
}

export function parseSExpr(input: string): SExprNode {
  let pos = 0;
  const len = input.length;

  const skipWs = () => {
    while (pos < len) {
      const ch = input.charCodeAt(pos);
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13) {
        pos += 1;
      } else {
        break;
      }
    }
  };

  const readNode = (): SExprNode => {
    skipWs();
    if (pos >= len) throw new Error("Unexpected end of S-expression");
    const ch = input[pos]!;

    if (ch === "(") {
      pos += 1;
      const items: SExprNode[] = [];
      while (true) {
        skipWs();
        if (pos >= len) throw new Error("Unterminated S-expression list");
        if (input[pos] === ")") {
          pos += 1;
          return { kind: "list", items };
        }
        items.push(readNode());
      }
    }

    if (ch === '"') {
      pos += 1;
      let val = "";
      while (pos < len) {
        const c = input[pos]!;
        if (c === "\\") {
          pos += 1;
          if (pos >= len) break;
          const esc = input[pos]!;
          if (esc === "n") val += "\n";
          else if (esc === "r") val += "\r";
          else if (esc === "t") val += "\t";
          else val += esc;
          pos += 1;
        } else if (c === '"') {
          pos += 1;
          return { kind: "string", value: val };
        } else {
          val += c;
          pos += 1;
        }
      }
      throw new Error("Unterminated quoted string in S-expression");
    }

    if (ch === "|") {
      pos += 1;
      const start = pos;
      const end = input.indexOf("|", pos);
      if (end === -1) throw new Error("Unterminated pipe-delimited data block in S-expression");
      pos = end + 1;
      return { kind: "data", raw: input.slice(start, end) };
    }

    const start = pos;
    while (pos < len) {
      const c = input.charCodeAt(pos);
      if (c === 32 || c === 9 || c === 10 || c === 13 || c === 40 || c === 41) break;
      pos += 1;
    }
    return { kind: "atom", value: input.slice(start, pos) };
  };

  return readNode();
}

export function listTag(node: SExprNode | undefined): string | null {
  if (!node || node.kind !== "list" || node.items.length === 0) return null;
  const first = node.items[0]!;
  return first.kind === "atom" ? first.value : null;
}

export function findChild(parent: SExprList, tag: string): SExprList | undefined {
  for (let i = 1; i < parent.items.length; i += 1) {
    const child = parent.items[i]!;
    if (listTag(child) === tag) return child as SExprList;
  }
  return undefined;
}

export function findChildren(parent: SExprList, tag: string): SExprList[] {
  const out: SExprList[] = [];
  for (let i = 1; i < parent.items.length; i += 1) {
    const child = parent.items[i]!;
    if (listTag(child) === tag) out.push(child as SExprList);
  }
  return out;
}

export function removeChildren(parent: SExprList, tag: string): void {
  parent.items = parent.items.filter((item, idx) => idx === 0 || listTag(item) !== tag);
}

export function nodeTextValue(node: SExprNode | undefined): string | null {
  if (!node) return null;
  if (node.kind === "string" || node.kind === "atom") return node.value;
  return null;
}

export function nodeNumValue(node: SExprNode | undefined): number {
  const v = nodeTextValue(node);
  return v !== null ? parseFloat(v) : 0;
}

function escapeSExprString(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
}

function hasListChild(node: SExprList): boolean {
  for (let i = 1; i < node.items.length; i += 1) {
    if (node.items[i]!.kind === "list") return true;
  }
  return false;
}

/**
 * Serializes an S-expression AST in clean, canonical KiCad 10 tab-indented format.
 */
export function formatSExpr(node: SExprNode, indentLevel = 0): string {
  if (node.kind === "atom") return node.value;
  if (node.kind === "string") return `"${escapeSExprString(node.value)}"`;
  if (node.kind === "data") return `|${node.raw}|`;

  const indent = "\t".repeat(indentLevel);
  const childIndent = "\t".repeat(indentLevel + 1);

  if (node.items.length === 0) return "()";

  // Compact single-line formatting for leaf lists (no nested list children)
  if (!hasListChild(node)) {
    return `(${node.items.map((item) => formatSExpr(item, indentLevel)).join(" ")})`;
  }

  // Inline leading scalar tokens on the opening line (e.g. `(footprint "MX_V2i:MX"`, `(pad "1" smd roundrect`)
  const headScalars: string[] = [];
  let firstListIdx = 0;
  for (let i = 0; i < node.items.length; i += 1) {
    if (node.items[i]!.kind === "list") {
      firstListIdx = i;
      break;
    }
    headScalars.push(formatSExpr(node.items[i]!, indentLevel));
    firstListIdx = i + 1;
  }

  const lines: string[] = [];
  lines.push(`(${headScalars.join(" ")}`);
  for (let i = firstListIdx; i < node.items.length; i += 1) {
    const item = node.items[i]!;
    if (item.kind === "list") {
      lines.push(`${childIndent}${formatSExpr(item, indentLevel + 1)}`);
    } else {
      lines.push(`${childIndent}${formatSExpr(item, indentLevel + 1)}`);
    }
  }
  lines.push(`${indent})`);
  return lines.join("\n");
}
