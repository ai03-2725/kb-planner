#!/usr/bin/env node
/**
 * Syncs lazy-loaded PCB generator assets into `public/pcb-assets/`:
 *   1. `mx-v2i-snapshot.json` — depth-1 shallow Git snapshot + parsed footprint previews of MX_V2i.pretty
 *   2. `kicad-std-assets.json` — KiCad 10 standard symbols (SW_Push, D, MountingHole) + diode footprints
 *   3. `templates.json`        — Cleaned MCU & USB templates extracted from `kicad-templates/` (via `manifest.json`)
 *   4. `previews.json`         — Lightweight 2D geometry previews for the Board Preview & Diode Placement Editor
 *
 * Usage:
 *   pnpm sync:pcb-assets                       # Full sync (MX_V2i + KiCad std libs + kicad-templates/)
 *   pnpm sync:pcb-assets -- --templates-only   # Rebuild templates.json & refresh previews.json only
 *
 * Environment overrides:
 *   KICAD_SHARED_DIR — Path to KiCad SharedSupport (contains `symbols/` and `footprints/`).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const TEMPLATES_DIR = path.join(REPO_ROOT, "kicad-templates");
const OUT_DIR = path.join(REPO_ROOT, "public/pcb-assets");
const MX_V2I_URL = "https://github.com/ai03-2725/MX_V2i.pretty";
const TEMPLATES_ONLY = process.argv.includes("--templates-only");

function resolveKicadSharedDir() {
  const candidates = [
    process.env.KICAD_SHARED_DIR,
    "/Applications/KiCad/KiCad.app/Contents/SharedSupport",
    "/usr/share/kicad",
    "/usr/local/share/kicad",
    "C:\\Program Files\\KiCad\\10.0\\share\\kicad",
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "symbols/Switch.kicad_sym"))) {
      return dir;
    }
  }
  throw new Error(
    `Could not locate KiCad standard libraries (symbols/Switch.kicad_sym). ` +
      `Set KICAD_SHARED_DIR or pass --templates-only to sync only kicad-templates/.`,
  );
}

fs.mkdirSync(OUT_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Minimal S-expression block extractor & 2D footprint preview parser
// ---------------------------------------------------------------------------

function extractTopLevelBlocks(text, tagPrefix) {
  const lines = text.split("\n");
  const blocks = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].startsWith(tagPrefix)) continue;
    let depth = 0;
    let j = i;
    for (; j < lines.length; j += 1) {
      for (const ch of lines[j]) {
        if (ch === "(") depth += 1;
        else if (ch === ")") depth -= 1;
      }
      if (depth === 0) break;
    }
    blocks.push(lines.slice(i, j + 1).join("\n"));
    i = j;
  }
  return blocks;
}

function extractSymbolDef(symLibText, symbolName) {
  const needle = `\t(symbol "${symbolName}"`;
  const idx = symLibText.indexOf(needle);
  if (idx === -1) throw new Error(`Symbol "${symbolName}" not found`);
  let depth = 0;
  let end = idx;
  for (let i = idx; i < symLibText.length; i += 1) {
    const ch = symLibText[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  return symLibText.slice(idx, end);
}

function parseFootprintPreview(modText) {
  const pads = [];
  const shapes = [];

  for (const block of extractTopLevelBlocks(modText, "\t(pad ")) {
    const hdr = block.match(/^\t\(pad "([^"]*)" (\w+) (\w+)/);
    const atM = block.match(/\(at ([-\d.]+) ([-\d.]+)(?: ([-\d.]+))?\)/);
    const sizeM = block.match(/\(size ([-\d.]+) ([-\d.]+)\)/);
    const drillOval = block.match(/\(drill oval ([-\d.]+) ([-\d.]+)\)/);
    const drillCirc = block.match(/\(drill ([-\d.]+)\)/);
    const layersM = block.match(/\(layers ([^\)]+)\)/);
    if (!hdr || !atM || !sizeM) continue;
    const layers = layersM
      ? [...layersM[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])
      : [];
    pads.push({
      number: hdr[1],
      type: hdr[2],
      shape: hdr[3],
      x: parseFloat(atM[1]),
      y: parseFloat(atM[2]),
      rot: atM[3] ? parseFloat(atM[3]) : 0,
      w: parseFloat(sizeM[1]),
      h: parseFloat(sizeM[2]),
      drillW: drillOval ? parseFloat(drillOval[1]) : drillCirc ? parseFloat(drillCirc[1]) : 0,
      drillH: drillOval ? parseFloat(drillOval[2]) : drillCirc ? parseFloat(drillCirc[1]) : 0,
      layers,
    });
  }

  for (const block of extractTopLevelBlocks(modText, "\t(fp_rect")) {
    const s = block.match(/\(start ([-\d.]+) ([-\d.]+)\)/);
    const e = block.match(/\(end ([-\d.]+) ([-\d.]+)\)/);
    const layer = block.match(/\(layer "([^"]+)"\)/)?.[1] ?? "";
    if (!s || !e) continue;
    shapes.push({
      kind: "rect",
      layer,
      x1: parseFloat(s[1]),
      y1: parseFloat(s[2]),
      x2: parseFloat(e[1]),
      y2: parseFloat(e[2]),
    });
  }

  for (const block of extractTopLevelBlocks(modText, "\t(fp_line")) {
    const s = block.match(/\(start ([-\d.]+) ([-\d.]+)\)/);
    const e = block.match(/\(end ([-\d.]+) ([-\d.]+)\)/);
    const layer = block.match(/\(layer "([^"]+)"\)/)?.[1] ?? "";
    if (!s || !e) continue;
    shapes.push({
      kind: "line",
      layer,
      x1: parseFloat(s[1]),
      y1: parseFloat(s[2]),
      x2: parseFloat(e[1]),
      y2: parseFloat(e[2]),
    });
  }

  for (const block of extractTopLevelBlocks(modText, "\t(fp_circle")) {
    const c = block.match(/\(center ([-\d.]+) ([-\d.]+)\)/);
    const e = block.match(/\(end ([-\d.]+) ([-\d.]+)\)/);
    const layer = block.match(/\(layer "([^"]+)"\)/)?.[1] ?? "";
    if (!c || !e) continue;
    const cx = parseFloat(c[1]);
    const cy = parseFloat(c[2]);
    const r = Math.hypot(parseFloat(e[1]) - cx, parseFloat(e[2]) - cy);
    shapes.push({ kind: "circle", layer, cx, cy, r: +r.toFixed(4) });
  }

  for (const block of extractTopLevelBlocks(modText, "\t(fp_poly")) {
    const layer = block.match(/\(layer "([^"]+)"\)/)?.[1] ?? "";
    const pts = [...block.matchAll(/\(xy ([-\d.]+) ([-\d.]+)\)/g)].map((m) => [
      parseFloat(m[1]),
      parseFloat(m[2]),
    ]);
    if (pts.length >= 3) {
      shapes.push({ kind: "poly", layer, pts });
    }
  }

  return { pads, shapes };
}

function collectFilesRecursive(rootDir, relPrefix = "", skipDirs = new Set()) {
  const out = {};
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (entry.name === ".DS_Store") continue;
    if (entry.isDirectory() && skipDirs.has(entry.name)) continue;
    const full = path.join(rootDir, entry.name);
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      Object.assign(out, collectFilesRecursive(full, rel, skipDirs));
    } else if (entry.isFile()) {
      out[rel] = fs.readFileSync(full).toString("base64");
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. Sync MX_V2i.pretty depth-1 shallow Git snapshot
// ---------------------------------------------------------------------------

function buildMxV2iSnapshot() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kbplan-mxv2i-"));
  const cloneDir = path.join(tmpDir, "MX_V2i.pretty");
  try {
    console.log(`Cloning ${MX_V2I_URL} (depth 1)...`);
    execFileSync("git", ["clone", "--depth", "1", MX_V2I_URL, cloneDir], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    // Ensure a single compact packfile and clean HEAD/index
    execFileSync("git", ["-C", cloneDir, "gc", "--prune=now"], {
      stdio: ["ignore", "pipe", "pipe"],
    });

    const commitSha = execFileSync("git", ["-C", cloneDir, "rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim();

    // Collect tracked working-tree files (excluding .git)
    const trackedList = execFileSync("git", ["-C", cloneDir, "ls-files"], {
      encoding: "utf8",
    })
      .trim()
      .split("\n")
      .filter(Boolean);

    const previews = {};
    const workingTreeFiles = {};

    for (const relPath of trackedList) {
      const full = path.join(cloneDir, relPath);
      const buf = fs.readFileSync(full);
      workingTreeFiles[relPath] = buf.toString("base64");
      if (relPath.endsWith(".kicad_mod") && !relPath.includes("/")) {
        const name = relPath.replace(/\.kicad_mod$/, "");
        previews[name] = parseFootprintPreview(buf.toString("utf8"));
      }
    }

    // Collect minimal submodule gitdir files for `.git/modules/MX_V2i.pretty/`
    const gitDir = path.join(cloneDir, ".git");
    const submoduleGitFiles = {};
    const includeGitPaths = [
      "HEAD",
      "shallow",
      "packed-refs",
      "index",
      "refs/heads/main",
      "refs/remotes/origin/main",
      "refs/remotes/origin/HEAD",
      "objects/pack",
      "objects/info",
    ];
    for (const rel of includeGitPaths) {
      const full = path.join(gitDir, rel);
      if (!fs.existsSync(full)) continue;
      const stat = fs.statSync(full);
      if (stat.isFile()) {
        submoduleGitFiles[rel] = fs.readFileSync(full).toString("base64");
      } else if (stat.isDirectory()) {
        Object.assign(submoduleGitFiles, collectFilesRecursive(full, rel));
      }
    }

    // Normalized submodule gitdir config (worktree relative to `.git/modules/MX_V2i.pretty`)
    const submoduleConfig = [
      "[core]",
      "\trepositoryformatversion = 0",
      "\tfilemode = true",
      "\tbare = false",
      "\tlogallrefupdates = true",
      "\tworktree = ../../../MX_V2i.pretty",
      '[remote "origin"]',
      `\turl = ${MX_V2I_URL}`,
      "\tfetch = +refs/heads/*:refs/remotes/origin/*",
      '[branch "main"]',
      "\tremote = origin",
      "\tmerge = refs/heads/main",
      "",
    ].join("\n");
    submoduleGitFiles["config"] = Buffer.from(submoduleConfig, "utf8").toString("base64");
    submoduleGitFiles["HEAD"] = Buffer.from(`${commitSha}\n`, "utf8").toString("base64");

    const snapshot = {
      schemaVersion: 1,
      remoteUrl: MX_V2I_URL,
      commitSha,
      previews,
      workingTreeFiles,
      submoduleGitFiles,
    };

    const outPath = path.join(OUT_DIR, "mx-v2i-snapshot.json");
    fs.writeFileSync(outPath, JSON.stringify(snapshot));
    const kb = (fs.statSync(outPath).size / 1024).toFixed(1);
    console.log(
      `Wrote ${outPath} (${kb} KB, sha=${commitSha.slice(0, 10)}, footprints=${Object.keys(previews).length})`,
    );
    return previews;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 2. Sync KiCad 10 standard symbols & diode footprints
// ---------------------------------------------------------------------------

function buildKicadStdAssets() {
  const kicadShared = resolveKicadSharedDir();
  const switchSymLib = fs.readFileSync(
    path.join(kicadShared, "symbols/Switch.kicad_sym"),
    "utf8",
  );
  const deviceSymLib = fs.readFileSync(
    path.join(kicadShared, "symbols/Device.kicad_sym"),
    "utf8",
  );
  const mechSymLib = fs.readFileSync(
    path.join(kicadShared, "symbols/Mechanical.kicad_sym"),
    "utf8",
  );

  // Prefix top-level symbol name with library namespace as required inside `.kicad_sch` (lib_symbols ...)
  const prefixLibSym = (raw, libName, symName) =>
    raw.replace(`(symbol "${symName}"`, `(symbol "${libName}:${symName}"`);

  const symbols = {
    "Switch:SW_Push": prefixLibSym(extractSymbolDef(switchSymLib, "SW_Push"), "Switch", "SW_Push"),
    "Device:D": prefixLibSym(extractSymbolDef(deviceSymLib, "D"), "Device", "D"),
    "Mechanical:MountingHole": prefixLibSym(
      extractSymbolDef(mechSymLib, "MountingHole"),
      "Mechanical",
      "MountingHole",
    ),
  };

  const diodeModPaths = {
    "Diode_SMD:D_SOD-123": path.join(kicadShared, "footprints/Diode_SMD.pretty/D_SOD-123.kicad_mod"),
    "Diode_SMD:Nexperia_CFP3_SOD-123W": path.join(
      kicadShared,
      "footprints/Diode_SMD.pretty/Nexperia_CFP3_SOD-123W.kicad_mod",
    ),
    "Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal": path.join(
      kicadShared,
      "footprints/Diode_THT.pretty/D_DO-35_SOD27_P7.62mm_Horizontal.kicad_mod",
    ),
  };

  const footprints = {};
  const previews = {};
  for (const [fullId, modPath] of Object.entries(diodeModPaths)) {
    const text = fs.readFileSync(modPath, "utf8");
    footprints[fullId] = text;
    previews[fullId] = parseFootprintPreview(text);
  }

  const outPath = path.join(OUT_DIR, "kicad-std-assets.json");
  fs.writeFileSync(outPath, JSON.stringify({ schemaVersion: 1, symbols, footprints, previews }));
  const kb = (fs.statSync(outPath).size / 1024).toFixed(1);
  console.log(`Wrote ${outPath} (${kb} KB)`);
  return previews;
}

// ---------------------------------------------------------------------------
// 3. Sync MCU & USB Templates from `kicad-templates/` (driven by manifest.json)
// ---------------------------------------------------------------------------

function extractSheetInfo(rootSchText, sheetFile) {
  const blocks = extractTopLevelBlocks(rootSchText, "\t(sheet");
  for (const b of blocks) {
    if (b.includes(`(property "Sheetfile" "${sheetFile}"`)) {
      const uuid = b.match(/^\t\t\(uuid "([^"]+)"\)/m)?.[1];
      const name = b.match(/\(property "Sheetname" "([^"]+)"/)?.[1];
      return { sheetUuid: uuid, sheetName: name };
    }
  }
  throw new Error(`Sheet "${sheetFile}" not found in root schematic`);
}

function extractPcbPreviewFootprint(fpBlock) {
  const atM = fpBlock.match(/^\t\t\(at ([-\d.]+) ([-\d.]+)(?: ([-\d.]+))?\)/m);
  const layer = fpBlock.match(/^\t\t\(layer "([^"]+)"\)/m)?.[1] ?? "F.Cu";
  const ref = fpBlock.match(/\(property "Reference" "([^"]*)"/)?.[1] ?? "";
  const lib = fpBlock.match(/\(footprint "([^"]+)"/)?.[1] ?? "";
  if (!atM) return null;
  const x = parseFloat(atM[1]);
  const y = parseFloat(atM[2]);
  const rot = atM[3] ? parseFloat(atM[3]) : 0;

  // Compute approximate local bounding box from courtyard / pads
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const m of fpBlock.matchAll(/\((?:start|end|at) ([-\d.]+) ([-\d.]+)/g)) {
    const px = parseFloat(m[1]);
    const py = parseFloat(m[2]);
    // Skip footprint's own top-level (at x y)
    if (Math.abs(px - x) < 1e-6 && Math.abs(py - y) < 1e-6) continue;
    if (Math.abs(px) > 50 || Math.abs(py) > 50) continue;
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }
  if (!Number.isFinite(minX)) {
    minX = -1.5;
    minY = -1.5;
    maxX = 1.5;
    maxY = 1.5;
  }
  return {
    ref,
    lib,
    layer,
    x,
    y,
    rot,
    w: +(maxX - minX).toFixed(2),
    h: +(maxY - minY).toFixed(2),
  };
}

function extractTemplateEntry(spec) {
  const dir = path.join(TEMPLATES_DIR, spec.dir);
  const rootSch = fs.readFileSync(path.join(dir, "keyboard.kicad_sch"), "utf8");
  const rootUuid = rootSch.match(/^\t\(uuid "([^"]+)"\)/m)?.[1];
  const { sheetUuid, sheetName } = extractSheetInfo(rootSch, spec.sheetFile);
  const schematic = fs.readFileSync(path.join(dir, spec.sheetFile), "utf8");
  const pcb = fs.readFileSync(path.join(dir, "keyboard.kicad_pcb"), "utf8");

  const allFps = extractTopLevelBlocks(pcb, "\t(footprint ");
  const pcbFootprints = allFps.filter((b) => b.includes(`(sheetfile "${spec.sheetFile}")`));
  const pcbRouting = [
    ...extractTopLevelBlocks(pcb, "\t(segment"),
    ...extractTopLevelBlocks(pcb, "\t(via"),
    ...extractTopLevelBlocks(pcb, "\t(zone"),
  ];
  const previewFootprints = pcbFootprints
    .map(extractPcbPreviewFootprint)
    .filter(Boolean);

  return {
    id: spec.id,
    sheetName,
    sheetFile: spec.sheetFile,
    sourceRootUuid: rootUuid,
    sourceSheetUuid: sheetUuid,
    schematic,
    pcbFootprints,
    pcbRouting,
    previewFootprints,
  };
}

function buildTemplatesBundle() {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(TEMPLATES_DIR, "manifest.json"), "utf8"),
  );
  const baseProjectJson = JSON.parse(
    fs.readFileSync(path.join(TEMPLATES_DIR, manifest.base.projectFile), "utf8"),
  );
  // Reset sheets list (populated dynamically on export)
  baseProjectJson.sheets = [];
  const gitignore = fs.readFileSync(
    path.join(TEMPLATES_DIR, manifest.base.gitignoreFile),
    "utf8",
  );
  const localLibSym = fs.readFileSync(
    path.join(TEMPLATES_DIR, manifest.base.localSymLib),
    "utf8",
  );

  // Extract board header + layers + setup from reference KiCad 10 PCB
  const refPcb = fs.readFileSync(
    path.join(TEMPLATES_DIR, manifest.base.pcbPreambleSource),
    "utf8",
  );
  const firstFpIdx = refPcb.indexOf("\t(footprint ");
  const pcbPreamble = refPcb.slice(0, firstFpIdx);

  const mcu = {};
  for (const spec of manifest.mcu) {
    mcu[spec.id] = extractTemplateEntry(spec);
  }

  const usb = {};
  for (const spec of manifest.usb) {
    usb[spec.id] = extractTemplateEntry(spec);
  }

  const outPath = path.join(OUT_DIR, "templates.json");
  fs.writeFileSync(
    outPath,
    JSON.stringify({
      schemaVersion: 1,
      baseProjectJson,
      gitignore,
      localLibSym,
      pcbPreamble,
      mcu,
      usb,
    }),
  );
  const kb = (fs.statSync(outPath).size / 1024).toFixed(1);
  console.log(
    `Wrote ${outPath} (${kb} KB, mcu=${Object.keys(mcu).join(",")}, usb=${Object.keys(usb).join(",")})`,
  );
  return {
    mcu: Object.fromEntries(Object.entries(mcu).map(([k, v]) => [k, v.previewFootprints])),
    usb: Object.fromEntries(Object.entries(usb).map(([k, v]) => [k, v.previewFootprints])),
  };
}

let mxPreviews;
let stdPreviews;
if (TEMPLATES_ONLY) {
  const existingPreviewPath = path.join(OUT_DIR, "previews.json");
  if (!fs.existsSync(existingPreviewPath)) {
    throw new Error(
      `Cannot run --templates-only because ${existingPreviewPath} does not exist yet. Run a full sync first.`,
    );
  }
  const existing = JSON.parse(fs.readFileSync(existingPreviewPath, "utf8"));
  mxPreviews = existing.mxV2i;
  stdPreviews = existing.diodes;
  console.log("Skipping MX_V2i.pretty and KiCad std library sync (--templates-only).");
} else {
  mxPreviews = buildMxV2iSnapshot();
  stdPreviews = buildKicadStdAssets();
}

const templatePreviews = buildTemplatesBundle();

const previewOutPath = path.join(OUT_DIR, "previews.json");
fs.writeFileSync(
  previewOutPath,
  JSON.stringify({
    schemaVersion: 1,
    mxV2i: mxPreviews,
    diodes: stdPreviews,
    mcu: templatePreviews.mcu,
    usb: templatePreviews.usb,
  }),
);
console.log(`Wrote ${previewOutPath} (${(fs.statSync(previewOutPath).size / 1024).toFixed(1)} KB)`);
