import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { addKeyToGroup } from "../src/engine/operations";
import { createEmptyDocument } from "../src/model/defaults";
import type { GroupNode, KeyNode } from "../src/model/schema";
import { deserializeDocument } from "../src/model/serialize";
import { exportKiCadPcbProject } from "../src/pcb/exportProject";

const KICAD_CLI = "/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli";
const HAS_KICAD_CLI = fs.existsSync(KICAD_CLI);

function extractZipToDir(zipBytes: Uint8Array, destDir: string): void {
  const files = unzipSync(zipBytes);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(destDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
}

describe("KiCad 10 PCB starter project & Git submodule ZIP export", () => {
  it("exports switch-placement-test as a valid KiCad 10 project with clean Git repo & initialized MX_V2i.pretty submodule", async () => {
    const raw = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "ai-context/3-pcb-gen/example-projects/switch-placement-test.kbplan.json",
      ),
      "utf8",
    );
    const parsed = deserializeDocument(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const doc = parsed.document;
    doc.name = "Switch Placement Test";
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    const keys = root.childIds.map((id) => doc.nodes[id] as KeyNode);

    // Match example project wiring & footprints:
    // SW1(0,0) MX, SW2(0,1) MX-Hotswap, SW3(0,2) MX,
    // SW4(1,0) 2U MX + SW5(1,0) 1U MX (shared R1C0), SW6(1,1) MX,
    // SW7(1,2) 15° MX, SW8(1,3) 15° MX-Hotswap
    const matrixAssign: Array<[number, number, "mx" | "mx-hotswap"]> = [
      [0, 0, "mx"],
      [0, 1, "mx-hotswap"],
      [0, 2, "mx"],
      [1, 0, "mx"],
      [1, 0, "mx"],
      [1, 1, "mx"],
      [1, 2, "mx"],
      [1, 3, "mx-hotswap"],
    ];
    keys.forEach((k, idx) => {
      const [r, c, fp] = matrixAssign[idx]!;
      k.matrixRow = r;
      k.matrixCol = c;
      k.pcbFootprintType = fp;
    });

    const result = await exportKiCadPcbProject(doc, null, {
      targetGroupId: doc.rootGroupId,
      settingsOverride: {
        mcuTemplate: "stm32f072cbt6",
        usbTemplate: "usb-type-c-31-m-12",
        diodeFootprint: "sod-123",
        edgeCutsEnabled: true,
        edgeCutsPaddingMm: "2",
      },
    });

    expect(result.switchCount).toBe(8);
    expect(result.diodeCount).toBe(7); // SW4 & SW5 share one diode
    expect(result.stabilizerCount).toBe(2); // 2U SW4 -> 2 MX-PCB-Stabilizer halves
    expect(result.rowCount).toBe(2);
    expect(result.colCount).toBe(4);
    expect(result.zipBytes.length).toBeGreaterThan(50_000);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kbplan-kicad-test-"));
    try {
      extractZipToDir(result.zipBytes, tmp);
      const projDir = path.join(tmp, result.projectSlug);

      // 1. Verify Git repository integrity, initial commit & initialized MX_V2i.pretty submodule
      const gitStatus = execFileSync("git", ["-C", projDir, "status", "--porcelain"], {
        encoding: "utf8",
      }).trim();
      expect(gitStatus).toBe("");

      const gitLog = execFileSync("git", ["-C", projDir, "log", "--oneline"], {
        encoding: "utf8",
      }).trim();
      expect(gitLog).toContain("Initial KiCad 10 starter project");

      const subStatus = execFileSync("git", ["-C", projDir, "submodule", "status"], {
        encoding: "utf8",
      }).trim();
      // Leading space (no '-' uninitialized, no '+' dirty) -> trimmed starts with 40-char hex SHA
      expect(subStatus).toMatch(/^[0-9a-f]{40} MX_V2i\.pretty/);

      // 2. Verify deduplicated board-level embedded_files (only 1 STEP data blob even with 2 MX-Hotswap switches!)
      const pcbPath = path.join(projDir, `${result.projectSlug}.kicad_pcb`);
      const pcbText = fs.readFileSync(pcbPath, "utf8");
      expect((pcbText.match(/\(data \|/g) || []).length).toBe(1);
      expect((pcbText.match(/\(gr_poly/g) || []).length).toBe(8);
      expect((pcbText.match(/\(gr_rect/g) || []).length).toBe(1); // Edge.Cuts placeholder

      // 3. Verify directly with local KiCad 10 CLI when installed
      if (HAS_KICAD_CLI) {
        const schPath = path.join(projDir, `${result.projectSlug}.kicad_sch`);
        const netPath = path.join(tmp, "netlist.xml");
        const ercPath = path.join(tmp, "erc.json");
        const drcPath = path.join(tmp, "drc.json");

        execFileSync(KICAD_CLI, ["sch", "export", "netlist", "-o", netPath, schPath], {
          stdio: "pipe",
        });
        const netText = fs.readFileSync(netPath, "utf8");
        expect(netText).toContain('(ref "SW1")');
        expect(netText).toContain('(ref "SW8")');
        expect(netText).toContain('(ref "D1")');
        expect(netText).toContain('(ref "D7")');
        expect(netText).toContain('(ref "H1")');
        expect(netText).toContain('(ref "H2")');
        expect(netText).toContain('(ref "U802")');
        expect(netText).toContain('(ref "USB901")');
        expect(netText).toContain('(name "ROW0")');
        expect(netText).toContain('(name "ROW1")');
        expect(netText).toContain('(name "COL0")');
        expect(netText).toContain('(name "COL3")');
        expect(netText).toContain('(name "USB-D+")');

        execFileSync(KICAD_CLI, ["sch", "erc", "--format", "json", "-o", ercPath, schPath], {
          stdio: "pipe",
        });
        const erc = JSON.parse(fs.readFileSync(ercPath, "utf8"));
        const matrixSheet = (erc.sheets || []).find((s: { path: string }) =>
          s.path.includes("Matrix"),
        );
        const matrixErcErrors = (matrixSheet?.violations || []).filter(
          (v: { severity: string }) => v.severity === "error",
        );
        expect(matrixErcErrors).toEqual([]);

        execFileSync(KICAD_CLI, ["pcb", "drc", "--format", "json", "-o", drcPath, pcbPath], {
          stdio: "pipe",
        });
        const drc = JSON.parse(fs.readFileSync(drcPath, "utf8"));
        const drcTypes = (drc.violations || []).map((v: { type: string }) => v.type);
        expect(drcTypes).not.toContain("lib_footprint_mismatch");
        expect(drcTypes).not.toContain("invalid_outline");
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("supports ROW2COL wiring, RP2040 + Unified Daughterboard (uDB), and DO-35 THT diodes cleanly", async () => {
    let doc = createEmptyDocument("Row2Col UDB Test");
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    root.diodeDirection = "row2col";

    const k1 = addKeyToGroup(doc, doc.rootGroupId, {
      x: "0",
      y: "0",
      matrixRow: 0,
      matrixCol: 0,
    });
    doc = k1.doc;
    const k2 = addKeyToGroup(doc, doc.rootGroupId, {
      x: "1",
      y: "0",
      matrixRow: 0,
      matrixCol: 1,
    });
    doc = k2.doc;

    const result = await exportKiCadPcbProject(doc, null, {
      targetGroupId: doc.rootGroupId,
      settingsOverride: {
        mcuTemplate: "rp2040",
        usbTemplate: "usb-udb",
        diodeFootprint: "do-35",
        edgeCutsEnabled: true,
        edgeCutsPaddingMm: "2",
      },
    });

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kbplan-r2c-test-"));
    try {
      extractZipToDir(result.zipBytes, tmp);
      const projDir = path.join(tmp, result.projectSlug);

      const gitStatus = execFileSync("git", ["-C", projDir, "status", "--porcelain"], {
        encoding: "utf8",
      }).trim();
      expect(gitStatus).toBe("");

      if (HAS_KICAD_CLI) {
        const schPath = path.join(projDir, `${result.projectSlug}.kicad_sch`);
        const pcbPath = path.join(projDir, `${result.projectSlug}.kicad_pcb`);
        const netPath = path.join(tmp, "netlist.xml");
        const drcPath = path.join(tmp, "drc.json");

        execFileSync(KICAD_CLI, ["sch", "export", "netlist", "-o", netPath, schPath], {
          stdio: "pipe",
        });
        const netText = fs.readFileSync(netPath, "utf8");
        expect(netText).toContain('(ref "U801")'); // RP2040
        expect(netText).toContain('(ref "J901")'); // UDB JST-SH
        expect(netText).toContain("D_DO-35_SOD27_P7.62mm_Horizontal");
        expect(netText).toContain('(name "ROW0")');
        expect(netText).toContain('(name "COL0")');
        expect(netText).toContain('(name "COL1")');

        execFileSync(KICAD_CLI, ["pcb", "drc", "--format", "json", "-o", drcPath, pcbPath], {
          stdio: "pipe",
        });
        const drc = JSON.parse(fs.readFileSync(drcPath, "utf8"));
        const mismatch = (drc.violations || []).filter(
          (v: { type: string }) => v.type === "lib_footprint_mismatch" || v.type === "invalid_outline",
        );
        expect(mismatch).toEqual([]);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
