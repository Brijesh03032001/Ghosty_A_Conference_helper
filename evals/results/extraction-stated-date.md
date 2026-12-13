# Extraction eval (2026-12-13)

25 labeled conversations × 7 fields (name, company, role, email, followUpDate, intent, seniority), scored against the production `analyze_capture` prompt. "Made up" counts fields that should have been empty but were filled in.

| Model | Field accuracy | All 7 fields right | Made up | Unclear names flagged | Errors | p50 | p95 | Cost / capture |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| openai/gpt6_luna | 100.0% | 25/25 | 0 | 3/3 | 0 | 3.0 s | 7.2 s | $0.0003 |
| aws/claude5_5_sonnet | 91.4% | 10/25 | 0 | 3/3 | 0 | 7.8 s | 9.5 s | $0.0129 |
| aws/claude5_5_haiku | 97.7% | 21/25 | 0 | 3/3 | 0 | 6.4 s | 7.7 s | $0.0008 |

## Per field

| Model | name | company | role | email | followUpDate | intent | seniority |
| --- | --- | --- | --- | --- | --- | --- | --- |
| openai/gpt6_luna | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| aws/claude5_5_sonnet | 100.0% | 100.0% | 100.0% | 100.0% | 40.0% | 100.0% | 100.0% |
| aws/claude5_5_haiku | 100.0% | 100.0% | 96.0% | 100.0% | 92.0% | 100.0% | 96.0% |
