import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";

export interface FieldWrapperProps {
  label: string;
  inherited?: boolean;
  canRevert?: boolean;
  onRevert?: () => void;
  disabled?: boolean;
  disabledReason?: string;
  class?: string;
  children: JSX.Element;
}

export function FieldWrapper(props: FieldWrapperProps) {
  return (
    <div
      class={`flex flex-col gap-1 ${props.disabled ? "opacity-55" : ""} ${props.class ?? ""}`}
      title={props.disabled && props.disabledReason ? props.disabledReason : undefined}
    >
      <div class="flex items-center justify-between gap-1.5">
        <span class="truncate text-[11px] font-medium text-text-muted">{props.label}</span>
        <div class="flex items-center gap-1">
          <Show when={props.inherited}>
            <span class="rounded bg-panel-hover px-1 py-px text-[9px] font-medium text-text-inherited">
              Inherited
            </span>
          </Show>
          <Show when={props.canRevert && props.onRevert && !props.disabled}>
            <button
              type="button"
              title="Reset to inherited value"
              onClick={() => props.onRevert?.()}
              class="rounded px-1 py-px text-[10px] text-accent hover:bg-panel-hover hover:underline"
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
