import { json } from '../lib/http.mjs';

export function onRequest({request,env,next}) {
 if (env.PRIVACY_RESTORE_HOLD==='true' && new URL(request.url).pathname!=='/api/privacy') {
  return json({error:'restore verification in progress'},503);
 }
 return next();
}
