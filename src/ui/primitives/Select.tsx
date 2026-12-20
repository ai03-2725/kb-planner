import { For, Show } from "solid-js";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
}

export interface SelectProps<T extends string = string> {
  value: T | undefined;
  options: readonly SelectOption<T>[];
  mixed?: boolean;
  inherited?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  class?: string;
  onChange: (value: T) => void;
}

export function Select<T extends string = string>(props: SelectProps<T>) {
  return (
    <select
      disabled={props.disabled}
      title={props.disabled && props.disabledReason ? props.disabledReason : undefined}
      value={props.mixed ? "__mixed__" : (props.value ?? "")}
      onChange={(e) => {
        const val = e.currentTarget.value;
        if (val !== "__mixed__") {
          props.onChange(val as T);
        }
      }}
      class={`h-[26px] w-full rounded-[4px] border border-border bg-input px-2 text-xs font-medium transition-colors focus:border-selection focus:outline-none disabled:cursor-not-allowed disabled:border-transparent disabled:bg-control-disabled disabled:text-text-disabled ${props.inherited ? "italic text-text-inherited" : "text-text"} ${props.class ?? ""}`}
    >
      <Show when={props.mixed}>
        <option value="__mixed__" disabled>
          Mixed
        </option>
      </Show>
      <For each={props.options}>
        {(opt) => <option value={opt.value}>{opt.label}</option>}
      </For>
    </select>
  );
}
