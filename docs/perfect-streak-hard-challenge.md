# Adaptive hard-question challenge

The daily quiz keeps its regular five-question, 100-point score unchanged. A player earns one perfect-streak step for each distinct published non-legacy contest whose best completed run is 100/100.

## Rules

- Count distinct contests, not attempts. Replaying the same contest cannot add another streak step.
- Only completed runs from the current timed-quiz system count; imported legacy runs are excluded.
- The best score for a contest is used, matching the existing best-run scoring rule.
- The next contest after five consecutive perfect contests receives one additional hard question as card 6.
- The bonus question is selected from approved or retired legacy questions that have no `question_bank_metadata` row. In the current rebuild dataset this is the 10,316-question legacy pool; the 200 tagged questions stay in the regular bank. Original easy/medium labels do not restrict this pool: every eligible legacy question is presented as a hard challenge.
- A player never receives the same bonus question twice. A question already selected in the same run is excluded.
- Challenge rounds receive 20 extra seconds (110 seconds total). The bonus card is worth zero regular quiz points. A correct answer earns one separate challenge point and is not written to the championship score ledger.
- Assigning the challenge resets the streak. The challenge-bearing contest itself does not count toward the next streak, whether the bonus answer is right, wrong, or unanswered.
- A wrong or unanswered bonus question does not change the five regular questions' score or the three existing profile badges.

The challenge is assigned once per user and contest. It is persisted with the run and item so refreshes and retries cannot generate a different question or award the same challenge twice.
