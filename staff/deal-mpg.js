/* EPA combined MPG lookup. Requests contain vehicle year/make/model only, never VIN or customer information. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DalesDealMPG=api})(globalThis,function(){
 'use strict';
 const norm=v=>String(v??'').toLowerCase().replace(/[^a-z0-9]+/g,'');
 const key=v=>JSON.stringify(['year','make','model','vin','engine','drive','trans','power'].map(k=>norm(v?.[k])));
 const base='https://www.fueleconomy.gov/ws/rest/vehicle/';
 const menu=d=>Array.isArray(d?.menuItem)?d.menuItem:d?.menuItem?[d.menuItem]:[];
 const drive=v=>{const s=norm(v);return /^(?:4wd|4x4|4wheeldrive|fourwheeldrive|parttime4wheeldrive|4wheeldrive4wd)$/.test(s)?'4wd':/^(?:awd|allwheeldrive)$/.test(s)?'awd':/^(?:fwd|frontwheeldrive)$/.test(s)?'fwd':/^(?:rwd|rearwheeldrive)$/.test(s)?'rwd':/^(?:2wd|2wheeldrive|twowheeldrive|4x2)$/.test(s)?'2wd':''};
 const trans=v=>/\bmanual\b/i.test(v||'')?'manual':/\bcvt\b|continuously.variable|variable gear/i.test(v||'')?'cvt':/automatic|\bauto\b/i.test(v||'')?'automatic':'';
 function fuel(r){const a=String(r.atvType||r.atvtype||''),f=String(r.fuelType1||'');return /plug.in hybrid/i.test(a)?'plug-in-hybrid':/hybrid/i.test(a)?'hybrid':/^electricity$/i.test(f)||/^EV$/i.test(a)?'electric':/diesel/i.test(f)?'diesel':/gasoline/i.test(f)?'gas':'other'}
 const spec=v=>String(v?.engine||'');
 function matches(r,v,enteredFuel){
  const engine=spec(v),l=engine.match(/\b(\d(?:\.\d+)?)\s*(?:l(?:iter)?s?)\b/i),c=engine.match(/\b(\d+)\s*[- ]?cyl(?:inder)?s?\b|\bv\s*(\d+)\b/i);
  if(l&&Number(r.displ)>0&&Math.abs(Number(l[1])-Number(r.displ))>.11)return false;
  if(c&&Number(r.cylinders)>0&&Number(c[1]||c[2])!==Number(r.cylinders))return false;
  const vd=drive(v.drive),rd=drive(r.drive);if(vd&&rd&&vd!==rd&&!(vd==='2wd'&&['fwd','rwd'].includes(rd)))return false;
  const vt=trans(v.trans),rt=trans(r.trany);if(vt&&rt&&vt!==rt&&!(vt==='automatic'&&rt==='cvt'))return false;
  if(enteredFuel&&enteredFuel!=='other'&&fuel(r)!==enteredFuel)return false;
  return true;
 }
 function modelMatch(baseModel,name){const b=norm(baseModel),n=norm(name);if(n===b)return true;if(!b||!n.startsWith(b))return false;return /^(?:2wd|4wd|awd|fwd|rwd|4x2|4x4|hybrid|pluginhybrid|phev|ffv|flexfuel|diesel|electric|c1500|k1500|1500|2500|3500|pickup|wagon|sedan|coupe|convertible|hatchback)/.test(n.slice(b.length))}

 async function read(path,params,fetcher){const url=base+path+(params?'?'+new URLSearchParams(params).toString():'');const r=await fetcher(url,{headers:{Accept:'application/json'},credentials:'omit',referrerPolicy:'no-referrer',...(typeof AbortSignal!=='undefined'&&AbortSignal.timeout?{signal:AbortSignal.timeout(12000)}:{})});if(!r.ok)throw Error('EPA fuel economy lookup is unavailable.');return r.json()}
 async function lookup(v,enteredFuel,fetcher=fetch){
  const year=String(v?.year||'').trim(),make=String(v?.make||'').trim(),model=String(v?.model||'').trim();if(!/^\d{4}$/.test(year)||!make||!model)return [];
  const models=menu(await read('menu/model',{year,make},fetcher)).filter(m=>modelMatch(model,m.text)||modelMatch(model,m.value));if(!models.length||models.length>12)return [];
  const opts=[];for(const m of models){const option=menu(await read('menu/options',{year,make,model:m.value},fetcher));for(const o of option)if(/^\d+$/.test(String(o.value))&&!opts.some(x=>x.id===String(o.value)))opts.push({id:String(o.value),option:String(o.text||''),model:String(m.text||m.value)})}
  if(!opts.length||opts.length>64)return [];
  const result=[];for(let i=0;i<opts.length;i+=6){const group=opts.slice(i,i+6);const records=await Promise.all(group.map(o=>read(o.id,null,fetcher)));for(let j=0;j<records.length;j++){const r=records[j],o=group[j];if(String(r.year)!==year||norm(r.make)!==norm(make)||!modelMatch(model,r.model)||!matches(r,v,enteredFuel))continue;const f=fuel(r),mpg=f==='electric'?null:Number(r.comb08);if(f!=='electric'&&(!Number.isInteger(mpg)||mpg<=0))continue;result.push({...o,fuel:f,mpg,label:[r.model,r.displ?Number(r.displ).toFixed(1)+'L':'',r.cylinders?String(r.cylinders)+' cyl':'',r.drive,r.trany,r.fuelType1].filter(Boolean).join(' · ')})}}
  return result;
 }
 function automatic(rows){if(!rows.length)return null;const first=rows[0];if(['plug-in-hybrid','other'].includes(first.fuel)||!rows.every(r=>r.fuel===first.fuel&&r.mpg===first.mpg))return null;return first}
 return Object.freeze({lookup,automatic,key,modelMatch,matches});
});
