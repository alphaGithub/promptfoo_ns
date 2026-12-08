// Cognito login for suite A test users. getToken('customer') -> fresh access token.
//
// For role R on stage S (STAGE in .env):
//   1. NB_TOKEN_<R> set  -> used as is (manual override)
//   2. otherwise logs in with NB_<R>_USERNAME_<S> / NB_<R>_PASSWORD_<S>
//      via USER_PASSWORD_AUTH on the stage's web app client (stages.js).
// Tokens are cached in memory until 60s before they expire; concurrent callers share one login.
const crypto = require('node:crypto');
const {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
} = require('@aws-sdk/client-cognito-identity-provider');
const { getStage } = require('./stages');

const cache = new Map(); // `${stage}:${role}` -> Promise<{ token, exp }>
const failed = new Map(); // `${stage}:${role}` -> Error (login rejected this run)

const envKey = (role) => role.toUpperCase().replace(/[^A-Z0-9]+/g, '_');

function jwtExp(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp * 1000;
  } catch {
    return Date.now() + 50 * 60 * 1000;
  }
}

async function login(role, stage) {
  const R = envKey(role);
  const S = stage.name.toUpperCase();
  const manual = process.env[`NB_TOKEN_${R}`];
  if (manual) return { token: manual, exp: jwtExp(manual) };

  const username = process.env[`NB_${R}_USERNAME_${S}`];
  const password = process.env[`NB_${R}_PASSWORD_${S}`];
  if (!username || !password) {
    throw new Error(`No login for role "${role}" on ${stage.name}: set NB_${R}_USERNAME_${S} and NB_${R}_PASSWORD_${S} in .env`);
  }

  const params = { USERNAME: username, PASSWORD: password };
  if (stage.clientSecret) {
    params.SECRET_HASH = crypto
      .createHmac('sha256', stage.clientSecret)
      .update(username + stage.clientId)
      .digest('base64');
  }
  // USER_PASSWORD_AUTH is a public Cognito call: no AWS credentials needed (dummy ones stop
  // the SDK from searching for any).
  const client = new CognitoIdentityProviderClient({ region: stage.region, credentials: { accessKeyId: 'x', secretAccessKey: 'x' } });
  let res;
  for (let attempt = 1; ; attempt++) {
    try {
      res = await client.send(
        new InitiateAuthCommand({ AuthFlow: 'USER_PASSWORD_AUTH', ClientId: stage.clientId, AuthParameters: params }),
      );
      break;
    } catch (err) {
      // Retry network blips (seen: TimeoutError); wrong password etc. fail at once.
      const transient = /Timeout|Network|ECONN|socket|TooManyRequests|Throttl/i.test(`${err.name} ${err.message}`);
      if (transient && attempt < 3) {
        await new Promise((r) => setTimeout(r, 1000 * attempt));
        continue;
      }
      throw new Error(`Cognito login failed for ${role} (${username}) on ${stage.name}: ${err.name}: ${err.message}`);
    }
  }
  if (res.ChallengeName) {
    throw new Error(`Cognito login for ${role} (${username}) needs "${res.ChallengeName}" (e.g. new password or MFA) - finish it in the web app first`);
  }
  const token = res.AuthenticationResult?.AccessToken;
  if (!token) throw new Error(`Cognito login for ${role} returned no access token`);
  return { token, exp: jwtExp(token) };
}

async function getToken(role, stageName) {
  const stage = getStage(stageName);
  const key = `${stage.name}:${role}`;
  // A rejected login (wrong password, locked account, missing settings) is remembered for the
  // rest of the run: retrying it for every test locks the Cognito account.
  if (failed.has(key)) throw failed.get(key);
  const hit = cache.get(key);
  if (hit) {
    // Concurrent callers share the same login; if it fails, they all get that failure.
    const v = await hit.catch((err) => {
      throw failed.get(key) || err;
    });
    if (v.exp - Date.now() > 60_000) return v.token;
  }
  const p = login(role, stage);
  cache.set(key, p);
  try {
    return (await p).token;
  } catch (err) {
    cache.delete(key);
    failed.set(key, err);
    throw err;
  }
}

module.exports = { getToken };
