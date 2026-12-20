import { createEffect, createSignal } from "solid-js";

export interface ColorInputProps {
  value: string | undefined;
  mixed?: boolean;
  inherited?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onChange: (hex: string) => void;
}

export function ColorInput(props: ColorInputProps) {
  const [draft, setDraft] = createSignal(!props.mixed && props.value ? props.value : "#e2e6ec");
  const [focused, setFocused] = createSignal(false);

  createEffect(
    () => ({ val: props.value, mixed: Boolean(props.mixed), focused: focused() }),
    (s) => {
      if (!s.focused) {
        setDraft(!s.mixed && s.val ? s.val : "");
      }
    },
  );

  const safeColor = () => {
    const v = props.value ?? "#e2e6ec";
    return /^#[0-9a-fA-F]{6}$/.test(v) ? v : "#e2e6ec";
  };

  return (
    <div
      class="flex items-center gap-1.5"
      title={props.disabled && props.disabledReason ? props.disabledReason : undefined}
    >
      <input
        type="color"
        disabled={props.disabled}
        value={safeColor()}
        onInput={(e) => props.onChange(e.currentTarget.value)}
        class="h-[26px] w-7 shrink-0 cursor-pointer rounded-[4px] border border-border bg-input p-0.5 disabled:cursor-not-allowed disabled:opacity-50"
      />
      <input
        type="text"
        disabled={props.disabled}
        value={props.mixed && !focused() ? "" : draft()}
        placeholder={props.mixed ? "Mixed" : "#e2e6ec"}
        onFocus={(e) => {
          setFocused(true);
          e.currentTarget.select();
        }}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => {
          setFocused(false);
          const clean = draft().trim();
          if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(clean)) {
            props.onChange(clean);
          } else if (props.value) {
            setDraft(props.value);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        class={`h-[26px] w-full rounded-[4px] border border-border bg-input px-2 font-mono text-xs focus:border-selection focus:outline-none disabled:cursor-not-allowed disabled:border-transparent disabled:bg-control-disabled disabled:text-text-disabled ${props.inherited ? "italic text-text-inherited" : "text-text"}`}
      />
    </div>
  );
}
