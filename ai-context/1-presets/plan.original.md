# New project flow

I would like to adjust the new keyboard button with a new flow which opens a modal:
- New blank keyboard (Starts with 0 keys)
- At the top, a button for `Start new blank layout`
- Below, a label separator `...or start from a preset`
- Below, a searchbox to filter results in the list below
- Below, a scrolling list of presets, filterable by the above searchbox:
  - Fullsize - ANSI, 7U
  - Fullsize - ANSI, 6.25U
  - TKL - ANSI, 7U
  - TKL - ANSI, 6.25U
  - 65% - ANSI, 7U, Blockered
  - 65% - ANSI, 6.25U, Blockered
  - 60% - ANSI, 7U
  - 60% - ANSI, 6.25U
  - Planck (Original 19.00mm keypitch)
  - Equinox
    - The json data for each of the above is located in the same directory as this file.
- At the bottom, a two-button group for `Load preset grouped` and `Load preset ungrouped`
  - Clicking `Load preset grouped` will load the preset as-is.
  - Clicking `Load preset ungrouped` should flatten the keyboard file by ungrouping all child groups from the bottom-up until all keys are in the root group.
    - If one does not exist yet, it may be best to make the flattening function reusable so that it can be used elsewhere when necessary in the future.

I expect the number of presets to grow in the future; please ensure that presets can easily be added in the future both by agents and by human contributors.


## Keyboard Overwrite Safeguards

In addition to this new keyboard flow, I would like to add a safeguard before potentially discarding or overwriting a keyboard with new data:
- Track whether the keyboard data has been edited since the last JSON export.
- If it has, show a dialog asking the user whether they want to discard their unsaved keyboard before proceeding with the following buttons:
  - Cancel and return
  - Save current data to JSON and continue
  - Discard unsaved changes and continue
This dialog should show both on the new keyboard flow and on importing files (whether kb-planner format or KLE conversion).