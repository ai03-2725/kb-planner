# KiCad 10 PCB Templates

This directory contains the standalone KiCad 10 source templates bundled by `pnpm sync:pcb-assets` into `public/pcb-assets/templates.json` and `public/pcb-assets/previews.json` for Keyboard Planner's PCB Generator.

## Directory Layout

- `manifest.json` — Declarative registry of base files, MCU templates, and USB templates read by `scripts/sync-pcb-assets.mjs`.
- `base/` — Shared starter project defaults:
  - `keyboard.kicad_pro` — Base KiCad 10 project settings, board design rules, and netclasses.
  - `.gitignore` — Included in every exported starter project repository.
  - `kbplan-locallib.pretty/kbplan-locallib.kicad_sym` — Shared custom KiCad symbol library (referenced by every template via `${KIPRJMOD}/../../base/kbplan-locallib.pretty`).
- `mcu/<id>/` — Standalone KiCad 10 projects for each microcontroller template.
- `usb/<id>/` — Standalone KiCad 10 projects for each USB / daughterboard connector template.

Every folder under `mcu/` or `usb/` is a self-contained KiCad 10 project (`keyboard.kicad_pro`, `keyboard.kicad_sch`, `<sheetFile>`, `keyboard.kicad_pcb`, `sym-lib-table`, `fp-lib-table`) that you can open and edit directly in KiCad 10.

## Authoring Conventions

To keep templates interoperable with any combination of MCU, USB, and generated key matrix:

1. **KiCad Version:** Author and save templates in **KiCad 10**.
2. **Hierarchical Subsheet:** Place the circuit on a single hierarchical subsheet (e.g. `mcu-<id>.kicad_sch` or `usb-<id>.kicad_sch`) referenced by `keyboard.kicad_sch`.
3. **Reference Designator Ranges:** Avoid collisions with generated switch/diode/stabilizer parts (`SW1..`, `D1..`, `H1..`):
   - **MCU templates:** Start reference designators in the **`800`-series** (e.g. `U801`, `R801`, `C801`, `Y801`, `SW801`).
   - **USB templates:** Start reference designators in the **`900`-series** (e.g. `USB901` / `J901`, `R901`, `F901`, `D901`).
4. **Shared Global Labels & Power Symbols:** Use these exact net names so MCU and USB sheets connect cleanly when combined:
   - Power: `+5V` (or `VBUS` → fuse → `+5V` on USB-C), `GND`, and `+3V3` (if regulated on the MCU sheet).
   - USB data: Global labels `USB-D+` and `USB-D-`.
   - Include `PWR_FLAG` on `+5V` and `GND` on USB sheets so ERC passes cleanly.
5. **PCB Placement:** Place template footprints in negative-Y space above the switch matrix origin `(0, 0)`:
   - **USB templates:** Around `X < 0, Y < -20` (top-left above the matrix).
   - **MCU templates:** Around `X > 10, Y < -20` (top-right above the matrix).
   - Pre-routed `segment`, `via`, and `zone` items inside the template's `keyboard.kicad_pcb` are automatically preserved on export.
6. **Libraries:** Prefer KiCad 10 standard libraries. If a custom symbol is needed, add it to `base/kbplan-locallib.pretty/kbplan-locallib.kicad_sym` and reference it as `kbplan-locallib:<SymbolName>`.

## Contributing a New Template

1. Copy an existing template folder under `mcu/<new-id>/` or `usb/<new-id>/`.
2. Rename its subsheet file (e.g. `mcu-<new-id>.kicad_sch`) and update `keyboard.kicad_sch`, `keyboard.kicad_pcb`, and `keyboard.kicad_pro` in KiCad 10.
3. Run KiCad ERC and DRC on your template project to ensure clean schematic/board integrity.
4. Register the new template in:
   - `kicad-templates/manifest.json`
   - `src/pcb/catalog.ts` (`ALL_MCU_TEMPLATES` / `MCU_TEMPLATE_CATALOG` or `ALL_USB_TEMPLATES` / `USB_TEMPLATE_CATALOG`)
   - `docs/kbplan-json-format.md` (if adding a new enum value to `pcbGen.mcuTemplate` or `pcbGen.usbTemplate`)
5. Regenerate the bundled assets:
   - Full sync (requires Git network access + local KiCad 10 installation):
     ```bash
     pnpm sync:pcb-assets
     ```
   - Templates-only sync (rebuilds `templates.json` and refreshes `previews.json` without needing KiCad standard library paths or re-cloning `MX_V2i.pretty`):
     ```bash
     pnpm sync:pcb-assets -- --templates-only
     ```
6. Run `pnpm test && pnpm build` to verify everything passes.
