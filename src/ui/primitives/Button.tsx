import { createEffect, createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";

export type ButtonVariant = "default" | "primary" | "ghost" | "danger";
export type ButtonSize = "xs" | "sm" | "md";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  default:
    "border border-border bg-panel-elevated text-text hover:bg-panel-hover hover:border-border-strong",
  primary:
    "border border-selection/60 bg-selection/20 text-text hover:bg-selection/30 hover:border-selection",
  ghost:
    "border border-transparent bg-transparent text-text-muted hover:bg-panel-hover hover:text-text",
  danger:
    "border border-collision/50 bg-collision/15 text-collision hover:bg-collision/25 hover:border-collision",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: "h-6 px-2 text-xs gap-1",
  sm: "h-7 px-2.5 text-xs gap-1.5",
  md: "h-8 px-3 text-sm gap-2",
};

export interface ButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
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

  return (
    <button
      type={props.type ?? "button"}
      disabled={props.disabled}
      title={props.title}
      onClick={(e) => props.onClick?.(e)}
      class={`inline-flex shrink-0 items-center justify-center rounded font-medium transition-colors select-none focus:outline-none focus-visible:ring-1 focus-visible:ring-selection disabled:cursor-not-allowed disabled:opacity-45 ${VARIANT_CLASSES[variant()]} ${SIZE_CLASSES[size()]} ${props.active ? "border-selection bg-selection-soft text-text" : ""} ${props.class ?? ""}`}
    >
      {props.children}
    </button>
  );
}

export interface SplitButtonOption {
  id: string;
  label: string;
  onSelect: () => void;
}

export interface SplitButtonProps {
  label: string;
  title?: string;
  onClick: () => void;
  options: readonly SplitButtonOption[];
  size?: ButtonSize;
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

  const sizeCls = () => SIZE_CLASSES[props.size ?? "sm"];

  return (
    <div ref={containerRef} class="relative inline-flex shrink-0">
      <button
        type="button"
        title={props.title}
        onClick={() => props.onClick()}
        class={`inline-flex items-center rounded-l border border-border bg-panel-elevated font-medium text-text transition-colors hover:border-border-strong hover:bg-panel-hover ${sizeCls()}`}
      >
        {props.label}
      </button>
      <button
        type="button"
        aria-label={`${props.label} options`}
        onClick={() => setOpen((o) => !o)}
        class="inline-flex h-7 w-5 items-center justify-center rounded-r border border-l-0 border-border bg-panel-elevated text-text-muted transition-colors hover:border-border-strong hover:bg-panel-hover hover:text-text"
      >
        <span class="text-[9px] leading-none">▾</span>
      </button>
      <Show when={open()}>
        <div class="absolute right-0 top-full z-50 mt-1 min-w-40 rounded-md border border-border-strong bg-panel-elevated py-1 shadow-xl">
          <For each={props.options}>
            {(opt) => (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  opt.onSelect();
                }}
                class="flex w-full items-center px-3 py-1.5 text-left text-xs text-text hover:bg-panel-hover"
              >
                {opt.label}
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
