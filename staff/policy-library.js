'use strict';
const policyEdition='2027-01-01-logo-v2';
const policyInitial=()=>({loading:true,error:'',letter:null,seen:false,showLetter:false,docs:[],query:'',category:'',saving:false,opening:false,selected:null,url:'',pdfError:''});
let policyState=policyInitial(),policyGeneration=0;
function policyReset(){
  policyGeneration++;
  if(policyState.url)URL.revokeObjectURL(policyState.url);
  policyState=policyInitial();
}
function policyIsCurrent(generation,user){return generation===policyGeneration&&identity?.id===user&&authMode==='app'&&view==='policies'}
async function policyLoad(){
  policyReset();
  const generation=policyGeneration,user=identity?.id;
  if(!user)return;
  render();
  try{
    const [letter,seen,docs]=await Promise.all([
      sb.from('dales_policy_welcome').select('edition,heading,body').eq('edition',policyEdition).single(),
      sb.from('dales_policy_welcome_seen').select('edition').eq('user_id',user).eq('edition',policyEdition).maybeSingle(),
      sb.from('dales_policy_documents').select('code,title,category,version,effective_date,file_name,size_bytes,digest_sha256').order('code')
    ]);
    if(!policyIsCurrent(generation,user))return;
    if(letter.error||seen.error||docs.error||!letter.data)throw Error('Policy library unavailable');
    policyState.letter=letter.data;
    policyState.seen=!!seen.data;
    policyState.showLetter=!policyState.seen;
    policyState.docs=docs.data||[];
  }catch(e){if(policyIsCurrent(generation,user))policyState.error='Unable to load the staff policy library. Check your connection and try again.'}
  finally{if(policyIsCurrent(generation,user)){policyState.loading=false;render()}}
}
async function policyContinue(){
  if(policyState.saving||!policyState.letter)return;
  if(policyState.seen){policyState.showLetter=false;render();return}
  const generation=policyGeneration,user=identity?.id;
  policyState.saving=true;policyState.error='';render();
  try{
    const {error}=await sb.from('dales_policy_welcome_seen').insert({user_id:user,edition:policyEdition});
    if(error&&error.code!=='23505')throw error;
    if(!policyIsCurrent(generation,user))return;
    policyState.seen=true;policyState.showLetter=false;
  }catch(e){if(policyIsCurrent(generation,user))policyState.error='Could not save your first visit. Please try again.'}
  finally{if(policyIsCurrent(generation,user)){policyState.saving=false;render();if(policyState.seen)$('#policySearch')?.focus()}}
}
function policyDate(value){const d=new Date(value+'T00:00:00');return Number.isNaN(d.getTime())?value:d.toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'})}
function policyListMarkup(){
  const words=policyState.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows=policyState.docs.filter(d=>(!policyState.category||d.category===policyState.category)&&words.every(w=>(d.title+' '+d.category+' '+d.file_name.replaceAll('_',' ')).toLowerCase().includes(w)));
  return '<p class="muted policy-count" role="status">'+rows.length+' document'+(rows.length===1?'':'s')+'</p>'+
    (rows.length?rows.map(d=>'<article class="policy-entry"><div><h3>'+esc(d.title)+'</h3><p class="muted">'+esc(d.category)+' · Effective '+esc(policyDate(d.effective_date))+' · Version '+esc(d.version)+'</p></div><button type="button" class="primary" data-policy-open="'+Number(d.code)+'" '+(policyState.opening?'disabled':'')+'>View PDF</button></article>').join(''):'<p class="muted">No documents match your search.</p>');
}
function policyPreview(){
  if(!policyState.selected)return '';
  const d=policyState.selected;
  return '<section class="card policy-document" id="policyDocument" aria-label="Selected policy"><div class="inline between"><h2>'+esc(d.title)+'</h2><button type="button" data-policy-close>Close</button></div>'+(policyState.opening?'<p role="status">Loading PDF…</p>':policyState.pdfError?'<p role="alert" class="info">'+esc(policyState.pdfError)+'</p><button type="button" data-policy-open="'+Number(d.code)+'">Retry PDF</button>':policyState.url?'<div class="inline policy-actions"><a class="navlink" href="'+esc(policyState.url)+'" target="_blank" rel="noopener">Open PDF / print</a><a class="navlink" href="'+esc(policyState.url)+'" download="'+esc(d.file_name)+'">Download PDF</a></div><iframe class="policy-preview" title="'+esc(d.title)+'" src="'+esc(policyState.url)+'"></iframe>':'')+'</section>';
}
function policyPage(){
  const heading='<div class="heading"><div><h1>Policies &amp; procedures</h1><p class="muted">Effective January 1, 2027</p></div></div>';
  if(policyState.loading)return header()+'<main class="portal-main policy-shell">'+heading+'<section class="card"><p role="status">Loading policy library…</p></section></main>';
  if(!policyState.letter)return header()+'<main class="portal-main policy-shell">'+heading+'<section class="card"><p role="alert">'+esc(policyState.error||'The welcome letter is not available.')+'</p><button data-policy-retry class="primary">Retry</button></section></main>';
  if(policyState.showLetter)return header()+'<main class="portal-main policy-shell">'+heading+'<section class="card policy-letter"><img src="/logo.png?v=transparent-2027-1" class="policy-letter-logo" alt="Dales Auto Sales"><h2>'+esc(policyState.letter.heading)+'</h2>'+policyState.letter.body.split(/\n\n+/).map(p=>'<p>'+esc(p).replaceAll('\n','<br>')+'</p>').join('')+(policyState.error?'<p class="info" role="alert">'+esc(policyState.error)+'</p>':'')+'<button type="button" class="primary" data-policy-continue '+(policyState.saving?'disabled':'')+'>'+(policyState.saving?'Saving…':'Continue to policies &amp; procedures')+'</button></section></main>';
  const categories=[...new Set(policyState.docs.map(d=>d.category))].sort();
  return header()+'<main class="portal-main policy-shell">'+heading+'<section class="card"><div class="inline between"><h2>Document library</h2><button type="button" class="ghost" data-policy-welcome>Read welcome letter</button></div><div class="policy-filter"><div class="field"><label for="policySearch">Find a policy or procedure</label><input id="policySearch" type="search" placeholder="Search by title or topic" value="'+esc(policyState.query)+'"></div><div class="field"><label for="policyCategory">Category</label><select id="policyCategory"><option value="">All categories</option>'+categories.map(c=>'<option '+(c===policyState.category?'selected ':'')+'value="'+esc(c)+'">'+esc(c)+'</option>').join('')+'</select></div></div><div id="policyResults">'+policyListMarkup()+'</div></section>'+policyPreview()+'</main>';
}
function policyClose(){
  if(policyState.opening)return;
  if(policyState.url)URL.revokeObjectURL(policyState.url);
  policyState.url='';policyState.selected=null;policyState.pdfError='';render();
}
async function policyOpen(code){
  if(policyState.opening||policyState.showLetter||!policyState.seen)return;
  const doc=policyState.docs.find(d=>d.code===code);
  if(!doc)return;
  if(policyState.url)URL.revokeObjectURL(policyState.url);
  policyState.url='';policyState.selected=doc;policyState.pdfError='';policyState.opening=true;
  const generation=policyGeneration,user=identity?.id;
  render();$('#policyDocument')?.scrollIntoView({block:'start'});
  try{
    const {data,error}=await sb.rpc('dales_policy_pdf',{p_code:code});
    if(!policyIsCurrent(generation,user))return;
    if(error||typeof data!=='string')throw Error('PDF unavailable');
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    if(bytes.length!==doc.size_bytes||String.fromCharCode(...bytes.slice(0,5))!=='%PDF-')throw Error('PDF integrity error');
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(!policyIsCurrent(generation,user))return;
    if(digest!==doc.digest_sha256)throw Error('PDF integrity error');
    policyState.url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  }catch(e){if(policyIsCurrent(generation,user))policyState.pdfError='Unable to open this PDF. Please try again.'}
  finally{if(policyIsCurrent(generation,user)){policyState.opening=false;render();$('#policyDocument')?.scrollIntoView({block:'start'})}}
}
app.addEventListener('input',e=>{
  if(view!=='policies'||e.target.id!=='policySearch')return;
  policyState.query=e.target.value;$('#policyResults').innerHTML=policyListMarkup();
});
app.addEventListener('change',e=>{
  if(view!=='policies'||e.target.id!=='policyCategory')return;
  policyState.category=e.target.value;$('#policyResults').innerHTML=policyListMarkup();
});
app.addEventListener('click',e=>{
  if(view!=='policies'||authMode!=='app')return;
  const b=e.target.closest('button');if(!b)return;
  if(b.hasAttribute('data-policy-retry'))void policyLoad();
  else if(b.hasAttribute('data-policy-continue'))void policyContinue();
  else if(b.hasAttribute('data-policy-welcome')){policyState.showLetter=true;render()}
  else if(b.hasAttribute('data-policy-open'))void policyOpen(Number(b.dataset.policyOpen));
  else if(b.hasAttribute('data-policy-close'))policyClose();
});
window.addEventListener('pagehide',e=>{if(!e.persisted&&policyState.url)URL.revokeObjectURL(policyState.url)});
