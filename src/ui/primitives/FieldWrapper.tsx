import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { Portal, type JSX } from "@solidjs/web";
import { PhIcon } from "./PhIcon";

const HELP_TOOLTIP_DELAY_MS = 100;
const VIEWPORT_MARGIN = 8;

export interface HelpTooltipProps {
  text: string;
}

export function HelpTooltip(props: HelpTooltipProps) {
  const [open, setOpen] = createSignal(false);
  const [coords, setCoords] = createSignal<{ top: number; left: number } | null>(null);
  let triggerRef: HTMLButtonElement | undefined;
  let tipRef: HTMLDivElement | undefined;
  let hoverTimer: number | undefined;

  const clearHoverTimer = () => {
    if (hoverTimer !== undefined) {
      window.clearTimeout(hoverTimer);
      hoverTimer = undefined;
    }
  };

  onSettled(() => () => clearHoverTimer());

  const updatePosition = () => {
    if (!triggerRef || !tipRef) return;
    const rect = triggerRef.getBoundingClientRect();
    const tipW = tipRef.offsetWidth;
    const tipH = tipRef.offsetHeight;

    let left = rect.left + rect.width / 2 - tipW / 2;
    left = Math.max(VIEWPORT_MARGIN, Math.min(window.innerWidth - tipW - VIEWPORT_MARGIN, left));

    let top = rect.top - tipH - 6;
    if (top < VIEWPORT_MARGIN) {
      top = Math.min(window.innerHeight - tipH - VIEWPORT_MARGIN, rect.bottom + 6);
    }

    setCoords({ top, left });
  };

  createEffect(
    () => ({ isOpen: open(), text: props.text }),
    ({ isOpen }) => {
      if (!isOpen) {
        setCoords(null);
        return;
      }

      const rafId = requestAnimationFrame(updatePosition);
      updatePosition();

      const onScroll = () => {
        clearHoverTimer();
        setOpen(false);
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          clearHoverTimer();
          setOpen(false);
        }
      };

      window.addEventListener("resize", updatePosition);
      window.addEventListener("scroll", onScroll, true);
      window.addEventListener("keydown", onKeyDown);
      return () => {
        cancelAnimationFrame(rafId);
        window.removeEventListener("resize", updatePosition);
        window.removeEventListener("scroll", onScroll, true);
        window.removeEventListener("keydown", onKeyDown);
      };
    },
  );

  const scheduleOpen = () => {
    clearHoverTimer();
    hoverTimer = window.setTimeout(() => {
      hoverTimer = undefined;
      setOpen(true);
    }, HELP_TOOLTIP_DELAY_MS);
  };

  const closeNow = () => {
    clearHoverTimer();
    setOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        class="inline-flex shrink-0 cursor-help items-center border-0 bg-transparent p-0 text-text-muted/80 hover:text-text focus-visible:text-text focus-visible:outline-none"
        aria-label={props.text}
        onPointerEnter={scheduleOpen}
        onPointerLeave={closeNow}
        onFocus={() => {
          clearHoverTimer();
          setOpen(true);
        }}
        onBlur={closeNow}
      >
        <PhIcon name="question" size={12} />
      </button>
      <Show when={open()}>
        <Portal>
          <div
            ref={tipRef}
            role="tooltip"
            style={{
              top: `${coords()?.top ?? -9999}px`,
              left: `${coords()?.left ?? -9999}px`,
              opacity: coords() ? "1" : "0",
            }}
            class="pointer-events-none fixed z-50 max-w-64 rounded-md border border-border-strong bg-panel-elevated px-2.5 py-1.5 text-[11px] leading-snug text-text shadow-xl"
          >
            {props.text}
          </div>
        </Portal>
      </Show>
    </>
  );
}

export interface FieldWrapperProps {
  label: string;
  helpTooltip?: string;
  inherited?: boolean;
  inheritedFromLabel?: string | null;
  canRevert?: boolean;
  onRevert?: () => void;
  revertTitle?: string;
  disabled?: boolean;
  disabledReason?: string;
  class?: string;
  children: JSX.Element;
}

export function FieldWrapper(props: FieldWrapperProps) {
  return (
    <div
      class={`flex flex-col gap-1 ${props.disabled ? "opacity-60" : ""} ${props.class ?? ""}`}
      title={props.disabled && props.disabledReason ? props.disabledReason : undefined}
    >
      <div class="flex items-center justify-between gap-1.5">
        <div class="flex min-w-0 items-center gap-1">
          <span class="truncate text-[11px] font-medium text-text-muted">{props.label}</span>
          <Show when={props.helpTooltip}>
            {(text) => <HelpTooltip text={text()} />}
          </Show>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <Show when={props.inherited}>
            <span
              title={
                props.inheritedFromLabel
                  ? `Inherited from "${props.inheritedFromLabel}"`
                  : "Inherited from parent group"
              }
              class="max-w-36 truncate rounded bg-control px-1 py-px text-[9px] font-medium italic text-text-inherited"
            >
              {props.inheritedFromLabel ? `from "${props.inheritedFromLabel}"` : "Inherited"}
            </span>
          </Show>
          <Show when={props.canRevert && props.onRevert && !props.disabled}>
            <button
              type="button"
              title={props.revertTitle ?? "Reset to inherited value"}
              onClick={() => props.onRevert?.()}
              class="rounded px-1 py-px text-[10px] font-medium text-accent hover:bg-panel-hover hover:underline"
            >
              Reset
            </button>
          </Show>
        </div>
      </div>
      {props.children}
    </div>
  );
}
