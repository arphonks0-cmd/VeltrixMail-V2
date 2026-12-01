const $ = id => document.getElementById(id);
let signedIn=false, address='', messages=[], generation=0, busy=false;
const notice = value => $('notice').textContent=value;
async function request(route, data={}) {
  const response = await fetch('/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const result = await response.json();
  if(!response.ok) throw new Error(result.error || 'Request failed');
  return result;
}
function render() {
  $('address').textContent=address||'No mailbox yet';
  $('hint').textContent=address?'Your private receive-only address.':'Create a personal receive-only mailbox.';
  $('create').hidden=!!address; $('copy').hidden=!address; $('refresh').hidden=!address; $('auto').disabled=!address;
  $('count').textContent=address?String(messages.length):'';
  const query=$('search').value.toLowerCase();
  const rows=messages.filter(m=>(m.subject+' '+m.sender).toLowerCase().includes(query));
  const list=$('messages'); list.replaceChildren(); list.className=rows.length?'':'empty';
  if(!rows.length){list.textContent=!address?'Create a mailbox first.':query?'No matching emails.':'No emails in your inbox.';return;}
  for(const m of rows){const button=document.createElement('button');button.className='message';button.textContent=m.subject;const meta=document.createElement('small');meta.textContent=m.sender+(m.date?' · '+m.date:'');button.append(meta);button.onclick=()=>read(m.id);list.append(button);}
}
async function refresh(){
  if(!address||!signedIn||busy)return;const g=generation;busy=true;$('refresh').disabled=true;
  try{const result=await request('inbox');if(g!==generation)return;messages=result.messages;render();notice('Inbox refreshed.');}
  catch(e){if(g===generation)notice(e.message);}
  finally{if(g===generation){busy=false;$('refresh').disabled=false;}}
}
async function read(id){const g=generation;try{const m=await request('message',{id});if(g!==generation)return;$('subject').textContent=m.subject;$('sender').textContent=m.sender;$('body').textContent=m.text||'No plain-text body available.';$('attachments').textContent=m.attachments.length?'Attachments: '+m.attachments.join(', '):'';$('viewer').hidden=false;$('viewer').scrollIntoView({behavior:'smooth'});}catch(e){if(g===generation)notice(e.message);}}
$('loginForm').onsubmit=async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;const invite=$('password').value;$('loginError').textContent='';try{const r=await request('unlock',{invite});signedIn=true;generation++;address=r.address||'';$('login').hidden=true;$('workspace').hidden=false;$('state').textContent='Private';render();if(address)refresh();}catch(e){signedIn=false;$('loginError').textContent=e.message;}finally{$('password').value='';button.disabled=false;}};
$('logout').onclick=async()=>{try{await request('logout');}catch(e){notice('Sign out failed. Try again.');return;}generation++;signedIn=false;address='';messages=[];busy=false;$('viewer').hidden=true;for(const id of ['subject','sender','body','attachments'])$(id).textContent='';$('auto').checked=false;$('search').value='';$('create').disabled=false;$('refresh').disabled=false;notice('');render();$('workspace').hidden=true;$('login').hidden=false;$('state').textContent='Welcome';};
$('create').onclick=async()=>{const g=generation;$('create').disabled=true;try{const r=await request('create');if(g!==generation)return;address=r.address;render();notice('Your personal mailbox is ready.');}catch(e){if(g===generation)notice(e.message);}finally{if(g===generation)$('create').disabled=false;}};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(address);notice('Address copied.');}catch{notice('Select the address and copy manually.');}};
$('refresh').onclick=refresh;$('search').oninput=render;$('close').onclick=()=>{$('viewer').hidden=true;$('body').textContent='';};
setInterval(()=>{if(!document.hidden&&$('auto').checked)refresh();},60000);

// Restore the current browser session after a reload.
(async()=>{try{const r=await request('session');signedIn=true;generation++;address=r.address||'';$('login').hidden=true;$('workspace').hidden=false;$('state').textContent='Private';render();if(address)refresh();}catch{ /* Show the public landing page. */ }})();
