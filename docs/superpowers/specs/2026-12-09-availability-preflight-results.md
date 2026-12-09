# Availability pre-flight — results

Run on 9 December 2026 against the live database (Neon project `snowy-tooth-29200550`, branch `production`, database `neondb`). The queries only read data; nothing was changed.
Script: [`scripts/sql/availability-preflight.sql`](../../../scripts/sql/availability-preflight.sql). Run it again immediately before roadmap step 1.1.

| Check | Result |
| --- | --- |
| Active talent bookings | 5 (3 upcoming) |
| Events with talent assigned | 27 (1 upcoming) |
| `talent_availability` rows | 4 |
| Talents | 9 |
| Booking vs booking clashes | **0** |
| Event vs booking clashes | **0** |
| Event vs event clashes (same talent) | **0** |
| Unavailable day vs booking | **0** |
| Unavailable day vs event | **0** |
| Event talent ids that match no talent | 0 |
| Events with talent but **no end time** | 25 → flagged for review, assumed to last 4 hours |
| Events whose end time is **before their start** | 2 → flagged for review, assumed to last 4 hours (probably events that end after midnight but were saved with the start date) |
| Bookings linked to an event | 0 |
| `btree_gist` extension available | yes |

## What this means for step 1.1

- No existing data stops the overlap constraints from being switched on.
- The 27 events will be copied into the central schedule. All 27 get a `needs_review` flag: 25 have no end time and the other 2 end before they start. Only 1 of these events is still upcoming, so in practice there is one event to fix.
- `bookings` currently has no rows linked to events. Event participation comes only from `events.talent_ids`, which confirms the decision to mirror that array into the schedule.
