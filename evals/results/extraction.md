# Extraction eval (2026-12-13)

25 labeled conversations × 7 fields (name, company, role, email, followUpDate, intent, seniority), scored against the production `analyze_capture` prompt. The model is told today is 2026-12-12, as the app would tell it. "Made up" counts fields that should have been empty but were filled in.

| Model | Field accuracy | All 7 fields right | Made up | Unclear names flagged | Errors | p50 | p95 | Cost / capture |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| openai/gpt6_luna | 100.0% | 25/25 | 0 | 2/3 | 0 | 2.8 s | 3.4 s | $0.0003 |
| aws/claude5_5_sonnet | 99.4% | 24/25 | 0 | 2/3 | 0 | 5.2 s | 7.7 s | $0.0098 |
| aws/claude5_5_haiku | 97.1% | 20/25 | 0 | 3/3 | 0 | 5.9 s | 7.1 s | $0.0007 |

## Per field

| Model | name | company | role | email | followUpDate | intent | seniority |
| --- | --- | --- | --- | --- | --- | --- | --- |
| openai/gpt6_luna | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| aws/claude5_5_sonnet | 100.0% | 100.0% | 100.0% | 100.0% | 96.0% | 100.0% | 100.0% |
| aws/claude5_5_haiku | 100.0% | 100.0% | 92.0% | 100.0% | 92.0% | 100.0% | 96.0% |
