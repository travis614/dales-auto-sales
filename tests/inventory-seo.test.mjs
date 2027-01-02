import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {renderSite,feed,sanitize,schema} from '../scripts/build-inventory.mjs';
const id='11111111-1111-1111-1111-111111111111',photo='22222222-2222-2222-2222-222222222222.jpg';
const row={id,vehicle:{year:'2015',make:'Toyota',model:'Tacoma',vin:'5TFUX4EN5FX123456',mileage:'123000',purchasePrice:'PRIVATE'},price:12995,description:'Clean truck </script><script>alert(1)</script>',photos:[photo],published_at:'2026-01-01T00:00:00Z',inspection_id:'PRIVATE'};
test('public fields only, safely rendered and linked without JS',async()=>{
 const out=await fs.mkdtemp(path.join(os.tmpdir(),'dales-seo-'));
 try{
 const actual=await renderSite([row],{out,photo:async()=>Buffer.from([255,216,255,217]),storeCode:'TEST'});
 const page=await fs.readFile(path.join(out,'inventory/vehicle',id,'index.html'),'utf8');
 const catalog=await fs.readFile(path.join(out,'inventory/index.html'),'utf8');
 const sitemap=await fs.readFile(path.join(out,'sitemap.xml'),'utf8');
 assert.match(page,/<h1>2015 Toyota Tacoma<\/h1>/);assert.match(page,/application\/ld\+json/);
 assert.ok(!page.includes('PRIVATE'));assert.ok(!page.includes('</script><script>alert(1)'));
 assert.ok(catalog.includes('/inventory/vehicle/'+id+'/'));assert.ok(sitemap.includes(id));
 assert.ok((await fs.readFile(path.join(out,'vehicle-feed.tsv'),'utf8')).includes('12995.00 USD'));
 assert.equal(schema(actual[0]).offers.price,'12995.00');
 assert.equal(feed([{...sanitize(row),vehicle:{...row.vehicle,vin:''}}],'TEST').trim().split('\n').length,1);
 assert.throws(()=>sanitize({...row,id:'../private'}));
 }finally{await fs.rm(out,{recursive:true,force:true});}
});
test('unpublished/empty snapshot has no vehicle links',async()=>{
 const out=await fs.mkdtemp(path.join(os.tmpdir(),'dales-empty-'));
 try{await renderSite([],{out,photo:async()=>{throw Error('Unexpected')}});assert.ok(!(await fs.readFile(path.join(out,'sitemap.xml'),'utf8')).includes('/vehicle/'));}finally{await fs.rm(out,{recursive:true,force:true})}
});

const {inventoryFingerprint,alreadyPublished,publicPhoto}=await import('../scripts/build-inventory.mjs');
test('fingerprint changes for published data, removal, code or feed settings but not private fields',()=>{
 const x=inventoryFingerprint([row],'abc','STORE');
 assert.equal(x,inventoryFingerprint([{...row,inspection_id:'OTHER PRIVATE'}],'abc','STORE'));
 for(const r of [[],[{...row,price:100}],[{...row,photos:[]}],[{...row,description:'amended'}]])assert.notEqual(x,inventoryFingerprint(r,'abc','STORE'));
 assert.notEqual(x,inventoryFingerprint([row],'def','STORE'));
 assert.notEqual(x,inventoryFingerprint([row],'abc','OTHER'));
});
test('skip only when the live deployment is complete and identical',async()=>{
 const fingerprint=inventoryFingerprint([row],'abc');
 const version=async(data)=>alreadyPublished(fingerprint,{fetcher:async()=>Response.json(data)});
 assert.equal(await version({fingerprint,complete:true}),true);
 assert.equal(await version({fingerprint,complete:false}),false);
 assert.equal(await version({fingerprint:'older',complete:true}),false);
 assert.equal(await alreadyPublished(fingerprint,{fetcher:async()=>new Response(null,{status:404})}),false);
 assert.equal(await alreadyPublished(fingerprint,{fetcher:async()=>{throw Error('network')}}),false);
});
test('reuse already-published photos, download only missing or invalid images',async()=>{
 const jpeg=Buffer.from([255,216,255,217]),stats={reused:0,downloaded:0};
 let requested=0;
 const download=async()=>{requested++;return jpeg};
 const valid=async(u)=>{assert.equal(u,'https://dealsatdales.com/inventory/images/'+id+'/'+photo);return new Response(jpeg,{headers:{'Content-Type':'image/jpeg'}})};
 assert.deepEqual(await publicPhoto(id,photo,{download,fetcher:valid,stats}),jpeg);
 assert.equal(requested,0);
 const missing=async()=>new Response(null,{status:404});
 assert.deepEqual(await publicPhoto(id,photo,{download,fetcher:missing,stats}),jpeg);
 assert.equal(requested,1);
 const invalid=async()=>new Response('bad',{headers:{'Content-Type':'image/jpeg'}});
 assert.deepEqual(await publicPhoto(id,photo,{download,fetcher:invalid,stats}),jpeg);
 assert.deepEqual(stats,{reused:1,downloaded:2});
 await assert.rejects(publicPhoto('../private',photo,{download,fetcher:valid,stats}));
});
test('photo compression only when helpful and original is always available as an option',async()=>{
 const vm=await import('node:vm');
 const source=await fs.readFile('staff/preinspection-photos.js','utf8');
 let dimensions=[],closed=0;
 const context=vm.createContext({app:{addEventListener(){}},File,Blob,createImageBitmap:async()=>({width:4000,height:3000,close(){closed++}}),document:{createElement(){return {getContext(){return {fillRect(){},drawImage(...args){dimensions=args.slice(-2)}}},toBlob(cb){cb(new Blob([new Uint8Array(400000)],{type:'image/jpeg'}))}}}}});
 vm.runInContext(source,context);
 const large=new File([new Uint8Array(3000000)],'condition.jpg',{type:'image/jpeg'}),small=new File([new Uint8Array(1000)],'small.jpg',{type:'image/jpeg'});
 Object.assign(context,{large,small,jpegKind:{type:'image/jpeg',ext:'jpg'},pngKind:{type:'image/png',ext:'png'}});
 const optimized=await vm.runInContext('photoPrepare(large,jpegKind)',context);
 assert.equal(optimized.file.size,400000);assert.deepEqual(dimensions,[2400,1800]);assert.equal(closed,1);
 assert.equal((await vm.runInContext('photoPrepare(large,jpegKind,true)',context)).file,large);
 assert.equal((await vm.runInContext('photoPrepare(small,jpegKind)',context)).file,small);
 assert.equal((await vm.runInContext('photoPrepare(large,pngKind)',context)).file,large);
 context.createImageBitmap=async()=>{throw Error('unsupported')};
 assert.equal((await vm.runInContext('photoPrepare(large,jpegKind)',context)).file,large);
});
test('public catalog skips legacy database reads for photos already published',async()=>{
 const vm=await import('node:vm');
 const source=await fs.readFile('inventory/catalog.js','utf8');
 // Exercise the function in isolation without starting the page.
 const fn=source.slice(source.indexOf('async function imagesFor('),source.indexOf('function catalogLayout('));
 let reads=0,signs=0;
 const context=vm.createContext({indexedImage:(i,n)=>n===photo?'/inventory/images/'+i+'/'+n:null,catalogDb:{from(){reads++;throw Error('Unexpected database read')},storage:{from(){signs++;throw Error('Unexpected storage request')}}},rows:[{id,photos:[photo]}],publicBucket:'sale'});
 vm.runInContext(fn,context);
 const map=await vm.runInContext('imagesFor(rows)',context);
 assert.equal(map[id+'/'+photo],'/inventory/images/'+id+'/'+photo);assert.equal(reads,0);assert.equal(signs,0);
});

test('public photo cache avoids network reads, prunes old photos, and changes only when photo paths change',async()=>{
 const {photoFingerprint,prunePhotoCache}=await import('../scripts/build-inventory.mjs');
 const cacheDir=await fs.mkdtemp(path.join(os.tmpdir(),'dales-photos-'));
 try{
  const jpeg=Buffer.from([255,216,255,217]),stats={reused:0,downloaded:0,cached:0};
  const offline=async()=>{throw Error('No website connection')};
  let requests=0;const download=async()=>{requests++;return jpeg};
  assert.deepEqual(await publicPhoto(id,photo,{download,fetcher:offline,cacheDir,stats}),jpeg);
  assert.deepEqual(await publicPhoto(id,photo,{download:async()=>{throw Error('No duplicate storage reads')},fetcher:offline,cacheDir,stats}),jpeg);
  assert.equal(requests,1);assert.equal(stats.cached,1);
  assert.equal(photoFingerprint([row]),photoFingerprint([{...row,price:13000}]));
  assert.notEqual(photoFingerprint([row]),photoFingerprint([]));
  await prunePhotoCache(cacheDir,[row]);
  assert.equal((await fs.readFile(path.join(cacheDir,id,photo))).length,4);
  await prunePhotoCache(cacheDir,[]);
  assert.deepEqual(await fs.readdir(cacheDir),[]);
 }finally{await fs.rm(cacheDir,{recursive:true,force:true})}
});
