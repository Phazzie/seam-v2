# Existing data

For each old format identify its owner, version detector, fields to preserve, privacy restrictions, destination and promise ID. Record explicit consent for any transfer.

1. Read a synthetic archive containing one valid and one damaged entry. Show what can be recovered. Prevent destructive writes while damage remains.
2. Migrate a copy. Interrupt after the first write, retry and compare record identities, content, ownership and counts.
3. Open the result with the new reader and verify access from a different account is denied.
4. Restore the original copy. Record the restore command, observed result, responsible person and cutover decision. Keep real user data out of evidence.
