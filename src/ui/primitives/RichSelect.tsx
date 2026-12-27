import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { Portal } from "@solidjs/web";
import { PhIcon } from "./PhIcon";

export interface RichSelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  badge?: string;
}

export interface RichSelectProps<T extends string = string> {
  value: T | undefined;
  options: readonly RichSelectOption<T>[];
  mixed?: boolean;
  inherited?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  preferredDirection?: "up" | "down";
  minPopupWidthPx?: number;
  class?: string;
  onChange: (value: T) => void;
}

const VIEWPORT_MARGIN_PX = 8;
const DEFAULT_MIN_POPUP_WIDTH_PX = 296;
const ESTIMATED_POPUP_HEIGHT_PX = 240;

/**
 * Portaled multi-line single-select dropdown displaying each option's title,
 * optional badge, and explanatory description. Automatically flips above/below
 * the trigger so it never clips inside scrollable panes or near viewport edges.
 */
export function RichSelect<T extends string = string>(props: RichSelectProps<T>) {
  const [open, setOpen] = createSignal(false);
  const [pos, setPos] = createSignal<{
    left: number;
    top?: number;
    bottom?: number;
    width: number;
  }>({ left: 8, bottom: 8, width: DEFAULT_MIN_POPUP_WIDTH_PX });

  let triggerRef: HTMLButtonElement | undefined;
  let popupRef: HTMLDivElement | undefined;

  const updatePosition = () => {
    if (!triggerRef) return;
    const rect = triggerRef.getBoundingClientRect();
    const minWidth = props.minPopupWidthPx ?? DEFAULT_MIN_POPUP_WIDTH_PX;
    const width = Math.min(
      window.innerWidth - VIEWPORT_MARGIN_PX * 2,
      Math.max(rect.width, minWidth),
    );
    const maxLeft = Math.max(VIEWPORT_MARGIN_PX, window.innerWidth - width - VIEWPORT_MARGIN_PX);
    const left = Math.max(VIEWPORT_MARGIN_PX, Math.min(maxLeft, rect.left));

    const spaceAbove = rect.top - VIEWPORT_MARGIN_PX;
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN_PX;
    const preferUp = props.preferredDirection === "up";
    const openUp = preferUp
      ? spaceAbove >= ESTIMATED_POPUP_HEIGHT_PX || spaceAbove >= spaceBelow
      : spaceBelow < ESTIMATED_POPUP_HEIGHT_PX && spaceAbove > spaceBelow;

    if (openUp) {
      setPos({
        left,
        bottom: Math.max(VIEWPORT_MARGIN_PX, window.innerHeight - rect.top + 6),
        width,
      });
    } else {
      setPos({
        left,
        top: Math.max(VIEWPORT_MARGIN_PX, rect.bottom + 6),
        width,
      });
    }
  };

  createEffect(
    () => open(),
    (isOpen) => {
      if (!isOpen) return;
      updatePosition();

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

  const selectedOption = createMemo(() => {
    if (props.mixed || props.value === undefined) return undefined;
    return props.options.find((opt) => opt.value === props.value);
  });

  const triggerLabel = createMemo(() => {
    if (props.mixed) return "Mixed";
    return selectedOption()?.label ?? props.value ?? "";
  });

  return (
    <div
      class={`relative inline-flex ${props.class ?? ""}`}
      title={props.disabled && props.disabledReason ? props.disabledReason : undefined}
    >
      <button
        ref={triggerRef}
        type="button"
        disabled={props.disabled}
        aria-haspopup="listbox"
        aria-expanded={open() ? "true" : "false"}
        onClick={() => setOpen((o) => !o)}
        class={`flex h-[26px] w-full items-center justify-between gap-2 rounded-[4px] border px-2 text-left text-xs font-medium transition-colors focus:border-selection focus:outline-none disabled:cursor-not-allowed disabled:border-transparent disabled:bg-control-disabled disabled:text-text-disabled ${
          open()
            ? "border-selection bg-input"
            : "border-border bg-input hover:border-border-strong hover:bg-input-hover"
        } ${props.inherited ? "italic text-text-inherited" : "text-text"}`}
      >
        <span class={`truncate ${props.mixed ? "text-text-muted" : ""}`}>{triggerLabel()}</span>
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
            role="listbox"
            data-plate-popover-portal=""
            style={{
              left: `${pos().left}px`,
              ...(pos().top !== undefined ? { top: `${pos().top}px` } : {}),
              ...(pos().bottom !== undefined ? { bottom: `${pos().bottom}px` } : {}),
              width: `${pos().width}px`,
            }}
            class="fixed z-50 flex max-h-72 flex-col gap-0.5 overflow-y-auto rounded-[6px] border border-border-strong bg-panel-elevated p-1.5 text-text shadow-2xl"
          >
            <For each={props.options} keyed={(opt) => opt.value}>
              {(opt) => {
                const isSelected = () => !props.mixed && props.value === opt().value;
                return (
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected() ? "true" : "false"}
                    onClick={() => {
                      props.onChange(opt().value);
                      setOpen(false);
                    }}
                    class={`flex w-full items-start gap-2 rounded-[4px] px-2 py-1.5 text-left transition-colors ${
                      isSelected()
                        ? "bg-panel-hover text-text"
                        : "text-text hover:bg-panel-hover/70"
                    }`}
                  >
                    <span class="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center text-accent">
                      <Show when={isSelected()}>
                        <PhIcon name="check" size={13} />
                      </Show>
                    </span>
                    <span class="flex min-w-0 flex-1 flex-col">
                      <span class="flex items-center justify-between gap-2 text-xs font-medium leading-tight">
                        <span class="truncate">{opt().label}</span>
                        <Show when={opt().badge}>
                          <span class="shrink-0 rounded bg-control px-1 py-px text-[9px] font-medium text-text-muted">
                            {opt().badge}
                          </span>
                        </Show>
                      </span>
                      <Show when={opt().description}>
                        <span class="mt-0.5 text-[10px] leading-snug text-text-muted">
                          {opt().description}
                        </span>
                      </Show>
                    </span>
                  </button>
                );
              }}
            </For>
          </div>
        </Portal>
      </Show>
    </div>
  );
}
