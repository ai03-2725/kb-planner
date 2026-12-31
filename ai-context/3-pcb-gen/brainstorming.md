# PCB Starter Generator 
I would like to add KiCad PCB starter project export capabilities to this tool.

## Context
- KiCad is the most commonly used PCB software for making keyboard PCBs.
- In the past, most keyswitch footprint libraries offered fixed footprints with the key bounding box and stabilizers hardcoded into each footprint, making them not well-suited for automated PCB generation with support for arbitrary key sizes (for example my own `https://github.com/ai03-2725/MX_V2` library).
- I have made a new keyswitch footprint library at `https://github.com/ai03-2725/MX_V2i` which does not contain any unit bounding box data; this also separates PCB-side stabilizer cutouts to individual halves so that they can be placed independently depending on the size of the key.
  - This means that any arbitrary key size can be supported by placing the switch footprint at the key stem position, placing two stabilizer footprints (one on each side) if needed, then drawing the bounding box geometry directly using KiCad's built-in tools.
- Keyboard PCBs are very simple - usually just a matrix of rows and columns with keyswitch-diode combinations between them, and a fairly fixed microcontroller setup which rarely changes from board to board.  
  - Sometimes multiple keyswitches share one matrix coordinate position (for example row 1, column 1) due to supporting multiple physical layouts within one PCB - for example multiple bottom rows (6.25U spacebar, 7U spacebar, etc) based on where the user installs the switches.
    When this happens, usually the switches are the only thing paralleled - the diode for the key position is left singular.

## High level goals
- The goal of this milestone is to generate a *KiCad starter project* - not a fully routed PCB.
  - The exact specifics such as USB port placement, microcontroller setup placement and adjustments, trace routing, etc. can be left up to the user.
  - As such, all it needs to do is populate a blank KiCad project with the following:
    - Placed switch symbols (and diodes) for each key in the schematic
    - The corresponding switch footprints placed in the PCB board file - matched to the real positions of each key in the layout file
    - Key unit bounds are drawn using lines on a decorative layer (such as User.Drawings) to show the size of each key to the user during editing
    - A selectable pre-placed microcontroller setup which adds pre-made MCU schematic and PCB components to the file
      - This can be a simple paste-in from a predetermined template instead of adaptive to the physical PCB layout - just needs to exist for a starter template
    - A selectable USB port setup common to all projects (likely selectable port options in the future, but just a standard USB-C setup for now)
    - Maybe an option to place a generic bounding box on Edge.Cuts to define the outer bounds of the whole PCB (just a placeholder since the user should replace this anyways)
    - Properly linked local libraries and similar templating
    - Ideally an empty git repo so that the `MX_V2i` library can be added as a submodule instead of unlinked loose files
    - Everything zipped into a zip file
      - Stretch goal: Add all files in the created repository with an initial starter commit (for traceability and accreding the tool) before zipping

## Changes needed to kbplan
- New screens/views:
  - Wiring view
    - Used to graphically examine and set the electrical row/column per key.
    - Should draw lines between the center/stem position of each key (maybe with a dot at their centers) so that the electrical connections can be traced.
      - Stretch goal: Each row/col uses a different color line for traceability.
    - Should warn if two keys share same coordinates (perhaps by giving each group with common coordinates an identical color highlight + displaying in a list like the layout view collisions list), but should not prevent creating such groups (due to the aforementioned switchable layouts).
  - PCB output view
    - For exporting the KiCad project file.
    - Needs selectors for microcontroller templates, USB port templates, etc.
    - Ideally a graphical editor that previews the current footprint for deciding where to place the diode footprint relative to the switch footprint.
    - Should prevent exporting the PCB if any keys (that aren't excluded from manufacturing) don't have a row or column set.
- New manufacturing options:
  - Manufacturing output switch rotation  
    Rotates the switch only (and not the stabilizers or anything else) of the key in manufacturing outputs.  
    Should rotate the switch cutout in the plate generator and key footprint in the PCB generator to match.  
  - PCB footprint type  
    Selectable dropdown for choosing switch footprint types for switches that have multiple options (for example solderable/hotswap in the `MX_V2i` library).  
  - PCB row and column per key

## Specifics
- All keyswitch footprints, stabilizer footprints, and key bounds lines drawn by the generator should be marked as Locked to prevent accidentally moving them
- The surface mount footprints in the `MX_V2i` library (mainly just the ones with hotswap sockets) have the socket on the top layer (and thus the switch on the bottom of the PCB) due to manufacturing data output reasons while the rest have the switch topside; as such, each footprint type should have metadata regarding whether they should be flipped to the botomside during PCB file generation.
- All diodes can be placed with the relative-to-the-switch position defined in the PCB output view, even if this causes collisions with other footprints and holes.
  - Since moving a diode out of the way takes very little effort and the bulk of the value is most of them being placed reasonably out of the box, this is sufficient.
- Ideally save the PCB output settings to the layout itself so that they are preserved in the layout file.

## Would-be-nice features
- Deduplication
  - If two switches land in the exact same position and rotation, unify them to one footprint instead of outputting multiple identical overlapping footprints.
- Selectable diode footprints for common types
  - Ideally default to KiCad's built-in `SOD-123` type, while offering `SOD-123W` and maybe a `DO-35 7.62mm pitch` option for fully through-hole assemblies.  

## Gut instinct path for KiCad project generator implementation
Please let me know what I should do to help generate the project spec - this is my predicted flow.
1. I manually create a few examples of KiCad project folders which reflect what the expected output would be for specific layouts.
2. The projects are inspected for patterns; a method on how to generate them is derived.
