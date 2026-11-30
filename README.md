# PawMatchWeb

Community dog face search for Silang, Cavite powered by **React (Vite + TypeScript)**, **Supabase (Postgres + Storage)**, and **ONNX Runtime Web**, ready to publish to **Vercel**.

## Architecture

- **Frontend (`src/`, Vite + React)**: Interactive 64-barangay Silang SVG map, Barangay Panel (**Active Lost Dog Reports** & **Sightings**), manual square face cropper (`FaceCropper`, `ADR-0001`), **Find a Dog** report creation & reunion flow, and **Send a Photo** Silang-wide visual search (`ADR-0002`, `ADR-0003`).
- **In-Browser ML (`public/models/pawmatch.onnx`, `ADR-0004`)**: The fine-tuned 128-d `MobileNetV3-Small` checkpoint exported to a single self-contained ONNX file (`~4.0 MB`) and run in the browser via `onnxruntime-web` (`public/ort/`).
- **Database & Storage (Supabase)**: Postgres tables `lost_dog_reports`, `match_leads`, `sightings` with Row-Level Security policies, plus public `pawmatch-photos` Storage bucket.

## Local Development

```powershell
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. Environment variables are read from `.env.local` (`VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`).

## Updating the Model Checkpoint

If you retrain `checkpoint.pt`, place it at `models/checkpoint.pt` and run:

```powershell
d:\Development\Projects\PawMatch\artifacts\pytorch-style-check\venv\Scripts\python.exe scripts\export_onnx.py
```

## Verification

```powershell
npm test
npm run build
d:\Development\Projects\PawMatch\artifacts\pytorch-style-check\venv\Scripts\python.exe scripts\verify_supabase_e2e.py
```
"# PawMatchApp" 
