import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { PhIcon } from "./PhIcon";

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
            <span
              title={props.helpTooltip}
              class="inline-flex shrink-0 cursor-help items-center text-text-muted/80 hover:text-text"
              aria-label={props.helpTooltip}
            >
              <PhIcon name="question" size={12} />
            </span>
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
