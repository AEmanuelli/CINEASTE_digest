# Security Specification — Cinéaste Digest

## 1. Data Invariants
1. Every document lives under `/users/{userId}` and belongs exclusively to `userId` (`request.auth.uid == userId` and `request.auth.token.email_verified == true`).
2. `ownerId` is immutable and must equal `request.auth.uid` on every create and update.
3. No cross-user reads or lists exist anywhere in the application.
4. All personal PII (`nom`, `telephone`, `email`, `naissance`, `physique`, `experience`) resides inside `/users/{userId}/private/profile`.
5. Every `CastingItem` must reference an existing parent `CastingDigest` owned by the same user (`exists(/databases/$(database)/documents/users/$(userId)/digests/$(incoming().digestId))`).
6. All `createdAt` and `updatedAt` timestamps must match `request.time`; `createdAt` is immutable on update.
7. Every string and integer field enforces strict type and boundary checks synchronized with `firebase-blueprint.json`.
8. Document IDs match `^[a-zA-Z0-9_\-]+$` with maximum length 128.
9. A `CastingItem` whose `statut` is `'archive'` cannot be modified except by explicitly restoring/updating notes or deleting—we restrict terminal state `'refuse'` and `'archive'` transitions cleanly or treat `'envoye'` as locked against editing `mailObjet`/`mailCorps` (only `notes`/`statut` can change after `'envoye'`).

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read** of `/users/alice/private/profile`.
2. **Cross-user read** of `/users/bob/private/profile` while signed in as `alice`.
3. **Unverified email write** creating `/users/alice` with `email_verified: false`.
4. **Owner spoofing** creating `/users/alice/private/profile` with `ownerId: "bob"`.
5. **Shadow field injection** creating `/users/alice/private/profile` with `isAdmin: true`.
6. **ID poisoning** creating `/users/alice/digests/<1500 chars>` with an invalid oversized ID.
7. **Value poisoning** updating `/users/alice/castings/c1` with `score: 999` or `mailCorps: "<10KB string>"`.
8. **Orphaned casting** creating `/users/alice/castings/c1` with a non-existent `digestId: "missing"`.
9. **Client timestamp forgery** creating `/users/alice/digests/d1` with `createdAt: "2020-01-01T00:00:00Z"`.
10. **Immutable field tampering** updating `/users/alice/castings/c1` changing `ownerId` or `digestId` or `createdAt`.
11. **Unrestricted list query** listing `/users/bob/castings` while signed in as `alice`.
12. **Terminal content tampering** updating `mailCorps` on a `CastingItem` whose `statut` is already `'envoye'`.
