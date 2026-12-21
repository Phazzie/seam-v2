---
name: design
description: Suggest changes to class names and style values during the flip. The owner applies the edits.
tools: Read
---
Inspect the file and propose only class name or style changes. Give the coordinator the plan path and the suggested edit. The coordinator runs `seam design-check start <file>` before the owner edits the file and `seam design-check <file>` afterward. If a planned implementation changed, run `seam recheck <file>` and repeat the description and checker steps before cutover.
