# Business-card eval (2026-12-13)

16 generated cards × 6 fields (name, title, company, email, phone, url), plus one image that isn't a card. Images are resized and compressed like the app does before upload (1280 px, JPEG 70%).

| Model | Field accuracy | Every field right | Rejected non-card | Errors | p50 | p95 | Cost / card |
| --- | --- | --- | --- | --- | --- | --- | --- |
| openai/gpt4o | 97.9% | 15/16 | yes | 0 | 2.8 s | 4.6 s | $0.0098 |
| aws/claude5_5_haiku | 100.0% | 16/16 | yes | 0 | 1.3 s | 3.3 s | $0.0002 |
| gcp-deepmind/geminiflash3_5 | 100.0% | 16/16 | yes | 0 | 1.9 s | 4.5 s | $0.0026 |

## By photo condition (field accuracy)

| Model | clean | angled | dim | blur | lowres | heavy-blur | tiny | steep | glare |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| openai/gpt4o | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 66.7% | 100.0% | 100.0% |
| aws/claude5_5_haiku | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| gcp-deepmind/geminiflash3_5 | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |

## Per field

| Model | name | title | company | email | phone | url |
| --- | --- | --- | --- | --- | --- | --- |
| openai/gpt4o | 100.0% | 100.0% | 100.0% | 100.0% | 93.8% | 93.8% |
| aws/claude5_5_haiku | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| gcp-deepmind/geminiflash3_5 | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
