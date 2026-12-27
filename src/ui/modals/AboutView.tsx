import { createSignal, For, Show } from "solid-js";
import { LICENSE_TEXTS, THIRD_PARTY_LICENSES } from "../../data/thirdPartyLicenses";
import { PhIcon } from "../primitives/PhIcon";

export function AboutView() {
  const [licensesOpen, setLicensesOpen] = createSignal(false);
  const [expandedLicenseText, setExpandedLicenseText] = createSignal<
    "MIT" | "Apache-2.0" | "OFL-1.1" | "BSL-1.0" | null
  >(null);

  return (
    <div class="flex-1 overflow-y-auto bg-toolbar p-6">
      <div class="mx-auto flex max-w-3xl flex-col gap-5">
        {/* Overview Card */}
        <section class="rounded-[6px] border border-border bg-panel p-5">
          <div class="flex items-center gap-3">
            <div class="flex flex-row items-center gap-1.25">
              <h1 class="text-base font-semibold text-text">Keyboard Planner</h1>
              <p class="text-[12px]">by ai03</p>
            </div>
            <span class="rounded-[4px] border border-border bg-input px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
              ai03-kb-planner • schema v1
            </span>
          </div>

          <p class="mt-3 text-xs leading-relaxed text-text-muted">
            Keyboard Planner is a modern keyboard layout design suite with designers in mind, incorporating the features I wished I had for the past decade. <br/>
            With group nesting, per-group keypitch, free move with auto-snap, and real-time keycap clearance checks, Keyboard Planner allows you to quickly fit together numerous keys without strain - then lets you to break free from the grid for layouts the world has yet to see.
          </p>

          <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div class="rounded-[4px] border border-border bg-panel-elevated p-3">
              <div class="text-xs font-semibold text-text">Exacting Geometry</div>
              <p class="mt-1 text-[11px] leading-snug text-text-muted">
                Keyboard Planner calculates and stores 30-digit decimal math, ensuring that everything from positions to rotations are exactly as you intend them to be.<br/>
              </p>
            </div>
            <div class="rounded-[4px] border border-border bg-panel-elevated p-3">
              <div class="text-xs font-semibold text-text">True Clearance Checks</div>
              <p class="mt-1 text-[11px] leading-snug text-text-muted">
                Unit bounds and individual keycaps are tracked separately for real-time clearance and overlap detection. <br/>
                Keycap shapes can be defined per-group and per-key to match your real-world samples.
              </p>
            </div>
            <div class="rounded-[4px] border border-border bg-panel-elevated p-3">
              <div class="text-xs font-semibold text-text">Local and Portable</div>
              <p class="mt-1 text-[11px] leading-snug text-text-muted">
                Runs entirely in your browser with automatic saves to browser storage. <br/>
                Import KLE JSONs when needed, output 1:1 prints and high-resolution images when desired.
              </p>
            </div>
          </div>
        </section>

        {/* Keyboard Shortcuts Quick Reference */}
        <section class="rounded-[6px] border border-border bg-panel p-5">
          <h2 class="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Keyboard Shortcuts (Key Layout Editor)
          </h2>
          <div class="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs sm:grid-cols-3">
            {[
              ["M", "Move mode (auto-anchor snap)"],
              ["Shift (in Move)", "Disable snap (free-form)"],
              ["Arrow Keys", "Nudge keys"],
              ["Alt + Arrows", "Nudge by fine step"],
              ["Ctrl/Cmd + Arrows", "Nudge by 1U step"],
              ["Shift + Arrows", "Resize keys"],
              ["Shift + Alt + Arrows", "Fine step resize"],
              ["Ctrl/Cmd + A", "Select all in active group"],
              ["R", "Rotate items clockwise"],
              ["Shift + R", "Rotate items counterclockwise"],
              ["Ctrl/Cmd + G", "Group selected"],
              ["Ctrl/Cmd + Shift + G", "Ungroup selected"],
              ["Enter / Double-Click", "Enter group"],
              ["Esc", "Cancel Move / Leave group"],
              ["Ctrl/Cmd + Z / Y", "Undo / Redo"],
              ["Ctrl/Cmd + C / V", "Copy / Paste"],
              ["Ctrl/Cmd + D", "Duplicate"],
              ["Space + Drag / Middle", "Pan canvas"],
              ["Scroll Wheel", "Zoom toward cursor"],
              ["Drag L→R", "Enclosed select"],
              ["Drag R→L", "Crossing select"],
            ].map(([keys, desc]) => (
              <div class="flex items-baseline justify-between gap-2 border-b border-border/60 py-1">
                <kbd class="shrink-0 rounded-[4px] border border-border bg-input px-1.5 py-0.5 font-mono text-[10px] text-text">
                  {keys}
                </kbd>
                <span class="truncate text-[11px] text-text-muted">{desc}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Plate Generator Credits */}
        <section class="rounded-[6px] border border-border bg-panel p-5">
          <h2 class="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Plate Generator V3 Credits
          </h2>

          <div class="mt-3 space-y-3 text-xs leading-relaxed text-text-muted">
            <p>
              The plate generator in this tool builds upon the{" "}
              <a
                href="https://kbplate.ai03.com"
                target="_blank"
                rel="noreferrer"
                class="text-accent hover:underline"
              >
                previous second generation ai03 plate generator
              </a>,{" "}
              adding new switch/stabilizers and improving functionality.<br/>
              A huge thanks to those who have made the journey possible:
            </p>

            <div>
              <ul class="mt-1.5 list-disc space-y-0.5 pl-4">
                <li>Contributors to the <a class="text-accent hover:underline" href="https://github.com/ai03-2725/another-keyboard-builder">first generation plate generator</a>{" "}
                  - <a class="text-accent hover:underline" href="https://github.com/huygn">huygn</a>,{" "}
                  <a class="text-accent hover:underline" href="https://github.com/jrhe">jrhe</a>,{" "}
                  <a class="text-accent hover:underline" href="https://github.com/fcoury">fcoury</a>,{" "}
                  <a class="text-accent hover:underline" href="https://www.instagram.com/amtra5keyboards/">Amtra5</a>,{" "}
                  <a class="text-accent hover:underline" href="https://github.com/MxBlu">Mxblue</a>,{" "}
                  <a class="text-accent hover:underline" href="https://github.com/nooges">Bakingpy</a> (<a class="text-accent hover:underline" href="https://keeb.io">Keebio</a>),{" "}
                  Senter,{" "} {/* Could not find links to accredit properly - please reach out and I'll fix */}
                  <a class="text-accent hover:underline" href="https://www.instagram.com/pwner_/">Pwner</a> (<a class="text-accent hover:underline" href="https://ionkeyboards.com">Ion Keyboards</a>),{" "}
                  Kevinplus (<a class="text-accent hover:underline" href="https://typeplus.com">TypePlus</a>)
                </li>
                <li>Contributors to the <a class="text-accent hover:underline" href="https://github.com/ai03-2725/yet-another-keyboard-builder">second generation plate generator</a>{" "}
                  - <a class="text-accent hover:underline" href="https://github.com/AlexD97">AlexD97</a>,{" "}
                  <a class="text-accent hover:underline" href="https://github.com/jridgewell">jridgewell</a>,{" "}
                  <a class="text-accent hover:underline" href="https://github.com/silvinor">silvinor</a>,{" "}
                </li>
                <li><a class="text-accent hover:underline" href="https://github.com/keebio/Keebio-Parts.pretty">Keebio's KiCad Library</a> for Choc V1 stabilizer dimensions</li>
                <li><a class="text-accent hover:underline" href="https://github.com/Salicylic-acid3/KiCAD_FootPrint">Salicylic_acid3's KiCad Library</a> for Choc V2 stabilizer dimensions</li>
                <li><a class="text-accent hover:underline" href="https://github.com/keebio/kb-plategen">Keebio Plate Generator</a> for Choc V2 stabilizer dimensions</li>
                <li><a class="text-accent hover:underline" href="https://green-keys.info/en/japan-layout-alliance/">JLA</a> for 4.25/4.5U spacebar spec</li>
                <li>TheInverseKey (<a class="text-accent hover:underline" href="https://vintkeys.ca/">Vintkeys</a>, <a class="text-accent hover:underline" href="https://wiki.vintkeys.ca">Wiki</a>), <a class="text-accent hover:underline" href="https://github.com/engicoder">Engicoder</a>, <a class="text-accent hover:underline" href="https://www.youtube.com/@mcmaxmcmc">mcmaxmcmc</a>, and many others for Hi-Tek 725 information (partially derived from the <a class="text-accent hover:underline" href="https://github.com/ai03-2725/Celestine">Celestine</a> project)</li>
                
              </ul>
            </div>
          </div>
        </section>

        {/* Collapsible Third-Party Licenses Dropdown */}
        <section class="overflow-hidden rounded-[6px] border border-border bg-panel">
          <button
            type="button"
            onClick={() => setLicensesOpen((o) => !o)}
            class="flex w-full items-center justify-between px-5 py-3.5 text-left transition-colors hover:bg-panel-hover"
          >
            <div>
              <h2 class="text-sm font-semibold text-text">Third-Party Open-Source Licenses</h2>
              <p class="mt-0.5 text-[11px] text-text-muted">
                {THIRD_PARTY_LICENSES.length} third-party libraries, bundled fonts, and references
                used in this application
              </p>
            </div>
            <span class="inline-flex items-center gap-1 rounded-[4px] border border-border bg-input px-2 py-1 text-xs font-medium text-text">
              <span>{licensesOpen() ? "Hide" : "Show"}</span>
              <PhIcon
                name="caret-down"
                size={13}
                class={`transition-transform ${licensesOpen() ? "rotate-180" : ""}`}
              />
            </span>
          </button>

          <Show when={licensesOpen()}>
            <div class="border-t border-border px-5 py-4">
              <div class="flex flex-col divide-y divide-border/70">
                <For each={THIRD_PARTY_LICENSES}>
                  {(pkg) => (
                    <div class="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex items-center gap-2">
                          <span class="text-xs font-semibold text-text">{pkg.name}</span>
                          <Show when={pkg.version}>
                            {(ver) => (
                              <span class="font-mono text-[10px] text-text-muted">v{ver()}</span>
                            )}
                          </Show>
                          <span class="rounded-[4px] border border-border bg-control px-1.5 py-px text-[10px] text-text-muted">
                            {pkg.category}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLicenseText((curr) =>
                              curr === pkg.license ? null : pkg.license,
                            )
                          }
                          class="rounded-[4px] border border-border bg-input px-2 py-0.5 font-mono text-[10px] text-accent hover:border-border-strong"
                          title="Click to view license text below"
                        >
                          {pkg.license}
                        </button>
                      </div>
                      <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
                        <span>{pkg.author}</span>
                        <a
                          href={pkg.url}
                          target="_blank"
                          rel="noreferrer"
                          class="text-accent hover:underline"
                        >
                          {pkg.url}
                        </a>
                      </div>
                      <Show when={pkg.notes}>
                        <p class="text-[11px] text-text-muted/85">{pkg.notes}</p>
                      </Show>
                    </div>
                  )}
                </For>
              </div>

              {/* Full License Text Viewer */}
              <div class="mt-4 border-t border-border pt-4">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-[11px] font-medium text-text-muted">View full license text:</span>
                  {(["MIT", "Apache-2.0", "BSL-1.0", "OFL-1.1"] as const).map((lic) => (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedLicenseText((curr) => (curr === lic ? null : lic))
                      }
                      class={`rounded-[4px] border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                        expandedLicenseText() === lic
                          ? "border-control-active bg-control-active text-control-active-fg"
                          : "border-border bg-input text-text-muted hover:border-border-strong hover:text-text"
                      }`}
                    >
                      {lic}
                    </button>
                  ))}
                </div>

                <Show when={expandedLicenseText()}>
                  {(lic) => (
                    <pre class="mt-3 max-h-64 overflow-auto rounded-[4px] border border-border bg-panel-elevated p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-text-muted">
                      {LICENSE_TEXTS[lic()]}
                    </pre>
                  )}
                </Show>
              </div>
            </div>
          </Show>
        </section>
      </div>
    </div>
  );
}
