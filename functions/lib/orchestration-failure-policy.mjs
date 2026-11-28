export function classifyExecutionFailure(
 failure,
 mode
){

 const response=(
  action,
  automatic,
  minimumDelay=0
 )=>({
  action,
  automatic,
  minimumDelay,
  outboundEnabled:false,
  financialTransactions:false,
  automaticPublication:false
 });

 switch(failure){

  case 'lease-expired':

   if(mode==='deterministic'){
    return response('retry',true,60);
   }

   return response(
    'execution-review',false,120
   );

  case 'provider-quota':
   return response('quota-wait',false,86400);

  case 'provider-unavailable':
   return response('provider-review',false,300);

  case 'snapshot-unavailable':
   return response('refresh-source',false,300);

  case 'workflow-not-qualified':
   return response('qualification-required',false);

  case 'workflow-not-verified':
   return response('verification-required',false);

  case 'orchestration-approval-denied':
  case 'authorization-or-lease-changed':
   return response('authorization-review',false);

  case 'source-denied':
  case 'category-denied':
   return response('blocked',false);

  default:
   return response('manual-investigation',false);

 }

}
