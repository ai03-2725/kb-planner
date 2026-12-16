import { createEffect } from "solid-js";

export interface CheckboxProps {
  label: string;
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  class?: string;
  onChange: (checked: boolean) => void;
}

export function Checkbox(props: CheckboxProps) {
  let inputRef: HTMLInputElement | undefined;

  createEffect(
    () => Boolean(props.indeterminate),
    (indet) => {
      if (inputRef) inputRef.indeterminate = indet;
    },
  );

  return (
    <label
      class={`inline-flex items-center gap-2 text-xs select-none ${props.disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer text-text"} ${props.class ?? ""}`}
      title={props.disabled && props.disabledReason ? props.disabledReason : undefined}
    >
      <input
        ref={inputRef}
        type="checkbox"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.currentTarget.checked)}
        class="h-3.5 w-3.5 rounded border-border bg-canvas accent-selection"
      />
      <span>{props.label}</span>
    </label>
  );
}
