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
  const [draft, setDraft] = createSignal(props.value ?? "#e2e6ec");

  createEffect(
    () => ({ value: props.value, mixed: props.mixed }),
    (s) => {
      if (!s.mixed && s.value) setDraft(s.value);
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
        class="h-7 w-8 shrink-0 cursor-pointer rounded border border-border bg-canvas p-0.5 disabled:cursor-not-allowed"
      />
      <input
        type="text"
        disabled={props.disabled}
        value={props.mixed ? "" : draft()}
        placeholder={props.mixed ? "Mixed" : "#e2e6ec"}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => {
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
        class={`h-7 w-full rounded border border-border bg-canvas px-2 font-mono text-xs focus:border-selection focus:outline-none disabled:cursor-not-allowed ${props.inherited ? "italic text-text-inherited" : "text-text"}`}
      />
    </div>
  );
}
