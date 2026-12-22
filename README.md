# Family Christmas 2026 (Dec 21–26)

Mobile-first web app for family coordination across **Daily Itinerary**, **Meals**, **Ideas & Requests**, and **Family & Travel**.

## Run locally

```bash
cd ~/family-christmas-2026
python3 server.py
```

Open `http://localhost:8080` (or `http://<your-mac-ip>:8080` from a phone on the same Wi-Fi).

## Deploy to Google Cloud Run (HTTPS URL for everyone's phones)

Since `gcloud` is installed on this Mac:

```bash
cd ~/family-christmas-2026
gcloud run deploy family-christmas-2026 \
  --source . \
  --allow-unauthenticated \
  --region us-west2 \
  --max-instances 1
```

*(Note: `--max-instances 1` keeps all edits in a single instance's `data.json` for the week without needing an external database.)*
