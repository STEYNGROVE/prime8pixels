import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {
  readFileSync,readdirSync
} from 'node:fs';

import {
  acquireSchedulerLock,
  renewSchedulerLock,
  releaseSchedulerLock,
  reserveSchedulerBudget,
  SCHEDULER_DAILY_LIMIT,
  SCHEDULER_LEASE_SECONDS
} from '../functions/lib/orchestration-scheduler-control.mjs';

const sql=new DatabaseSync(':memory:');

sql.exec('PRAGMA foreign_keys=ON');

for(const file of readdirSync('migrations')
  .filter(x=>x.endsWith('.sql')).sort()){
  sql.exec(readFileSync(
    'migrations/'+file,'utf8'
  ));
}

const db={
  prepare(query){
    return {
      bind(...args){
        return {
          async first(){
            return sql.prepare(query)
              .get(...args)??null;
          },
          async run(){
            const result=sql.prepare(query)
              .run(...args);
            return {
              meta:{changes:result.changes}
            };
          }
        };
      }
    };
  }
};

const now=86400*20000+1000;

const locks=await Promise.all([
  acquireSchedulerLock(db,now),
  acquireSchedulerLock(db,now),
  acquireSchedulerLock(db,now)
]);

assert.equal(
  locks.filter(Boolean).length,1
);

const first=locks.find(Boolean);

console.log('EXCLUSIVE SCHEDULER LOCK: PASS');

assert.equal(
  await renewSchedulerLock(
    db,'incorrect-token',now
  ),null
);

assert.equal(
  await releaseSchedulerLock(
    db,'incorrect-token'
  ),false
);

console.log('LOCK OWNERSHIP: PASS');

assert.ok(
  await renewSchedulerLock(
    db,first.token,now+10
  )
);

console.log('LEASE RENEWAL: PASS');

assert.equal(
  await reserveSchedulerBudget(
    db,'incorrect-token',now
  ),false
);

console.log('UNAUTHORIZED BUDGET BLOCK: PASS');

for(let i=0;i<SCHEDULER_DAILY_LIMIT;i++){
  assert.equal(
    await reserveSchedulerBudget(
      db,first.token,now
    ),true
  );
}

assert.equal(
  await reserveSchedulerBudget(
    db,first.token,now
  ),false
);

console.log('PERSISTENT DAILY LIMIT: PASS');

const later=now+10+
  SCHEDULER_LEASE_SECONDS+1;

const second=await acquireSchedulerLock(
  db,later
);

assert.ok(second);

assert.notEqual(
  second.token,first.token
);

assert.equal(
  await releaseSchedulerLock(
    db,first.token
  ),false
);

assert.equal(
  await reserveSchedulerBudget(
    db,first.token,later
  ),false
);

assert.equal(
  await reserveSchedulerBudget(
    db,second.token,later
  ),false
);

console.log('EXPIRED LOCK RECOVERY: PASS');
console.log('STALE OWNER REJECTION: PASS');
console.log('BUDGET SURVIVES LOCK CHANGE: PASS');

assert.equal(
  await releaseSchedulerLock(
    db,second.token
  ),true
);

const tomorrow=now+86400;

const third=await acquireSchedulerLock(
  db,tomorrow
);

assert.ok(third);

assert.equal(
  await reserveSchedulerBudget(
    db,third.token,tomorrow
  ),true
);

console.log('UTC DAILY BUDGET RESET: PASS');

assert.equal(
  await releaseSchedulerLock(
    db,third.token
  ),true
);

assert.equal(
  sql.prepare('PRAGMA integrity_check')
    .get().integrity_check,'ok'
);

assert.equal(
  sql.prepare('PRAGMA foreign_key_check')
    .all().length,0
);

sql.close();

console.log('DATABASE INTEGRITY: PASS');
console.log('SCHEDULER CONTROL TESTS: PASS');
console.log('LIVE PROVIDER CALLS: 0');
