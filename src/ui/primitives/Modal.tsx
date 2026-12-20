import { createEffect, Show } from "solid-js";
import { Portal, type JSX } from "@solidjs/web";
import { PhIcon } from "./PhIcon";

export interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  widthClass?: string;
  children: JSX.Element;
  footer?: JSX.Element;
}

export function Modal(props: ModalProps) {
  createEffect(
    () => props.open,
    (isOpen) => {
      if (!isOpen) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          props.onClose();
        }
      };
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    },
  );

  return (
    <Show when={props.open}>
      <Portal>
        <div
          class="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) props.onClose();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={props.title}
            class={`flex max-h-[85vh] flex-col overflow-hidden rounded-[6px] border border-border-strong bg-panel-elevated text-text shadow-2xl ${props.widthClass ?? "w-full max-w-md"}`}
          >
            <div class="flex items-center justify-between rounded-t-[5px] border-b border-border bg-toolbar px-4 py-2.5">
              <h2 class="text-sm font-semibold text-text">{props.title}</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => props.onClose()}
                class="inline-flex h-6 w-6 items-center justify-center rounded-[4px] text-text-muted transition-colors hover:bg-panel-hover hover:text-text"
              >
                <PhIcon name="x" size={14} />
              </button>
            </div>
            <div
              class={`overflow-y-auto px-4 py-3 text-xs text-text ${props.footer ? "" : "rounded-b-[5px]"}`}
            >
              {props.children}
            </div>
            <Show when={props.footer}>
              <div class="flex items-center justify-end gap-2 rounded-b-[5px] border-t border-border bg-panel px-4 py-2.5">
                {props.footer}
              </div>
            </Show>
          </div>
        </div>
      </Portal>
    </Show>
  );
}
