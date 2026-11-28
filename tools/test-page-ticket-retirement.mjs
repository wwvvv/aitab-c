import assert from 'node:assert/strict';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {withClient, transaction} from '../source/workers/src/db/pg.mjs';
import {issueTicket, consumeTicket} from '../source/workers/src/pg/runtime.mjs';

// Explicitly target an isolated local test database. Keep the generated history.
const connectionString = process.env.AITAB_TICKET_TEST_DATABASE_URL;
if (!connectionString || new URL(connectionString).hostname !== '127.0.0.1') throw Error('An isolated loopback test database is required');
const env = {HYPERDRIVE_DIRECT:{connectionString}, APP_ORIGIN:'http://127.0.0.1:19287', APP_RUNTIME_DOMAIN:'http://127.0.0.1:19288'};
const appId = `ticket.${randomUUID()}`, releaseId = randomUUID();
const tickets = [true,false].map(valid => ({valid,id:randomUUID(),secret:randomBytes(32).toString('base64url')}));
const actorId = await withClient(env, client => transaction(client, async tx => {
  const {rows:[member]} = await tx.query('SELECT id FROM aitab_lite.members LIMIT 1');
  if (!member) throw Error('Test database requires one fixture member');
  await tx.query("INSERT INTO aitab_lite.catalog_apps(app_id,kind,name,visibility,developer_id,status) VALUES ($1,'game','Ticket fixture','private',$2,'published')",[appId,member.id]);
  await tx.query("INSERT INTO aitab_lite.catalog_releases(release_id,app_id,version,channel,status) VALUES ($1,$2,'1.0.0','stable','published')",[releaseId,appId]);
  await tx.query("INSERT INTO aitab_lite.catalog_targets(release_id,device,display,verified) VALUES($1,'tablet','page',true),($1,'desktop','window',true)",[releaseId]);
  await tx.query("INSERT INTO aitab_lite.user_apps(owner_id,app_id,source) VALUES($1,$2,'free')",[member.id,appId]);
  for (const t of tickets) await tx.query(`INSERT INTO aitab_lite.launch_tickets(id,ticket_hash,owner_id,app_id,release_id,device,display,origin,expires_at) VALUES($1,$2,$3,$4,$5,'tablet','page',$6,now()+$7::interval)`,[t.id,createHash('sha256').update(t.secret).digest('hex'),member.id,appId,releaseId,env.APP_RUNTIME_DOMAIN,t.valid?'2 minutes':'-1 second']);
  return member.id;
}));
await assert.rejects(issueTicket(env,{actorId,appId,device:'tablet'}),{status:404});
assert.equal((await issueTicket(env,{actorId,appId,device:'desktop'})).display,'window');
const old = await withClient(env,c=>c.query("SELECT consumed_at FROM aitab_lite.launch_tickets WHERE app_id=$1 AND display='page'",[appId]));
assert.deepEqual(old.rows.map(x=>x.consumed_at),[null,null]);
const redeem = t => consumeTicket(env,{actorId,ticketId:t.id,secret:t.secret});
assert.equal((await redeem(tickets[0])).display,'page');
await assert.rejects(redeem(tickets[0]),{code:'TICKET_CONSUMED'});
await assert.rejects(redeem(tickets[1]),{code:'TICKET_EXPIRED'});
console.log('page issuance 404; desktop issuance preserved both old rows; valid page redeemed once, expired page rejected');
