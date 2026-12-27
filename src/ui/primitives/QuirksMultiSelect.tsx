import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { Portal } from "@solidjs/web";
import type { SwitchQuirkId } from "../../model/schema";
import type { SwitchQuirkDef } from "../../plate/types";
import { PhIcon } from "./PhIcon";

export interface QuirksMultiSelectProps {
  options: readonly SwitchQuirkDef[];
  applicableIds: ReadonlySet<SwitchQuirkId>;
  selectedIds: readonly SwitchQuirkId[];
  /** Quirk IDs present on some (but not all) keys in a multi-selection. */
  indeterminateIds?: ReadonlySet<SwitchQuirkId>;
  mixed?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  class?: string;
  onToggle: (id: SwitchQuirkId) => void;
}

const POPUP_WIDTH_PX = 320;
const VIEWPORT_MARGIN_PX = 8;

/**
 * Portaled, searchable multi-select dropdown for per-key Switch Quirks.
 * Renders matching applicable quirks normally at top and inapplicable quirks
 * greyed out below while keeping all quirks selectable.
 */
export function QuirksMultiSelect(props: QuirksMultiSelectProps) {
  const [open, setOpen] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const [pos, setPos] = createSignal<{ left: number; bottom: number }>({ left: 8, bottom: 8 });
  let triggerRef: HTMLButtonElement | undefined;
  let popupRef: HTMLDivElement | undefined;
  let searchRef: HTMLInputElement | undefined;

  const updatePosition = () => {
    if (!triggerRef) return;
    const rect = triggerRef.getBoundingClientRect();
    const maxLeft = Math.max(
      VIEWPORT_MARGIN_PX,
      window.innerWidth - POPUP_WIDTH_PX - VIEWPORT_MARGIN_PX,
    );
    const left = Math.max(VIEWPORT_MARGIN_PX, Math.min(maxLeft, rect.left));
    const bottom = Math.max(VIEWPORT_MARGIN_PX, window.innerHeight - rect.top + 6);
    setPos({ left, bottom });
  };

  createEffect(
    () => open(),
    (isOpen) => {
      if (!isOpen) {
        setQuery("");
        return;
      }
      updatePosition();
      queueMicrotask(() => searchRef?.focus());

      const onPointerDown = (e: PointerEvent) => {
        const target = e.target as Node;
        if (triggerRef?.contains(target) || popupRef?.contains(target)) return;
        setOpen(false);
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") setOpen(false);
      };
      const onReposition = () => updatePosition();

      window.addEventListener("pointerdown", onPointerDown);
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("resize", onReposition);
      window.addEventListener("scroll", onReposition, true);
      return () => {
        window.removeEventListener("pointerdown", onPointerDown);
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("resize", onReposition);
        window.removeEventListener("scroll", onReposition, true);
      };
    },
  );

  const selectedSet = createMemo(() => new Set(props.selectedIds));

  const filteredGroups = createMemo(() => {
    const q = query().trim().toLowerCase();
    const matches = props.options.filter((opt) => {
      if (!q) return true;
      return (
        opt.title.toLowerCase().includes(q) ||
        opt.id.toLowerCase().includes(q) ||
        opt.description.toLowerCase().includes(q)
      );
    });
    const applicable = matches.filter((opt) => props.applicableIds.has(opt.id));
    const inapplicable = matches.filter((opt) => !props.applicableIds.has(opt.id));
    return { applicable, inapplicable, total: matches.length };
  });

  const triggerLabel = createMemo(() => {
    if (props.mixed) return "Mixed";
    if (props.selectedIds.length === 0) return "None";
    if (props.selectedIds.length === 1) {
      const def = props.options.find((o) => o.id === props.selectedIds[0]);
      return def ? def.title : props.selectedIds[0]!;
    }
    return `${props.selectedIds.length} quirks selected`;
  });

  const renderRow = (opt: SwitchQuirkDef, isApplicable: boolean) => {
    const isChecked = () => selectedSet().has(opt.id);
    const isIndet = () => props.indeterminateIds?.has(opt.id) ?? false;
    return (
      <button
        type="button"
        onClick={() => props.onToggle(opt.id)}
        class={`flex w-full items-start gap-2 rounded-[4px] px-2 py-1.5 text-left transition-colors hover:bg-panel-hover ${
          isApplicable ? "text-text" : "text-text-muted/70"
        }`}
      >
        <span
          class={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border text-[10px] ${
            isChecked() || isIndet()
              ? "border-control-active bg-control-active text-control-active-fg"
              : "border-border-strong bg-input"
          }`}
        >
          <Show when={isChecked()}>
            <PhIcon name="check" size={10} />
          </Show>
          <Show when={!isChecked() && isIndet()}>—</Show>
        </span>
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="flex items-center justify-between gap-2 text-xs font-medium leading-tight">
            <span class="truncate">{opt.title}</span>
            <span class="shrink-0 font-mono text-[9px] text-text-muted">{opt.id}</span>
          </span>
          <span class="mt-0.5 text-[10px] leading-snug text-text-muted">{opt.description}</span>
        </span>
      </button>
    );
  };

  return (
    <div
      class={`relative inline-flex ${props.class ?? ""}`}
      title={props.disabled && props.disabledReason ? props.disabledReason : undefined}
    >
      <button
        ref={triggerRef}
        type="button"
        disabled={props.disabled}
        onClick={() => setOpen((o) => !o)}
        class={`flex h-[26px] w-full items-center justify-between gap-2 rounded-[4px] border px-2 text-left text-xs transition-colors focus:border-selection focus:outline-none disabled:cursor-not-allowed disabled:border-transparent disabled:bg-control-disabled disabled:text-text-disabled ${
          open()
            ? "border-selection bg-input text-text"
            : "border-border bg-input text-text hover:border-border-strong hover:bg-input-hover"
        }`}
      >
        <span
          class={`truncate ${
            props.mixed || props.selectedIds.length === 0 ? "text-text-muted" : "text-text"
          }`}
        >
          {triggerLabel()}
        </span>
        <PhIcon
          name="caret-down"
          size={12}
          class={`shrink-0 text-text-muted transition-transform ${open() ? "rotate-180" : ""}`}
        />
      </button>

      <Show when={open() && !props.disabled}>
        <Portal>
          <div
            ref={popupRef}
            data-plate-popover-portal=""
            style={{
              left: `${pos().left}px`,
              bottom: `${pos().bottom}px`,
              width: `${POPUP_WIDTH_PX}px`,
            }}
            class="fixed z-50 flex flex-col rounded-[6px] border border-border-strong bg-panel-elevated p-2 text-text shadow-2xl"
          >
            <div class="relative mb-1.5">
              <PhIcon
                name="magnifying-glass"
                size={13}
                class="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-text-muted"
              />
              <input
                ref={searchRef}
                type="text"
                value={query()}
                onInput={(e) => setQuery(e.currentTarget.value)}
                placeholder="Search switch quirks..."
                class="h-7 w-full rounded-[4px] border border-border bg-input pl-7 pr-2 text-xs text-text placeholder:text-text-muted focus:border-selection focus:outline-none"
              />
            </div>

            <div class="flex max-h-64 flex-col gap-1 overflow-y-auto pr-0.5">
              <Show
                when={filteredGroups().total > 0}
                fallback={
                  <div class="px-2 py-4 text-center text-[11px] text-text-muted">
                    {props.options.length === 0
                      ? "No switch quirks available."
                      : "No matching quirks."}
                  </div>
                }
              >
                <Show when={filteredGroups().applicable.length > 0}>
                  <div class="px-2 pt-0.5 text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                    Applicable to key
                  </div>
                  <For each={filteredGroups().applicable}>
                    {(opt) => renderRow(opt, true)}
                  </For>
                </Show>

                <Show when={filteredGroups().inapplicable.length > 0}>
                  <div
                    class={`px-2 text-[10px] font-semibold uppercase tracking-wide text-text-muted/75 ${
                      filteredGroups().applicable.length > 0
                        ? "mt-1 border-t border-border pt-1.5"
                        : "pt-0.5"
                    }`}
                  >
                    Other quirks (inactive for current key size/switch)
                  </div>
                  <For each={filteredGroups().inapplicable}>
                    {(opt) => renderRow(opt, false)}
                  </For>
                </Show>
              </Show>
            </div>
          </div>
        </Portal>
      </Show>
    </div>
  );
}
