/* Camera-based VIN barcode capture, performed entirely on the device. */
let vinDialog=null,vinStream=null,vinScanToken=0,vinCandidate='',vinScanRecord=null,vinDetector=null;
function vinFromBarcode(raw){
 let str=String(raw||'').trim().toUpperCase().replace(/^\*|\*$/g,'');
 if(/^I[A-HJ-NPR-Z0-9]{17}$/.test(str))str=str.slice(1);
 return /^[A-HJ-NPR-Z0-9]{17}$/.test(str)?str:'';
}
function vinStopStream(){if(vinStream){vinStream.getTracks().forEach(t=>t.stop());vinStream=null}}
function vinClose(){vinScanToken++;vinStopStream();vinDialog?.remove();vinDialog=null;vinCandidate='';vinScanRecord=null;vinDetector=null}
function vinSetStatus(s){let el=vinDialog?.querySelector('.vin-status');if(el)el.textContent=s}
function vinMatch(results){
 let values=[...new Set(results.map(t=>vinFromBarcode(t.rawValue)).filter(Boolean))];
 if(values.length!==1){if(values.length>1)vinSetStatus('Multiple VIN barcodes detected. Aim at only one vehicle label.');return false}
 vinCandidate=values[0];vinStopStream();let vid=vinDialog.querySelector('video');vid.hidden=true;vid.srcObject=null;
 vinDialog.querySelector('.vin-candidate').textContent=vinCandidate;vinDialog.querySelector('[data-vin-action="use"]').disabled=false;vinSetStatus('Verify this VIN against the vehicle before decoding.');return true
}
async function vinLoop(token){
 while(vinDialog&&token===vinScanToken&&vinStream){
  let video=vinDialog.querySelector('video');
  if(video.readyState>=2){try{const results=await vinDetector.detect(video);if(token!==vinScanToken)return;if(vinMatch(results))return}catch(e){if(token!==vinScanToken)return}}
  await new Promise(resolve=>setTimeout(resolve,220))
 }
}
async function vinCamera(){
 if(!vinDialog||!vinDetector)return;
 const token=++vinScanToken;vinStopStream();vinCandidate='';vinDialog.querySelector('.vin-candidate').textContent='';vinDialog.querySelector('[data-vin-action="use"]').disabled=true;
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Live camera not supported');
  let stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});
  if(token!==vinScanToken||!vinDialog){stream.getTracks().forEach(t=>t.stop());return}
  vinStream=stream;let video=vinDialog.querySelector('video');video.srcObject=stream;video.hidden=false;await video.play();if(token!==vinScanToken)return;
  vinSetStatus('Center the VIN barcode in the camera. Try the driver door label if the windshield tag has no barcode.');vinLoop(token)
 }catch(e){if(token!==vinScanToken)return;vinStopStream();vinSetStatus('Camera unavailable or permission denied. Try a photo of the barcode, or enter the VIN manually.')}
}
async function vinOpen(){
 if(!current||view!=='edit'||lockedRecord()||busy)return;
 vinClose();vinScanRecord=current.id;
 let d=document.createElement('dialog');d.className='vin-dialog';d.innerHTML='<div class="inline between"><h2>Scan VIN barcode</h2><button data-vin-action="close" aria-label="Close scanner">Close</button></div><p class="muted">Point your rear camera at the VIN barcode on the vehicle or auction paperwork.</p><video playsinline muted autoplay hidden></video><p class="vin-status" role="status">Checking camera support…</p><strong class="vin-candidate"></strong><div class="inline vin-controls"><button data-vin-action="camera" disabled>Start camera</button><label class="vin-file">Use barcode photo<input type="file" accept="image/*" capture="environment" disabled></label><button class="primary" data-vin-action="use" disabled>Use VIN and decode</button></div><p class="muted">Camera images stay on your device. Only the confirmed VIN is saved and sent to the existing VIN decoder.</p>';
 document.body.append(d);vinDialog=d;d.addEventListener('cancel',e=>{e.preventDefault();vinClose()});
 d.addEventListener('click',e=>{let a=e.target.closest('[data-vin-action]')?.dataset.vinAction;if(a==='close')vinClose();if(a==='camera')vinCamera();if(a==='use'&&vinCandidate&&current?.id===vinScanRecord&&identity&&!lockedRecord()){let v=vinCandidate;vinClose();current.v.vin=v;reportEdited(current,true);persist();decode()}});
 d.addEventListener('change',async e=>{let file=e.target.files?.[0];if(!file||!vinDetector)return;const token=++vinScanToken;vinStopStream();let vid=d.querySelector('video');vid.hidden=true;vid.srcObject=null;vinCandidate='';d.querySelector('.vin-candidate').textContent='';d.querySelector('[data-vin-action="use"]').disabled=true;vinSetStatus('Reading barcode photo…');
 try{let bitmap=await createImageBitmap(file);let results;try{results=await vinDetector.detect(bitmap)}finally{bitmap.close()}if(token!==vinScanToken)return;if(!vinMatch(results))vinSetStatus('No single valid VIN found. Use a close, well-lit photo of the barcode or enter the VIN manually.')}catch(e){if(token===vinScanToken)vinSetStatus('Unable to read this photo. Try another image or enter the VIN manually.')}finally{e.target.value=''}
 });
 d.showModal();const token=vinScanToken;
 try{if(!('BarcodeDetector' in window))throw Error('Unsupported browser');let formats=(await BarcodeDetector.getSupportedFormats()).filter(f=>['code_39','code_128','code_93','qr_code','data_matrix','pdf417'].includes(f));if(!formats.length)throw Error('Unsupported barcode formats');if(token!==vinScanToken)return;vinDetector=new BarcodeDetector({formats});d.querySelector('[data-vin-action="camera"]').disabled=false;d.querySelector('input').disabled=false;await vinCamera()}catch(e){if(token===vinScanToken)vinSetStatus('Barcode scanning is not supported on this browser. Try Chrome on Android or type the VIN manually.')}
}
app.addEventListener('click',e=>{if(e.target.closest('[data-vin-scan]'))vinOpen()});
window.addEventListener('pagehide',vinClose);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&vinStream){vinStopStream();vinSetStatus('Camera paused. Tap Start camera to resume.')}});
function vinSyncUI(){if(vinDialog&&(!identity||view!=='edit'||current?.id!==vinScanRecord||lockedRecord()))vinClose()}
