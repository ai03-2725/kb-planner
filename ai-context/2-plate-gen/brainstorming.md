# Adding plate generator capabilities to kb-planner

I would like to add the ability to generate the plate data of a mechanical keyboard from within this tool.

## Prior art
Previously I have published the [ai03 keyboard plate generator](https://kbplate.ai03.com) (source located at `../yet-another-keyboard-builder`); this old tool has been widely used by the public for around half a decade.  
The tool takes layout data from keyboard-layout-editor (KLE) and exports 2D plate data based on specified settings.
This relies on a user exporting key data from KLE and manually specifying unsupported flags such as per-switch rotation and stabilizer rotation via editing the JSON, making it very user-unfriendly.  

## Context
- By default most newer switch ecosystems (low profile and similar) have one official stabilizer cutout spec per switch type
- Legacy switch types such as Cherry MX often have multiple stabilizer types compatible with one switch type - each with their own different cutouts
- Since this is a designer-oriented tool and not a direct-to-manufacturing tool, the plate generator can leave some aspects arbitrary (for example how the plate is shaped to interface with the rest of the keyboard case) to be implemented by the designer 

## High level plan
- A new page/tab under the navbar drop-down menu
- User selects which group to generate the plate for (whole board/root group default, selectable per-group)
- The plate generator generates plate cutout data (switches and stabilizers primarily, a generic outer-bounds outline around all cutouts) based on the layout and specified manufacturing flags
- The tool displays selectable manufacturing options which are independent of keys/groups which apply just to the manufacturing method being used:
  - Cutout fillet radius - fillets all corners in the plate data 
    - Likely different radii for inner and outer fillets with default values of 0.5mm inner (manufacturing feasaibility, prevent stress cracks from forming from sharp internal corners) and 0.25mm outer (slight deburring to prevent injury from sharp points)
  - Kerf - insets all cutouts so that the resulting real-world cutouts are sized correctly when laser cutters and similar burn away a wide path along the cutout lines
  - Toggle to combine overlapping cutouts into one large cutout or to leave all generated lines for selectable use during downstream CAD use
- Per-key manufacturing settings apply to the layout data directly rather than the board as a whole - for example for stabilizer rotation relative to the switch angle
- Deprecate rarely used options from the old plategen such as "Acoustic Cutout Type"
- The tool displays generated cutouts in real time - perhaps with a transparent rendering of the keys overlaid atop for cross-checking
- Once all settings are dialled in, user can click buttons to download a DXF or SVG

## Changes needed to the existing kbplan project
- When nothing is selected in the layout editor at all, default to having the bottom pane show the settings for the root group so that users can more easily specify the whole-board manufacturing options without locating it from the layers browser pane
- Adjust manufacturing options to have the following:
  - Stabilizer type - 0 or more options selectable via dropdown based on the currently selected switch type
    - Some switch types may have zero available stabilizers altogether
  - Stabilizer rotation - rotates the stabilizers relative to the switch/key
  - Toggle to disable auto-orient for vertical keys
    - By default if a switch is taller than wide, rotate the manufacturing outputs by 90deg to compensate (i.e. switch and stabilizer rotated 90deg to match ISO enters, numpad enters, etc.)
    - If this option is selected, this pre-processing step does not apply
  - "Switch Quirks" multi-select dropdown
    - Handles very unique edge cases dependent on the switch type and key dimensions
    - By default none
    - For now there can be no choices for MVP, but future quirks may include things such as off-center stem 6U spacebar support, offset stem alps ISO enter, narrow 6U spacebar stabilizers support, etc.
    - Gets passed to the switch cutout generator and stabilizer cutout generator (mentioned below) as a list of quirks; the generators themselves decide if the quirk is applicable to the key being passed in and adjust output as necessary
    - Ideally searchable; filter the options which match the applicable criteria (switch type + key dimens) and grey out the rest, but make inapplicable options still selectable (for example offset 6U stem on a 1U key) since it shouldn't affect anything by default and auto-removing may cause unexpected clearing of settings
    - Ideally provide an ID (for manufacturing outputs to switch reliably from), human readable title, and human readable description

## Possible drafts for plate generation flow

### Plan A: Most failsafe and simple
- For each key in the layout, call the switch generator and stabilizer generator based on the current key object's switch/stabilizer type and global manufacturing options such as fillet radii
  - Each generator takes the current key's parameters such as width/height and manufacturing quirks, applies per-switch-type specific logic, generates untranslated cutout data centered on the center of the key's base feature (i.e. not rotated, not shifted, etc).
- The plategen then takes the produced cutout data and places it in the correct position for the key on the output document (rotation/translation), taking into account auto-orient if needed
- Once all cutout data is placed, the plategen combines overlapping cutouts if that option is specified
- The plategen generates an overall bounding shape for the plate - ideally by tracing the outer bounds of the key unit bounds and connecting gaps, fallback to simple large rectangle 
  - This outer bound must be deterministic for the sake of reliable integration into design workflows - the old plategen simply bases the bounding box off of the min/max switch positions; an improved handling would be to base it off of min/max unit bounding box corner X/Y coordinates
- Once this shape-complete plate data is generated, apply kerf
- Trigger file download in browser with a timestamp in the filename

### Plan B: Possibly more efficient
- Same as plan A, but before calling the switch/stabilizer generator repeatedly, scan all keys in the layout and build a list of each different switch type - keys with different sizes, manufacturing settings, etc. which would yield different cutout data
- Call the switch/stabilizer generator on just these types, storing the result in a lookup table
- Iterate through all keys, find the cutout required for the switch type in the lookup table, place the data into the correct position

## Stretch goals
- Instead of exporting just a 2D CAD file such as a DXF or SVG, the ability to download a STEP file which extrudes the 2D data into a 3D body with a specified thickness (must have combine cutouts turned on to avoid ambiguity)
- Users can click on the overlaid keys atop the cutouts preview for editing manufacturing options without having to switch back to the layout editor
  - For example showing a small popover for setting stabilizer rotation

## Some context
- In the long run I would like to migrate over all cutout types in the old plate generator as applicable
- The old plate generator relies on a handwritten KLE parser which might not handle rotation particularly well; if comparing outputs between the newly created plategen and the old, note that there may be some rotation handling bugs in the old 