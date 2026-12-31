import arrowClockwiseSvg from "@phosphor-icons/core/assets/regular/arrow-clockwise.svg?raw";
import arrowCounterClockwiseSvg from "@phosphor-icons/core/assets/regular/arrow-counter-clockwise.svg?raw";
import arrowsHorizontalSvg from "@phosphor-icons/core/assets/regular/arrows-horizontal.svg?raw";
import arrowsOutCardinalSvg from "@phosphor-icons/core/assets/regular/arrows-out-cardinal.svg?raw";
import blueprintSvg from "@phosphor-icons/core/assets/regular/blueprint.svg?raw";
import boundingBoxSvg from "@phosphor-icons/core/assets/regular/bounding-box.svg?raw";
import caretDownSvg from "@phosphor-icons/core/assets/regular/caret-down.svg?raw";
import caretRightSvg from "@phosphor-icons/core/assets/regular/caret-right.svg?raw";
import checkSvg from "@phosphor-icons/core/assets/regular/check.svg?raw";
import circuitrySvg from "@phosphor-icons/core/assets/regular/circuitry.svg?raw";
import codeSvg from "@phosphor-icons/core/assets/regular/code.svg?raw";
import copySimpleSvg from "@phosphor-icons/core/assets/regular/copy-simple.svg?raw";
import cpuSvg from "@phosphor-icons/core/assets/regular/cpu.svg?raw";
import cubeFocusSvg from "@phosphor-icons/core/assets/regular/cube-focus.svg?raw";
import cursorClickSvg from "@phosphor-icons/core/assets/regular/cursor-click.svg?raw";
import downloadSimpleSvg from "@phosphor-icons/core/assets/regular/download-simple.svg?raw";
import flipHorizontalFillSvg from "@phosphor-icons/core/assets/fill/flip-horizontal-fill.svg?raw";
import flipVerticalFillSvg from "@phosphor-icons/core/assets/fill/flip-vertical-fill.svg?raw";
import folderSvg from "@phosphor-icons/core/assets/regular/folder.svg?raw";
import gearFineSvg from "@phosphor-icons/core/assets/regular/gear-fine.svg?raw";
import imageSvg from "@phosphor-icons/core/assets/regular/image.svg?raw";
import infoSvg from "@phosphor-icons/core/assets/regular/info.svg?raw";
import keyboardSvg from "@phosphor-icons/core/assets/regular/keyboard.svg?raw";
import lockOpenSvg from "@phosphor-icons/core/assets/regular/lock-open.svg?raw";
import lockSvg from "@phosphor-icons/core/assets/regular/lock.svg?raw";
import magicWandSvg from "@phosphor-icons/core/assets/regular/magic-wand.svg?raw";
import magnifyingGlassSvg from "@phosphor-icons/core/assets/regular/magnifying-glass.svg?raw";
import moonSvg from "@phosphor-icons/core/assets/regular/moon.svg?raw";
import plugSvg from "@phosphor-icons/core/assets/regular/plug.svg?raw";
import plusSquareSvg from "@phosphor-icons/core/assets/regular/plus-square.svg?raw";
import plusSvg from "@phosphor-icons/core/assets/regular/plus.svg?raw";
import printerSvg from "@phosphor-icons/core/assets/regular/printer.svg?raw";
import questionSvg from "@phosphor-icons/core/assets/regular/question.svg?raw";
import rulerSvg from "@phosphor-icons/core/assets/regular/ruler.svg?raw";
import stackSvg from "@phosphor-icons/core/assets/regular/stack.svg?raw";
import subtractSquareSvg from "@phosphor-icons/core/assets/regular/subtract-square.svg?raw";
import sunSvg from "@phosphor-icons/core/assets/regular/sun.svg?raw";
import trashSvg from "@phosphor-icons/core/assets/regular/trash.svg?raw";
import uniteSquareSvg from "@phosphor-icons/core/assets/regular/unite-square.svg?raw";
import uploadSimpleSvg from "@phosphor-icons/core/assets/regular/upload-simple.svg?raw";
import warningSvg from "@phosphor-icons/core/assets/regular/warning.svg?raw";
import wrenchSvg from "@phosphor-icons/core/assets/regular/wrench.svg?raw";
import xSvg from "@phosphor-icons/core/assets/regular/x.svg?raw";

const PHOSPHOR_ICONS = {
  "arrow-clockwise": arrowClockwiseSvg,
  "arrow-counter-clockwise": arrowCounterClockwiseSvg,
  "arrows-horizontal": arrowsHorizontalSvg,
  "arrows-out-cardinal": arrowsOutCardinalSvg,
  blueprint: blueprintSvg,
  "bounding-box": boundingBoxSvg,
  "caret-down": caretDownSvg,
  "caret-right": caretRightSvg,
  check: checkSvg,
  circuitry: circuitrySvg,
  code: codeSvg,
  "copy-simple": copySimpleSvg,
  cpu: cpuSvg,
  "cube-focus": cubeFocusSvg,
  "cursor-click": cursorClickSvg,
  "download-simple": downloadSimpleSvg,
  "flip-horizontal-fill": flipHorizontalFillSvg,
  "flip-vertical-fill": flipVerticalFillSvg,
  folder: folderSvg,
  "gear-fine": gearFineSvg,
  image: imageSvg,
  info: infoSvg,
  keyboard: keyboardSvg,
  lock: lockSvg,
  "lock-open": lockOpenSvg,
  "magic-wand": magicWandSvg,
  "magnifying-glass": magnifyingGlassSvg,
  moon: moonSvg,
  plug: plugSvg,
  plus: plusSvg,
  "plus-square": plusSquareSvg,
  printer: printerSvg,
  question: questionSvg,
  ruler: rulerSvg,
  stack: stackSvg,
  "subtract-square": subtractSquareSvg,
  sun: sunSvg,
  trash: trashSvg,
  "unite-square": uniteSquareSvg,
  "upload-simple": uploadSimpleSvg,
  warning: warningSvg,
  wrench: wrenchSvg,
  x: xSvg,
} as const;

export type PhIconName = keyof typeof PHOSPHOR_ICONS;

export interface PhIconProps {
  name: PhIconName;
  size?: number;
  class?: string;
}

export function PhIcon(props: PhIconProps) {
  const px = () => props.size ?? 16;
  return (
    <span
      aria-hidden="true"
      style={{ width: `${px()}px`, height: `${px()}px` }}
      class={`inline-flex shrink-0 items-center justify-center [&>svg]:h-full [&>svg]:w-full ${props.class ?? ""}`}
      innerHTML={PHOSPHOR_ICONS[props.name]}
    />
  );
}
