#!/usr/bin/env bash
# Writes the hostile modules as text into the directory $1. Each breaks one rule and is otherwise a plugin.
set -euo pipefail
out=$1
# 512 KB, because the host asks for a buffer of 256 KB.
memory='(memory (export "memory") 8)'
alloc='(func (export "blood_alloc") (param i32 i32) (result i32) (i32.const 1024))'
rest='(func (export "blood_free") (param i32 i32))
  (func (export "bd_manifest") (param i32 i32) (result i64) (i64.const 0))'
step='(func (export "bd_step") (param i32 i32 i32 i32) (result i64)'
fine="$memory
  $alloc
  $rest"
module() { printf '(module\n  %s\n)\n' "$2" >"$out/$1.wat"; }

# The same module without anything bad must be seen to run, or the others prove nothing.
module control "$fine
  (data (i32.const 2048) \"{\\\"Hosts\\\":{\\\"hosts\\\":[]}}\")
  $step (memory.copy (local.get 2) (i32.const 2048) (i32.const 22)) (i64.const 22))"
module loop "$fine
  $step (loop \$l (br \$l)) (i64.const 0))"
module loop-at-start "$fine
  (func \$s (loop \$l (br \$l)))
  (start \$s)
  $step (i64.const 0))"
module memory "$fine
  $step (local \$p i32)
    (loop \$l
      (local.set \$p (memory.grow (i32.const 16)))
      (if (i32.ne (local.get \$p) (i32.const -1))
        (then
          (memory.fill (i32.mul (local.get \$p) (i32.const 65536)) (i32.const 7) (i32.const 1048576))
          (br \$l))))
    ;; 1024 pages are what it may have.
    (if (i32.gt_u (memory.size) (i32.const 1024)) (then (return (i64.const 1))))
    (unreachable))"
module memory-declared "(memory (export \"memory\") 65536)
  $alloc
  $rest
  $step (i64.const 0))"
module memory-hidden "(memory 65536)
  $alloc
  $rest
  $step (i64.const 0))"
module recursion "$fine
  (func \$r (param i32) (result i32) (i32.add (i32.const 1) (call \$r (local.get 0))))
  $step (i64.extend_i32_u (call \$r (i32.const 1))))"
module imports-files "(import \"wasi_snapshot_preview1\" \"path_open\"
    (func (param i32 i32 i32 i32 i32 i64 i64 i32 i32) (result i32)))
  $fine
  $step (i64.const 0))"
module read-outside "$fine
  $step (i64.load (i32.const -8)))"
module write-outside "$fine
  $step (i32.store offset=4294967295 (i32.const 1) (i32.const 1)) (i64.const 0))"
module fill-outside "$fine
  $step (memory.fill (i32.const 524000) (i32.const 1) (i32.const 1000)) (i64.const 0))"
module bad-buffer "$memory
  ${alloc/1024/-16}
  $rest
  $step (i64.const 10))"
module bad-length "$fine
  $step (i64.const 9223372036854775807))"
module bad-call "$fine
  (table 1 funcref)
  (type \$t (func))
  $step (call_indirect (type \$t) (i32.const 99)) (i64.const 0))"
# wat2wasm must be told not to check this one.
module bad-type "$fine
  $step (f32.const 1))"
