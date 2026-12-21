#!/usr/bin/env node
// One-time local switch to root .env only: plan first, compare key names only,
// archive original bytes, refuse conflicting values/syntax, no network.
import { existsSync, lstatSync, readFileSync, renameSync, writeFileSync, unlinkSync, copyFileSync, constants } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { PROJECT_ROOT, WEB_APPS, LEGACY_ENV_PATHS, SECRET_ALIASES } from './lib/root-env.mjs';
export { PROJECT_ROOT, WEB_APPS };

function safeFile(file) {
  if (!existsSync(file)) return '';
  if (!lstatSync(file).isFile()) throw Error('Not a regular dotenv file: '+file);
  return readFileSync(file,'utf8');
}
function entries(text,label){
  const out=[];
  for(const line of text.replace(/^\uFEFF/,'').split(/\r?\n/)){
    if(!line.trim()||/^\s*#/.test(line)){out.push({line});continue;}
    const match=/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if(!match)throw Error('Unsupported dotenv syntax in '+label+'; review manually (values not printed)');
    const [,key,raw]=match;
    // Preserve original assignment text. Never guess multiline or malformed quotes.
    if(/^['"`]/.test(raw)&&!new RegExp('^'+raw[0]+'[^'+raw[0]+']*'+raw[0]+'\\s*(?:#.*)?$').test(raw))
      throw Error('Multiline/unsupported quoted value for '+key+' in '+label);
    let value;try{value=parseEnv(line)[key];}catch{throw Error('Unsupported dotenv syntax for '+key+' in '+label);}
    if(value===undefined)throw Error('Unsupported dotenv syntax for '+key+' in '+label);
    out.push({key,value,line});
  }
  return out;
}
export function readAssignments(text,label){
  const out=new Map();
  for(const entry of entries(text,label)){
    if(!entry.key)continue;
    if(out.has(entry.key)&&out.get(entry.key).value!==entry.value)throw Error('Conflicting duplicate '+entry.key+' in '+label);
    out.set(entry.key,entry);
  }
  return out;
}
function rootGatewayKeyMatchesDocker(root, merged){
  const shared=merged.get('GREENPLUS_DOCKER_GATEWAY_KEY')?.value;
  if(!shared||shared.length<32)return false;
  try{return readAssignments(safeFile(resolve(root,'docker/three-tier/.env')),'docker/three-tier/.env').get('DEMO_GATEWAY_KEY')?.value===shared;}
  catch{return false;}
}
export function planUnification(root=PROJECT_ROOT){
  const destination=resolve(root,'.env');
  const existing=safeFile(destination);
  const wasPresent=existsSync(destination);
  const original=entries(existing,'.env');
  const merged=new Map();
  const added=[],conflicts=new Set(),obsoleteGatewayCopies=[],sources=[],aliases=new Set(),duplicateKeys=new Set();
  function merge(entry,label,allowStale=false){
    if(!entry.key)return;
    let {key,line,value}=entry;
    if(Object.hasOwn(SECRET_ALIASES,key)){
      aliases.add(key);
      const target=SECRET_ALIASES[key];
      line=line.replace(new RegExp('^(\\s*(?:export\\s+)?)'+key+'(?=\\s*=)'), '$1'+target);
      key=target;
    }
    if(merged.has(key)){
      if(merged.get(key).value!==value){
        if(allowStale&&key==='GREENPLUS_DOCKER_GATEWAY_KEY'&&rootGatewayKeyMatchesDocker(root,merged))obsoleteGatewayCopies.push(label);
        else conflicts.add(key);
      } else if(label==='.env')duplicateKeys.add(key);
      return;
    }
    merged.set(key,{key,line,value,label});
    if(label!=='.env')added.push(key);
  }
  for(const entry of original)merge(entry,'.env');
  for(const relative of LEGACY_ENV_PATHS){
    const file=resolve(root,relative);
    if(!existsSync(file))continue;
    const text=safeFile(file);
    if(/(?:^|\/)\.env\.(?:development|production|test)(?:\.local)?$/.test(relative)&&entries(text,relative).some(e=>e.key))throw Error('Mode-specific env found: '+relative+'; review and manually consolidate to root .env before archiving it.');
    const backup=file+'.greenplus-migrated.bak';
    if(existsSync(backup))throw Error('Backup already exists for '+relative+'; refusing to overwrite it');
    sources.push({file,relative,backup,text});
    // Mode-specific differences cannot be preserved in one global file; conflicts
    // require explicit owner resolution. Only verified stale workspace gateway
    // keys may be archived without overwriting the authenticated root key.
    for(const entry of entries(text,relative))merge(entry,relative,relative.startsWith('web-'));
  }
  // Keep root comments and key ordering, remove identical duplicates; append only
  // genuinely new assignments from legacy sources. Retain raw bytes in backups.
  const eol=existing.includes('\r\n')?'\r\n':'\n';
  const emitted=new Set(),lines=[];
  for(const entry of original){
    if(!entry.key){lines.push(entry.line);continue;}
    const key=SECRET_ALIASES[entry.key]??entry.key;
    if(!emitted.has(key)){lines.push(merged.get(key).line);emitted.add(key);}
  }
  const extra=[...merged.values()].filter(x=>!emitted.has(x.key)).map(x=>x.line);
  if(extra.length)lines.push('','# Consolidated from legacy application env files',...extra);
  const mergedText=lines.join(eol).trimEnd()+eol;
  const changed=sources.length>0||aliases.size>0||duplicateKeys.size>0;
  const rootBackup=destination+'.greenplus-migrated.bak';
  if(changed&&wasPresent&&existsSync(rootBackup))throw Error('Backup already exists for .env; refusing to overwrite it');
  return {destination,existing,wasPresent,rootBackup,sources,added,conflicts:[...conflicts].sort(),obsoleteGatewayCopies,merged,mergedText,changed,aliases:[...aliases].sort(),duplicateKeys:[...duplicateKeys].sort()};
}
export function applyUnification(root=PROJECT_ROOT){
  const plan=planUnification(root);
  if(plan.conflicts.length)throw Error('Conflicting key names ('+plan.conflicts.join(', ')+'); resolve manually before retrying. No files changed.');
  if(!plan.changed)return {moved:0,added:0};
  const temp=plan.destination+'.'+randomBytes(8).toString('hex')+'.tmp';
  const moved=[];let rootBacked=false;let committed=false;
  try{
    writeFileSync(temp,plan.mergedText,{mode:0o600,flag:'wx'});
    // Verify no existing source changed since plan. Do not overwrite backups.
    if(existsSync(plan.destination)!==plan.wasPresent||safeFile(plan.destination)!==plan.existing)throw Error('Root .env changed during migration; retry');
    for(const source of plan.sources)if(!existsSync(source.file)||safeFile(source.file)!==source.text||existsSync(source.backup))throw Error('Legacy file changed during migration; retry');
    if(plan.wasPresent){copyFileSync(plan.destination,plan.rootBackup,constants.COPYFILE_EXCL);rootBacked=true;}
    for(const source of plan.sources){renameSync(source.file,source.backup);moved.push(source);}
    renameSync(temp,plan.destination);committed=true;
  }catch(error){
    // Before final atomic rename the original root is intact. Best-effort rollback
    // of only our archive moves; preserve backups if a path unexpectedly exists.
    for(const source of moved.reverse())if(!existsSync(source.file))renameSync(source.backup,source.file);
    if(rootBacked&&!committed&&existsSync(plan.rootBackup))unlinkSync(plan.rootBackup);
    throw error;
  }finally{if(existsSync(temp))unlinkSync(temp);}
  return {moved:plan.sources.length,added:plan.added.length};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.env.CI==='true'||process.env.NODE_ENV==='production'||process.env.VERCEL==='1'){
    console.error('Local env migration forbidden in CI/production/Vercel.');process.exitCode=1;
  }else if(process.argv.length>3||(process.argv[2]&&process.argv[2]!=='--apply')){
    console.error('Usage: node scripts/unify-web-env.mjs [--apply]');process.exitCode=2;
  }else try{
    const p=planUnification();
    console.log('Target: root .env; legacy files: '+p.sources.length+'; added key names: '+p.added.length+'.');
    if(p.duplicateKeys.length)console.log('Identical duplicate key names: '+p.duplicateKeys.join(', '));
    if(p.aliases.length)console.log('Move/remove unsafe public aliases (private counterpart retained): '+p.aliases.join(', '));
    if(p.obsoleteGatewayCopies.length)console.log('Verified stale workspace gateway copies: '+p.obsoleteGatewayCopies.length+' (values hidden).');
    if(p.conflicts.length){console.error('BLOCKED conflicting key names: '+p.conflicts.join(', ')+'; resolve locally. No values printed.');process.exitCode=1;}
    else if(process.argv.includes('--apply')){const r=applyUnification();console.log('PASS: '+r.moved+' legacy files archived, '+r.added+' new keys. Restart all portals. Backups contain secrets; keep private.');}
    else console.log('PLAN ONLY. Run with --apply after review.');
  }catch(error){console.error('BLOCKED: '+(error?.code?'File operation failed ('+error.code+'); inspect backups locally':error.message));process.exitCode=1;}
}
