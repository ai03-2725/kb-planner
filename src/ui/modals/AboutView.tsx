import { createSignal, For, Show } from "solid-js";
import { LICENSE_TEXTS, THIRD_PARTY_LICENSES } from "../../data/thirdPartyLicenses";
import { PhIcon } from "../primitives/PhIcon";

export function AboutView() {
  const [licensesOpen, setLicensesOpen] = createSignal(false);
  const [expandedLicenseText, setExpandedLicenseText] = createSignal<
    "MIT" | "Apache-2.0" | "OFL-1.1" | null
  >(null);

  return (
    <div class="flex-1 overflow-y-auto bg-toolbar p-6">
      <div class="mx-auto flex max-w-3xl flex-col gap-5">
        {/* Overview Card */}
        <section class="rounded-[6px] border border-border bg-panel p-5">
          <div class="flex items-center gap-2.5">
            <h1 class="text-base font-semibold text-text">Keyboard Planner</h1>
            <span class="rounded-[4px] border border-border bg-input px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
              ai03-kb-planner • schema v1
            </span>
          </div>

          <p class="mt-3 text-xs leading-relaxed text-text-muted">
            Keyboard Planner is a modern, precision-focused visual editor for designing mechanical
            and low-profile computer keyboard layouts. Built as an exact CAD-minded alternative to
            legacy layout editors, it separates unit bounding boxes from physical keycap and keytop
            dimensions, supports nested rotated groups with per-group keypitches, and computes
            real-world keycap clearances using arbitrary-precision decimal arithmetic.
          </p>

          <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div class="rounded-[4px] border border-border bg-panel-elevated p-3">
              <div class="text-xs font-semibold text-text">Exact Geometry</div>
              <p class="mt-1 text-[11px] leading-snug text-text-muted">
                30-digit decimal math, rigid non-square pitch rotations, union-before-inset L-shaped
                and stepped keys, and configurable outer/inner fillets.
              </p>
            </div>
            <div class="rounded-[4px] border border-border bg-panel-elevated p-3">
              <div class="text-xs font-semibold text-text">Real Clearance Checks</div>
              <p class="mt-1 text-[11px] leading-snug text-text-muted">
                Unit overlap and keycap minimum-clearance detection with millimeter witness readouts
                and live clearance alerts during Move mode.
              </p>
            </div>
            <div class="rounded-[4px] border border-border bg-panel-elevated p-3">
              <div class="text-xs font-semibold text-text">Local-First &amp; Portable</div>
              <p class="mt-1 text-[11px] leading-snug text-text-muted">
                Runs entirely in your browser with automatic localStorage saves, KLE JSON import,
                true-scale 1:1 tiled PDFs, outlined SVGs, and PNG/WebP/AVIF exports.
              </p>
            </div>
          </div>
        </section>

        {/* Keyboard Shortcuts Quick Reference */}
        <section class="rounded-[6px] border border-border bg-panel p-5">
          <h2 class="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Keyboard Shortcuts
          </h2>
          <div class="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs sm:grid-cols-3">
            {[
              ["M", "Move mode (auto-anchor snap)"],
              ["Shift (in Move)", "Disable snap (free-form)"],
              ["Arrow Keys", "Nudge by step (Shift=1U, Alt=Fine)"],
              ["Ctrl/Cmd + A", "Select all in active group"],
              ["R / Shift + R", "Rotate selected items CW / CCW"],
              ["Ctrl/Cmd + G", "Group selected items"],
              ["Ctrl/Cmd + Shift + G", "Ungroup selected subgroup"],
              ["Enter / Double-Click", "Enter subgroup isolation"],
              ["Esc", "Cancel Move / Leave group"],
              ["Ctrl/Cmd + Z / Y", "Undo / Redo"],
              ["Ctrl/Cmd + C / V / D", "Copy / Paste / Duplicate"],
              ["Space + Drag / Middle", "Pan canvas"],
              ["Scroll Wheel", "Zoom toward cursor"],
              ["Drag L→R / R→L", "Enclosed / Crossing marquee"],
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
                {THIRD_PARTY_LICENSES.length} third-party libraries and bundled fonts used in this
                application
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
                          <span class="font-mono text-[10px] text-text-muted">v{pkg.version}</span>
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
                  {(["MIT", "Apache-2.0", "OFL-1.1"] as const).map((lic) => (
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
