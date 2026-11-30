// Marbello cafe API on Cloudflare Pages (_worker.js) + D1
const J=(o,s=200,h={})=>new Response(JSON.stringify(o),{status:s,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...h}});
const enc=new TextEncoder();
const b64=u=>btoa(String.fromCharCode(...u)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const rnd=n=>b64(crypto.getRandomValues(new Uint8Array(n)));
const kvGet=async(env,k)=>{const r=await env.DB.prepare('SELECT v FROM kv WHERE k=?').bind(k).first();return r?r.v:null};
const kvSet=(env,k,v)=>env.DB.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(k,v).run();
const kvJ=async(env,k,d)=>{const v=await kvGet(env,k);if(v==null)return d;try{return JSON.parse(v)}catch(e){return d}};
const hmac=async(env,data)=>{let sec=await kvGet(env,'secret');if(!sec){sec=rnd(32);await kvSet(env,'secret',sec)}
 const key=await crypto.subtle.importKey('raw',enc.encode(sec),{name:'HMAC',hash:'SHA-256'},false,['sign']);return b64(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(data))))};
const pbk=async(pass,salt)=>{const k=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveBits']);return b64(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:unb64(salt),iterations:100000},k,256)))};
const eq=(a,b)=>{if(a.length!==b.length)return false;let r=0;for(let i=0;i<a.length;i++)r|=a.charCodeAt(i)^b.charCodeAt(i);return r===0};
const getSess=async(req,env)=>{const m=(req.headers.get('Cookie')||'').match(/(?:^|; )mb_s=([^;]+)/);if(!m)return null;const [p,sig]=m[1].split('.');if(!p||!sig)return null;
 if(!eq(sig,await hmac(env,p)))return null;try{const o=JSON.parse(new TextDecoder().decode(unb64(p)));if(o.exp<Date.now()/1000)return null;return o}catch(e){return null}};
const body=async req=>{try{return await req.json()}catch(e){return {}}};
const now=()=>Math.floor(Date.now()/1000);
const toEn=s=>String(s||'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
const clean=(s,n)=>String(s==null?'':s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').trim().slice(0,n);

const getMenu=env=>kvJ(env,'menu',{groups:[],cats:[]});
const getCfg=async env=>({wa:await kvGet(env,'wa')||'',adj:await kvJ(env,'adj',{dine:0,take:-15}),nodisc:await kvJ(env,'nodisc',['sweet','drinks']),banners:await kvJ(env,'banners',[]),rules:await kvJ(env,'rules',{c:{},i:{}})});
const dpct=(it,cat,cfg,mode,adj)=>{const R=cfg.rules||{};if(mode!=='dine'){const r=(R.i&&R.i[it.id]!==undefined)?R.i[it.id]:(R.c&&R.c[cat.id]!==undefined)?R.c[cat.id]:undefined;if(r!==undefined)return -r}return adj&&eligible(it,cat,cfg.nodisc)?adj:0};
const eligible=(it,cat,nodisc)=>it.disc!==undefined?!!it.disc:cat.disc!==undefined?!!cat.disc:!nodisc.includes(cat.g);

function sanitizeMenu(m){
 if(!m||!Array.isArray(m.cats))throw new Error('bad');
 const groups=(m.groups||[]).map(g=>({id:clean(g.id,40),ar:clean(g.ar,80),en:clean(g.en,80)}));
 const seen=new Set();
 const cats=m.cats.slice(0,100).map(c=>{
  const o={id:clean(c.id,40),ar:clean(c.ar,80),en:clean(c.en,80),art:clean(c.art,40),g:clean(c.g,40)};
  if(c.off)o.off=1;if(c.disc===0||c.disc===1)o.disc=c.disc;
  o.items=(c.items||[]).slice(0,500).map(it=>{
   let id=clean(it.id,40);if(!id||seen.has(id))id='n'+Date.now().toString(36)+rnd(3).replace(/[^a-z0-9]/gi,'');seen.add(id);
   const p=(Array.isArray(it.p)?it.p:[0]).slice(0,2).map(v=>Math.max(0,Math.min(100000,parseInt(v,10)||0)));if(!p.length)p.push(0);
   const x={id,ar:clean(it.ar,120),en:clean(it.en,120),p};
   if(it.off)x.off=1;if(it.hot)x.hot=1;if(it.disc===0||it.disc===1)x.disc=it.disc;
   if(it.photo&&/^(uploads\/[A-Za-z0-9._-]+|img\/[A-Za-z0-9_-]+|none)$/.test(it.photo))x.photo=it.photo;
   for(const k of ['img','a','b'])if(it[k]!=null)x[k]=clean(it[k],40);
   return x});
  return o});
 return {groups,cats};
}
const fmtOrder=r=>({id:r.id,created:r.created,status:r.status,mode:r.mode,how:r.how,name:r.name,phone:r.phone,addr:r.addr,tbl:r.tbl,notes:r.notes,lang:r.lang,total:r.total,items:JSON.parse(r.items)});

async function api(req,env,url){
 const a=url.searchParams.get('a');
 const ip=req.headers.get('CF-Connecting-IP')||'x';
 if(a==='menu'&&req.method==='GET'){return J({menu:await getMenu(env),...await getCfg(env)})}
 if(a==='place'&&req.method==='POST'){
  const b=await body(req),menu=await getMenu(env),cfg=await getCfg(env);
  const mode=b.mode==='dine'?'dine':b.mode==='delivery'?'delivery':'take',how=mode==='delivery'?'delivery':'pickup';
  const name=clean(b.name,80),phone=toEn(clean(b.phone,20)).replace(/[\s-]/g,''),addr=clean(b.addr,300),tbl=toEn(clean(b.table,10)),notes=clean(b.notes,500),lang=b.lang==='en'?'en':'ar';
  if(!name||!/^(\+?20|0020)?0?1[0125]\d{8}$/.test(phone))return J({error:'bad'},400);
  if(mode==='dine'&&!tbl)return J({error:'table'},400);if(mode==='delivery'&&!addr)return J({error:'addr'},400);
  if(!Array.isArray(b.items)||!b.items.length||b.items.length>60)return J({error:'items'},400);
  const idx={};menu.cats.forEach(c=>{if(c.off)return;c.items.forEach(it=>{if(!it.off)idx[it.id]={it,c}})});
  const adj=cfg.adj[mode==='dine'?'dine':'take']||0;let total=0;const items=[];
  for(const r of b.items){const e=idx[r.k];const n=parseInt(r.n,10),s=parseInt(r.s,10)||0;if(!e||!(n>=1&&n<=50))return J({error:'items'},400);
   const base=e.it.p[s]!=null?e.it.p[s]:e.it.p[0];const pc=dpct(e.it,e.c,cfg,mode==='dine'?'dine':'take',adj);const unit=pc?Math.round(base*(1+pc/100)):base;
   total+=unit*n;items.push({n,ar:e.it.ar,en:e.it.en,size:e.it.p.length>1?(e.c.id==='pizza'?(s?'L':'M'):'خيار '+(s+1)):'',cat_ar:e.c.ar,sum:unit*n})}
  const res=await env.DB.prepare('INSERT INTO orders(created,status,mode,how,name,phone,addr,tbl,notes,lang,total,items) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(now(),'new',mode,how,name,phone,addr,tbl,notes,lang,total,JSON.stringify(items)).run();
  return J({ok:true,id:res.meta.last_row_id});
 }
 if(a==='login'&&req.method==='POST'){
  const rk='rl:'+ip,rl=await kvJ(env,rk,{n:0,t:0});if(rl.t>now()-900&&rl.n>=10)return J({error:'rate'},429);
  const b=await body(req),u=clean(b.user,40).toLowerCase(),role=u==='admin'?'admin':u==='waiter'?'waiter':null;
  const rec=role?await kvJ(env,'user:'+role,null):null;
  if(!rec||!eq(await pbk(String(b.pass||''),rec.salt),rec.hash)){await kvSet(env,rk,JSON.stringify({n:(rl.t>now()-900?rl.n:0)+1,t:now()}));return J({error:'bad'},401)}
  const csrf=rnd(16),p=b64(enc.encode(JSON.stringify({role,csrf,exp:now()+86400*14}))),sig=await hmac(env,p);
  return J({ok:true,role,csrf},200,{'Set-Cookie':`mb_s=${p}.${sig}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${86400*14}`});
 }
 const S=await getSess(req,env);
 if(a==='me'){return S?J({role:S.role,csrf:S.csrf}):J({error:'auth'},401)}
 if(!S)return J({error:'auth'},401);
 if(a==='logout'){return J({ok:true},200,{'Set-Cookie':'mb_s=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'})}
 if(req.method==='POST'&&req.headers.get('X-CSRF')!==S.csrf)return J({error:'csrf'},403);
 if(a==='list'&&req.method==='GET'){
  const days=S.role==='admin'?Math.max(1,Math.min(365,parseInt(url.searchParams.get('days'),10)||7)):1;
  const rs=await env.DB.prepare("SELECT * FROM orders WHERE created>=? OR status IN ('new','prep','ready') ORDER BY id DESC LIMIT 1000").bind(now()-days*86400).all();
  return J({orders:rs.results.map(fmtOrder)});
 }
 if(a==='status'&&req.method==='POST'){const b=await body(req);if(!['new','prep','ready','done','cancel'].includes(b.status))return J({error:'bad'},400);
  await env.DB.prepare('UPDATE orders SET status=? WHERE id=?').bind(b.status,parseInt(b.id,10)).run();return J({ok:true})}
 if(a==='clear_orders'&&req.method==='POST'){const r=await env.DB.prepare('DELETE FROM orders').run();return J({ok:true,deleted:r.meta.changes||0})}
 if(S.role!=='admin')return J({error:'forbidden'},403);
 if(a==='delete_order'&&req.method==='POST'){const b=await body(req);await env.DB.prepare('DELETE FROM orders WHERE id=?').bind(parseInt(b.id,10)).run();return J({ok:true})}
 if(a==='save_menu'&&req.method==='POST'){const b=await body(req);let m;try{m=sanitizeMenu(b.menu)}catch(e){return J({error:'bad'},400)}
  const cur=await kvGet(env,'menu');if(cur)await kvSet(env,'menu_prev',cur);await kvSet(env,'menu',JSON.stringify(m));return J({ok:true,menu:m})}
 if(a==='undo_menu'&&req.method==='POST'){const p=await kvGet(env,'menu_prev');if(!p)return J({error:'nobackup'},400);const cur=await kvGet(env,'menu');await kvSet(env,'menu',p);if(cur)await kvSet(env,'menu_prev',cur);return J({ok:true,menu:JSON.parse(p)})}
 if(a==='reset_menu'&&req.method==='POST'){const sd=await kvGet(env,'menu_seed');if(!sd)return J({error:'noseed'},400);const cur=await kvGet(env,'menu');if(cur)await kvSet(env,'menu_prev',cur);await kvSet(env,'menu',sd);return J({ok:true,menu:JSON.parse(sd)})}
 if(a==='settings'&&req.method==='POST'){const b=await body(req);
  let wa=toEn(String(b.wa||'')).replace(/\D/g,'');if(wa.startsWith('0020'))wa=wa.slice(2);else if(wa.startsWith('0'))wa='20'+wa.slice(1);
  if(!/^201[0125]\d{8}$/.test(wa))return J({error:'wa'},400);
  const adj={};for(const m of ['dine','take']){const v=Number(b.adj&&b.adj[m]||0);if(!(v<=0&&v>=-50))return J({error:'fee'},400);adj[m]=Math.round(v)}
  const nodisc=(Array.isArray(b.nodisc)?b.nodisc:[]).map(x=>clean(x,40)).slice(0,50);
  const rules={c:{},i:{}};for(const t of ['c','i']){const o=(b.rules&&b.rules[t])||{};for(const [k,v] of Object.entries(o).slice(0,600)){const pv=Math.round(Number(v));if(clean(k,40)&&pv>=0&&pv<=100)rules[t][clean(k,40)]=pv}}
  await kvSet(env,'rules',JSON.stringify(rules));await kvSet(env,'wa',wa);await kvSet(env,'adj',JSON.stringify(adj));await kvSet(env,'nodisc',JSON.stringify(nodisc));return J({ok:true})}
 if(a==='banners'&&req.method==='POST'){const b=await body(req);const list=(Array.isArray(b.banners)?b.banners:[]).slice(0,12).map(x=>String(x.src||'')).filter(s=>/^(img\/[A-Za-z0-9_-]+|banners\/[A-Za-z0-9._-]+)$/.test(s)).map(src=>({src}));
  await kvSet(env,'banners',JSON.stringify(list));return J({ok:true,banners:list})}
 if(a==='upload'&&req.method==='POST'){
  let f;try{f=(await req.formData()).get('photo')}catch(e){return J({error:'bad'},400)}
  if(!f||typeof f==='string')return J({error:'bad'},400);if(!/^image\/(jpeg|png|webp)$/.test(f.type))return J({error:'type'},400);
  const buf=new Uint8Array(await f.arrayBuffer());if(buf.length>1400000)return J({error:'size'},413);
  const id=rnd(9);let bin='';for(let i=0;i<buf.length;i+=8192)bin+=String.fromCharCode(...buf.subarray(i,i+8192));
  await env.DB.prepare('INSERT INTO imgs(id,type,data) VALUES(?,?,?)').bind(id,f.type,btoa(bin)).run();return J({ok:true,path:'img/'+id});
 }
 return J({error:'nf'},404);
}

export default {
 async fetch(req,env){
  const url=new URL(req.url);
  try{
   if(url.pathname==='/api')return await api(req,env,url);
   if(url.pathname.startsWith('/img/')){const id=url.pathname.slice(5);const r=await env.DB.prepare('SELECT type,data FROM imgs WHERE id=?').bind(id).first();
    if(!r)return new Response('not found',{status:404});const bin=atob(r.data),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
    return new Response(u,{headers:{'Content-Type':r.type,'Cache-Control':'public, max-age=31536000, immutable'}})}
  }catch(e){return J({error:'server'},500)}
  return env.ASSETS.fetch(req);
 }
};
