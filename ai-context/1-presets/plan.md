# New project flow

One currently missing feature is the ability to start a new keyboard.
Perhaps beside the import button, add a "New" button which opens a modal to select a new keyboard:
- New blank keyboard (Starts with 0 keys)
- At the top, a button for `Start new blank layout`
- Below, a label separator `...or start from a preset`
- Below, a searchbox to filter results in the list below
- Below, a scrolling list of presets, filterable by the above searchbox:
  - Fullsize - 7U
  - Fullsize - 6.25U
  - TKL - 7U
  - TKL - 6.25U
  - 65% - 7U
  - 65% - 6.25U
  - 75% - Detached Arrows, 7U
  - 75% - Connected Arrows, 7U
  - 60% - 7U
  - 60% - 6.25U
  - Corne (V4+)
  - Planck (Original 19.00mm keypitch)
  - Equinox
  - Atreus
  
- At the bottom, a two-button group for `Load preset grouped` and `Load preset ungrouped`
  - Clicking `Load preset grouped` will load the preset as-is.
  - Clicking `Load preset ungrouped` should flatten the keyboard file by ungrouping all child groups from the bottom-up until all keys are in the root group.
    - If one does not exist yet, it may be best to make the flattening function reusable so that it can be used elsewhere when necessary in the future.