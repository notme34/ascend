# Local Qwen: status and next steps

Status: **not running on a phone yet.** `lib/core/features/assistant/qwen.ts` holds the pinned model and the
runtime (tested with a fake model). Nothing in the app calls it.

On your computer, on this branch:
1. `pnpm add llama.rn` (if pnpm blocks its install script, run `pnpm approve-builds`; the script downloads the native libraries).
2. Add `"llama.rn"` to `plugins` in `app.config.ts`, then make a development build (`npx expo run:android`). Expo Go cannot run it.
3. Download `Qwen3-0.6B-Q8_0.gguf` (about 639 MB) from
   https://huggingface.co/Qwen/Qwen3-0.6B-GGUF and check its SHA-256 against `QWEN_MODEL.sha256`.
4. Smoke test with the phone offline:
   `qwenRuntime({ verifiedModelPath: async () => path, load: (model) => initLlama({ model, n_ctx: 2048 }) })`

Still to build: model import/download with checksum check, the Assistant screen (status, streaming, stop;
after stop, do not show the rules fallback), action proposals with approval, and device measurements.
