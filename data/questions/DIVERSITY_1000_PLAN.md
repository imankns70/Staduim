# Diversity Question Bank — 1,000-question batch

## Scope
- 1,000 new Persian multiple-choice questions for men's association football only.
- Explicitly exclude women's football and all forms of futsal.
- 500 Iran and 500 Europe across the complete package.
- No historical head-to-head match-result questions.
- Historical questions must remain approachable for casual players.
- Preserve every existing Production question and all baseline data.

## Distribution across the complete 1,000
| Family | Iran | Europe | Total |
|---|---:|---:|---:|
| Players | 125 | 125 | 250 |
| Clubs | 100 | 100 | 200 |
| National teams | 75 | 75 | 150 |
| Tournaments and competitions | 75 | 75 | 150 |
| Football history | 75 | 75 | 150 |
| Laws of the game | 50 | 50 | 100 |
| **Total** | **500** | **500** | **1,000** |

## Difficulty
- Easy: 500
- Medium: 400
- Hard: 100

## Progress
- Batch 01 is complete: 100 questions (50 Iran, 50 Europe; 50 easy, 40 medium, 10 hard).
- Batch 01 has a dedicated source ledger and automated validation.
- Batch 02 is complete: `diversity-1000-batch-02.jsonl` contains 100 questions (50 Iran, 50 Europe; 50 easy, 40 medium, 10 hard), with a separate source ledger.
- Before continuing, nine questions in batch 01 that asked about historical final opponents, scores or decisive goals were replaced with club, tournament venue, award and national-team achievement facts. The batch remains at 100 questions with the original category and difficulty distribution.
- Exact key/prompt checks against the consolidated 250-question pilot found one repeated prompt in batch 01; it was replaced with a distinct AFC-sourced stadium question. Both 100-question batches are now checked against all 250 pilot questions.
- No women's football or futsal content is permitted.

## Production method
- Ten reviewable sub-batches of 100 questions.
- Each sub-batch targets 50 Iran and 50 Europe questions.
- Each sub-batch targets 50 easy, 40 medium and 10 hard questions.
- Each record must have one unambiguous answer, four distinct plausible options, a concise explanation, and a direct HTTPS source.
- Prefer official FIFA, AFC, UEFA, IFAB, national federation, competition and club sources.
- Check exact and normalized prompt/key collisions against Production and all prior batches.
- Review semantic overlap so the same fact is not repeatedly reworded or merely assigned to another player/club.
- Add automated validation for schema, source domains, answer/options, exclusions, distribution and duplicates.

## Exclusions
- No women's football.
- No futsal (men's or women's).
- No historical head-to-head score/result trivia.
- No obscure date trivia or unnecessarily difficult recall questions.

## Production safety
- Keep all ten batches separate from the live bank until review and explicit import approval.
- Never delete, reset, truncate or overwrite existing questions or baseline records.
- This branch must not perform Production database writes or Worker deployments.


## Final preflight after batch 02
- All 200 records were checked against the live Production key and normalized-prompt columns after the batch 01 duplicate was replaced.
- Result: zero key collisions and zero prompt collisions.
- These 200 records remain in this repository branch only; they have not been imported into Production.
