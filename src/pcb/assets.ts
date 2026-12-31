import type {
  KicadStdAssets,
  LoadedPcbAssets,
  MxV2iSnapshotAsset,
  PcbPreviewBundle,
  PcbTemplatesAsset,
} from "./types";

let cachedAssetsPromise: Promise<LoadedPcbAssets> | null = null;
let cachedPreviewsPromise: Promise<PcbPreviewBundle> | null = null;

export function decodeBase64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(b64, "base64");
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function decodeBase64ToUtf8(b64: string): string {
  return new TextDecoder("utf-8").decode(decodeBase64ToBytes(b64));
}

async function loadJsonAsset<T>(filename: string): Promise<T> {
  if (typeof window !== "undefined" && typeof fetch === "function") {
    const base =
      (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
    const url = `${base.replace(/\/$/, "")}/pcb-assets/${filename}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch PCB asset "${filename}" (${res.status} ${res.statusText})`);
    }
    return (await res.json()) as T;
  }

  const fsSpec = "node:fs/promises";
  const pathSpec = "node:path";
  const fs = (await import(/* @vite-ignore */ fsSpec)) as typeof import("node:fs/promises");
  const path = (await import(/* @vite-ignore */ pathSpec)) as typeof import("node:path");
  const filePath = path.resolve(process.cwd(), "public", "pcb-assets", filename);
  const raw = await fs.readFile(filePath, "utf8");
  return JSON.parse(raw) as T;
}

/**
 * Lazily fetches the compact (~45 KB) 2D preview bundle used by the PCB Board Preview
 * and Diode Placement Editor without downloading the full submodule export payload.
 */
export function loadPcbPreviews(): Promise<PcbPreviewBundle> {
  if (!cachedPreviewsPromise) {
    cachedPreviewsPromise = loadJsonAsset<PcbPreviewBundle>("previews.json").catch((err) => {
      cachedPreviewsPromise = null;
      throw err;
    });
  }
  return cachedPreviewsPromise;
}

/**
 * Lazily fetches and caches all full KiCad 10 PCB export assets (`MX_V2i.pretty`
 * snapshot, KiCad standard symbols/diodes, and MCU/USB templates).
 */
export function loadPcbAssets(): Promise<LoadedPcbAssets> {
  if (!cachedAssetsPromise) {
    cachedAssetsPromise = Promise.all([
      loadJsonAsset<Omit<MxV2iSnapshotAsset, "footprints"> & { footprints?: Record<string, string> }>(
        "mx-v2i-snapshot.json",
      ),
      loadJsonAsset<KicadStdAssets>("kicad-std-assets.json"),
      loadJsonAsset<PcbTemplatesAsset>("templates.json"),
    ])
      .then(([rawMx, kicadStd, templates]) => {
        const footprints: Record<string, string> = rawMx.footprints ?? {};
        if (!rawMx.footprints) {
          for (const [relPath, b64] of Object.entries(rawMx.workingTreeFiles)) {
            if (relPath.endsWith(".kicad_mod") && !relPath.includes("/")) {
              footprints[relPath.replace(/\.kicad_mod$/, "")] = decodeBase64ToUtf8(b64);
            }
          }
        }
        return {
          mxV2i: { ...rawMx, footprints },
          kicadStd,
          templates,
        };
      })
      .catch((err) => {
        cachedAssetsPromise = null;
        throw err;
      });
  }
  return cachedAssetsPromise;
}

export function clearPcbAssetsCache(): void {
  cachedAssetsPromise = null;
  cachedPreviewsPromise = null;
}
