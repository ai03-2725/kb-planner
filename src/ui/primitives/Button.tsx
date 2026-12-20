import { createEffect, createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { PhIcon, type PhIconName } from "./PhIcon";

export type ButtonVariant = "default" | "toolbar" | "primary" | "ghost" | "danger";
export type ButtonSize = "xs" | "sm" | "md";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  default:
    "border border-border bg-control text-text hover:bg-control-hover hover:border-border-strong active:bg-control-pressed disabled:border-transparent disabled:bg-control-disabled disabled:text-text-disabled",
  toolbar:
    "border border-border bg-input text-text hover:bg-input-hover hover:border-border-strong active:bg-input-pressed disabled:border-transparent disabled:bg-control-disabled disabled:text-text-disabled",
  primary:
    "border border-control-active bg-control-active text-control-active-fg hover:opacity-90 active:opacity-80 disabled:border-transparent disabled:bg-control-disabled disabled:text-text-disabled",
  ghost:
    "border border-transparent bg-transparent text-text-muted hover:bg-panel-hover hover:text-text active:bg-control-pressed disabled:text-text-disabled",
  danger:
    "border border-danger-border bg-danger-bg text-danger-fg hover:brightness-95 active:brightness-90 disabled:border-transparent disabled:bg-control-disabled disabled:text-text-disabled",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: "h-6 px-2 text-[11px] gap-1",
  sm: "h-[26px] px-2 text-xs gap-1.5",
  md: "h-8 px-3 text-xs gap-2",
};

export interface ButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
  /** Use accent tint for canvas overlays so toggled states remain distinct over dark canvas */
  canvasAccent?: boolean;
  disabled?: boolean;
  title?: string;
  class?: string;
  type?: "button" | "submit" | "reset";
  onClick?: (e: MouseEvent) => void;
  children: JSX.Element;
}

export function Button(props: ButtonProps) {
  const variant = () => props.variant ?? "default";
  const size = () => props.size ?? "sm";

  const activeCls = () => {
    if (!props.active) return "";
    if (props.canvasAccent) {
      return "!border-selection !bg-selection/20 !text-text";
    }
    return "!border-control-active !bg-control-active !text-control-active-fg";
  };

  return (
    <button
      type={props.type ?? "button"}
      disabled={props.disabled}
      title={props.title}
      onClick={(e) => props.onClick?.(e)}
      class={`inline-flex shrink-0 items-center justify-center rounded-[4px] font-medium transition-colors select-none focus:outline-none focus-visible:ring-1 focus-visible:ring-selection disabled:cursor-not-allowed ${VARIANT_CLASSES[variant()]} ${SIZE_CLASSES[size()]} ${activeCls()} ${props.class ?? ""}`}
    >
      {props.children}
    </button>
  );
}

export interface SplitButtonOption {
  id: string;
  label: string;
  icon?: PhIconName;
  description?: string;
  onSelect: () => void;
}

export interface SplitButtonProps {
  label: string;
  icon?: PhIconName;
  title?: string;
  variant?: "default" | "toolbar";
  fullWidth?: boolean;
  align?: "left" | "right";
  disabled?: boolean;
  onClick: () => void;
  options: readonly SplitButtonOption[];
}

export function SplitButton(props: SplitButtonProps) {
  const [open, setOpen] = createSignal(false);
  let containerRef: HTMLDivElement | undefined;

  createEffect(
    () => open(),
    (isOpen) => {
      if (!isOpen) return;
      const onPointerDown = (e: PointerEvent) => {
        if (containerRef && !containerRef.contains(e.target as Node)) {
          setOpen(false);
        }
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") setOpen(false);
      };
      window.addEventListener("pointerdown", onPointerDown);
      window.addEventListener("keydown", onKeyDown);
      return () => {
        window.removeEventListener("pointerdown", onPointerDown);
        window.removeEventListener("keydown", onKeyDown);
      };
    },
  );

  const bgRest = () => (props.variant === "toolbar" ? "bg-input" : "bg-control");
  const bgHover = () =>
    props.variant === "toolbar"
      ? "hover:bg-input-hover active:bg-input-pressed"
      : "hover:bg-control-hover active:bg-control-pressed";

  return (
    <div
      ref={containerRef}
      class={`relative inline-flex shrink-0 ${props.fullWidth ? "w-full" : ""}`}
    >
      <div
        class={`inline-flex h-[26px] overflow-hidden rounded-[4px] border transition-colors ${
          props.fullWidth ? "w-full" : ""
        } ${
          props.disabled
            ? "border-transparent bg-control-disabled text-text-disabled"
            : `border-border ${bgRest()} text-text hover:border-border-strong`
        }`}
      >
        <button
          type="button"
          disabled={props.disabled}
          title={props.title}
          onClick={() => props.onClick()}
          class={`inline-flex min-w-0 flex-1 items-center gap-1.5 px-2 text-xs font-medium transition-colors select-none focus:outline-none disabled:cursor-not-allowed ${
            props.disabled ? "" : bgHover()
          }`}
        >
          <Show when={props.icon}>
            {(ic) => <PhIcon name={ic()} size={15} />}
          </Show>
          <span class="truncate">{props.label}</span>
        </button>
        <button
          type="button"
          disabled={props.disabled}
          aria-label={`${props.label} options`}
          onClick={() => setOpen((o) => !o)}
          class={`inline-flex w-[26px] shrink-0 items-center justify-center border-l transition-colors focus:outline-none disabled:cursor-not-allowed ${
            props.disabled
              ? "border-transparent"
              : open()
                ? "border-control-active bg-control-active text-control-active-fg"
                : `border-border ${bgHover()}`
          }`}
        >
          <PhIcon name="caret-down" size={13} />
        </button>
      </div>

      <Show when={open()}>
        <div
          class={`absolute top-full z-50 mt-1 min-w-44 rounded-[6px] border border-border-strong bg-panel-elevated py-1 shadow-xl ${
            props.align === "left" ? "left-0" : "right-0"
          }`}
        >
          <For each={props.options}>
            {(opt) => (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  opt.onSelect();
                }}
                class="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-text transition-colors hover:bg-panel-hover"
              >
                <Show when={opt.icon}>
                  {(ic) => <PhIcon name={ic()} size={14} class="text-text-muted" />}
                </Show>
                <span class="flex flex-col">
                  <span class="font-medium leading-tight">{opt.label}</span>
                  <Show when={opt.description}>
                    <span class="text-[10px] text-text-muted">{opt.description}</span>
                  </Show>
                </span>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
