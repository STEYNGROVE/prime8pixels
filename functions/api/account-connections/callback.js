import { completeGoogleOAuth } from '../../api/account-connections.js';

export async function onRequest(context) {
  return completeGoogleOAuth(context);
}
