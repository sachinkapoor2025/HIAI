# Deployment

## Local

```bash
npm install
npm test
npm run dev
```

- Human UI: http://localhost:3000
- Governance API: http://localhost:8788

First visit creates the human operator and enrolls MFA.

## AWS

1. Create the SAM stack in `ap-south-1`.
2. Create an Amplify Hosting app for this GitHub repository, branch `main`.
   Add rewrites: `/login` → `/login.html`, `/governance` → `/governance.html`, `/ai` → `/ai.html`.
3. Set Amplify environment variables from `docs/PARAMETERS.md`.
4. Add GitHub variables and secrets from `docs/PARAMETERS.md`.
5. Push to `main`. GitHub Actions tests, deploys SAM, then starts an Amplify build.

Amplify hosts only the Human Interface. Governance and AI runtime stay on Lambda.
