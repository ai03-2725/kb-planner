export type DecimalStr = string;

export const ALL_SECONDARY_MODES = ["keytop", "stepped"] as const;
export type SecondaryMode = (typeof ALL_SECONDARY_MODES)[number];

export interface SecondaryElement {
  mode: SecondaryMode;
  width: DecimalStr;
  height: DecimalStr;
  offsetX: DecimalStr;
  offsetY: DecimalStr;
}

export const ALL_SWITCH_TYPES = [
  "Cherry MX",
  "Kailh Choc V1 (CPG13500)",
  "Kailh Choc V2 (CPG135301)",
  "Gateron Low Profile 2.0",
  "Gateron Low Profile 3.0",
  "Alps SKCM/L",
  "Omron B3G/-S",
  "NMB Hi-Tek 725",
] as const;
export type SwitchType = (typeof ALL_SWITCH_TYPES)[number];
