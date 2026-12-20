import { createEffect, createSignal, Show } from "solid-js";
import { Portal, type JSX } from "@solidjs/web";

export interface PopoverProps {
  trigger: (props: { open: boolean; toggle: () => void }) => JSX.Element;
  children: (props: { close: () => void }) => JSX.Element;
  align?: "left" | "right";
  side?: "bottom" | "right";
  widthClass?: string;
  triggerClass?: string;
}

const VIEWPORT_MARGIN = 8;

export function Popover(props: PopoverProps) {
  const [open, setOpen] = createSignal(false);
  const [coords, setCoords] = createSignal<{ top: number; left: number }>({ top: 0, left: 0 });
  let triggerRef: HTMLDivElement | undefined;
  let popupRef: HTMLDivElement | undefined;

  const updatePosition = () => {
    if (!triggerRef) return;
    const rect = triggerRef.getBoundingClientRect();
    const popW = popupRef?.offsetWidth ?? 288;
    const popH = popupRef?.offsetHeight ?? 240;

    let left: number;
    let top: number;

    if (props.side === "right") {
      left = rect.right + 8;
      top = rect.top;
      if (left + popW > window.innerWidth - VIEWPORT_MARGIN) {
        left = Math.max(VIEWPORT_MARGIN, rect.left - popW - 8);
      }
      if (top + popH > window.innerHeight - VIEWPORT_MARGIN) {
        top = Math.max(VIEWPORT_MARGIN, window.innerHeight - popH - VIEWPORT_MARGIN);
      }
    } else {
      top = rect.bottom + 6;
      left = props.align === "right" ? rect.right - popW : rect.left;
      left = Math.max(VIEWPORT_MARGIN, Math.min(window.innerWidth - popW - VIEWPORT_MARGIN, left));
      if (top + popH > window.innerHeight - VIEWPORT_MARGIN) {
        top = Math.max(VIEWPORT_MARGIN, rect.top - popH - 6);
      }
    }

    setCoords({ top, left });
  };

  createEffect(
    () => open(),
    (isOpen) => {
      if (!isOpen) return;
      requestAnimationFrame(updatePosition);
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

  return (
    <div ref={triggerRef} class={`relative inline-flex shrink-0 ${props.triggerClass ?? ""}`}>
      {props.trigger({ open: open(), toggle: () => setOpen((o) => !o) })}
      <Show when={open()}>
        <Portal>
          <div
            ref={popupRef}
            style={{ top: `${coords().top}px`, left: `${coords().left}px` }}
            class={`fixed z-50 max-h-[80vh] overflow-y-auto rounded-[6px] border border-border-strong bg-panel-elevated p-3 text-text shadow-2xl ${props.widthClass ?? "w-72"}`}
          >
            {props.children({ close: () => setOpen(false) })}
          </div>
        </Portal>
      </Show>
    </div>
  );
}
