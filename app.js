'use strict';
const KEY = 'orcamento-v1';
const MONTHS = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const THEMES=['neon','amber','mint','paper'];
let theme='neon';
const COLORS={get length(){return 8}};
const col=i=>getComputedStyle(document.documentElement).getPropertyValue('--c'+(i%8+1)).trim();
function applyTheme(){document.documentElement.dataset.theme=theme;const m=document.querySelector('meta[name=theme-color]');if(m)m.content=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();}
const INC = 'Income', EXP = 'Despesa';

const defaults = () => ({
  year: 2027,
  categories: ['Renda','Despesas Casa','Compras','Mota','Carro','Subscrições','Alimentação','Comer fora','Uber Eats','Supermercado','Lazer','Hobbies','Tsuki','Self-care','Saúde','Gasolina','Imprevistos/Outros','Outros'],
  addCats: ['Comer fora','Uber Eats','Supermercado','Tsuki','Self-care','Saúde','Gasolina','Lazer','Hobbies','Imprevistos/Outros'],
  incTypes: ['Salário','Bónus da empresa','Subsídio de férias / Natal','Subsídio de refeição'],
  expTypes: ['Recorrente','Não recorrente','Inesperada'],
  budgets: {},
  recurring: [
    {id:uid(),name:'Salário',kind:INC,type:'Salário',cat:'',amount:0,day:25},
    {id:uid(),name:'Subsídio de refeição',kind:INC,type:'Subsídio de refeição',cat:'',amount:0,day:25},
    {id:uid(),name:'Renda',kind:EXP,type:'Recorrente',cat:'Renda',amount:0,day:1},
    {id:uid(),name:'Água',kind:EXP,type:'Recorrente',cat:'Despesas Casa',amount:0,day:15},
    {id:uid(),name:'Luz',kind:EXP,type:'Recorrente',cat:'Despesas Casa',amount:0,day:20},
    {id:uid(),name:'Gás',kind:EXP,type:'Recorrente',cat:'Despesas Casa',amount:0,day:25},
    {id:uid(),name:'Internet',kind:EXP,type:'Recorrente',cat:'Despesas Casa',amount:0,day:10},
  ],
  log: []
});
function uid(){return Math.random().toString(36).slice(2,10)}

let S = defaults();
function migrate(){
  if(S.m1&&S.m2&&S.m3)return false;
  if(!S.m1){const add=['Comer fora','Uber Eats','Supermercado','Lazer','Hobbies','Tsuki','Self-care'];
  const out=S.categories.indexOf('Outros');
  add.forEach(c=>{if(!S.categories.includes(c))S.categories.splice(out>=0?out:S.categories.length,0,c)})}
  S.m1=1;
  if(!S.m2){
    S.addCats=['Comer fora','Uber Eats','Supermercado','Tsuki','Self-care','Gasolina','Lazer','Hobbies'];
    S.addCats.forEach(c=>{if(!S.categories.includes(c)){const o=S.categories.indexOf('Outros');S.categories.splice(o>=0?o:S.categories.length,0,c)}});
    S.m2=1;
  }
  if(!S.m3){
    if(!S.addCats.includes('Saúde')){const i=S.addCats.indexOf('Self-care');S.addCats.splice(i>=0?i+1:S.addCats.length,0,'Saúde')}
    if(!S.addCats.includes('Imprevistos/Outros'))S.addCats.push('Imprevistos/Outros');
    ['Saúde','Imprevistos/Outros'].forEach(c=>{if(!S.categories.includes(c)){const o=S.categories.indexOf('Outros');S.categories.splice(o>=0?o:S.categories.length,0,c)}});
    S.m3=1;
  }
  return true;
}
const now = new Date();
let mode = localStorage.getItem('budget-mode')==='shop'?'shop':'fin';
let view = 'mes', month = now.getFullYear()===+S.year ? now.getMonth() : 0, addKind = EXP, editing = null;

/* ---------- encrypted storage + private GitHub sync ---------- */
const VAULT='budget-vault', REPO='budget-data';
let cryptoKey=null, salt=null, lockTimer=null, pushTimer=null, syncBusy=false, syncMsg='';
const b64=u=>btoa(String.fromCharCode(...new Uint8Array(u)));
const unb64=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0));
async function deriveKey(pw,saltBytes){
  const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt:saltBytes,iterations:250000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function seal(obj){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},cryptoKey,new TextEncoder().encode(JSON.stringify(obj)));
  return JSON.stringify({s:b64(salt),i:b64(iv),d:b64(ct)});
}
async function openBlob(text,key){
  const v=JSON.parse(text);
  const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(v.i)},key,unb64(v.d));
  return JSON.parse(new TextDecoder().decode(pt));
}
let snap={};
const items=x=>[...(x.log||[]),...(x.recurring||[]),...(x.shop||[])];
const itj=it=>JSON.stringify({...it,m:undefined});
function rebuildSnap(){snap={};items(S).forEach(it=>{if(it.id)snap[it.id]=itj(it)})}
function stamp(){
  const t=Date.now();S.del=S.del||{};const seen={};
  items(S).forEach(it=>{if(!it.id)it.id=uid();seen[it.id]=1;if(snap[it.id]!==itj(it))it.m=t});
  Object.keys(snap).forEach(id=>{if(!seen[id])S.del[id]=t});
}
function mergeState(a,b){
  const newer=(b.updated||0)>(a.updated||0)?b:a;
  const del={...(a.del||{})};Object.entries(b.del||{}).forEach(([k,v])=>{del[k]=Math.max(del[k]||0,v)});
  const mergeList=k=>{
    const map=new Map(),order=[];
    [...(a[k]||[]),...(b[k]||[])].forEach(it=>{const c=map.get(it.id);if(!c)order.push(it.id);if(!c||(it.m||0)>(c.m||0))map.set(it.id,it)});
    return order.map(id=>map.get(id)).filter(it=>(del[it.id]||0)<(it.m||0)||!del[it.id]);
  };
  return {...newer,log:mergeList('log'),recurring:mergeList('recurring'),shop:mergeList('shop'),del,updated:Math.max(a.updated||0,b.updated||0),sync:a.sync};
}
const sig=x=>JSON.stringify([x.updated||0,items(x).map(i=>i.id+':'+(i.m||0)).sort(),Object.entries(x.del||{}).sort()]);
async function save(touch=true){
  if(!cryptoKey)return;
  if(touch){stamp();S.updated=Date.now()}
  rebuildSnap();
  localStorage.setItem(VAULT,await seal(S));
  if(touch&&S.sync){clearTimeout(pushTimer);pushTimer=setTimeout(()=>sync(),1500)}
}
async function unlock(pw){
  const text=localStorage.getItem(VAULT),v=JSON.parse(text);
  const k=await deriveKey(pw,unb64(v.s));
  S=await openBlob(text,k);cryptoKey=k;salt=unb64(v.s);rebuildSnap();
}
async function setPassword(pw,force){salt=crypto.getRandomValues(new Uint8Array(16));cryptoKey=await deriveKey(pw,salt);await save();if(S.sync)sync(true)}

const gh=(tok,path,o={})=>fetch('https://api.github.com'+path+(o.method?'':(path.includes('?')?'&':'?')+'_='+Date.now()),{cache:'no-store',...o,headers:{Authorization:'Bearer '+tok,Accept:'application/vnd.github+json','Content-Type':'application/json'}});
async function ensureRepo(tok){
  const u=await gh(tok,'/user');if(!u.ok)throw new Error('Token inválido');
  const login=(await u.json()).login;
  const r=await gh(tok,`/repos/${login}/${REPO}`);
  if(r.status===404){
    const c=await gh(tok,'/user/repos',{method:'POST',body:JSON.stringify({name:REPO,private:true,description:'BUDGET (dados cifrados)'})});
    if(!c.ok)throw new Error('Não consegui criar o repo privado. Cria "'+REPO+'" à mão no GitHub e tenta de novo.');
  }else if(!r.ok)throw new Error('Erro GitHub '+r.status);
  return login;
}
async function fetchRemote(tok,login){
  const r=await gh(tok,`/repos/${login}/${REPO}/contents/data.json`);
  if(r.status===404)return null;
  if(!r.ok)throw new Error('Erro GitHub '+r.status);
  const j=await r.json();
  return {sha:j.sha,text:atob(j.content.replace(/\s/g,''))};
}
function setSt(t,cls){syncMsg=t;const el=document.getElementById('syncst');if(el)el.textContent=t;const h=document.getElementById('hst');if(h){h.textContent=cls==='ok'?'✓':cls==='busy'?'↻':cls==='err'?'⚠':'';h.title=t;h.className='hst '+(cls||'')}}
async function sync(force,retry=3){
  if(!cryptoKey||!S.sync||syncBusy)return;
  syncBusy=true;setSt('A sincronizar…','busy');
  let again=false;
  try{
    const {tok,login}=S.sync;
    const remote=await fetchRemote(tok,login);
    let remoteState=null;
    if(remote&&!force){
      try{remoteState=await openBlob(remote.text,cryptoKey)}
      catch(e){setSt('O PIN no GitHub é diferente deste aparelho. Em Settings → Segurança usa "Corrigir PIN" abaixo.','err');return}
    }
    const merged=remoteState?mergeState(S,remoteState):S;
    if(remoteState&&sig(merged)!==sig(S)){
      S=merged;await save(false);if(view!=='add')render();
    }
    if(!remoteState||sig(S)!==sig(remoteState)){
      const body={message:'sync',content:btoa(await seal({...S,sync:undefined}))};
      if(remote)body.sha=remote.sha;
      const p=await gh(tok,`/repos/${login}/${REPO}/contents/data.json`,{method:'PUT',body:JSON.stringify(body)});
      if(!p.ok){if((p.status===409||p.status===422)&&retry>0){again=true;return}throw new Error('Erro a guardar ('+p.status+')')}
    }
    setSt('Sincronizado '+new Date().toLocaleTimeString('pt-PT',{hour:'2-digit',minute:'2-digit'})+' ✓','ok');
  }catch(e){setSt('Sem sincronização: '+e.message,'err')}
  finally{syncBusy=false;if(again)setTimeout(()=>sync(force,retry-1),700)}
}
setInterval(()=>{if(!document.hidden)sync()},60000);
addEventListener('online',()=>sync());
async function realign(pin){
  const {tok,login}=S.sync;
  const remote=await fetchRemote(tok,login);
  if(!remote)throw new Error('Não há dados no GitHub');
  const sl=unb64(JSON.parse(remote.text).s),k=await deriveKey(pin,sl);
  let rs;try{rs=await openBlob(remote.text,k)}catch(e){throw new Error('PIN errado')}
  S=mergeState(S,rs);cryptoKey=k;salt=sl;S.updated=Date.now();await save(false);await sync();
}
async function connectNew(tok,pin){
  const login=await ensureRepo(tok);
  const remote=await fetchRemote(tok,login);
  if(!remote)throw new Error('Ainda não há dados no GitHub. Cria-os primeiro no outro aparelho.');
  const sl=unb64(JSON.parse(remote.text).s);
  const k=await deriveKey(pin,sl);
  let st;try{st=await openBlob(remote.text,k)}catch(e){throw new Error('PIN errado')}
  S={...st,sync:{tok,login}};cryptoKey=k;salt=sl;await save(false);
}

function lock(){cryptoKey=null;S=defaults();showLock()}
function showLock(mode){
  const has=!!localStorage.getItem(VAULT);
  mode=has?'open':(mode||'create');
  const L=document.getElementById('lock');L.hidden=false;
  const txt={open:'Introduz o PIN para abrir.',create:'Cria um PIN (4-6 dígitos ou mais). Os dados ficam cifrados neste dispositivo.',connect:'Cola o token do GitHub e o PIN que usaste no outro aparelho.'}[mode];
  L.innerHTML=`<div class="lockbox"><h1>BUDGET</h1><p class="note">${txt}</p>
   ${mode==='connect'?'<input id="tok" type="password" placeholder="Token GitHub" autocomplete="off" style="margin-bottom:8px">':''}
   <input id="pw" type="password" inputmode="text" placeholder="PIN" autocomplete="${has?'current-password':'new-password'}">
   ${mode==='create'?'<input id="pw2" type="password" placeholder="Repetir PIN" style="margin-top:8px"><p class="note">Se te esqueceres do PIN, os dados não se recuperam.</p>':''}
   <button class="btn" id="go">${{open:'Abrir',create:'Criar',connect:'Ligar'}[mode]}</button>
   ${has?'':`<button class="btn sec" id="alt">${mode==='connect'?'Voltar':'Já tenho dados noutro aparelho'}</button>`}
   <p class="note neg" id="err"></p></div>`;
  const err=document.getElementById('err');
  const go=async()=>{
    const pw=document.getElementById('pw').value;err.textContent='A abrir…';
    try{
      if(mode==='open'){await unlock(pw)}
      else if(mode==='connect'){await connectNew(document.getElementById('tok').value.trim(),pw)}
      else{if(pw.length<4){err.textContent='Mínimo 4 caracteres.';return}
        if(pw!==document.getElementById('pw2').value){err.textContent='Os PINs não coincidem.';return}
        S=defaults();await setPassword(pw)}
      if(migrate())await save();L.hidden=true;L.innerHTML='';render();sync();
    }catch(e){err.textContent=mode==='open'?'PIN errado.':e.message}
  };
  document.getElementById('go').onclick=go;
  if(document.getElementById('alt'))document.getElementById('alt').onclick=()=>showLock(mode==='connect'?'create':'connect');
  L.querySelectorAll('input').forEach(i=>i.onkeydown=e=>{if(e.key==='Enter')go()});
  document.getElementById((mode==='connect')?'tok':'pw').focus();
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){if(cryptoKey)lockTimer=setTimeout(lock,2*60*1000)}else{clearTimeout(lockTimer);sync()}
});
const $ = s => document.querySelector(s);
const esc = s => String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const eur = n => (n||0).toLocaleString('pt-PT',{style:'currency',currency:'EUR'});
const num = v => { const n=parseFloat(String(v).replace(',','.')); return isNaN(n)?0:n };
function toast(t){const d=document.createElement('div');d.className='toast';d.textContent=t;document.body.appendChild(d);setTimeout(()=>d.remove(),1800)}

/* ---------- calculations ---------- */
function entries(m){
  const out=[];
  S.recurring.forEach(r=>out.push({kind:r.kind,type:r.type||(r.kind===EXP?S.expTypes[0]:''),cat:r.cat,amount:+r.amount||0,name:r.name,day:r.day,rec:true}));
  S.log.forEach(l=>{const d=new Date(l.date+'T00:00');if(d.getFullYear()===+S.year&&d.getMonth()===m)out.push({kind:l.kind,type:l.type,cat:l.cat,amount:+l.amount||0,name:l.desc,day:d.getDate(),id:l.id})});
  return out;
}
function summary(m){
  const e=entries(m);
  const sum=(k,f)=>e.filter(x=>x.kind===k&&f(x)).reduce((a,x)=>a+x.amount,0);
  const income=sum(INC,()=>true), expense=sum(EXP,()=>true);
  const byCat={};S.categories.forEach(c=>byCat[c]=0);
  e.filter(x=>x.kind===EXP).forEach(x=>{const c=S.categories.includes(x.cat)?x.cat:'Outros / sem categoria';byCat[c]=(byCat[c]||0)+x.amount});
  const byIncType={};S.incTypes.forEach(t=>byIncType[t]=0);
  e.filter(x=>x.kind===INC).forEach(x=>{const t=S.incTypes.includes(x.type)?x.type:'Outro / sem tipo';byIncType[t]=(byIncType[t]||0)+x.amount});
  const byExpType={};S.expTypes.forEach(t=>byExpType[t]=0);
  e.filter(x=>x.kind===EXP).forEach(x=>{const t=S.expTypes.includes(x.type)?x.type:'Outro / sem tipo';byExpType[t]=(byExpType[t]||0)+x.amount});
  const budget=S.categories.reduce((a,c)=>a+(+S.budgets[c]||0),0);
  return {e,income,expense,balance:income-expense,byCat,byIncType,byExpType,budget,left:budget-expense};
}

/* ---------- charts ---------- */
function donut(data){
  const items=Object.entries(data).filter(([,v])=>v>0);
  const total=items.reduce((a,[,v])=>a+v,0);
  if(!total)return '<p class="note">Sem despesas neste mês.</p>';
  let acc=0;const R=15.9155;
  const segs=items.map(([k,v],i)=>{const p=v/total*100;const s=`<circle r="${R}" cx="21" cy="21" fill="none" stroke="${col(i)}" stroke-width="7" stroke-dasharray="${p} ${100-p}" stroke-dashoffset="${25-acc}"/>`;acc+=p;return s}).join('');
  const leg=items.map(([k,v],i)=>`<div><span class="sw" style="background:${col(i)}"></span>${esc(k)} — ${eur(v)} (${Math.round(v/total*100)}%)</div>`).join('');
  return `<div class="donutwrap"><svg viewBox="0 0 42 42" width="150" height="150">${segs}</svg><div class="legend">${leg}</div></div>`;
}
const bar=(v,max,over)=>`<div class="bar"><i class="${over?'over':''}" style="width:${max>0?Math.min(100,v/max*100):0}%"></i></div>`;

/* ---------- views ---------- */
function vMes(){
  const s=summary(month);
  const cats=Object.keys(s.byCat);
  const bills=s.e.filter(x=>x.kind===EXP&&x.rec).sort((a,b)=>a.day-b.day);
  const typeTable=(o)=>Object.entries(o).filter(([k,v])=>v||!k.startsWith('Outro')).map(([k,v])=>`<tr><td>${esc(k)}</td><td class="n">${eur(v)}</td></tr>`).join('');
  return `
  <div class="cards">
    <div class="card inc"><small>Income</small><b>${eur(s.income)}</b></div>
    <div class="card exp"><small>Despesas</small><b>${eur(s.expense)}</b></div>
    <div class="card"><small>Saldo</small><b class="${s.balance<0?'neg':'pos'}">${eur(s.balance)}</b></div>
    <div class="card"><small>Por gastar</small><b class="${s.left<0?'neg':'pos'}">${s.budget?eur(s.left):'—'}</b></div>
  </div>
  <div class="grid">
    <div class="panel"><h2>Despesas por categoria</h2>${donut(s.byCat)}</div>
    <div class="panel"><h2>Orçamento vs. gasto</h2>
      ${cats.filter(c=>S.categories.includes(c)).map(c=>{const b=+S.budgets[c]||0,g=s.byCat[c]||0;return `<div style="margin:8px 0"><div style="display:flex;justify-content:space-between;font-size:14px"><span>${esc(c)}</span><span>${eur(g)} / ${b?eur(b):'—'}</span></div>${bar(g,b||g,b&&g>b)}</div>`}).join('')}
    </div>
    <div class="panel"><h2>Income por tipo</h2><table>${typeTable(s.byIncType)}</table></div>
    <div class="panel"><h2>Despesas por tipo</h2><table>${typeTable(s.byExpType)}</table></div>
    <div class="panel wide"><h2>Contas a pagar</h2>
      <table><tr><th>Dia</th><th>O quê</th><th>Categoria</th><th class="n">Valor</th></tr>
      ${bills.map(b=>`<tr><td>${b.day||''}</td><td>${esc(b.name)}</td><td>${esc(b.cat)}</td><td class="n">${eur(b.amount)}</td></tr>`).join('')||'<tr><td colspan=4>Sem contas recorrentes.</td></tr>'}</table>
    </div>
  </div>`;
}

function catOptions(sel){const l=[...(S.addCats||S.categories)];if(sel&&!l.includes(sel))l.push(sel);return l.map(c=>`<option ${c===sel?'selected':''}>${esc(c)}</option>`).join('')}
function typeOptions(kind,sel){const l=kind===INC?S.incTypes:S.expTypes;return '<option value="">—</option>'+l.map(t=>`<option ${t===sel?'selected':''}>${esc(t)}</option>`).join('')}

function vAdd(){
  const today=new Date();const d=new Date(+S.year,month,Math.min(today.getDate(),28));
  const iso=(today.getFullYear()===+S.year&&today.getMonth()===month?today:d).toISOString().slice(0,10).replace(/^\d{4}/,S.year);
  const l=editing?S.log.find(x=>x.id===editing):null;
  if(l)addKind=l.kind;
  return `<div class="narrow panel">
    <h2>${l?'Editar movimento':'Novo movimento'}</h2>
    <div class="seg"><button id="kExp" class="exp ${addKind===EXP?'on':''}">Despesa</button><button id="kInc" class="${addKind===INC?'on':''}">Income</button></div>
    <label>Valor (€)</label><input id="fAmt" class="big" inputmode="decimal" placeholder="0,00" value="${l?l.amount:''}" autofocus>
    ${addKind===INC?`<label>Tipo</label><select id="fType">${typeOptions(addKind,l?l.type:'')}</select>`:''}
    ${addKind===EXP?`<label>Categoria</label><select id="fCat">${catOptions(l?l.cat:'')}</select>`:''}
    <label>Data</label><input id="fDate" type="date" value="${l?l.date:iso}">
    <label>Descrição</label><input id="fDesc" placeholder="ex.: supermercado" value="${l?esc(l.desc):''}">
    <button class="btn" id="fSave">${l?'Guardar alterações':'Adicionar'}</button>
    ${l?'<button class="btn sec" id="fCancel">Cancelar</button>':''}
  </div>`;
}

function vRegisto(){
  const items=S.log.filter(l=>{const d=new Date(l.date+'T00:00');return d.getFullYear()===+S.year&&d.getMonth()===month}).sort((a,b)=>b.date.localeCompare(a.date));
  return `<div class="narrow panel"><h2>Registo de ${MONTHS[month]}</h2>
  ${items.map(l=>`<div class="item"><div><div>${esc(l.desc||l.type||l.cat||'—')}</div><div class="d">${l.date.split('-').reverse().join('/')} · ${esc(l.type||'')}${l.cat?' · '+esc(l.cat):''}</div></div>
   <div style="text-align:right;white-space:nowrap"><b class="${l.kind===INC?'pos':'neg'}">${l.kind===INC?'+':'−'}${eur(l.amount)}</b><br><button class="x" data-edit="${l.id}">✎</button><button class="x" data-del="${l.id}">✕</button></div></div>`).join('')||'<p class="note">Ainda sem movimentos neste mês. Usa “Adicionar”.</p>'}
  <p class="note">Aqui aparecem só os movimentos pontuais. Os recorrentes (Settings) entram automaticamente em todos os meses.</p></div>`;
}

function vAno(){
  const rows=MONTHS.map((n,i)=>({n,...summary(i)}));
  const max=Math.max(1,...rows.map(r=>Math.max(r.income,r.expense)));
  const tot=rows.reduce((a,r)=>({i:a.i+r.income,e:a.e+r.expense}),{i:0,e:0});
  return `<div class="panel"><h2>Visão do ano ${esc(S.year)}</h2>
  <table><tr><th>Mês</th><th class="n">Income</th><th class="n">Despesas</th><th class="n">Saldo</th><th style="width:30%"></th></tr>
  ${rows.map(r=>`<tr><td>${r.n}</td><td class="n">${eur(r.income)}</td><td class="n">${eur(r.expense)}</td><td class="n ${r.balance<0?'neg':'pos'}">${eur(r.balance)}</td>
   <td>${bar(r.income,max)}<div class="bar"><i class="over" style="width:${r.expense/max*100}%"></i></div></td></tr>`).join('')}
  <tr><td><b>Total</b></td><td class="n"><b>${eur(tot.i)}</b></td><td class="n"><b>${eur(tot.e)}</b></td><td class="n"><b>${eur(tot.i-tot.e)}</b></td><td></td></tr></table>
  <p class="note">Barra verde = income, barra vermelha = despesas.</p></div>`;
}

function vSettings(){
  const rec=S.recurring.map((r,i)=>`<div class="rec">
    <div class="row"><input data-r="${i}" data-f="name" value="${esc(r.name)}" placeholder="Nome"><input data-r="${i}" data-f="amount" inputmode="decimal" value="${r.amount||''}" placeholder="€" style="max-width:100px"><button class="x" data-rdel="${i}">✕</button></div>
    <details><summary>${r.kind===INC?'Income':'Despesa'} · ${esc(r.type||'—')}${r.kind===EXP?' · '+esc(r.cat):''} · dia ${r.day||'—'}</summary><div class="row" style="flex-wrap:wrap">
     <select data-r="${i}" data-f="kind"><option ${r.kind===INC?'selected':''}>${INC}</option><option ${r.kind===EXP?'selected':''}>${EXP}</option></select>
     <select data-r="${i}" data-f="type">${typeOptions(r.kind,r.type)}</select>
     ${r.kind===EXP?`<select data-r="${i}" data-f="cat">${catOptions(r.cat)}</select>`:''}
     <input data-r="${i}" data-f="day" inputmode="numeric" value="${r.day||''}" placeholder="Dia" style="max-width:80px"></div></details></div>`).join('');
  const lists=(key,title)=>`<details><summary>${title}</summary><div>${S[key].map((c,i)=>`<div class="row" style="margin:4px 0"><input data-l="${key}" data-i="${i}" value="${esc(c)}"><button class="x" data-ldel="${key}:${i}">✕</button></div>`).join('')}<button class="btn sec sm" data-ladd="${key}">+ Adicionar</button></div></details>`;
  return `<div class="narrow panel"><h2>Settings</h2>
   <details open><summary>Recorrentes</summary><div>${rec}<button class="btn sec sm" id="addRec">+ Novo</button>
     <p class="note">Entram automaticamente em todos os meses (salário, renda, água, luz…). Extras e subsídios: regista em “Adicionar”.</p></div></details>
   <details><summary>Orçamento por categoria</summary><div>${S.categories.map(c=>`<div class="row" style="margin:4px 0"><span>${esc(c)}</span><input data-b="${esc(c)}" inputmode="decimal" value="${S.budgets[c]||''}" placeholder="0 €"></div>`).join('')}</div></details>
   ${lists('addCats','Categorias (Adicionar)')}${lists('categories','Categorias (todas)')}${lists('incTypes','Tipos de income')}${lists('expTypes','Tipos de despesa')}
   <details><summary>Sincronização (GitHub privado)</summary><div>${S.sync?`<p class="note">Ligado a <b>${esc(S.sync.login)}/${REPO}</b> (privado, só texto cifrado).</p><p class="note" id="syncst">${esc(syncMsg)}</p><button class="btn sec" id="syncNow">Sincronizar agora</button><button class="btn sec" id="realign">Corrigir PIN (alinhar com o GitHub)</button><button class="btn sec" id="unlink" style="color:var(--neg)">Desligar</button>`:`<p class="note">Cola um token pessoal do GitHub (classic, scope <b>repo</b>). A app cria o repo privado <b>${REPO}</b> e guarda lá só texto cifrado com o teu PIN. Noutros aparelhos: “Já tenho dados noutro aparelho”.</p><input id="tokIn" type="password" placeholder="Token GitHub" autocomplete="off"><button class="btn" id="link">Ligar</button><p class="note neg" id="syncst"></p>`}</div></details>
   <details><summary>Segurança</summary><div><button class="btn sec" id="lockNow" style="margin-top:0">Bloquear agora</button><button class="btn sec" id="chpw">Alterar PIN</button><p class="note">Bloqueia sozinha ao fim de 2 min fora da app. O ficheiro exportado NÃO é cifrado: guarda-o em local seguro.</p></div></details>
   <details><summary>Dados</summary><div><label style="margin-top:0">Ano</label><input id="yr" inputmode="numeric" value="${esc(S.year)}">
     <p class="note">Os dados ficam só neste dispositivo. Exporta/importa para mudar de dispositivo.</p>
     <button class="btn" id="exp">Exportar (.json)</button><button class="btn sec" id="imp">Importar</button><input type="file" id="file" accept="application/json" hidden>
     <button class="btn sec" id="reset" style="color:var(--neg)">Apagar tudo</button></div></details></div>`;
}


/* ---------- grocery list ---------- */
function vShop(){
  S.shop=S.shop||[];S.shopHist=S.shopHist||[];
  const todo=S.shop.filter(i=>!i.done),done=S.shop.filter(i=>i.done);
  const row=i=>`<div class="srow${i.done?' done':''}"><button class="chk" data-ck="${i.id}" aria-label="Marcar">${i.done?'✓':''}</button><span class="sn" data-ck="${i.id}">${esc(i.name)}</span><button class="x" data-sdel="${i.id}" aria-label="Apagar">✕</button></div>`;
  return `<div class="shop"><form id="sform"><input id="sin" list="shist" placeholder="Adicionar item…" autocomplete="off" enterkeyhint="done"><button class="btn" type="submit">+</button></form>
  <datalist id="shist">${S.shopHist.map(n=>`<option value="${esc(n)}">`).join('')}</datalist>
  <div class="panel">${todo.length?todo.map(row).join(''):'<p class="note" style="margin:0">Lista vazia</p>'}</div>
  ${done.length?`<h3 class="shh">Comprados (${done.length})</h3><div class="panel">${done.map(row).join('')}</div><button class="btn sec" id="sclear">Limpar comprados</button>`:''}</div>`;
}
function bindShop(){
  const q=s=>document.querySelector(s),qa=s=>document.querySelectorAll(s);
  q('#sform').onsubmit=e=>{e.preventDefault();const n=q('#sin').value.trim();if(!n)return;
    S.shop.push({id:uid(),name:n,done:false});
    if(!S.shopHist.some(h=>h.toLowerCase()===n.toLowerCase()))S.shopHist.push(n);
    save();render();q('#sin').focus()};
  qa('[data-ck]').forEach(b=>b.onclick=()=>{const i=S.shop.find(x=>x.id===b.dataset.ck);if(i){i.done=!i.done;save();render()}});
  qa('[data-sdel]').forEach(b=>b.onclick=()=>{S.shop=S.shop.filter(x=>x.id!==b.dataset.sdel);save();render()});
  if(q('#sclear'))q('#sclear').onclick=()=>{S.shop=S.shop.filter(x=>!x.done);save();render()};
}
function setMode(m){
  mode=m;
  if(m==='settings')view='settings';
  else{localStorage.setItem('budget-mode',m);if(view==='settings')view='mes'}
  render();scrollTo(0,0)
}

/* ---------- render & events ---------- */
function render(){
  $('#monthlabel').textContent=MONTHS[month]+' '+S.year;
  document.querySelectorAll('#modes button').forEach(b=>b.classList.toggle('on',b.dataset.m===mode));
  document.body.classList.toggle('shopmode',mode!=='fin');
  document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.v===view&&mode==='fin'));
  if(mode==='shop'){$('#app').innerHTML=vShop();applyTheme();bindShop();return}
  $('#app').innerHTML={mes:vMes,add:vAdd,registo:vRegisto,ano:vAno,settings:vSettings}[view]();
  applyTheme();bind();
}
function go(v){view=v;if(v!=='add')editing=null;render();scrollTo(0,0)}

function bind(){
  const $$=s=>document.querySelectorAll(s);
  if(view==='add'){
    $('#kExp').onclick=()=>{addKind=EXP;render()};
    $('#kInc').onclick=()=>{addKind=INC;render()};
    $('#fSave').onclick=()=>{
      const amount=num($('#fAmt').value);if(!amount){toast('Indica o valor');return}
      const rec={id:editing||uid(),date:$('#fDate').value,kind:addKind,type:addKind===INC?$('#fType').value:((l&&l.type)||S.expTypes[1]||''),cat:addKind===EXP?$('#fCat').value:'',desc:$('#fDesc').value.trim(),amount};
      if(editing){S.log=S.log.map(x=>x.id===editing?rec:x)}else S.log.push(rec);
      const d=new Date(rec.date+'T00:00');if(d.getFullYear()===+S.year)month=d.getMonth();
      save();toast('Guardado ✓');const wasEdit=!!editing;editing=null;go(wasEdit?'registo':'mes');
    };
    if($('#fCancel'))$('#fCancel').onclick=()=>go('registo');
  }
  $$('[data-del]').forEach(b=>b.onclick=()=>{if(confirm('Apagar este movimento?')){S.log=S.log.filter(x=>x.id!==b.dataset.del);save();render()}});
  $$('[data-edit]').forEach(b=>b.onclick=()=>{editing=b.dataset.edit;view='add';render();scrollTo(0,0)});
  if(view==='settings'){
    $$('[data-r]').forEach(el=>el.onchange=()=>{const r=S.recurring[+el.dataset.r],f=el.dataset.f;
      r[f]=(f==='amount')?num(el.value):(f==='day')?Math.max(0,Math.min(31,parseInt(el.value)||0)):el.value;
      if(f==='kind'){r.type='';r.cat=r.kind===EXP?S.categories[0]:''}
      save();render()});
    $$('[data-rdel]').forEach(b=>b.onclick=()=>{S.recurring.splice(+b.dataset.rdel,1);save();render()});
    $('#addRec').onclick=()=>{S.recurring.push({id:uid(),name:'',kind:EXP,type:S.expTypes[0],cat:S.categories[0],amount:0,day:1});save();render()};
    $$('[data-b]').forEach(el=>el.onchange=()=>{S.budgets[el.dataset.b]=num(el.value);save()});
    $$('[data-l]').forEach(el=>el.onchange=()=>{const k=el.dataset.l,i=+el.dataset.i,old=S[k][i],nv=el.value.trim();if(!nv)return;S[k][i]=nv;
      if(k==='addCats'){const j=S.categories.indexOf(old);if(j>=0)S.categories[j]=nv;else if(!S.categories.includes(nv))S.categories.push(nv)}
      if(k==='categories'||k==='addCats'){if(k==='categories'){const j=S.addCats.indexOf(old);if(j>=0)S.addCats[j]=nv}S.recurring.forEach(r=>{if(r.cat===old)r.cat=nv});S.log.forEach(l=>{if(l.cat===old)l.cat=nv});if(old in S.budgets){S.budgets[nv]=S.budgets[old];delete S.budgets[old]}}
      else{S.recurring.forEach(r=>{if(r.type===old)r.type=nv});S.log.forEach(l=>{if(l.type===old)l.type=nv})}
      save();render()});
    $$('[data-ldel]').forEach(b=>b.onclick=()=>{const [k,i]=b.dataset.ldel.split(':');if(confirm('Remover? Os movimentos existentes ficam sem este valor.')){S[k].splice(+i,1);save();render()}});
    $$('[data-ladd]').forEach(b=>b.onclick=()=>{S[b.dataset.ladd].push('Novo');save();render()});
    $('#yr').onchange=e=>{S.year=parseInt(e.target.value)||S.year;save();render()};
    $('#lockNow').onclick=lock;
    if($('#link'))$('#link').onclick=async()=>{const st=$('#syncst');st.textContent='A ligar…';try{const tok=$('#tokIn').value.trim();const login=await ensureRepo(tok);S.sync={tok,login};await save(false);await sync();render()}catch(e){st.textContent=e.message}};
    if($('#realign'))$('#realign').onclick=async()=>{const p=prompt('PIN usado no outro aparelho (o que cifrou os dados no GitHub):');if(!p)return;try{await realign(p);render();toast('Alinhado ✓')}catch(e){$('#syncst').textContent=e.message}};
    if($('#syncNow'))$('#syncNow').onclick=async()=>{$('#syncst').textContent='A sincronizar…';await sync()};
    if($('#unlink'))$('#unlink').onclick=async()=>{if(confirm('Desligar do GitHub neste aparelho? Os dados no GitHub não são apagados.')){delete S.sync;await save(false);render()}};
    $('#chpw').onclick=async()=>{const p=prompt('Novo PIN (mín. 4 caracteres):');if(p&&p.length>=4){await setPassword(p);toast('PIN alterado ✓')}else if(p)toast('Demasiado curta')};
    $('#exp').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({...S,sync:undefined},null,1)],{type:'application/json'}));a.download=`orcamento-${new Date().toISOString().slice(0,10)}.json`;a.click()};
    $('#imp').onclick=()=>$('#file').click();
    $('#file').onchange=e=>{const f=e.target.files[0];if(!f)return;f.text().then(t=>{try{const j=JSON.parse(t);if(!j.recurring)throw 0;if(confirm('Substituir os dados atuais pelos do ficheiro?')){S={...j,sync:S.sync};save();render();toast('Importado ✓')}}catch(_){toast('Ficheiro inválido')}})};
    $('#reset').onclick=()=>{if(confirm('Apagar TODOS os dados deste dispositivo?')){S=defaults();localStorage.removeItem(VAULT);cryptoKey=null;showLock()}};
  }
}

$('#modes').onclick=e=>{const m=e.target.dataset.m;if(m)setMode(m)};
$('#tabs').onclick=e=>{if(e.target.dataset.v)go(e.target.dataset.v)};
$('#prev').onclick=()=>{month=(month+11)%12;render()};
$('#next').onclick=()=>{month=(month+1)%12;render()};
applyTheme();
showLock();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
