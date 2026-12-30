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
