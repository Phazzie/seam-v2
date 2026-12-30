# Visible states for each action

Record the promise ID, actor, trigger, visible text, focus destination, persisted state and recovery test for each applicable row.

| State | Example for saving a private vote |
| --- | --- |
| Loading | Announce progress and prevent a duplicate submission. |
| Empty | Explain how to select the first choice. |
| Denied | Clear private fields and offer sign-in without revealing poll membership. |
| Timed out | Show that the outcome is unknown. Keep the local choice private. |
| Retry | Reuse the request ID, restore focus and confirm exactly one receipt. |

Repeat by keyboard, on a small screen, after refresh and under another account.
