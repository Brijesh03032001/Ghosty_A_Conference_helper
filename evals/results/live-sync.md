# Live sync latency (2026-12-12)

20 changes to one contact's role, written on the hosted Supabase database with `supabase db query --remote` (standing in for a second device). Each was timed in the app from the change's server \`commit_timestamp\` to the moment the Zustand store applied it (iPhone 18 Pro simulator in Expo Go, development bundle, home Wi-Fi). Server and Mac clocks are both NTP-synced, so a few tens of ms of skew is possible either way.

| Changes | Median | p90 | Min | Max |
| --- | --- | --- | --- | --- |
| 20 | 289 ms | 473 ms | 49 ms | 557 ms |

Samples (ms, in order): 183, 557, 410, 342, 313, 136, 67, 473, 352, 219, 138, 80, 548, 459, 399, 297, 281, 237, 198, 49
