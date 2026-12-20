import { createEffect, createSignal, Show } from "solid-js";
import { D, formatDecimalForDisplay, isValidDecimalStr, toDecimalStr } from "../../engine/decimal";
import type { DecimalStr } from "../../model/schema";

export interface DecimalInputProps {
  value: DecimalStr | undefined;
  mixed?: boolean;
  inherited?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  prefix?: string;
  suffix?: string;
  min?: number;
  max?: number;
  positiveOnly?: boolean;
  /** When set, displays compact − / + increment buttons on the sides using exact decimal math. */
  step?: DecimalStr;
  /** Optional relative-step handler (enables stepping even on "Mixed" multi-selections). */
  onStep?: (delta: DecimalStr) => void;
  placeholder?: string;
  class?: string;
  inputClass?: string;
  onCommit: (next: DecimalStr) => void;
}

export function DecimalInput(props: DecimalInputProps) {
  const [focused, setFocused] = createSignal(false);
  const [draft, setDraft] = createSignal("");
  const [invalid, setInvalid] = createSignal(false);

  const displayedExternal = () => {
    if (props.mixed) return "";
    if (props.value === undefined) return "";
    return focused() ? props.value : formatDecimalForDisplay(props.value, 4);
  };

  createEffect(
    () => ({ focused: focused(), external: displayedExternal() }),
    (state) => {
      if (!state.focused) {
        setDraft(state.external);
        setInvalid(false);
      }
    },
  );

  const commitDraft = () => {
    const raw = draft().trim();
    if (raw === "") {
      setInvalid(false);
      setDraft(displayedExternal());
      return;
    }
    if (!isValidDecimalStr(raw)) {
      setInvalid(true);
      return;
    }
    const parsed = D(raw);
    if (props.positiveOnly && parsed.lte(0)) {
      setInvalid(true);
      return;
    }
    if (props.min !== undefined && parsed.lt(props.min)) {
      setInvalid(true);
      return;
    }
    if (props.max !== undefined && parsed.gt(props.max)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    const normalized = toDecimalStr(parsed);
    if (props.mixed || normalized !== props.value) {
      props.onCommit(normalized);
    }
  };

  const hasStepper = () =>
    props.step !== undefined && isValidDecimalStr(props.step) && D(props.step).gt(0);

  const applyStep = (sign: 1 | -1) => {
    if (props.disabled || !hasStepper()) return;
    const stepDec = D(props.step!);
    const signedDelta = sign > 0 ? stepDec : stepDec.neg();

    if (props.onStep) {
      props.onStep(toDecimalStr(signedDelta));
      return;
    }

    if (props.mixed || props.value === undefined || !isValidDecimalStr(props.value)) return;
    let next = D(props.value).plus(signedDelta);

    if (props.positiveOnly && next.lte(0)) {
      return;
    }
    if (props.min !== undefined && next.lt(props.min)) {
      next = D(props.min);
    }
    if (props.max !== undefined && next.gt(props.max)) {
      next = D(props.max);
    }

    const normalized = toDecimalStr(next);
    if (normalized !== props.value) {
      props.onCommit(normalized);
    }
  };

  const stepDisabled = () => Boolean(props.disabled || (props.mixed && !props.onStep));

  const suffixPadClass = () =>
    props.suffix ? (props.suffix.length >= 2 ? "pr-7" : "pr-5") : "";
  const prefixPadClass = () => (props.prefix ? "pl-4" : "");

  return (
    <div
      class={`flex items-center ${props.class ?? ""}`}
      title={props.disabled && props.disabledReason ? props.disabledReason : undefined}
    >
      <Show when={hasStepper()}>
        <button
          type="button"
          tabindex={-1}
          disabled={stepDisabled()}
          title={`Decrease by ${props.step}${props.suffix ? ` ${props.suffix}` : ""}`}
          onClick={() => applyStep(-1)}
          class="inline-flex h-[26px] w-5 shrink-0 items-center justify-center rounded-l-[4px] border border-r-0 border-border bg-control text-xs font-medium text-text-muted transition-colors hover:bg-control-hover hover:text-text active:bg-control-pressed disabled:cursor-not-allowed disabled:bg-control-disabled disabled:text-text-disabled"
        >
          −
        </button>
      </Show>

      <div class="relative flex min-w-0 flex-1 items-center">
        <Show when={props.prefix}>
          <span class="pointer-events-none absolute left-1.5 text-[11px] font-medium text-text-muted">
            {props.prefix}
          </span>
        </Show>
        <input
          type="text"
          inputmode="decimal"
          disabled={props.disabled}
          value={focused() ? draft() : displayedExternal()}
          placeholder={props.mixed ? "Mixed" : props.placeholder}
          onFocus={(e) => {
            setFocused(true);
            setDraft(props.mixed ? "" : (props.value ?? ""));
            e.currentTarget.select();
          }}
          onInput={(e) => {
            setDraft(e.currentTarget.value);
            setInvalid(false);
          }}
          onBlur={() => {
            commitDraft();
            setFocused(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              commitDraft();
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              setInvalid(false);
              setDraft(displayedExternal());
              setFocused(false);
              e.currentTarget.blur();
            }
          }}
          class={`h-[26px] w-full min-w-0 border bg-input px-1.5 text-xs font-medium tabular-nums transition-colors placeholder:italic placeholder:text-text-muted/80 focus:outline-none disabled:cursor-not-allowed disabled:border-transparent disabled:bg-control-disabled disabled:text-text-disabled ${hasStepper() ? "rounded-none" : "rounded-[4px] px-2"} ${prefixPadClass()} ${suffixPadClass()} ${invalid() ? "border-collision text-collision" : "border-border focus:border-selection"} ${props.inherited && !focused() ? "italic text-text-inherited" : "text-text"} ${props.inputClass ?? ""}`}
        />
        <Show when={props.suffix}>
          <span class="pointer-events-none absolute right-1.5 text-[10px] font-medium text-text-muted">
            {props.suffix}
          </span>
        </Show>
      </div>

      <Show when={hasStepper()}>
        <button
          type="button"
          tabindex={-1}
          disabled={stepDisabled()}
          title={`Increase by ${props.step}${props.suffix ? ` ${props.suffix}` : ""}`}
          onClick={() => applyStep(1)}
          class="inline-flex h-[26px] w-5 shrink-0 items-center justify-center rounded-r-[4px] border border-l-0 border-border bg-control text-xs font-medium text-text-muted transition-colors hover:bg-control-hover hover:text-text active:bg-control-pressed disabled:cursor-not-allowed disabled:bg-control-disabled disabled:text-text-disabled"
        >
          +
        </button>
      </Show>
    </div>
  );
}
