// Local operator only. Enroll TOTP for an already-created dedicated Control Auth user.
import { createClient } from '@supabase/supabase-js';
import { createInterface } from 'node:readline/promises';
import { readRootEnv } from './lib/root-env.mjs';
import { controlConfig } from '../packages/supabase-shared/src/control-plane.mjs';
const env=readRootEnv();
const {base}=controlConfig(env);
const email=process.env.GP_CONTROL_ENROLL_EMAIL;
const password=process.env.GP_CONTROL_ENROLL_PASSWORD;
if(!email||!password||!env.GREENPLUS_CONTROL_PLANE_ANON_KEY)throw Error('Set temporary enrollment credentials and the control project anon key');
const client=createClient(base,env.GREENPLUS_CONTROL_PLANE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const login=await client.auth.signInWithPassword({email,password});
if(login.error)throw Error('Control Auth sign-in rejected');
const factors=await client.auth.mfa.listFactors();
if(factors.error||factors.data.totp.length)throw Error('A verified TOTP factor already exists or factors unavailable');
const enrolled=await client.auth.mfa.enroll({factorType:'totp',friendlyName:'GreenPlus Control'});
if(enrolled.error)throw Error('TOTP enrollment rejected');
const data=enrolled.data;
console.log('PRIVATE: enter this TOTP secret in your authenticator (do not save/share terminal output):',data.totp.secret);
const terminal=createInterface({input:process.stdin,output:process.stdout});
try {
 const code=(await terminal.question('Authenticator code: ')).trim();
 if(!/^\d{6}$/.test(code))throw Error('Invalid code');
 const verify=await client.auth.mfa.challengeAndVerify({factorId:data.id,code});
 if(verify.error)throw Error('TOTP verification rejected');
 console.log('TOTP verified. Control login is ready.');
} finally {terminal.close();await client.auth.signOut();}
