Prerequisitees
- Check and merge PRs in old kbplate
- Clone repo to disk
- Ask AI to inspect feasibility of features:
  - Typescript conversion/rewrite
  - Ability to combine cutouts and remove internal lines (likely `combineUnion()` in makerjs)

Required changes
- Add stabilizer options to layout's key manufacturing metadata
  - Stabilizer rotation relative to switch
  - Custom stabilizer options for very unique keys (6U offset stem)
- Figure out how to define the custom manufacturing options per key
  - Per-key quirks are usually very specific to the combination of switch type and 
