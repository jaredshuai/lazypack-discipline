(*
Source: scripts/fixtures/sample-formal/reserve.mjs:2-5
Tracks: reserve (one atomic reservation)
Shared variables: used
Source read at fab357b0aded7c288feb293178132161c7e66670
Assumptions: finite positive limit; no release; calls are atomic. WF_used(Next) assumes the caller keeps retrying until full; reserve alone does not ensure this.
*)
---- MODULE Reservation ----
EXTENDS Naturals
CONSTANT Limit
VARIABLE used
Init == used = 0
Next == IF used < Limit THEN used' = used + 1 ELSE UNCHANGED used
Spec == Init /\ [][Next]_used /\ WF_used(Next)
WithinLimit == used <= Limit
Full == used = Limit
EventuallyFull == <>Full
====
