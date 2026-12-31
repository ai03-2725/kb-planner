import {
  atom,
  findChild,
  findChildren,
  formatSExpr,
  list,
  listTag,
  nodeNumValue,
  nodeTextValue,
  numAtom,
  parseSExpr,
  removeChildren,
  str,
  type SExprList,
  type SExprNode,
} from "./sexpr";

export interface EmbeddedModelRecord {
  name: string;
  type: string;
  dataRaw: string;
  checksum: string;
}

export interface PlaceFootprintOptions {
  /** Raw standalone `.kicad_mod` text (authored on F.Cu). */
  modText: string;
  /** Full library:footprint ID (e.g. `"MX_V2i:MX"`, `"Diode_SMD:D_SOD-123"`). */
  fullFootprintId: string;
  reference: string;
  value: string;
  xMm: number;
  yMm: number;
  /** KiCad board-space rotation in degrees CCW (already accounts for horizontal 180° flip if B.Cu). */
  kicadRotDeg: number;
  /** Target board side. When `"B.Cu"`, flips F.* <-> B.*, mirrors local Y, and adjusts pad angles. */
  side: "F.Cu" | "B.Cu";
  locked: boolean;
  /** Hierarchical schematic path (`"/<sheet_uuid>/<sym_uuid>"`). */
  schematicPath: string;
  sheetName: string;
  sheetFile: string;
  /** Map of pad number (e.g. `"1"`, `"2"`) -> KiCad 10 net name & pinfunction. */
  padNets?: Record<string, { net?: string; pinfunction?: string; pintype?: string }>;
  /** Deterministic UUID generator. */
  nextUuid: () => string;
  /** Collector for hoisted board-level `(embedded_files ...)` payloads (deduplicated by checksum/name). */
  embeddedFilesCollector?: Map<string, EmbeddedModelRecord>;
}

function normalizeDeg360(deg: number): number {
  let a = deg % 360;
  if (a < 0) a += 360;
  if (Math.abs(a - 360) < 1e-6 || Math.abs(a) < 1e-6) return 0;
  return a;
}

function flipLayerName(layer: string): string {
  if (layer.startsWith("F.")) return `B.${layer.slice(2)}`;
  if (layer.startsWith("B.")) return `F.${layer.slice(2)}`;
  return layer;
}

function isBackLayer(layer: string): boolean {
  return layer.startsWith("B.");
}

/**
 * Simple deterministic MD5-like hex checksum fallback when an embedded_files entry
 * in a `.kicad_mod` omits `(checksum ...)` (KiCad 10 uses 32-char uppercase hex).
 */
function fallbackChecksumHex(name: string, dataRaw: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  const src = `${name}:${dataRaw}`;
  for (let i = 0; i < src.length; i += 1) {
    const c = src.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x01000193) >>> 0;
    h3 = Math.imul(h3 ^ (c * 31), 0x01000193) >>> 0;
    h4 = Math.imul(h4 ^ (c * 131), 0x01000193) >>> 0;
  }
  return [h1, h2, h3, h4]
    .map((v) => v.toString(16).padStart(8, "0"))
    .join("")
    .toUpperCase();
}

function transformPointNode(node: SExprList, flipY: boolean): void {
  // Expected: (start x y) / (end x y) / (mid x y) / (center x y) / (xy x y)
  if (node.items.length < 3) return;
  if (flipY) {
    const y = nodeNumValue(node.items[2]);
    node.items[2] = numAtom(-y);
  }
}

function transformTextOrProperty(
  node: SExprList,
  fpBoardRotDeg: number,
  flipToBack: boolean,
  nextUuid: () => string,
): void {
  // Update UUID
  const uuidNode = findChild(node, "uuid");
  if (uuidNode) {
    uuidNode.items[1] = str(nextUuid());
  } else {
    node.items.push(list(atom("uuid"), str(nextUuid())));
  }

  // Layer flipping
  const layerNode = findChild(node, "layer");
  let finalLayer = layerNode ? (nodeTextValue(layerNode.items[1]) ?? "") : "";
  if (flipToBack && layerNode && finalLayer) {
    finalLayer = flipLayerName(finalLayer);
    layerNode.items[1] = str(finalLayer);
  }

  // Position & board-space angle
  const atNode = findChild(node, "at");
  if (atNode && atNode.items.length >= 3) {
    const lx = nodeNumValue(atNode.items[1]);
    const ly = nodeNumValue(atNode.items[2]);
    const lrot = atNode.items.length >= 4 ? nodeNumValue(atNode.items[3]) : 0;
    atNode.items[1] = numAtom(lx);
    atNode.items[2] = numAtom(flipToBack ? -ly : ly);
    const boardRot = flipToBack
      ? normalizeDeg360(fpBoardRotDeg - lrot)
      : normalizeDeg360(fpBoardRotDeg + lrot);
    if (atNode.items.length >= 4) {
      atNode.items[3] = numAtom(boardRot);
    } else {
      atNode.items.push(numAtom(boardRot));
    }
  }

  // Text mirror & justification flipping on B.* layers
  if (flipToBack) {
    const effects = findChild(node, "effects");
    if (effects) {
      let justify = findChild(effects, "justify");
      const existingTokens = justify
        ? justify.items.slice(1).map((n) => nodeTextValue(n) ?? "")
        : [];
      const flippedTokens: string[] = [];
      let hadMirror = false;
      for (const tok of existingTokens) {
        if (tok === "mirror") {
          hadMirror = true;
        } else if (tok === "left") {
          flippedTokens.push("right");
        } else if (tok === "right") {
          flippedTokens.push("left");
        } else if (tok) {
          flippedTokens.push(tok);
        }
      }
      // If the layer flipped between F.* and B.*, toggle mirror state
      const shouldMirror = isBackLayer(finalLayer) ? true : !hadMirror && false;
      // More accurately: if layer is F.* or B.*, toggle mirror relative to original
      const layerWasFrontOrBack = finalLayer.startsWith("F.") || finalLayer.startsWith("B.");
      const finalMirror = layerWasFrontOrBack ? !hadMirror : hadMirror;
      if (finalMirror || shouldMirror) {
        if (layerWasFrontOrBack ? finalMirror : hadMirror) {
          flippedTokens.push("mirror");
        }
      }
      if (flippedTokens.length > 0) {
        if (!justify) {
          justify = list(atom("justify"), ...flippedTokens.map((t) => atom(t)));
          effects.items.push(justify);
        } else {
          justify.items = [atom("justify"), ...flippedTokens.map((t) => atom(t))];
        }
      } else if (justify) {
        removeChildren(effects, "justify");
      }
    }
  }
}

function transformGraphicItem(
  node: SExprList,
  flipToBack: boolean,
  nextUuid: () => string,
): void {
  const tag = listTag(node);
  const uuidNode = findChild(node, "uuid");
  if (uuidNode) {
    uuidNode.items[1] = str(nextUuid());
  } else {
    node.items.push(list(atom("uuid"), str(nextUuid())));
  }

  const layerNode = findChild(node, "layer");
  if (flipToBack && layerNode) {
    const l = nodeTextValue(layerNode.items[1]);
    if (l) layerNode.items[1] = str(flipLayerName(l));
  }

  if (!flipToBack) return;

  if (tag === "fp_line" || tag === "fp_rect") {
    const s = findChild(node, "start");
    const e = findChild(node, "end");
    if (s) transformPointNode(s, true);
    if (e) transformPointNode(e, true);
  } else if (tag === "fp_circle") {
    const c = findChild(node, "center");
    const e = findChild(node, "end");
    if (c) transformPointNode(c, true);
    if (e) transformPointNode(e, true);
  } else if (tag === "fp_arc") {
    const s = findChild(node, "start");
    const m = findChild(node, "mid");
    const e = findChild(node, "end");
    if (s) transformPointNode(s, true);
    if (m) transformPointNode(m, true);
    if (e) transformPointNode(e, true);
  } else if (tag === "fp_poly") {
    const pts = findChild(node, "pts");
    if (pts) {
      for (const xy of findChildren(pts, "xy")) {
        transformPointNode(xy, true);
      }
    }
  }
}

function transformPad(
  padNode: SExprList,
  fpBoardRotDeg: number,
  flipToBack: boolean,
  padNets: PlaceFootprintOptions["padNets"],
  nextUuid: () => string,
): void {
  const padNum = nodeTextValue(padNode.items[1]) ?? "";

  // Update pad position & board-global angle
  const atNode = findChild(padNode, "at");
  if (atNode && atNode.items.length >= 3) {
    const lx = nodeNumValue(atNode.items[1]);
    const ly = nodeNumValue(atNode.items[2]);
    const lrot = atNode.items.length >= 4 ? nodeNumValue(atNode.items[3]) : 0;
    atNode.items[1] = numAtom(lx);
    atNode.items[2] = numAtom(flipToBack ? -ly : ly);
    const boardRot = flipToBack
      ? normalizeDeg360(fpBoardRotDeg - lrot)
      : normalizeDeg360(fpBoardRotDeg + lrot);
    if (boardRot !== 0 || atNode.items.length >= 4) {
      if (atNode.items.length >= 4) atNode.items[3] = numAtom(boardRot);
      else atNode.items.push(numAtom(boardRot));
    }
  }

  // Flip pad layers when placed on B.Cu
  if (flipToBack) {
    const layersNode = findChild(padNode, "layers");
    if (layersNode) {
      for (let i = 1; i < layersNode.items.length; i += 1) {
        const l = nodeTextValue(layersNode.items[i]);
        if (l) layersNode.items[i] = str(flipLayerName(l));
      }
    }
  }

  // Remove any stale net / pinfunction / pintype / uuid and insert fresh ones
  removeChildren(padNode, "net");
  removeChildren(padNode, "pinfunction");
  removeChildren(padNode, "pintype");
  removeChildren(padNode, "uuid");

  const netInfo = padNum && padNets ? padNets[padNum] : undefined;
  if (netInfo?.net) {
    padNode.items.push(list(atom("net"), str(netInfo.net)));
  }
  if (netInfo?.pinfunction) {
    padNode.items.push(list(atom("pinfunction"), str(netInfo.pinfunction)));
  }
  if (netInfo?.pintype) {
    padNode.items.push(list(atom("pintype"), str(netInfo.pintype)));
  }
  padNode.items.push(list(atom("uuid"), str(nextUuid())));
}

/**
 * Converts a standalone KiCad 10 `.kicad_mod` definition into a board-placed
 * `(footprint "Lib:Name" ...)` S-expression string ready for `.kicad_pcb`.
 */
export function buildPlacedFootprintSExpr(options: PlaceFootprintOptions): string {
  const ast = parseSExpr(options.modText);
  if (ast.kind !== "list" || listTag(ast) !== "footprint") {
    throw new Error(`Invalid .kicad_mod S-expression for "${options.fullFootprintId}"`);
  }

  const flipToBack = options.side === "B.Cu";
  const rotDeg = normalizeDeg360(options.kicadRotDeg);

  // Rename footprint to "Lib:Name"
  ast.items[1] = str(options.fullFootprintId);

  // Remove standalone-only header fields
  removeChildren(ast, "version");
  removeChildren(ast, "generator");
  removeChildren(ast, "generator_version");
  removeChildren(ast, "locked");
  removeChildren(ast, "uuid");
  removeChildren(ast, "at");
  removeChildren(ast, "path");
  removeChildren(ast, "sheetname");
  removeChildren(ast, "sheetfile");

  // Update layer
  const layerNode = findChild(ast, "layer");
  if (layerNode) {
    layerNode.items[1] = str(options.side);
  }

  // Transform properties, graphics, pads, and embedded_files
  for (const child of ast.items.slice(2)) {
    if (child.kind !== "list") continue;
    const tag = listTag(child);

    if (tag === "property") {
      const propName = nodeTextValue(child.items[1]);
      if (propName === "Reference") {
        child.items[2] = str(options.reference);
      } else if (propName === "Value") {
        child.items[2] = str(options.value);
      }
      transformTextOrProperty(child, rotDeg, flipToBack, options.nextUuid);
    } else if (tag === "fp_text") {
      transformTextOrProperty(child, rotDeg, flipToBack, options.nextUuid);
    } else if (
      tag === "fp_line" ||
      tag === "fp_rect" ||
      tag === "fp_circle" ||
      tag === "fp_arc" ||
      tag === "fp_poly"
    ) {
      transformGraphicItem(child, flipToBack, options.nextUuid);
    } else if (tag === "pad") {
      transformPad(child, rotDeg, flipToBack, options.padNets, options.nextUuid);
    } else if (tag === "embedded_files") {
      // Hoist full (data |...|) payloads to board root and replace inline with lightweight checksum ref
      const fileRefs: SExprNode[] = [atom("embedded_files")];
      for (const fileNode of findChildren(child, "file")) {
        const name = nodeTextValue(findChild(fileNode, "name")?.items[1]) ?? "";
        const type = nodeTextValue(findChild(fileNode, "type")?.items[1]) ?? "model";
        const dataChild = findChild(fileNode, "data");
        const dataToken = dataChild?.items[1];
        const dataRaw = dataToken?.kind === "data" ? dataToken.raw : "";
        const existingChecksum = nodeTextValue(findChild(fileNode, "checksum")?.items[1]);
        const checksum = existingChecksum || fallbackChecksumHex(name, dataRaw);

        if (name && dataRaw && options.embeddedFilesCollector) {
          if (!options.embeddedFilesCollector.has(name)) {
            options.embeddedFilesCollector.set(name, {
              name,
              type,
              dataRaw,
              checksum,
            });
          }
        }
        fileRefs.push(
          list(
            atom("file"),
            list(atom("name"), str(name)),
            list(atom("type"), atom(type)),
            list(atom("checksum"), str(checksum)),
          ),
        );
      }
      child.items = fileRefs;
    }
  }

  // Insert (locked yes), (uuid ...), (at x y [rot]) right around (layer ...)
  const layerIdx = ast.items.findIndex((n, idx) => idx >= 2 && listTag(n) === "layer");
  const headerInsertIdx = layerIdx >= 0 ? layerIdx : 2;
  const atItems: SExprNode[] = [atom("at"), numAtom(options.xMm), numAtom(options.yMm)];
  if (rotDeg !== 0) atItems.push(numAtom(rotDeg));
  const atExpr = list(...atItems);
  const uuidExpr = list(atom("uuid"), str(options.nextUuid()));

  if (options.locked) {
    ast.items.splice(headerInsertIdx, 0, list(atom("locked"), atom("yes")));
    // Now (layer ...) is at headerInsertIdx + 1
    ast.items.splice(headerInsertIdx + 2, 0, uuidExpr, atExpr);
  } else {
    ast.items.splice(headerInsertIdx + 1, 0, uuidExpr, atExpr);
  }

  // Insert (path ...), (sheetname ...), (sheetfile ...) right before (attr ...)
  const attrIdx = ast.items.findIndex((n, idx) => idx >= 2 && listTag(n) === "attr");
  const linkNodes: SExprNode[] = [
    list(atom("path"), str(options.schematicPath)),
    list(atom("sheetname"), str(options.sheetName)),
    list(atom("sheetfile"), str(options.sheetFile)),
  ];
  if (attrIdx >= 0) {
    ast.items.splice(attrIdx, 0, ...linkNodes);
  } else {
    ast.items.push(...linkNodes);
  }

  return formatSExpr(ast, 1);
}

/**
 * Formats the hoisted board-level `(embedded_files ...)` block for `.kicad_pcb`.
 */
export function formatBoardEmbeddedFiles(
  embeddedFiles: ReadonlyMap<string, EmbeddedModelRecord>,
): string {
  if (embeddedFiles.size === 0) return "";
  const items: SExprNode[] = [atom("embedded_files")];
  for (const rec of embeddedFiles.values()) {
    items.push(
      list(
        atom("file"),
        list(atom("name"), str(rec.name)),
        list(atom("type"), atom(rec.type)),
        list(atom("data"), { kind: "data", raw: rec.dataRaw }),
        list(atom("checksum"), str(rec.checksum)),
      ),
    );
  }
  return `\t${formatSExpr(list(...items), 1)}\n`;
}
