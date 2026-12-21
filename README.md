# Keyboard Planner ([kbplan.ai03.com](https://kbplan.ai03.com))

![Screenshot](./docs/assets/kbplan-screenshot.jpg)

The Keyboard Planner is a keyboard layout design suite made with designers in mind, incorporating the features I wished I had for the past decade of designing keyboards.  
With group nesting, per-group keypitch, free move with auto-snap, and real-time keycap clearance checks, Keyboard Planner allows you to quickly fit together numerous keys without strain - then lets you to break free from the grid for layouts the world has yet to see.  

## Main features
- Editing freedom
  - Place and move keys to build your dream keyboard layout
  - Group keys together to bulk modify them at once
  - Free move keys or groups with the cursor with snap to grid/keys
- Real-world constraints in mind
  - Assign keypitches per group, allowing for mixed-grid keyboards with differing switch types
  - Keycap bounds are tracked independently of unit bounds; collision and clearances are tracked in real-time for exacting fitment on unique layouts
  - Exacting 30 digit decimal math to ensure that your intended design is stored accurately
- Convenience
  - Adjustable step amounts for editing exactly as you prefer
  - Keyboard shortcuts for most editing controls
  - Current state is backed up in the browser to avoid data loss on tab close
- Usefulness beyond this tool
  - Export 1:1 PDFs to print onto paper for testing layouts in the real world
  - Export high-resolution images and vector graphics of layouts for guides and product diagrams
  - Import/export KLE format for tool interoperability when needed

## Planned features
- Export plate DXF files from key layout
- Export pre-placed KiCad PCB data from key layout
- Export firmware configurations

## Contributing and extending
- The app is currently in heavy development; changes might not be able to be merged at this time.
- For suggesting new preset layouts, see the [presets readme](./src/data/presets/README.md).

## Disclaimer
- The app is nearly entirely vibe-coded, but is done with excruciating attention to detail, manually drafted UI where applicable, and very exacting functionality spec.  
  I want a capable key layout editor, but don't have the time or energy to write one manually over spending time on actually making the keyboards themselves.  
- The app requires a reasonably large screen (i.e. a laptop or large tablet) for comfortable use - there's simply no elegant way to have this many editor controls on a mobile viewport with infinitely nested popup menus or whatnot.  
  The bare minimum I'd recommend using this on is a mini tablet with a mouse and keyboard connected.  
  Mobile/tiny-screen support is not planned for the foreseeable future.  