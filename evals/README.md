# Ghosty AI evals

Three evals that measure Ghosty's AI features with **the production code**: each runner imports the same prompt, validation and SQL the deployed Edge Functions use, so a score here is a score for what the app actually runs. Results are written to [`results/`](results/) (a JSON file with every sample, and a Markdown summary).

| Eval | What it measures | Data | Run |
|---|---|---|---|
| [Extraction](extraction/) | Contact card from a conversation: name, company, role, email, follow-up date, intent, seniority | 25 labeled conversations (made up), incl. misheard names, a spoken email, a deadline that isn't a follow-up date, a person with no name, the user mentioning their own employer | `npm run eval:extraction` |
| [Business cards](cards/) | Card photo → name, title, company, email, phone, URL; rejecting a non-card | 16 generated cards in 9 photo conditions + 1 non-card image | `npm run eval:cards` |
| [Search](search/) | Ask Ghosty retrieval: keyword vs meaning vs hybrid ranking | 25 questions over the 25 extracted contacts | `npm run eval:search` (after extraction) |

`npm run eval` runs all three. They need `CREATEAI_ACCESS_TOKEN` in `.env` and call ASU CreateAI (about $1.20 for everything at today's prices). The scorers have their own tests: `npm run test:deno`.

## Results (12 Dec 2026)

**Extraction**: 25 conversations × 7 fields. The model is told today's date, as the app does.

| Model | Field accuracy | All 7 right | Made-up fields | Median | Cost / capture |
|---|---|---|---|---|---|
| openai/gpt6_luna (the app's model) | **100%** | 25/25 | 0 | 2.8 s | $0.0003 |
| aws/claude5_5_sonnet | 99.4% | 24/25 | 0 | 5.2 s | $0.0098 |
| aws/claude5_5_haiku | 97.1% | 20/25 | 0 | 5.9 s | $0.0007 |

**Business cards**: 16 cards × 6 fields, resized and compressed exactly as the app uploads them.

| Model | Field accuracy | Every field right | Rejected the non-card | Median | Cost / card |
|---|---|---|---|---|---|
| aws/claude5_5_haiku (the app's model) | **100%** | 16/16 | yes | 1.3 s | $0.0002 |
| gcp-deepmind/geminiflash3_5 | 100% | 16/16 | yes | 1.9 s | $0.0026 |
| openai/gpt4o | 97.9% | 15/16 | yes | 2.8 s | $0.0098 |

**Search**: 25 questions; 13 are paraphrases that share no key word with the right contact.

| Ranking | Top result right | Right one in top 3 | MRR |
|---|---|---|---|
| Keyword only (Postgres full-text) | 68% | 76% | 0.728 |
| Meaning only (pgvector, te3s embeddings) | 84% | 96% | 0.906 |
| **Hybrid, as the app ranks (RRF)** | **84%** | **100%** | **0.920** |

## What the evals changed

- **Production models were picked on these numbers.** Text: GPT-6 Luna (most accurate, fastest and ~30× cheaper than Claude Sonnet 5.5 here). Cards: Claude Haiku 5.5 (every field right, fastest, ~50× cheaper than GPT-4o).
- **Claude Sonnet 5.5 ignores a stated date.** In a first run that told every model "today is 2026-03-10", Sonnet anchored relative dates ("Friday", "3/23") to the real current date and got 40% of follow-up dates right ([results/extraction-stated-date.md](results/extraction-stated-date.md)). In the app the stated date is the phone's date, so this only bites when the two differ, e.g. late evening in Arizona when the server's UTC date is already tomorrow. The default model follows the stated date.
- **Question words were removed from the keyword leg of search.** The first hybrid run ranked worse than meaning-only (76% top-1, MRR 0.860): words every question contains ("who", "works", "know") matched almost every contact and drowned out real matches. `keywordQuery()` now drops them before the keyword search. This change was made *after* seeing that run, so the hybrid number above is not from a held-out set.

## Limits

- The sets are small (25 / 16 / 25) and made up; a 100% here means "no failures on these cases", not "never wrong". Treat them as regression tests: rerun after any prompt or model change.
- The cards are drawn by [`cards/make_cards.py`](cards/make_cards.py) and degraded in software (angle, dim light, blur, low resolution, glare); real photos of real cards will be harder.
- Each run is one sample per case; model output varies a little between runs (e.g. GPT-6 Luna flagged 3/3 unclear names in one run and 2/3 in another).
