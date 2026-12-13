# Ask Ghosty search eval (2026-12-13)

25 questions over 25 contacts (the production model's extractions of the labeled conversations), ranked by the deployed `search_contacts` SQL in a local Postgres with pgvector. As in the app, the keyword leg gets the question without its question-phrasing words (`keywordQuery`). "Paraphrase" questions share no key word with the right contact (e.g. "music streaming" for someone at Spotify). Embeddings: CreateAI openai/te3s, $0.0000 for all 50 texts.

| Ranking | Top result right | Right one in top 3 | MRR | Keyword questions, top 3 (12) | Paraphrase questions, top 3 (13) |
| --- | --- | --- | --- | --- | --- |
| Keyword only | 68.0% | 76.0% | 0.728 | 12/12 | 7/13 |
| Meaning only | 84.0% | 96.0% | 0.906 | 12/12 | 12/13 |
| Hybrid (app) | 84.0% | 100.0% | 0.920 | 12/12 | 13/13 |

## Rank of the first right contact, per question

| Question | Kind | Keyword only | Meaning only | Hybrid (app) |
| --- | --- | --- | --- | --- |
| Who works at Datadog? | keyword | 1 | 1 | 1 |
| Who mentioned the SRE internship? | keyword | 1 | 1 | 1 |
| Who talked about a data marketplace? | keyword | 1 | 1 | 1 |
| Who is a recruiter at Meta? | keyword | 1 | 1 | 1 |
| Who offered to do a mock interview? | keyword | 1 | 1 | 1 |
| Who can refer me to Google? | keyword | 1 | 1 | 1 |
| Who gave me tips about the Apple interview loop? | keyword | 1 | 1 | 1 |
| Who is a product manager? | keyword | 1 | 1 | 1 |
| Which startup founder is looking for a founding engineer? | keyword | 1 | 1 | 1 |
| Who said there is a fellowship I should apply to? | keyword | 1 | 1 | 1 |
| Who invests in developer tools? | keyword | 1 | 2 | 2 |
| Who is the VP of engineering I met? | keyword | 2 | 1 | 1 |
| Which journalist could cover my launch? | paraphrase | 1 | 1 | 1 |
| Do I know anyone at a music streaming company? | paraphrase | – | 1 | 2 |
| Who could help me get into robot manipulation research? | paraphrase | 1 | 1 | 1 |
| Who can critique my UI design work? | paraphrase | – | 1 | 1 |
| Who offered to look over my grad school essay? | paraphrase | 5 | 1 | 1 |
| Who is hiring in fintech? | paraphrase | 1 | 1 | 1 |
| Anyone working on AI for hospitals or patients? | paraphrase | 1 | 1 | 1 |
| Who knows about chips for running neural networks? | paraphrase | – | 1 | 1 |
| Is there a venture capitalist in my network? | paraphrase | – | 2 | 2 |
| Who works in government or public-service tech? | paraphrase | 2 | 1 | 1 |
| Who lives in South America? | paraphrase | – | 1 | 2 |
| Who could connect me with a machine learning team? | paraphrase | 1 | 7 | 1 |
| Who works on cloud file storage? | paraphrase | 1 | 2 | 1 |
