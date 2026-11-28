import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync, backup } from 'node:sqlite';

const directory = await mkdtemp(join(tmpdir(),'prime8-migrations-'));
const database = new DatabaseSync(':memory:');
const fixture = 'backup-test-tenant';

try {
 const files = (await readdir('migrations')).filter(file => file.endsWith('.sql')).sort();
 assert.deepEqual(files.map(file=>Number(file.slice(0,3))),files.map((_,index)=>index+1));
 const schema = await Promise.all(files.map(file=>readFile(join('migrations',file),'utf8')));
 const validate = db => {
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 };
 const assertTenant = db => assert.equal(db.prepare('SELECT id FROM tenants WHERE id=?').get(fixture).id,fixture);

 database.exec('PRAGMA foreign_keys=ON');
 for (const migration of schema.slice(0,8)) database.exec(migration);
 database.prepare('INSERT INTO tenants(id,name) VALUES (?,?)').run(fixture,'Backup fixture');
 const snapshot=join(directory,'baseline.sqlite');
 await backup(database,snapshot);

 for (const migration of schema.slice(8)) database.exec(migration);
 assertTenant(database);
 validate(database);
 const catalog = db => db.prepare("SELECT type,name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
 const target = catalog(database);
 assert(target.some(row => row.name === 'website_specification_events'));

 const restored = new DatabaseSync(snapshot);
 try {
  restored.exec('PRAGMA foreign_keys=ON');
  assertTenant(restored);
  assert.equal(catalog(restored).some(row=>row.name==='website_specification_events'),false);
  validate(restored);
  for (const migration of schema.slice(8)) restored.exec(migration);
  assertTenant(restored);
  validate(restored);
  assert.deepEqual(catalog(restored),target);
 } finally {
  restored.close();
 }
 console.log(`SQLite migration coverage: ${files.length} migrations, baseline backup, restore and replay passed`);
} finally {
 database.close();
 await rm(directory,{recursive:true,force:true});
}
