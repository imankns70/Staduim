# Diversity Question Bank — 1,000-question batch

## Scope
- 1,000 new Persian multiple-choice questions for men's association football only.
- Exclude women's football and all forms of futsal.
- Cover Iran and Europe evenly: 500 questions each.
- Do not include historical head-to-head match-result questions.
- Keep historical facts approachable; avoid obscure trivia that discourages casual players.
- Preserve every existing production question and all baseline data.

## Planned distribution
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

## Production and quality gates
1. Build the batch as ten reviewable sub-batches of 100, then assemble them into one 1,000-record JSONL package.
2. Every question must have one unambiguous correct answer, four distinct plausible options, a concise explanation, and a direct HTTPS source.
3. Prefer official FIFA, AFC, UEFA, IFAB, national federation, competition, and club sources.
4. Reject exact and normalized prompt/key collisions against the existing Production bank and all previously approved batches.
5. Reject near-duplicate facts and repeated templates that merely swap team/player names.
6. Keep questions accessible: no obscure historical head-to-head scores, and no excessively difficult date trivia.
7. Add automated checks for schema, options, correct answer, source domains, category/family counts, difficulty distribution, and duplicate prompts/keys.
8. Keep this package separate from the live bank until validation and explicit approval for import.

## Existing bank protection
- Never delete, reset, truncate, or overwrite existing questions or baseline records.
- This branch contains planning and new question content only; it must not perform Production database writes or deployments.
