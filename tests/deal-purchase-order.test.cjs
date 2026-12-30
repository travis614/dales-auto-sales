const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const lib=require('../staff/vendor/pdf-lib.min.js'),po=require('../staff/deal-purchase-order.js');
test('generates branded purchase order PDF for fictional purchaser',async()=>{
 const d={date:'2026-12-30',owner:{name:'EXAMPLE, TAYLOR Q',address:{street:'123 example street',city:'Roseburg',state:'OR',zip:'97471'},phone:'5415550100'},vehicle:{year:'2012',make:'LINCOLN',model:'MKZ',vin:'1HGCM82633A004352',mileage:'115000',stock:'TEST',color:'White'},condition:'Runs',warranty:'AS IS - NO DEALER WARRANTY',financing:'cash',notes:'Fictional test. No additional terms.'};
 const bytes=await po.generate(lib,fs.readFileSync(__dirname+'/../staff/assets/dales-print-logo.png'),d,{items:[{label:'Oregon title',amount:106},{label:'Registration',amount:136}]},{price:5000,documentFee:50,totalBeforeCredits:5292,downPayment:5292,tradeAllowance:0,tradePayoff:0,amountDue:0},null);
 const pdf=await lib.PDFDocument.load(bytes);assert.ok(pdf.getPageCount()>=1);if(process.env.DALES_PO_OUTPUT)fs.writeFileSync(process.env.DALES_PO_OUTPUT,bytes);
});
