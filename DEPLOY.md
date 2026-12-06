# Deploy to Google Cloud Run

Run these in PowerShell inside the project folder. The app then lives at a public https address and connects to Cloud SQL over Google's internal link, so no IP list is needed.

## One time
1. Install the Google Cloud CLI: https://cloud.google.com/sdk/docs/install (close and reopen PowerShell afterward).
2. `gcloud auth login` (use the Google account that has access to the project)
3. `gcloud config set project music-app-cs4750`
4. `gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com sqladmin.googleapis.com`

## Deploy (repeat after every change)
Replace YOUR_SESSION_SECRET with a long random string (same one every time, so logins survive redeploys).

```
gcloud run deploy music-app --source . --region us-east1 --allow-unauthenticated --max-instances 1 --add-cloudsql-instances music-app-cs4750:us-east1:music-app-db --set-env-vars "DB_SOCKET=/cloudsql/music-app-cs4750:us-east1:music-app-db,DB_USER=app_user,DB_PASSWORD=musicpassword123,DB_NAME=music_app,ADMIN_USERNAMES=mlopez,NODE_ENV=production,SESSION_SECRET=YOUR_SESSION_SECRET"
```

If it asks to create an Artifact Registry repository, answer `Y`. It prints a `Service URL` at the end. That address is the app.

## If it cannot reach the database
Give the Cloud Run service account the Cloud SQL Client role (replace PROJECT_NUMBER with the number shown in the console's project info):
```
gcloud projects add-iam-policy-binding music-app-cs4750 --member="serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com" --role="roles/cloudsql.client"
```
Then redeploy. Read errors with `gcloud run services logs read music-app --region us-east1 --limit 30`.

## Notes
- `--max-instances 1` keeps one copy running, because logins are stored in the server's memory.
- Environment variables are visible to project members in the console. That is fine here.
- The sample users still work, and the `/api/...` routes are unchanged.
