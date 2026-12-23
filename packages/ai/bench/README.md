# Ask's question bench (a measurement, not a test)

30 short questions as a person types them, over the fixture graphs (`fixtures/graphs/{nobel,openflights,snb}`),
each with its answer written by hand in SQL (`cases.py`, run by `expect.py` over the graphs' parquet with
DuckDB, into `bench.json`). Scored by execution: a figure must be the number, a breakdown must hold every
label and count, a list must hold every value and no more rows.

- `run.bench.ts` asks each case with Ask's own Task (`runTask(ask, …)`, oracles and repairs included) of a
  model behind llama.cpp's server, held to the same `jsonGrammar` EBNF WebLLM is given; or, with
  `BENCH_WORDS=1`, builds the spec with no model at all (`words.ts`, a prototype of a deterministic linker).
- `chunk.sh MODEL LABEL SECONDS` runs a resumable slice: a case already in `results-<label>.jsonl` is skipped.

Results here: `results-words.jsonl` (no model), `results-qwen3-4b.jsonl` (Qwen3-4B Q4_K_M on CPU),
`results-qwen3-4b-alt.jsonl` (the same, its pattern held to vertex, edge, vertex by the grammar).
