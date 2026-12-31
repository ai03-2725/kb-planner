import { zipSync, zlibSync } from "fflate";
import { decodeBase64ToBytes } from "./assets";
import type { MxV2iSnapshotAsset } from "./types";

const TEXT_ENC = new TextEncoder();

function utf8(s: string): Uint8Array {
  return TEXT_ENC.encode(s);
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 1) {
    s += bytes[i]!.toString(16).padStart(2, "0");
  }
  return s;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function sha1Bytes(data: Uint8Array): Promise<Uint8Array> {
  // Web Crypto works in both modern browsers and Node >= 20
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const digest = await globalThis.crypto.subtle.digest("SHA-1", copy.buffer);
  return new Uint8Array(digest);
}

interface GitObject {
  shaHex: string;
  shaRaw: Uint8Array;
  compressed: Uint8Array;
}

async function createGitObject(type: "blob" | "tree" | "commit", payload: Uint8Array): Promise<GitObject> {
  const header = utf8(`${type} ${payload.length}\0`);
  const full = concatBytes([header, payload]);
  const shaRaw = await sha1Bytes(full);
  const shaHex = bytesToHex(shaRaw);
  const compressed = zlibSync(full, { level: 6 });
  return { shaHex, shaRaw, compressed };
}

interface TreeEntry {
  /** Git tree mode string: `"100644"`, `"40000"`, `"160000"`. */
  mode: string;
  name: string;
  shaRaw: Uint8Array;
  isDir?: boolean;
}

/**
 * Git tree entry sorting rule: entries are sorted lexicographically by name,
 * treating directory names as if they had a trailing `'/'`.
 */
function gitTreeSortKey(entry: TreeEntry): string {
  return entry.isDir ? `${entry.name}/` : entry.name;
}

function compareGitTreeEntries(a: TreeEntry, b: TreeEntry): number {
  const ka = gitTreeSortKey(a);
  const kb = gitTreeSortKey(b);
  if (ka < kb) return -1;
  if (ka > kb) return 1;
  return 0;
}

interface TreeDirNode {
  files: Map<string, { mode: string; shaRaw: Uint8Array }>;
  dirs: Map<string, TreeDirNode>;
}

function createDirNode(): TreeDirNode {
  return { files: new Map(), dirs: new Map() };
}

async function buildTreeRecursive(
  dir: TreeDirNode,
  objects: Map<string, Uint8Array>,
): Promise<GitObject> {
  const entries: TreeEntry[] = [];
  for (const [name, f] of dir.files.entries()) {
    entries.push({ mode: f.mode, name, shaRaw: f.shaRaw, isDir: false });
  }
  for (const [name, sub] of dir.dirs.entries()) {
    const subTree = await buildTreeRecursive(sub, objects);
    entries.push({ mode: "40000", name, shaRaw: subTree.shaRaw, isDir: true });
  }
  entries.sort(compareGitTreeEntries);

  const chunks: Uint8Array[] = [];
  for (const e of entries) {
    chunks.push(utf8(`${e.mode} ${e.name}\0`), e.shaRaw);
  }
  const treeObj = await createGitObject("tree", concatBytes(chunks));
  objects.set(treeObj.shaHex, treeObj.compressed);
  return treeObj;
}

interface IndexEntry {
  path: string;
  mode: number; // 0o100644 or 0o160000
  size: number;
  shaRaw: Uint8Array;
}

/**
 * Builds a valid Git v2 `.git/index` binary file (with trailing SHA-1 checksum).
 * Stat fields are zeroed so Git uses content/size checks cleanly across platforms after unzip.
 */
async function buildGitIndexV2(entries: readonly IndexEntry[]): Promise<Uint8Array> {
  const sorted = [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const chunks: Uint8Array[] = [];

  // 12-byte header: "DIRC", version = 2, entry count
  const header = new Uint8Array(12);
  const hv = new DataView(header.buffer);
  header[0] = 0x44; // D
  header[1] = 0x49; // I
  header[2] = 0x52; // R
  header[3] = 0x43; // C
  hv.setUint32(4, 2, false);
  hv.setUint32(8, sorted.length, false);
  chunks.push(header);

  for (const e of sorted) {
    const nameBytes = utf8(e.path);
    const fixed = new Uint8Array(62);
    const dv = new DataView(fixed.buffer);
    // ctime_s, ctime_ns, mtime_s, mtime_ns, dev, ino = 0
    dv.setUint32(24, e.mode, false);
    // uid, gid = 0
    dv.setUint32(36, e.size >>> 0, false);
    fixed.set(e.shaRaw, 40);
    const flags = Math.min(nameBytes.length, 0x0fff);
    dv.setUint16(60, flags, false);

    // Entry must be NUL-terminated and padded to a multiple of 8 bytes
    const rawLen = 62 + nameBytes.length;
    const paddedLen = Math.floor(rawLen / 8) * 8 + 8;
    const padCount = paddedLen - rawLen;
    const pad = new Uint8Array(padCount); // zero-filled
    chunks.push(fixed, nameBytes, pad);
  }

  const body = concatBytes(chunks);
  const checksum = await sha1Bytes(body);
  return concatBytes([body, checksum]);
}

export interface BuildKiCadGitZipOptions {
  /** Top-level folder name inside the ZIP (e.g. `"my-keyboard"`). */
  projectSlug: string;
  /** Map of relative project file paths (e.g. `"keyboard.kicad_pcb"`) -> UTF-8 string or bytes. */
  projectFiles: Record<string, string | Uint8Array>;
  /** Bundled depth-1 shallow `MX_V2i.pretty` snapshot. */
  mxV2i: MxV2iSnapshotAsset;
  /** Commit message for the initial starter commit. */
  commitMessage?: string;
}

/**
 * Packages all generated KiCad 10 project files into a ZIP archive containing:
 * - A real `.git/` repository with an initial starter commit
 * - `.gitmodules` registering `MX_V2i.pretty`
 * - A pre-populated, already-initialized depth-1 shallow `MX_V2i.pretty` submodule
 *   (`.git/modules/MX_V2i.pretty/` + `MX_V2i.pretty/.git` + working tree)
 */
export async function buildKiCadGitProjectZip(
  opts: BuildKiCadGitZipOptions,
): Promise<Uint8Array> {
  const { projectSlug, projectFiles, mxV2i } = opts;
  const submodulePath = "MX_V2i.pretty";
  const commitMsg =
    opts.commitMessage ??
    "Initial KiCad 10 starter project generated by Keyboard Planner (kbplan.ai03.com)\n";

  // 1. Add `.gitmodules` to tracked project files
  const gitmodulesText = `[submodule "${submodulePath}"]\n\tpath = ${submodulePath}\n\turl = ${mxV2i.remoteUrl}\n`;
  const allTrackedFiles: Record<string, Uint8Array> = {};
  for (const [relPath, content] of Object.entries(projectFiles)) {
    allTrackedFiles[relPath] = typeof content === "string" ? utf8(content) : content;
  }
  allTrackedFiles[".gitmodules"] = utf8(gitmodulesText);

  // 2. Build Git blob objects + tree structure + index entries
  const objects = new Map<string, Uint8Array>();
  const rootDir = createDirNode();
  const indexEntries: IndexEntry[] = [];

  for (const [relPath, bytes] of Object.entries(allTrackedFiles)) {
    const blob = await createGitObject("blob", bytes);
    objects.set(blob.shaHex, blob.compressed);

    const parts = relPath.split("/");
    let curr = rootDir;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const seg = parts[i]!;
      let next = curr.dirs.get(seg);
      if (!next) {
        next = createDirNode();
        curr.dirs.set(seg, next);
      }
      curr = next;
    }
    curr.files.set(parts[parts.length - 1]!, { mode: "100644", shaRaw: blob.shaRaw });
    indexEntries.push({
      path: relPath,
      mode: 0o100644,
      size: bytes.length,
      shaRaw: blob.shaRaw,
    });
  }

  // Register `MX_V2i.pretty` gitlink (`160000`) pinned to snapshot commitSha
  const subShaRaw = hexToBytes(mxV2i.commitSha);
  rootDir.files.set(submodulePath, { mode: "160000", shaRaw: subShaRaw });
  indexEntries.push({
    path: submodulePath,
    mode: 0o160000,
    size: 0,
    shaRaw: subShaRaw,
  });

  // 3. Build root tree & initial commit object
  const rootTree = await buildTreeRecursive(rootDir, objects);
  const unixSec = Math.floor(Date.now() / 1000);
  const authorLine = `Keyboard Planner <kbplan@ai03.com> ${unixSec} +0000`;
  const commitPayload = utf8(
    `tree ${rootTree.shaHex}\nauthor ${authorLine}\ncommitter ${authorLine}\n\n${commitMsg}`,
  );
  const commitObj = await createGitObject("commit", commitPayload);
  objects.set(commitObj.shaHex, commitObj.compressed);

  // 4. Build Git v2 index
  const gitIndexBytes = await buildGitIndexV2(indexEntries);

  // 5. Assemble ZIP file map under `<projectSlug>/...`
  const zipEntries: Record<string, Uint8Array> = {};
  const put = (relPath: string, data: Uint8Array | string) => {
    zipEntries[`${projectSlug}/${relPath}`] = typeof data === "string" ? utf8(data) : data;
  };

  // Working-tree project files
  for (const [relPath, bytes] of Object.entries(allTrackedFiles)) {
    put(relPath, bytes);
  }

  // Superproject `.git/` metadata
  const superGitConfig = [
    "[core]",
    "\trepositoryformatversion = 0",
    "\tfilemode = true",
    "\tbare = false",
    "\tlogallrefupdates = true",
    `[submodule "${submodulePath}"]`,
    "\tactive = true",
    `\turl = ${mxV2i.remoteUrl}`,
    "",
  ].join("\n");

  put(".git/HEAD", "ref: refs/heads/main\n");
  put(".git/config", superGitConfig);
  put(".git/description", "KiCad 10 keyboard PCB starter project\n");
  put(".git/refs/heads/main", `${commitObj.shaHex}\n`);
  put(".git/index", gitIndexBytes);

  for (const [shaHex, compressed] of objects.entries()) {
    put(`.git/objects/${shaHex.slice(0, 2)}/${shaHex.slice(2)}`, compressed);
  }

  // Pre-populated shallow submodule `.git/modules/MX_V2i.pretty/` + `MX_V2i.pretty/.git` + working tree
  for (const [rel, b64] of Object.entries(mxV2i.submoduleGitFiles)) {
    put(`.git/modules/${submodulePath}/${rel}`, decodeBase64ToBytes(b64));
  }
  put(`${submodulePath}/.git`, `gitdir: ../.git/modules/${submodulePath}\n`);
  for (const [rel, b64] of Object.entries(mxV2i.workingTreeFiles)) {
    put(`${submodulePath}/${rel}`, decodeBase64ToBytes(b64));
  }

  return zipSync(zipEntries, { level: 6 });
}
