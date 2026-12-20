import { Show } from "solid-js";

export interface SliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  ariaLabel?: string;
  minLabel?: string;
  defaultLabel?: string;
  maxLabel?: string;
  disabled?: boolean;
  class?: string;
  onChange: (value: number) => void;
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

export function Slider(props: SliderProps) {
  const ratio = () => {
    const span = props.max - props.min;
    if (span <= 0) return 0;
    return clamp01((props.value - props.min) / span);
  };

  const defaultRatio = () => {
    if (props.defaultValue === undefined) return null;
    const span = props.max - props.min;
    if (span <= 0) return null;
    return clamp01((props.defaultValue - props.min) / span);
  };

  const hasScaleLabels = () =>
    props.minLabel !== undefined ||
    props.defaultLabel !== undefined ||
    props.maxLabel !== undefined;

  return (
    <div class={`flex flex-col gap-1 ${props.class ?? ""}`}>
      <div class="relative flex h-5 items-center">
        {/* Default-value reference detent tick */}
        <Show when={defaultRatio() !== null}>
          <span
            aria-hidden="true"
            style={{
              left: `calc(6px + (100% - 12px) * ${defaultRatio()!})`,
            }}
            class="pointer-events-none absolute top-1/2 h-3 w-px -translate-x-1/2 -translate-y-1/2 bg-border-strong"
          />
        </Show>

        {/* Recessed CAD track rail + active progress fill */}
        <div
          aria-hidden="true"
          class={`pointer-events-none relative h-[6px] w-full overflow-hidden rounded-[2px] border ${
            props.disabled
              ? "border-transparent bg-control-disabled"
              : "border-border bg-canvas"
          }`}
        >
          <div
            style={{
              width: `calc(6px + (100% - 12px) * ${ratio()})`,
            }}
            class={`h-full ${props.disabled ? "bg-border" : "bg-control-active"}`}
          />
        </div>

        {/* Native accessible range input layered cleanly over the custom track */}
        <input
          type="range"
          aria-label={props.ariaLabel}
          disabled={props.disabled}
          min={props.min}
          max={props.max}
          step={props.step}
          value={props.value}
          onInput={(e) => props.onChange(Number(e.currentTarget.value))}
          class={`cad-slider absolute inset-0 h-full w-full ${
            props.disabled ? "cursor-not-allowed" : "cursor-pointer"
          }`}
        />
      </div>

      <Show when={hasScaleLabels()}>
        <div class="relative h-3 font-mono text-[10px] leading-none text-text-muted tabular-nums select-none">
          <Show when={props.minLabel}>
            <span class="absolute left-0 top-0">{props.minLabel}</span>
          </Show>
          <Show when={props.defaultLabel && defaultRatio() !== null}>
            <span
              style={{
                left: `calc(6px + (100% - 12px) * ${defaultRatio()!})`,
              }}
              class="absolute top-0 -translate-x-1/2"
            >
              {props.defaultLabel}
            </span>
          </Show>
          <Show when={props.maxLabel}>
            <span class="absolute right-0 top-0">{props.maxLabel}</span>
          </Show>
        </div>
      </Show>
    </div>
  );
}
