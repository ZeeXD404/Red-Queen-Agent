# Red Queen Agent

Full-stack autonomous agent control plane with WebSocket JSON-RPC 2.0 streaming, embedded AI Terminal (with mandatory Approve/Reject shell confirmation), multi-provider server-side key routing, Kanban workers, Cron automation, Memory graph, and Petdex companion.

## Keamanan API Key

- **Tidak ada API key yang di-hardcode** di kode sumber, `dist/`, Git, maupun APK.
- `GEMINI_API_KEY` hanya dibaca di server saat runtime melalui `process.env.GEMINI_API_KEY`.
- Key provider eksternal (OpenRouter, Groq, xAI Grok, Anthropic, OpenAI) disimpan terpisah di `.redqueen-data/provider-keys.json` (izin `0600`) dan di-ignore oleh `.gitignore`.

## Build APK Otomatis via GitHub Actions

Setiap `git push` ke branch `main` atau `master` otomatis menjalankan workflow **Build Android APK** (`.github/workflows/build-apk.yml`):

1. Memindai kode sumber dan bundle `dist/` agar bebas dari kebocoran API key.
2. Menjalankan unit test, typecheck, dan `bun run build`.
3. Menyiapkan proyek Android menggunakan Capacitor 7 dan menjalankan `./gradlew assembleDebug`.
4. Mengunggah file `app-debug.apk` sebagai artifact.

Untuk mengunduh APK setelah push:
**Repository GitHub → tab Actions → pilih run terbaru "Build Android APK" → Artifacts → `red-queen-agent-debug-apk`.**

> Catatan: Karena APK tidak menyimpan API key, arahkan aplikasi ke URL server Red Queen yang aktif melalui **Settings → Gateway Connections**.
