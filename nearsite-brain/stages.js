// Per-stage AWS resources for the Nearsite Brain agent. Pick one with STAGE=dev|staging|prod.
//
// Connecting to AWS from some networks takes >250ms, Node's default per-address attempt
// timeout, which makes calls fail at random (ETIMEDOUT). Give each attempt 2s.
require('node:net').setDefaultAutoSelectFamilyAttemptTimeout(2000);

const ACCOUNT = '727658460686';
const REGION = 'us-east-1';

// userPoolId/clientId: the web app's Cognito pool and app client (confirmed from each agent's
// logs). orcaUrl: the chat endpoint the web app calls - set NB_ORCA_URL_<STAGE> in .env.
const STAGES = {
  dev: {
    runtimeArn: `arn:aws:bedrock-agentcore:${REGION}:${ACCOUNT}:runtime/nearsite_brain_dev-5uhawK6mcW`,
    sessionsTable: 'agentcore-sessions',
    userPoolId: 'us-east-1_V9cTbfUCH', // hamarketplacee2dc7bed_userpool_e2dc7bed-dev
    clientId: '3ll7318s0j6qa1qfh6tu8h6it1', // web_client
  },
  staging: {
    runtimeArn: `arn:aws:bedrock-agentcore:${REGION}:${ACCOUNT}:runtime/nearsite_brain_staging-ZkjRKx2P4A`,
    sessionsTable: 'agentcore-sessions-staging',
    userPoolId: 'us-east-1_xGyNNllb0', // ns-marketplace-staging
    clientId: '3jf8pv5k9tankk0arkf5ikd68u', // web_client
  },
  prod: {
    runtimeArn: `arn:aws:bedrock-agentcore:${REGION}:${ACCOUNT}:runtime/nearsite_brain_prod-ghYxVGECdj`,
    sessionsTable: 'agentcore-sessions-prod',
    userPoolId: 'us-east-1_JD6aSwRc7', // hamarketplacee2dc7bed_userpool_e2dc7bed-prod
    clientId: '3eigudm12u542acvhij05hllis', // Webclient_Prod
  },
};

function getStage(name = process.env.STAGE) {
  const stage = (name || '').trim().toLowerCase();
  if (!STAGES[stage]) {
    throw new Error(`STAGE must be one of ${Object.keys(STAGES).join(', ')} (got "${name ?? ''}")`);
  }
  const fromEnv = (k) => process.env[`${k}_${stage.toUpperCase()}`] || undefined;
  return {
    name: stage,
    region: process.env.AWS_REGION || REGION,
    ...STAGES[stage],
    // Optional overrides from env
    runtimeArn: process.env.NB_AGENT_RUNTIME_ARN || STAGES[stage].runtimeArn,
    sessionsTable: process.env.NB_SESSIONS_TABLE || STAGES[stage].sessionsTable,
    userPoolId: fromEnv('NB_COGNITO_USER_POOL_ID') || STAGES[stage].userPoolId,
    clientId: fromEnv('NB_COGNITO_CLIENT_ID') || STAGES[stage].clientId,
    clientSecret: fromEnv('NB_COGNITO_CLIENT_SECRET'),
    orcaUrl: fromEnv('NB_ORCA_URL'),
  };
}

module.exports = { getStage, STAGES };
