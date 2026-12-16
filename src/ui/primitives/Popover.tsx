import { createEffect, createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";

export interface PopoverProps {
  trigger: (props: { open: boolean; toggle: () => void }) => JSX.Element;
  children: (props: { close: () => void }) => JSX.Element;
  align?: "left" | "right";
  widthClass?: string;
}

export function Popover(props: PopoverProps) {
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

  return (
    <div ref={containerRef} class="relative inline-flex shrink-0">
      {props.trigger({ open: open(), toggle: () => setOpen((o) => !o) })}
      <Show when={open()}>
        <div
          class={`absolute top-full z-50 mt-1.5 rounded-lg border border-border-strong bg-panel-elevated p-3 shadow-2xl ${props.align === "right" ? "right-0" : "left-0"} ${props.widthClass ?? "w-72"}`}
        >
          {props.children({ close: () => setOpen(false) })}
        </div>
      </Show>
    </div>
  );
}
