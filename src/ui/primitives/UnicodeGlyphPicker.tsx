import { createEffect, createSignal, For, Show } from "solid-js";
import { Portal } from "@solidjs/web";
import { KEYBOARD_UNICODE_GLYPHS } from "../../fonts/unicodeGlyphs";

export interface UnicodeGlyphPickerProps {
  disabled?: boolean;
  onSelect: (glyph: string) => void;
}

const POPUP_WIDTH_PX = 288; // w-72
const VIEWPORT_MARGIN_PX = 8;

export function UnicodeGlyphPicker(props: UnicodeGlyphPickerProps) {
  const [open, setOpen] = createSignal(false);
  const [pos, setPos] = createSignal<{ left: number; bottom: number }>({ left: 8, bottom: 8 });
  let triggerRef: HTMLButtonElement | undefined;
  let popupRef: HTMLDivElement | undefined;

  const updatePosition = () => {
    if (!triggerRef) return;
    const rect = triggerRef.getBoundingClientRect();
    const maxLeft = Math.max(
      VIEWPORT_MARGIN_PX,
      window.innerWidth - POPUP_WIDTH_PX - VIEWPORT_MARGIN_PX,
    );
    const left = Math.max(VIEWPORT_MARGIN_PX, Math.min(maxLeft, rect.right - POPUP_WIDTH_PX));
    const bottom = Math.max(VIEWPORT_MARGIN_PX, window.innerHeight - rect.top + 6);
    setPos({ left, bottom });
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

  return (
    <div class="relative inline-flex shrink-0">
      <button
        ref={triggerRef}
        type="button"
        disabled={props.disabled}
        title="Insert keyboard Unicode symbol"
        onClick={() => setOpen((o) => !o)}
        class={`inline-flex h-[26px] w-[26px] items-center justify-center rounded-[4px] border text-xs transition-colors disabled:cursor-not-allowed disabled:border-transparent disabled:bg-control-disabled disabled:text-text-disabled ${
          open()
            ? "border-control-active bg-control-active text-control-active-fg"
            : "border-border bg-input text-text hover:border-border-strong hover:bg-input-hover"
        }`}
      >
        ⌘
      </button>

      <Show when={open()}>
        <Portal>
          <div
            ref={popupRef}
            style={{
              left: `${pos().left}px`,
              bottom: `${pos().bottom}px`,
              width: `${POPUP_WIDTH_PX}px`,
            }}
            class="fixed z-50 rounded-[6px] border border-border-strong bg-panel-elevated p-2.5 text-text shadow-2xl"
          >
            <div class="mb-2 flex items-center justify-between">
              <span class="text-[11px] font-semibold text-text">Keyboard Unicode Symbols</span>
              <span class="text-[10px] text-text-muted">Click to insert</span>
            </div>
            <div class="flex max-h-60 flex-col gap-2 overflow-y-auto pr-0.5">
              <For each={KEYBOARD_UNICODE_GLYPHS}>
                {(group) => (
                  <div class="flex flex-col gap-1">
                    <span class="text-[10px] font-medium uppercase tracking-wide text-text-muted">
                      {group.category}
                    </span>
                    <div class="grid grid-cols-8 gap-1">
                      <For each={group.items}>
                        {(item) => (
                          <button
                            type="button"
                            title={`${item.label} (${item.glyph})`}
                            onClick={() => {
                              props.onSelect(item.glyph);
                              setOpen(false);
                            }}
                            class="flex h-7 w-7 items-center justify-center rounded-[4px] border border-border bg-input text-sm text-text transition-colors hover:border-border-strong hover:bg-panel-hover"
                          >
                            {item.glyph}
                          </button>
                        )}
                      </For>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </div>
        </Portal>
      </Show>
    </div>
  );
}
