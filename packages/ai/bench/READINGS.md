# Ask's variants, measured (24 Dec 2026)

Qwen3-4B Q4_K_M on llama.cpp, CPU (4 cores), non-thinking, temperature 0.2. Times are this machine's,
not a laptop GPU's. Every variant gets the same step-1 candidates (`link.py`, no model) and three attempts.

- `heldout.py` / `heldout.json`: 30 questions written and committed before the linker (20 with an
  answer, 5 with two readings, 5 the data cannot answer). Tuning used only `cases.py`.
- `link.py` + `step1.py`: the linker and its recall. `T=0.8 python3 step1.py --held` (needs an embedding
  server: bge-small-en-v1.5 on :8090).
- `reading.py`: the reading compiled to SQL along the one shortest path; two paths is a question.
- `run.py VARIANT heldout.json`: json | sentence | tools | sql → `results-VARIANT-heldout.jsonl`.
- Ask as it is today: `run.bench.ts` with `BENCH_FILE=./heldout.json` → `results-today-heldout.jsonl`.
