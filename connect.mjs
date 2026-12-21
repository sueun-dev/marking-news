// Local terminal only. Never accept credentials as process arguments.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {DIRS,settings,save} from './lib/env.mjs';

function prompt(label){
  if(!process.stdin.isTTY||!process.stderr.isTTY)throw Error('Use a local terminal');
  process.stderr.write(label+' (hidden): ');
  try{
    return execFileSync('/bin/zsh',['-f','-c','IFS= read -rs value && print -rn -- "$value"'],
      {stdio:['inherit','pipe','inherit'],encoding:'utf8'}).trim();
  }finally{process.stderr.write('\n')}
}
async function request(url,opt={}){
  const res=await fetch(url,{...opt,redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!res.ok)throw Error('Provider rejected request');
  return res.json();
}
async function connect(){
  const [cmd,app,redirect]=process.argv.slice(2);
  if(!settings.username)throw Error('No profile');
  let result;
  if(cmd==='token'){
    const token=prompt('Your own long-lived Instagram user token');
    if(!token)throw Error('Missing token');
    result={access_token:token};
  }else if(cmd==='oauth'){
    if(!/^\d+$/.test(app)||new URL(redirect).protocol!=='https:')throw Error('Bad app or callback');
    const state=randomBytes(24).toString('hex');
    const params=new URLSearchParams({client_id:app,redirect_uri:redirect,response_type:'code',state,
      scope:'instagram_business_basic,instagram_business_content_publish'});
    execFileSync('/usr/bin/open',['https://www.instagram.com/oauth/authorize?'+params]);
    const response=new URL(prompt('Complete login and paste the full redirect URL'));
    const target=new URL(redirect);
    const code=response.searchParams.get('code');
    if(!code||response.origin!==target.origin||response.pathname!==target.pathname||response.searchParams.get('state')!==state)throw Error('Callback mismatch');
    const secret=prompt('Instagram app secret');
    const short=await request('https://api.instagram.com/oauth/access_token',{method:'POST',
      body:new URLSearchParams({client_id:app,client_secret:secret,grant_type:'authorization_code',redirect_uri:redirect,code})});
    if(!short.access_token)throw Error('Missing short token');
    result=await request('https://graph.instagram.com/access_token?'+new URLSearchParams({
      grant_type:'ig_exchange_token',client_secret:secret,access_token:short.access_token}));
  }else if(cmd==='refresh'){
    const stored=JSON.parse(fs.readFileSync(DIRS.token,'utf8'));
    if(stored.expires && stored.expires-Date.now()>50*86400000)return;
    result=await request('https://graph.instagram.com/refresh_access_token?'+new URLSearchParams({
      grant_type:'ig_refresh_token',access_token:stored.access_token}));
  }else throw Error('Unknown command');
  if(!result.access_token)throw Error('Missing access token');
  const user=await request('https://graph.instagram.com/'+settings.version+'/me?fields=user_id,username',
    {headers:{Authorization:'Bearer '+result.access_token}});
  if(user.username!==settings.username)throw Error('Wrong account');
  save(DIRS.token,{access_token:result.access_token,expires:result.expires_in?Date.now()+1000*result.expires_in:null});
  console.log('Connected @'+user.username);
}
connect().catch(()=>{
  console.error('Instagram connection failed. Check your profile, permissions, redirect and login in a local terminal. No credentials printed.');
  process.exitCode=1;
});
