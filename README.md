# XPRS Portal

XPRS Portal is a FastAPI application for exploring individual gene contributions
to a polygenic risk score (PRS). It combines an individual-centred, multi-disease
workspace, PRS visualizations, common- and rare-variant evidence, biomedical
literature, Open Targets associations, and an OpenRouter-powered explanatory
chatbot.

The software is distributed under GPL-3.0 in keeping with the upstream XPRS
project. See `NOTICE.md` for attribution and third-party material notices.

The public cohort is derived from the 1000 Genomes Project. The same codebase
can also serve K-PREDICT as an authenticated private deployment from an external
data root. K-PREDICT data are never bundled or committed to this repository.

A fresh clone runs against the bundled `DEMO_HG00436` profile. The complete
processed 503-sample XPRS dataset is distributed separately; see
[`DATA_ACCESS.md`](DATA_ACCESS.md).

## Disease support

The interface presents this K-PREDICT disease order:

1. Breast Cancer
2. Type 2 Diabetes
3. Gastric Cancer
4. Colorectal Cancer
5. Uterine Cancer
6. Thyroid Cancer
7. Prostate Cancer
8. Pancreatic Cancer
9. Coronary Artery Disease
10. Myocardial Infarction

An authenticated K-PREDICT deployment enables whichever validated disease
artifacts are present in its configured private release. The public 1000 Genomes
demo remains breast-cancer-only. Cohort and disease availability are evaluated
independently, so enabling a K-PREDICT disease never exposes it in the public
cohort.

Literature retrieval can still answer explicit questions about other diseases
when papers for the selected genes are available.

## Portal workflow

- The **start page** (`/`) chooses the cohort and takes the K-PREDICT access
  code; individuals are chosen in the workspace.
- The **individual workspace** (`/individual`) lists every disease with the
  individual's PRS percentile and rare-variant badges, and the continuous-trait
  PRS (42 traits in the current K-PREDICT release, coloured neutrally, since a
  high trait score is not a risk in itself). For the selected disease it shows
  the cohort PRS density, the top and bottom gene contributions, the
  rare-variant findings (K-PREDICT) and a downloadable PDF report for that
  disease. Common- and rare-variant evidence are never combined into one score.
- The individual bar's chips (diseases in the top 10%, rare-variant panel
  alerts and carrier findings, traits in the top or bottom 5%) open the list
  behind each count; a disease opens its evidence, a trait its group. PRS and
  rare-variant findings are listed separately.
- The **chatbot** keeps one conversation per individual. Switching disease
  changes the evidence column and the conversation continues; a divider marks
  the switch and offers that disease's summary if it has none yet. Each
  summary and answer uses one disease's context, the one selected when it was
  asked, and is tagged with it (the tag selects that disease). References are
  numbered across the conversation and grouped by the disease they were cited
  for, with papers cited for two or more diseases in their own group.
  A question that names another disease shows a hint before it is sent
  (matched in the browser against disease names and synonyms in English and
  Korean, such as "heart" for the two heart diseases). It offers asking with
  that disease selected, with the current one, or about the diseases
  together. A question about several diseases needs a summary for each (the
  hint offers to write the missing ones first). Its answer opens with a
  portal-written list of each disease's main report genes and any genes
  shared between them, then discusses shared biology from cited literature;
  it never compares or combines risk across diseases, since each PRS comes
  from its own model. Up to three diseases; questions about "all my
  diseases" are not supported yet.
- Summaries start from the conversation: the divider for the selected
  disease offers its summary. For an individual with two or more disease
  models, a strip of disease buttons is frozen above the conversation (a
  tick marks a disease already summarised, and its button jumps to that
  summary). A **Reranker** button in the chat header switches the literature
  reranker on or off for the next summary or answer only, without changing
  the server default. The **settings** menu (gear, page header) holds the
  language and the answer-generation model.
- The individual picker's **Filter** (K-PREDICT) narrows the list by one
  disease's PRS percentile band, rare-variant status and panel gene, and opens
  a match on that disease. A finding drawer gives the underlying ClinVar,
  consequence, confidence, allele-frequency and disease-panel context, and, when
  configured, matching ClinGen Actionability reports as references.
- **Mothballed:** the K-PREDICT Cohort Analysis page (`/cohort-analysis`) and the
  cross-disease gene heatmap (`/api/kpredict/cross-disease-gene-heatmap`) still
  work but are no longer linked from the portal.
- **About XPRS** summarises the published method and separates the views that
  come from XPRS from those the portal adds.

## Stack

- FastAPI and Pydantic backend
- Vanilla HTML, CSS and JavaScript frontend; Plotly (pinned CDN version) for
  plots; vendored KaTeX, marked and DOMPurify (chat answers are sanitised before
  display)
- OpenRouter for generation and GPT-6 Luna reference extraction
- Europe PMC REST API with Semantic Scholar as an emergency literature fallback
- ChromaDB dense retrieval with BGE-M3 embeddings
- MedCPT cross-encoder reranking
- Pandas/Parquet plot-data cache
- ReportLab PDF reports

The `openai` Python package is used only as an OpenAI-compatible protocol client
for OpenRouter and local vLLM servers. Direct OpenAI and DashScope/Qwen provider
credentials are not supported or required by the current setup.

## Literature retrieval flow

For each gene, the portal maintains separate Chroma metadata pools for general
literature and phenotype-specific literature. Provider-specific query responses
are cached separately, while eligible records share one source-tagged Chroma
collection. A request follows this sequence:

1. Reuse any indexed general and primary-disease pools. For a cold gene, query
   the public Europe PMC REST API and index up to 25 source results.
2. Skip the second, disease-specific Europe PMC request when the general pool
   already contains at least five eligible papers, including at least two that
   explicitly match the active disease. Otherwise, query the disease-specific
   pool to restore relevant evidence.
3. If Europe PMC and the local index still provide no usable literature, let
   answer generation continue and enqueue one Semantic Scholar request capped
   at 10 raw papers as an emergency background fallback. The chatbot never
   waits for this request.
4. Treat that one successful Semantic Scholar request as the completed fallback
   search for the gene and pool. Neither the chatbot nor the admin page
   paginates it or tries alternate query aliases automatically.
5. Analyze the question as `primary_disease`, `other_disease`, or
   `disease_neutral`.
6. Retrieve a fixed union of dense candidates from relevant phenotype and
   general pools.
7. For an explicitly named non-primary disease, populate a disease-specific
   Europe PMC pool on demand and enqueue one Semantic Scholar fallback page
   only when no usable local literature is available.
8. Rerank the candidate union with `ncbi/MedCPT-Cross-Encoder`.
9. Apply a small metadata adjustment:
   - direct requested-disease evidence receives a soft boost;
   - general mechanistic evidence remains available as fallback;
   - other-disease evidence is retained rather than discarded;
   - neutral questions modestly prefer general evidence, with the active
     primary disease used only as a tie-breaking context.
10. Return the highest-ranked papers with `disease_match`, `source_pool`, raw
   reranker score, and target-phenotype metadata.

Semantic Scholar fallback work runs outside the interactive answer path through
one serialized worker. Duplicate jobs are coalesced, interactive Europe PMC
retrieval takes priority, and provider rate-limit status is visible to the
administrator. A failed request may be retried later; a successful response is
terminal even when none of its 10 raw papers passes the indexing rules. Results
are deduplicated across providers and query pools. Eligibility requires a
paper ID, abstract, validated gene identity, and at least one citation;
correction, erratum, retraction, and expression-of-concern notices are excluded.
Short symbols that can also be ordinary acronyms are searched with gene-sense
context and require either an official name/alias match or semantic identity
validation, so broader fallback queries cannot make acronym collisions citable.
A versioned final citation gate prevents records produced by older
lexical-only rules from being used while their pool is rebuilt. These corpus
limits do not depend on the answer-generation model.

Disease-aware ranking is not a hard quota. A substantially stronger paper from
another disease can still outrank a weak primary-disease paper.

Reference links prefer PubMed Central when a PMCID is available and PubMed when
only a PMID is available. Semantic Scholar remains the link destination for
fallback records without an NCBI identifier.

## Repository layout

```text
agents/                 Retrieval, conversation, evidence, and explanation agents
routes/                 FastAPI route modules
static/                 Landing page, dashboard, CSS/JS, and vendored browser assets
data/                   Public-data manifest/provenance; runtime data is external
docs/                   Data-contract and deployment documentation
r/                      Documentation for the ignored legacy RDS input location
ref/                    Curated XPRS/PRS methodology notes
benchmarks/             Retrieval questions, scripts, and lightweight reports
scripts/                Maintenance and benchmark utilities
tests/                  Focused retrieval-policy and ingestion tests
server.py               FastAPI entry point
runtime_agents.py       Shared agent/model construction
config.py               Environment and path configuration
```

Runtime directories (`logs/`, provider caches, and `chroma/`), local environments,
secrets, source-paper copies, large cohort artifacts, and generated benchmark
corpora are excluded through `.gitignore`. Plot payloads are generated in memory
and are not stored under `static/`.

## Setup

```bash
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Populate `OPENROUTER_API_KEY` and, optionally, `S2_API_KEY`. Semantic Scholar can
fall back to its slower public endpoint when its key is absent or rejected.
Every OpenRouter request is routed with Zero Data Retention required and provider
data collection denied. The application refuses to call OpenRouter when that
policy is disabled.

The repository's `.env.example` selects the bundled one-individual demo data.
See `DATA_ACCESS.md` for the complete processed-data profile. Maintainers with
the reviewed `r/data.RDS` source can rebuild the full Python plot cache with:

```bash
python build_parquet.py
```

This conversion utility is limited to the legacy public breast-cancer profile.
It is not the importer for private multi-disease data.

The private cohort contract and audit workflow are documented in
[`docs/private-cohort-onboarding.md`](docs/private-cohort-onboarding.md).
The corresponding importer and independent release validator are
`scripts/import_kpredict_data.py` and `scripts/validate_kpredict_import.py`.

Run locally:

```bash
uvicorn server:app --host 127.0.0.1 --port 9009
```

The first retrieval initializes BGE-M3 and MedCPT. Hugging Face model weights
are downloaded to the user cache when not already available.

## Retrieval administration

The unlinked `/admin/documents` page browses the literature index gene by gene:
each gene's pools (General first, then one per disease) with their papers,
five at a time with "Show all" / "Show fewer", a filter for genes with empty
disease pools, paper search, and a coverage-by-disease table. One paper can be
removed from one pool after confirmation. For an index built from the NCBI bulk
files, the page reads `pool_manifest.json`, which the build writes next to the
Chroma files and which lists every pool built, empty ones included; for an
older index, `scripts/build_bulk_literature.py manifest --chroma-dir DIR`
writes it. Without a manifest the page shows only pools that have papers.

The live-search tools described below moved to the unlinked `/admin/retrieval`
page, linked from `/admin/documents` when `LITERATURE_LIVE_SEARCH` is on. That
page combines retrieval-coverage monitoring with the earlier gene-by-gene
ChromaDB document browser. Its coverage table is
cohort-neutral: it reports every gene observed in a provider cache or ChromaDB,
along with cached query responses, indexed documents, per-source query status,
manual indexing or retry actions, and active cooldowns. It does not divide genes
into the legacy public-cohort plan and an "outside plan" group.

For missing or interrupted pools, an administrator can issue one manual
literature query from the coverage table. This action uses the same serialized
request lock, rate-limit cooldown, provider cache, document eligibility rules,
and Chroma upsert path as chatbot-driven retrieval. Cached papers are processed
before any upstream request. Europe PMC remains the primary source; Semantic
Scholar remains a one-request, 10-paper emergency fallback rather than an
interactive pagination path.

The Semantic Scholar status card also provides an explicit API-key check. It
sends one keyed, one-result request only when clicked, reports authentication
failure separately from rate limiting or network failure, and never exposes the
key. Active probes on the general health endpoint require the same admin token;
ordinary health reads are non-probing.

The General and phenotype-specific pools describe query provenance rather than
mutually exclusive subject categories. A gene-only General search may return a
breast-cancer paper that is also returned by a `gene + breast cancer` search.
Both provenance records can be retained in ChromaDB, while retrieval candidate
assembly deduplicates matching Semantic Scholar paper IDs before reranking.

The Documents view provides general-query, phenotype-query, Open Targets, and
provider filters; a dynamic query-phenotype selector; title/abstract search;
citation sorting; expandable stored text; and retrieval-source status. It never
returns vector embeddings. An administrator may delete one exact indexed
Chroma record after confirmation; the provider cache is preserved, so the
record can be evaluated and indexed again under the current eligibility rules.

Set `XPRS_ADMIN_TOKEN` and open either page once as
`/admin/documents#token=VALUE`. URL fragments are not transmitted in HTTP
requests or access logs. The browser exchanges the fragment for an HTTP-only,
same-site cookie and removes it from the visible URL. When no token is
configured, both pages and their APIs return 404.

## Internal pilot evaluation

The optional `/evaluation` page implements the 30-item `pilot-v1` usability
instrument: participant consent and background, task completion, fourteen
portal-rating items, three comprehension checks, and four open-ended prompts.
The optional System Usability Scale is not included in this pilot version.

Set a separate `XPRS_EVALUATION_TOKEN`, restart the server, and give an
evaluator a link of the following form:

```text
https://PORTAL_HOST/evaluation#token=VALUE
```

The fragment after `#` is not sent in the initial HTTP request or written to
the server access log. After access is validated, the page places the token in
an HTTP-only, same-site cookie and removes it from the visible URL. Set
`XPRS_COOKIE_SECURE=true` when the portal is served through HTTPS. Responses
are written as mode-0600 JSON files under the ignored
`evaluation_responses/` directory. Response records contain the anonymous
participant/session codes supplied in the form, but deliberately omit IP
address and browser metadata.

The About page shows a disabled survey icon as a
reminder that the study UI is deferred. Without `XPRS_EVALUATION_TOKEN`, the
evaluation route returns 404.

Export the collected records to an analysis-ready CSV, including the
prespecified rating-group means, task indicators, and comprehension scores:

```bash
python scripts/export_evaluation_responses.py
```

Do not collect names, email addresses, health information, or other direct
identifiers. Confirm the consent language, retention period, participant
instructions, and any required IRB/ethics review before beginning a study
intended for publication.

## Environment variables

The complete key-free template is in `.env.example`. The principal settings are:

- `OPENROUTER_API_KEY`, `LLM_MODEL`, `LLM_FALLBACK_MODEL`
- `OPENROUTER_ZDR_REQUIRED=true`, `OPENROUTER_DATA_COLLECTION=deny` (required)
- `REFERENCE_EXTRACTION_PROVIDER=openrouter`
- `REFERENCE_EXTRACTION_MODEL=openai/gpt-6-luna`
- `LITERATURE_CACHE_DIR`, `EUROPE_PMC_CACHE_DIR`, `S2_CACHE_DIR`, `S2_API_KEY`
- `S2_API_KEY_MIN_INTERVAL_SECONDS`, `S2_PUBLIC_MIN_INTERVAL_SECONDS`,
  `S2_ENRICHMENT_API_KEY_MIN_INTERVAL_SECONDS`
- `KPREDICT_ENABLED`, `KPREDICT_DATA_ROOT`, `XPRS_KPREDICT_TOKEN`
- `ACTIONABILITY_REFERENCE_PATH` for optional ClinGen Actionability references,
  built by `scripts/build_actionability_reference.py` and kept outside the
  repository
- `SERVER_LOG_FILE_LEVEL` for the redacted server log file
- `LITERATURE_MINIMUM_INTERACTIVE_ELIGIBLE_DOCUMENTS`
- `RERANKER_ENABLED`, `RERANKER_MODEL`, `RERANKER_CANDIDATE_K`
- `LITERATURE_LIVE_SEARCH` (default on): off means summaries use only literature
  already cached or indexed, with no Europe PMC or Semantic Scholar requests.
  `scripts/build_bulk_literature.py` pre-builds that index from the NCBI bulk
  files (PubTator3, gene2pubmed) and batched PubMed abstracts, into a separate
  Chroma folder; run `--help` for its stages
- `RERANKER_BATCH_SIZE`, `RERANKER_MAX_LENGTH`
- `SESSION_LOGGING_ENABLED`
- `EPHEMERAL_SESSION_LIMIT`
- `XPRS_ADMIN_TOKEN` for the unlinked retrieval administration page
- `XPRS_EVALUATION_TOKEN`, `EVALUATION_RESPONSES_DIR`, and
  `XPRS_COOKIE_SECURE` for the internal pilot survey
- optional path overrides such as `DATA_DIR`, `CHROMA_DIR`,
  `STATIC_DIR`, and `REF_DIR`

## Tests

```bash
python -m unittest discover -s tests -v
```

See [`tests/README.md`](tests/README.md) for the suite organization and test
fixture conventions.

Before committing or publishing, also run the repository hygiene check:

```bash
python scripts/check_public_repo.py
```

Provider cache metadata can be audited without making literature requests:

```bash
python scripts/reconcile_literature_cache.py
```

After reviewing the dry run, add `--write` to atomically reconcile stored
eligibility counts with the current cache-to-Chroma policy.

It checks tracked and unignored files for common credential formats, internal
storage paths, evaluation responses, and private-cohort filenames without
printing any matched secret value.

The focused suite covers disease-intent resolution, Korean disease aliases,
multi-turn context retention, bilingual behavior, numerical consistency,
privacy filtering, clinical-safety boundaries, citation normalization,
evidence-scarcity behavior, reranker ordering, multi-provider ingestion,
source identity, and repository hygiene. The deterministic chatbot evaluation
set is documented in [`tests/README.md`](tests/README.md) and stored under
`benchmarks/`.

### End-to-end chatbot test

`scripts/run_question_bank.py` asks every question in the development
question bank (a private spreadsheet, not in this repository) to a running portal, checks
each answer and writes answers and results in order as JSON (optionally
Markdown):

```bash
# validate the spreadsheet and expectations without calling the model
python scripts/run_question_bank.py --questions BANK.xlsx --dry-run
# full run; exit status 0 = all passed, 1 = a check failed, 2 = unanswered
python scripts/run_question_bank.py --questions BANK.xlsx --out PRIVATE/run.json --markdown PRIVATE/run.md
# re-check a saved run after editing expectations; list pass/fail changes
python scripts/run_question_bank.py --rescore PRIVATE/run.json --compare PRIVATE/previous.json
```

Each section runs in its own chat session after a summary, as a portal user
would use it. Every answer gets general checks (no pseudonymous ID or rsID,
percentile not read as a probability, no "has no pathogenic variants" claim,
quoted percentile matches the report); questions listed in
`benchmarks/question_bank_expectations.json` also get their intended behaviour
checked (refusal expected or not, required phrases), with the reason recorded.
The output holds pseudonymous IDs and individual-level answers, so it must be
written outside the repository. The bank's questions were used while tuning the
chatbot, so its results are regression checks, not a held-out evaluation.

Retrieval comparison reports are retained under `benchmarks/`. Generated
corpora, abstracts, embeddings, Chroma/LanceDB indexes, and blinded-review files
are intentionally excluded from the public repository surface.

## API highlights

- `GET /` — start page: cohort choice and K-PREDICT access code
- `GET /about` — XPRS method summary
- `GET /individual` — individual workspace: diseases, evidence, chatbot and references for one individual
- `GET /dashboard` — retired; redirects to `/individual` with the same query
- `GET /cohort-analysis` — protected K-PREDICT cohort analysis (mothballed: kept working but no longer linked from the portal)
- `GET /evaluation` — internal pilot survey; response submission is token-protected
- `GET /api/cohorts` — cohort catalog
- `GET /api/diseases` — ordered disease catalog
- `GET /api/individuals` — available individual IDs
- `POST /api/summary/start` — asynchronous summary generation
- `POST /api/chat/start` — asynchronous follow-up question
- `GET /api/tasks/{task_id}` — recoverable asynchronous task status and result
- `GET /api/tasks/{task_id}/events` — progress stream
- `GET /api/health/semanticscholar` — non-probing Semantic Scholar status
- `GET /api/health/rag` — dense store and reranker configuration status
- `POST /api/plotdata` — generate visualization payloads on demand
- `POST /api/report/pdf` — detailed PDF report

The administration routes, private K-PREDICT APIs, and survey submission API are intentionally
omitted from this public API list and from the generated OpenAPI schema.

## Public data and GitHub size

`data/all_individuals_gene_importance.csv`, `r/data.RDS`, and the generated
`prs_info.parquet` are each roughly 60–75 MB. They are explicitly ignored so an
ordinary `git add` cannot publish them accidentally. A compact, reproducible
`DEMO_HG00436` profile is tracked directly. The complete processed 503-sample
profile is initially available from the repository author and can later move
to a versioned release artifact after the remaining upstream reuse review.

## Privacy and generated state

Session logs may contain user questions and generated interpretations.
Persistent logging is disabled by default; bounded in-memory sessions preserve
follow-up and report functionality until the process restarts. Enable disk logs
only for a controlled deployment with an appropriate retention policy. Never
publish `.env`, `logs/`, Semantic Scholar caches, or Chroma runtime files.

Private K-PREDICT inputs are a separate controlled-deployment concern.
They must live outside the repository data root, remain behind server-side
authentication, and never be written to public static plot files. Individual
IDs, genotypes, variants, HGVS values, and individual contribution data must
not be sent to Semantic Scholar or an externally hosted language model without
an approved data-governance policy. The chatbot sends rare-variant findings at
gene level only (gene, alert or carrier, consequence, ClinVar class and
conditions) through the zero-data-retention route; exact variants, genotypes and
positions stay on the server, which renders them for the reader. Follow-up
answers (single-disease and combined) also send the individual's
continuous-trait PRS percentiles, rounded to whole numbers and labelled as
genetic predictions; summaries send neither rare findings nor traits.

## License and attribution

XPRS Portal is licensed under the GNU General Public License version 3. The
software license applies to repository code, not automatically to cohort data,
model weights, publications, or content returned by external APIs. See
`NOTICE.md` and `data/README.md` before redistributing those materials.

## Research-use guardrails

The portal presents research associations and cohort-relative statistical
signals, not diagnoses or individualized medical advice. Generation prompts
forbid diagnostic claims, treatment recommendations, and unsupported numeric
prognoses. A conservative conversation classifier declines clearly personal,
action-seeking medical requests while allowing general biomedical questions.
