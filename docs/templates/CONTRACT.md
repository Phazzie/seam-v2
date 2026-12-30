# Contract before mock

For each boundary record its promise ID, caller, trusted inputs, return type, errors, side effects and disclosure rules. Write a failing test for each permitted outcome before implementing a fake. Repeat with the actual boundary.

Example for a private poll

- The authenticated voter submits a poll ID, expected revision and choice. Derive identity on the server.
- Return a receipt with revision and accepted status. Never include other votes.
- Reject unavailable polls and unauthorized access with the same response. Reject stale revisions without writing.
- Persist once. Repeating an identical request returns the original receipt. No analytics payload may include a choice.
- Ask a second session for the receipt and inspect its entire response. Test a timeout after persistence, then retry.
