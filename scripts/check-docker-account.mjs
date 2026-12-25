/** Diagnose one account in gp_control vs legacy public, without printing passwords/tokens. */
import {assertLocal,docker,registry} from './tenant-runtime-inventory.mjs';
const email=process.argv[2]?.trim().toLowerCase();
if(process.argv.length!==3||!email||email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
 console.error('Usage: node scripts/check-docker-account.mjs account@example.com');process.exit(1);
}
try{
 assertLocal();
 const lit="'"+email.replaceAll("'","''")+"'";
 const db='greenplus-three-tier-full-shared-db-1';
 const q=(sql)=>JSON.parse(docker(['exec',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','greenplus_full_shared','-c',sql]));
 const lookup=schema=>q("SELECT coalesce(json_agg(t),'[]') FROM (SELECT u.user_id,u.status,r.role_name,u.store_id,(u.mfa_secret IS NOT NULL) AS mfa_enrolled,CASE WHEN u.password LIKE 'pbkdf2$%' THEN 'pbkdf2' ELSE 'legacy-or-disabled' END AS password_format FROM "+schema+".users u LEFT JOIN "+schema+".roles r ON r.role_id=u.role_id WHERE lower(u.email)="+lit+")t;");
 const identity=lookup('gp_control');let legacy;try{legacy=lookup('public');}catch{legacy='Legacy public schema unavailable';}
 const cat=registry();
 const members=q("SELECT coalesce(json_agg(t),'[]') FROM (SELECT m.store_id,m.status,s.status AS store_status FROM gp_control.store_members m JOIN gp_control.users u ON u.user_id=m.user_id JOIN gp_control.stores s ON s.store_id=m.store_id WHERE lower(u.email)="+lit+")t;");
 console.log(JSON.stringify({identity,legacyPublic:legacy,managedStores:q("SELECT coalesce(json_agg(t),'[]') FROM (SELECT s.store_id,s.status FROM gp_control.stores s JOIN gp_control.users u ON u.user_id=s.manager_id WHERE lower(u.email)="+lit+")t;"),memberships:members.map(m=>({...m,catalogStatus:cat.find(r=>r.store_id===m.store_id)?.status??'MISSING'})),platformMembership:q("SELECT coalesce(json_agg(t),'[]') FROM (SELECT a.user_id FROM gp_control.platform_admins a JOIN gp_control.users u ON u.user_id=a.user_id WHERE lower(u.email)="+lit+")t;")},null,2));
 if(!identity.length){console.log('Account absent from Docker identity; do not copy password rows blindly. Create via authorized portal or import verified identity.');process.exitCode=1;}
}catch{console.error('[BLOCKED] Identity or Catalog DB unavailable; no writes performed.');process.exitCode=1;}
