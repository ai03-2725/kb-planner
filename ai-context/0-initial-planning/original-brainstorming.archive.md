# Keyboard Planner

The goal of this project is to create a webapp to plan computer keyboard layouts via visual editor.  

## File Context and Warning
This document is the initial brainstorming for the project written by hand; it was inspected and revised into `./original-brainsorming.md`.
Last updated 2026-12-16 - scope and structure of the project have shifted after the very initial planning and implementation.  
For the most up-to-date context, see `../project-context.md`.

---

## Context 
- The most often used community tool is keyboard-layout-editor (`https://www.keyboard-layout-editor.com`, or KLE for short), but it is a very legacy app.
  - It only places arbitrary key shapes in arbitrary locations, making it unsuitable for exact planning and editing where real-world key clearances must be accounted for with rotated keys in ergonomic layouts.
  - Its format for key import/export is quite difficult to understand or parse.
  - It is not particularly visually pleasant, and is built on very obsolete technologies.
  - Its license is "please don't fork me as I want to work on it", but it has not seen meaningful updates in nearly a decade.
- A modern alternative exists (`https://editor.keyboard-tools.xyz`), but is designed more as an improvement upon keyboard-layout-editor rather than an editor which targets differing needs.

### Some additional keyboard context
- Keys are usually measured in "U" or "Units" - this is the size of the set grid.
  - The unit/grid size is usually 19.05 x 19.05 mm; however, the "key pitch" or grid size can be arbitrarily large or small, and can even differ in X and Y sizes (for example 18 x 17mm for certain low profile keyboards).
  - Key sizes are usually measured in unit multiples - for example a "2.25U key" is a key of 2.25 x 19.05 mm width (and inherently 1 unit height unless specified otherwise).
  - These units fit together without gaps - for example a set of three 1U width keys sitting in a row would have an outer unit bound size of 3 x 19.05 mm.
- The real-world keycaps (the plastic bit of the keyboard key which moves down when pressed by the fingers on the real-world manufactured keyboards) are sized slightly smaller than the unit sizes - usually around 0.5mm of inset gap from the outer bounds.
  - This gap prevents the moving keys from scraping against each other when in use.
  - The corners may or may not have a fillet/radius; usually this is fairly small (around 0.5~1mm).
- The keycaps have sloped side walls, and finally a "keytop" which is the flat pressable area primarily touched by the fingers when pressing.
  - This area usually has printed labels for the key (A, S, D, F..., Shift, Enter, etc.).
  - This area may also contain other physical attributes:
    - "Homing keys" have small bar protrusions or may be sculpted with a deeper radius to signify to the user where the hand goes via tactile feedback.
    - 
- Ergonomic key layouts can have columns placed staggered vertically, key groups rotated, and even individual keys rotated as necessary.
- Keys are not necessarily just rectangular. The most common exceptions are the following:

## Goals and scope
- For the first release, focus on a versatile keyboard editor with the primary function being key placement and visuals planning
- In the future, the plan is to expand the tool with manufacturing outputs - generating plates, PCBs, etc.

## Desired Features and Spec
- Grid/Unit Related
  - Default unit size is 19.05 x 19.05mm, but can be adjusted to any positive value for X and Y
  - Default keycap inset is 0.475mm (which yields a 18.10mm 1U keycap on the default unit size), but can be adjusted down to 0 or to any positive value
  - Default keycap corner radius is 0.5mm, but can be adjusted similarly from 0 to positive 
- Separation of unit outer bounds and keycap outer bounds
  - Outer bounds are based on units (1U wide outer bounds = 19.05mm on the default grid size, 2U wide outer bounds = 38.10mm on the default grid size, etc.)
  - Keycap bounds are inset from the unit outer bounds
  - The unit bounds are used for quickly placing/aligning keys with uniform spacing, while the inner keycap bounds can be used to check for keycap clearance in complex situations (for example rotated keys that fit together with overlapping unit bounds)
  - Displaying the keycap separately allows for more realistic image previews and exports which can then be used as graphics in product pages or similar
- Attributes for each key
  - Each key has the following attributes:
    - Physical
      - Position (within the group's coordinate system, more on this later)
      - Width/Height (in Us)
      - A list of secondary elements
        - Each element adds onto the base element for crafting irregular shapes 
        - Each has a width, height, X offset, and Y offset
          - For example an ISO enter key can be defined as a 1.25x2 base + a 1.5x1 vertical secondary element combined atop with a -0.25U X offset
          - Offsets are relative to the origin point of the key (upper left corner of the base)
      - Rotation (rotates the key from its center)
    - Cosmetic
      - Text legends 
        - Font size and color
        - Legend text can be defined for 12 positions (left/center/right of top/center/bottom/front)
        - Each legend position can have a color and font size override 
      - Keycap color
      - Keycap opacity (multiplies to group's opacity)
      - Keytop type
        - By default just a flat fill
        - Spherical gives the fill a circular shadow to simulate a spherically concave keytop
        - Cylindrical gives the fill a side-to-side shadow to simulate a cylindrically concave keytop
    - Manufacturing - these will be used in the future when the tool is expanded to support manufacturing data outputs
      - Ignore key for manufacturing toggle - treats the key as if it doesn't exist when creating manufacturing outputs
      - Switch type - choices are "Cherry MX", "Kailh Choc V1 (CPG13500)", "Kailh Choc V2 (CPG135301)", "Gateron Low Profile 2.0", "Gateron Low Profile 3.0", and "Alps SKCM/L" for now
- Groups and hierarchy
  - By default, all keys start by being placed in the root group
  - A set of keys can be grouped together with the group command, after which the whole group can be moved, rotated, etc. at once for easy editing and separation of concerns
  - Each group should have the following properties:
    - General
      - Name
    - Physical (for non-root groups)
      - Parent origin point (defined in Us; this is where coordinate (0,0) within the group maps to in the parent)
      - Rotation origin point (the center of rotation when a rotation angle is applied to the whole group)
      - Rotation angle (the angle at which the whole group is rotated)
    - Cosmetic
      - Opacity (sets the opacity for the group; children opacity from 0 to full ranges in this scale and cannot be escaped upwards)
      - Text legend color/size (per each 12 position), keycap color, and keytop type (can be overriden by children)
    - Manufacturing
      - Ignore group for manufacturing outputs (for non-root groups, cannot be overridden by children)
      - Switch type (can be overriden by children)
  - Each group has a children list which can be comprised of either keys or groups
- Collision checking
  - Ability to select warning modes - warn on unit bounding box overlap (default), warn on keycap overlap, or none
- Import/export
  - Export keyboard as a JSON data file
  - Import from JSON file
- Data preservation and safeguards
  - Autosave to browser localstorage to prevent data loss on accidental navigation
  - Undo/redo with history
    - Both ctrl+y and ctrl+shift+z supported hotkeys for redo
  - Warn when deleting a group with a modal to cancel, ungroup instead, or delete (checkbox to always delete without confirmation in the future, saved in localstorage)
  - When deleting the all keys in a non-root group, show a modal asking whether to cancel, keep the empty group, or delete the empty group (checkbox to remember selection, saved in localstorage)
- Exactingness
  - Numbers and math should be handled entirely using precision number libraries (for example decimal.js) to prevent float rounding errors - things like "0.49999999U" can break manufacturing
- Print to digital and physical
  - Print a group (ranging from the whole keyboard root group to just select groups of keys) with 1:1 scaling onto a sheet of paper to test it in the real world
  - Export a group to image - PNG, AVIF, JPG, SVG
- Controls, usability, visual feedback
  - By default, selecting a key/group and pressing left/right/up/down moves the key by one step within its group coordinates
    - Step size is defined as a U multiplier - for example the default step size should be 0.25U
    - Moving a key within a rotated group should move the key within the context of the rotated group rather than in the global coordinates
  - Click-and-drag for a selection box to select multiple keys at once
    - Follow typical CAD/design software behavior - left to right drag only selects fully enclosed keys, right to left selects everything the bounds touches
  - Ctrl+G should group selected keys into a new subgroup; Ctrl+Shift+G should ungroup all children into the parent
    - When grouping/ungrouping, translate position of each key into the target group's coordinate system (i.e. keys should not transform during the operation)
  - Clicking a key should change its unit bounding box to red to highlight it
  - Clicking a group selects the group; hovering over the group for a bit shows a tooltip "Currently selecting the whole group; double-click or press enter to enter group"
  - Double-clicking on a group or pressing enter on a selected group enters the group
    - Keys outside of this scope are dimmed
    - A dotted bounding box is shown around the keys of the group with a label on the outside of a corner saying the group name, with a button beside it to leave the group
  - Pressing Esc or pressing the leave group button moves up one group

## Stretch goals
- Hotkey M to enter move mode - moves selected items at once by cursor motion
  - Cursor should jump to the nearest corner or center of a key unit bounds, then use that as the move reference point
  - Cursor should snap to various objects selectable by filter:
    - Global grid or Group grid (only one can be selected at a time)
    - Key corners
    - Key edges 
    - Key centers
  - Hold shift to disable snapping entirely for completely free-form placement
  - Wary that bugs in snapping might yield inaccurate edits
- Import KLE format data via JSON

## Editor page layout
- Very top - app global tabs 
  - Key layout editor tab
  - Print/Image Export tab 
  - In the future, manufacturing tabs and more
- Keyboard display in the future
- A top or side toolbar with the following tools:
  - A button group for Add key (adds a 1x1 key into the currently active group), Add special key
    - Add special opens a modal menu to select pre-made non-rectangular keys - ISO enter, big-ass enter, stepped caps lock, center-stepped 1.5U
  - A button group for Add group, Delete group
  - A button group for Group selected items, Ungroup
  - Undo, Redo
  - Unit/Grid Size
    - Popup to customize unit grid X/Y size via textboxes
    - Dropdown to select preset values (`19.05 mm (Standard)`, `18.00 x 17.00 mm (Choc V1 Wide)`, `19.00 mm (Metric Alternative)`, `18.90 mm (356 Mini)`))
  - Keycap Size
    - Popup to customize keycap inset amount for X and Y via textboxes
    - Previews a 1U key while editing showing the resulting keycap size based on the inset amount
    - Dropdown to select preset values (`0.475 mm (Standard)`, `0.25mm (Choc Narrow Keypitch)`)
  - Editing settings - popup to set the following options
    - Warn when deleting a group - yes or no
    - Behavior when deleting all keys in a (non-root) group - ask, keep empty group, delete group
- A side navigation menu - something akin to the Affinity Designer layers pane which shows a list tree of groups
  - Sort groups to show sub-groups first, then loose keys after
  - Jump to selected item in the navigation each time a new item is selected in the editor
  - Click an item in the navigation menu to select it
- A bottom details pane for editing the selected items
  - One tab for Physical
  - One tab for Cosmetic
  - One other tab for Manufacturing Options
  - Remember the active tab and don't switch automatically when selecting/deselecting