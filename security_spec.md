# Security Specification & TDD Plan — Datasheet Studio (Firestore)

## 1. Data Invariants

1. **Authentication & Email Verification:** Every read (`get`, `list`) and write (`create`, `update`, `delete`) on `/datasheets/{datasheetId}` requires a signed-in Firebase Auth user with `request.auth.token.email_verified == true`.
2. **Ownership & Admin Boundary:** A `DatasheetRecord` belongs strictly to its creator (`ownerId == request.auth.uid`). Only the owner or the verified bootstrapped administrator (`request.auth.token.email == 'vogelthomas97@gmail.com'`) can read, update, or delete the record.
3. **Immutability:** Once created, `id`, `ownerId`, and `createdAt` are immutable across all updates (`incoming().id == existing().id`, `incoming().ownerId == existing().ownerId`, `incoming().createdAt == existing().createdAt`).
4. **Temporal Integrity:** `createdAt` (on `create`) and `updatedAt` (on `create` and `update`) must equal `request.time`. Client-supplied arbitrary timestamps are rejected.
5. **Path & ID Hardening:** `datasheetId`, `data.id`, and `data.ownerId` must match `^[a-zA-Z0-9_\-]+$` and stay within `1..128` characters. `data.id` must equal `datasheetId`.
6. **Strict Schema & No Shadow Fields:** Only explicitly allowlisted keys (`hasAll` + `hasOnly`) are permitted on `DatasheetRecord` and `document`. All strings and lists enforce upper bounds (`.size() <= MAX`).
7. **PII Isolation:** No emails, phone numbers, or personal addresses are stored in `/datasheets/{datasheetId}`.
8. **Secure List Queries:** `allow list` strictly evaluates `resource.data.ownerId == request.auth.uid || isAdmin()`, preventing blanket collection scraping.

## 2. "Dirty Dozen" Adversarial Payloads

| # | Attack Scenario | Target Operation | Expected Result |
|---|-----------------|------------------|-----------------|
| 1 | Unauthenticated user attempts `get` / `list` / `create` | `/datasheets/ds-1` | `PERMISSION_DENIED` |
| 2 | Signed-in user with `email_verified: false` attempts `create` | `/datasheets/ds-2` | `PERMISSION_DENIED` |
| 3 | Identity spoofing: `ownerId` set to another user's UID on `create` | `/datasheets/ds-3` | `PERMISSION_DENIED` |
| 4 | Shadow / ghost field injection (`isAdmin: true`) in root payload | `/datasheets/ds-4` | `PERMISSION_DENIED` |
| 5 | Shadow / ghost field injection (`extraHack: 1`) inside `document` map | `/datasheets/ds-5` | `PERMISSION_DENIED` |
| 6 | Timestamp tampering: client passes past/future `createdAt` instead of `request.time` | `/datasheets/ds-6` | `PERMISSION_DENIED` |
| 7 | Path variable ID poisoning: `datasheetId` contains spaces or `$` or >128 chars | `/datasheets/bad id$` | `PERMISSION_DENIED` |
| 8 | Mismatched `data.id !== datasheetId` | `/datasheets/ds-8` | `PERMISSION_DENIED` |
| 9 | Immutable field mutation: user attempts to change `ownerId` or `createdAt` on `update` | `/datasheets/ds-9` | `PERMISSION_DENIED` |
| 10 | Value poisoning: `tag` is a boolean or >60 chars on `update` | `/datasheets/ds-10` | `PERMISSION_DENIED` |
| 11 | Unbounded array attack: `leftSections` has >30 items or non-map element `[0]` | `/datasheets/ds-11` | `PERMISSION_DENIED` |
| 12 | Cross-tenant read/list/delete: non-owner non-admin queries or deletes another user's datasheet | `/datasheets/ds-other` | `PERMISSION_DENIED` |
