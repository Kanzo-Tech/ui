#!/bin/sh
# chunk.sh MODEL LABEL SECONDS: one resumable slice of a bench run.
cd /tmp/bench
python3 -m llama_cpp.server --model "$1" --n_ctx 8192 --n_threads 4 --port 8088 >> server.log 2>&1 &
pid=$!
for i in $(seq 1 60); do curl -s -o /dev/null localhost:8088/v1/models && break; sleep 1; done
cd /home/user/ui/packages/ai
BENCH_ALT=$BENCH_ALT BENCH_NOTHINK=$BENCH_NOTHINK BENCH_ONLY=$BENCH_ONLY BENCH_DUMP=/tmp/bench/dump-$2.jsonl BENCH_LABEL=$2 timeout "$3" npx vitest run --config bench/vitest.config.ts > /tmp/bench/run-$2.log 2>&1
kill $pid
wc -l < bench/results-$2.jsonl
