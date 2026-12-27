# Sourced. In a GitHub job, trades the job's own token for an hour as the
# loonext-release role of docs/deploy/amazon-database.yaml. Anywhere else, whoever
# runs it is already signed in to AWS.
export AWS_REGION=us-east-2 AWS_PAGER=""
if [ -n "${ACTIONS_ID_TOKEN_REQUEST_URL:-}" ]; then
  token="$(curl -fsS -H "Authorization: Bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
    "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=sts.amazonaws.com" | jq -r .value)"
  read -r AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN < <(
    aws sts assume-role-with-web-identity \
      --role-arn arn:aws:iam::270178406886:role/loonext-release \
      --role-session-name "github-${GITHUB_RUN_ID:-local}" --web-identity-token "$token" \
      --query 'Credentials.[AccessKeyId,SecretAccessKey,SessionToken]' --output text
  )
  printf '::add-mask::%s\n' "$AWS_SECRET_ACCESS_KEY" "$AWS_SESSION_TOKEN"
  export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
fi
