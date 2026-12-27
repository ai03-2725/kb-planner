import { createEffect, For, Show } from "solid-js";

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
  let selectRef: HTMLSelectElement | undefined;
  const targetValue = () => (props.mixed ? "__mixed__" : (props.value ?? ""));

  // Re-sync DOM <select>.value whenever value OR options list updates, because
  // browsers reset selectedIndex to 0 when <option> children are recreated.
  createEffect(
    () => ({ val: targetValue(), options: props.options }),
    ({ val }) => {
      if (selectRef && selectRef.value !== val) {
        selectRef.value = val;
      }
    },
  );

  return (
    <select
      ref={selectRef}
      disabled={props.disabled}
      title={props.disabled && props.disabledReason ? props.disabledReason : undefined}
      value={targetValue()}
      onChange={(e) => {
        const val = e.currentTarget.value;
        if (val !== "__mixed__") {
          props.onChange(val as T);
        }
      }}
      class={`h-[26px] w-full rounded-[4px] border border-border bg-input px-2 text-xs font-medium transition-colors focus:border-selection focus:outline-none disabled:cursor-not-allowed disabled:border-transparent disabled:bg-control-disabled disabled:text-text-disabled ${props.inherited ? "italic text-text-inherited" : "text-text"} ${props.class ?? ""}`}
    >
      <Show when={props.mixed}>
        <option value="__mixed__" disabled selected={props.mixed}>
          Mixed
        </option>
      </Show>
      <For each={props.options} keyed={(opt) => opt.value}>
        {(opt) => (
          <option value={opt().value} selected={opt().value === targetValue()}>
            {opt().label}
          </option>
        )}
      </For>
    </select>
  );
}
