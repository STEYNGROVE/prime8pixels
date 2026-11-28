import assert from 'node:assert/strict';

import {DatabaseSync} from 'node:sqlite';

import {
 reserveScheduledExecution,
 SCHEDULED_EXECUTION_LIMIT
} from '../functions/lib/specialist-scheduled-budget.mjs';

const sql=new DatabaseSync(':memory:');

sql.exec(`
 CREATE TABLE quota (
  scope TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  hits INTEGER NOT NULL,
  PRIMARY KEY(scope,bucket)
 );
`);

const db={
 prepare(query){
  return {
   bind(...args){
    return {
     async first(){
      return sql.prepare(query).get(...args);
     }
    };
   }
  };
 }
};

const now=Math.floor(Date.now()/1000);

const reserve=(expanded=false,time=now)=>
 reserveScheduledExecution(db,time,expanded);

assert.equal((await reserve()).hits,1);
assert.equal(await reserve(),null);

console.log('LEGACY DAILY LIMIT: PASS');

for(let i=2;i<=SCHEDULED_EXECUTION_LIMIT;i++){

 const row=await reserve(true);

 assert.equal(row.hits,i);

}

assert.equal(await reserve(true),null);

console.log('EXPANDED DAILY LIMIT: PASS');

assert.equal(await reserve(false),null);

console.log('NO FLAG RESET BYPASS: PASS');

assert.equal(
 (await reserve(true,now+86400)).hits,
 1
);

console.log('UTC DAILY RESET: PASS');

sql.exec('DELETE FROM quota');

const concurrent=await Promise.all(
 Array.from(
  {length:30},
  ()=>reserve(true)
 )
);

assert.equal(
 concurrent.filter(Boolean).length,
 12
);

assert.equal(
 sql.prepare(
  'SELECT hits FROM quota'
 ).get().hits,
 12
);

console.log('CONCURRENT BUDGET ENFORCEMENT: PASS');
console.log('EXECUTION BUDGET: PASS');
console.log('LIVE PROVIDER CALLS: 0');
