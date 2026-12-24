# Parameters to declare

Do not put secret values in git. Declare names in GitHub, Amplify, and SAM. Put secret values only in GitHub Secrets, AWS Secrets Manager, or Amplify environment variables.

## 1. GitHub repository variables

Settings -> Secrets and variables -> Actions -> Variables

| Name | Example | Purpose |
| --- | --- | --- |
| `AWS_REGION` | `ap-south-1` | Region for SAM and Amplify |
| `SAM_STACK_NAME` | `hiai-governance` | CloudFormation stack name |
| `AMPLIFY_APP_ID` | `dxxxxxxxxxxxxx` | Amplify app id after the app is created |
| `AMPLIFY_BRANCH` | `main` | Branch Amplify should build |
| `ENVIRONMENT_NAME` | `prod` | SAM `EnvironmentName` parameter |
| `ALLOWED_ORIGIN` | `https://main.dxxxxxxxxxxxxx.amplifyapp.com` | SAM CORS origin |
| `HUMAN_CALLBACK_URL` | `https://main.dxxxxxxxxxxxxx.amplifyapp.com` | Cognito callback URL |

## 2. GitHub repository secrets

Settings -> Secrets and variables -> Actions -> Secrets

Preferred: GitHub OIDC, no long-lived AWS keys.

| Name | Purpose |
| --- | --- |
| `AWS_ROLE_ARN` | IAM role GitHub Actions assumes through OIDC |

If OIDC is not ready yet, use these instead:

| Name | Purpose |
| --- | --- |
| `AWS_ACCESS_KEY_ID` | Deploy user access key |
| `AWS_SECRET_ACCESS_KEY` | Deploy user secret key |

Optional later:

| Name | Purpose |
| --- | --- |
| `AMPLIFY_GITHUB_TOKEN` | Only if you create the Amplify app from CI |

## 3. SAM / CloudFormation parameters

Declared in `infra/template.yaml` and passed by GitHub Actions:

| Parameter | Purpose |
| --- | --- |
| `EnvironmentName` | `dev` or `prod` |
| `HumanCallbackUrl` | Amplify URL, used by Cognito |
| `AllowedOrigin` | Amplify origin for CORS |

## 4. Amplify environment variables

Amplify console -> App -> Environment variables

| Name | Purpose |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Human/Governance API Gateway URL from SAM output `HttpApiUrl` |
| `NEXT_PUBLIC_AWS_REGION` | Same as `AWS_REGION` |
| `NEXT_PUBLIC_COGNITO_USER_POOL_ID` | SAM output `UserPoolId` |
| `NEXT_PUBLIC_COGNITO_CLIENT_ID` | SAM output `UserPoolClientId` |
| `NEXT_PUBLIC_APP_ENV` | `prod` |

`NEXT_PUBLIC_*` values are visible to the browser. Never put vault secrets, AWS keys, or model API keys in Amplify variables that start with `NEXT_PUBLIC_`.

## 5. Runtime secrets in AWS Secrets Manager

Created by the stack or by a human after deploy. AI has no IAM permission to read these.

| Secret name | Purpose |
| --- | --- |
| `hiai/{env}/session-signing-key` | Signs local/human session tokens if used |
| `hiai/{env}/connections/{connectionId}` | Permanent third-party credential |
| `hiai/{env}/model-provider` | Optional model API key, readable only by AI runtime if a model is enabled later. Prefer Governance-held model calls so the key still never enters prompts. |

## 6. IAM roles GitHub and AWS must have

| Principal | Needs |
| --- | --- |
| GitHub OIDC role | `cloudformation`, `iam`, `lambda`, `apigateway`, `dynamodb`, `cognito-idp`, `s3`, `amplify:StartJob` |
| `human-api` Lambda | DynamoDB human tables, Cognito read, kill switch write |
| `governance-pdp` Lambda | Read policy/task/approval/kill/nonce, write audit |
| `execution-broker` Lambda | Read capabilities, read Secrets Manager, write audit |
| `ai-runtime` Lambda | Invoke Governance AI API only. Explicit deny on Secrets Manager and human tables |
| `kill-switch` Lambda | Write kill switch table and revoke capabilities |

## 7. Values you must copy after first deploy

From `sam deploy` outputs:

- `HttpApiUrl` -> Amplify `NEXT_PUBLIC_API_URL`
- `UserPoolId` -> Amplify `NEXT_PUBLIC_COGNITO_USER_POOL_ID`
- `UserPoolClientId` -> Amplify `NEXT_PUBLIC_COGNITO_CLIENT_ID`
- Amplify default domain -> SAM `HumanCallbackUrl` and `AllowedOrigin`
