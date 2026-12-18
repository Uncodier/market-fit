# Records and POS schema rollout — December 18, 2026

The following migration sources were installed on shared Makinari at 21:11 UTC,
after a rolled-back rehearsal. Each has one exact-source migration history entry.

| Version | Database change |
| --- | --- |
| `20261217020000` | Same-site category reparenting with version and cycle checks |
| `20261217030000` | Category cover presets and private, RLS-protected comments |
| `20261217034500` | User-scoped `record_can_edit` computed field |
| `20261217035000` | Service-only diagram write with a record-level actor check |
| `20261218010000` | Service-only cancellation of a proven precommit POS checkout |

A fresh connection verified hashes and execution privileges. The diagram bridge
denied a nonexistent document. The comments schema was not exposed through the
Data API, and anonymous calls to the comments and POS RPCs were denied. No live
checkout, payment, document edit, or access grant was used for validation.

This is a schema release, not a release of the new application writers. The
member-access migration was **not** installed. Deploy and verify record-level
checks in all readers and writers and retire old writers before granting access.
The previously installed `20261217010000_records_multiselect.sql` is unchanged.