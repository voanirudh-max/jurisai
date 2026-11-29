# AWS development identity setup

This stack creates only the development Cognito user pool, managed-login domain,
and confidential web app client. The selected region is Mumbai (`ap-south-1`).
It creates no database, storage bucket, API hosting, or production resources.

## Deploy when AWS CLI is authenticated

1. Sign in to the AWS account you intend JurisAI to own. Prefer the account's
   configured IAM Identity Center profile; do not paste credentials into chat
   or commit them to this repository.
2. Pick a Cognito managed-login domain prefix that is unused in `ap-south-1`.
3. Create, but do not execute, the change set:

   ```sh
   aws cloudformation deploy \
     --region ap-south-1 \
     --stack-name jurisai-cognito-dev \
     --template-file infra/aws/cognito-dev.yaml \
     --parameter-overrides CognitoDomainPrefix=REPLACE_WITH_UNIQUE_PREFIX \
     --no-execute-changeset
   ```

4. Find and inspect the generated change set. Do not execute it until you have
   reviewed the listed Cognito resources and account/region:

   ```sh
   aws cloudformation list-change-sets \
     --region ap-south-1 \
     --stack-name jurisai-cognito-dev \
     --output table
   ```

   Then describe and execute the change set by its returned ARN/name:

   ```sh
   aws cloudformation describe-change-set --region ap-south-1 \
     --stack-name jurisai-cognito-dev --change-set-name CHANGE_SET_ARN
   aws cloudformation execute-change-set --region ap-south-1 \
     --stack-name jurisai-cognito-dev --change-set-name CHANGE_SET_ARN
   ```

5. Read the non-secret outputs:

   ```sh
   aws cloudformation describe-stacks \
     --region ap-south-1 \
     --stack-name jurisai-cognito-dev \
     --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' \
     --output table
   ```

6. Set `AUTH_COGNITO_ID`, `AUTH_COGNITO_ISSUER`, and `AUTH_COGNITO_DOMAIN` in
   local `.env.local`; set `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID` in
   `backend/.env`. The app client secret is intentionally not a stack output.
   Retrieve it only into a local secret manager or protected local environment,
   then set `AUTH_COGNITO_SECRET` there. Never expose it in a screenshot, chat,
   browser code, build log, or committed file.

The default callback list contains localhost and the known JurisAI domains.
Before testing a Vercel preview, pass an explicit callback URL for that exact
deployment. Cognito requires exact callback URL matches.

## Operational notes

- The user pool has deletion protection enabled. Do not remove it as part of
  routine cleanup.
- This development stack allows self-registration and optional TOTP MFA. Review
  registration policy before inviting external users.
- The user pool is a paid/usage-billed cloud resource under applicable AWS
  pricing. Review the account's budget and current pricing before deployment.
- This does not make the app production-ready. Keep confidential customer
  documents out until tenant isolation, private object storage, retention and
  deletion, backup recovery, and operational controls have been implemented
  and reviewed.
