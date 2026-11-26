# Resume Coach Bot V2

ResumeCoach analyzes a PDF resume and returns a resume score, strengths, suggestions, and overall feedback. An optional job description adds a match score and missing keywords or skills. One Express service serves the website, the feedback API, and the health check.

## Run locally

1. Install Node.js 24 LTS and run `npm ci` in the project root.
2. Make `OPENAI_API_KEY` available in your local shell or in the project's ignored `.env` file. Keep the secret out of Git and the browser.
3. Run `npm start` and open [http://localhost:3000](http://localhost:3000).
4. Run `npm test` and `npm audit --omit=dev`. The tests generate their own PDFs and mock OpenAI, so they run without credentials or API charges.

## Deploy on Render

### Prepare the repository and OpenAI project

1. Review the deployment changes locally. Use `git check-ignore -- .env` to confirm the ignore rule and `git ls-files -- .env` to check that the file is untracked. The second command should print nothing. Review the files you stage, then commit and push the application files to the GitHub branch you want Render to deploy. A private GitHub repository works with a publicly accessible Render service.
2. Create a dedicated project and server-side API key in the OpenAI dashboard. In the project's **Limits** settings, set a monthly spend limit you are comfortable with, enable **Enforce a hard limit** if available, and set a spend alert. OpenAI notes that enforcement can lag, so tracked charges can slightly exceed the limit. Restrict model access to the model you deploy if appropriate. [OpenAI project settings](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform)
3. Copy the new key directly from OpenAI into the Render environment variable field when prompted. Keep the local `.env` file on your machine.

### Create the service from the Blueprint

1. Sign in to the [Render Dashboard](https://dashboard.render.com/). Connect GitHub and grant Render access to the repository.
2. Select **New → Blueprint**, choose the repository and deployment branch, and leave **Blueprint Path** at `render.yaml`. Enter a Blueprint name.
3. Confirm that Render is creating a single **Free** Node web service named `resume-coach-bot-v2`. Enter `OPENAI_API_KEY` in the masked environment variable field. Select **Deploy Blueprint**. The Blueprint records the name of the secret, and Render stores its value. [Render Blueprint setup](https://render.com/docs/infrastructure-as-code)
4. If you add or rotate a secret later, go to the service's **Environment** tab, update its value, and save with a deploy. Blueprint sync prompts for the key during initial creation. [Render secrets](https://render.com/docs/configure-environment-variables)

### Manual setup for a Web Service

If you already have a Render Web Service and want to use it, apply these settings to that service. To create one manually, select **New → Web Service**, connect the repository, and choose the deployment branch.

| Setting | Value |
| --- | --- |
| Runtime | Node |
| Root directory | Repository root |
| Instance type | Free |
| Build command | `npm ci --omit=dev && npm test` |
| Start command | `npm start` |
| Health check path | `/healthz` |
| Environment variables | `NODE_ENV=production` and the secret `OPENAI_API_KEY` |

Render chooses Node 24 from the package's engine setting and supplies `PORT`. The server binds to `0.0.0.0`. The frontend is served from the same origin and submits to `/feedback`, so the deployment uses a single public URL. [Render Node versions](https://render.com/docs/node-version), [Render Web Services](https://render.com/docs/web-services)

### Verify the public deployment

1. Open the service's **Events** and **Logs** tabs. The build should finish with a passing test suite and application logs should show that the server is listening.
2. Open the service's HTTPS URL, then load `/healthz`. It should return HTTP 200 and `{"status":"ok"}`. This checks Express availability without using OpenAI. [Render health checks](https://render.com/docs/health-checks)
3. Open the home page, read the privacy notice, and submit a small PDF with fictional information and an optional job description. Confirm you get both scores and feedback. In the browser's Network tab, the request should be a same-origin `POST /feedback`.
4. For a no-cost rate-limit smoke test, wait for a fresh minute and send six empty multipart submissions from the same client. The first five should return a validation error and the sixth should return HTTP 429 with `Retry-After`. Alternatively, run the automated rate-limit tests locally.
5. If the service fails to start, check that the correct branch includes the lockfile and that the secret is set in Render. If health succeeds but feedback fails, check the OpenAI project's API access, model permissions, billing and limits. Check logs without pasting secret values or resumes into support requests.

## Operating costs and limits

Render's Free plan is suitable for a demo. Render may suspend idle instances after 15 minutes, and the first page load after that can take about a minute. Free compute and OpenAI usage are billed separately. This app uses no database or persistent disk. [Render Free limits](https://render.com/docs/free)

| Control | Default |
| --- | --- |
| Model | `gpt-5.4-mini`; optional `OPENAI_MODEL` override for a Chat Completions model supporting Structured Outputs |
| Upload | One PDF, up to 5 MB, up to 20 pages and 24 KiB of extracted UTF-8 text; job description up to 12 KiB |
| Requests | 5 upload attempts per IP or IPv6 /64 and 60 per process in a one-minute window |
| Concurrency | 2 feedback requests in progress per process |
| Daily OpenAI calls | 75 attempts per process per UTC day; set `MAX_DAILY_ANALYSES` in Render to lower or raise this limit |
| Completion size | Up to 1,500 output tokens; automatic provider retries disabled |

The daily counter includes failed provider calls. The in-memory counters reset when the instance restarts, redeploys, or spins down. Set a provider-side hard spend limit for a spending safeguard that survives those resets. If you scale beyond one instance, use a shared rate-limit store to enforce one deployment-wide application allowance. OpenAI charges are based on usage and the selected model. [OpenAI model pricing](https://developers.openai.com/api/docs/models/gpt-5.4-mini)

## Privacy and security

- The app buffers the PDF in memory, extracts text in a time-limited worker, and releases the upload even if processing fails. It has no resume database, file storage, or feedback history.
- The app sends only the extracted resume text and optional job description to OpenAI for analysis, with API response storage disabled. OpenAI may retain request or response content in abuse-monitoring logs for up to 30 days by default, subject to its policy and account settings. Remove sensitive personal information before uploading. [OpenAI API data controls](https://developers.openai.com/api/docs/guides/your-data)
- The server uses the client address or IPv6 subnet for short-lived in-memory rate limits. On Render it uses the ingress-supplied client address. Feedback responses use `Cache-Control: no-store`. The app does not intentionally log resume contents, prompts, or feedback.
- The browser renders AI-generated content as text. Content Security Policy restricts scripts and API calls to the app's origin, and the API rejects cross-origin browser submissions.

Created by [Brice Badang](https://github.com/BriceBadang) as an educational and portfolio project.
