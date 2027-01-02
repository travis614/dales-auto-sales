const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('staff/app.js','utf8');
function harness(path='/staff/service/'){
 const el={addEventListener(){},innerHTML:''};
 const ctx=vm.createContext({document:{querySelector:()=>el,querySelectorAll:()=>[]},location:{pathname:path},crypto:require('node:crypto').webcrypto,console,URLSearchParams,window:{addEventListener(){}},setTimeout,clearTimeout,setInterval(){},sessionStorage:{getItem(){return null},setItem(){}}});
 vm.runInContext(source,ctx,{filename:'staff/app.js'});
 vm.runInContext("function taskNotificationSection(){return ''} function taskInspectionReturn(){return ''} function authPanel(){return 'SIGN IN'} let authMode='app'; function syncUI(){}",ctx);
 return code=>vm.runInContext(code,ctx);
}
test('service route launches a fixed third-party URL without vehicle or customer data',()=>{
 const evaluate=harness();
 assert.equal(evaluate('initialView'),'service');
 const html=evaluate('servicePage()');
 assert.match(html,/Service information/);
 assert.match(html,/href="https:\/\/lemon-manuals\.la\/" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"/);
 assert.match(html,/verify applicable repair procedures/);
 assert.match(html,/href="\/staff\/policies\/"/);
 assert.doesNotMatch(html,/lemon-manuals\.la\/\?/);
});
test('dashboard, mobile and desktop inspection header and research all provide the manuals shortcut',()=>{
 const evaluate=harness('/staff/checkin/');
 assert.match(evaluate('lemonManualQuickLink()'),/target="_blank" rel="noopener noreferrer"/);
 evaluate("view='edit'");
 const header=evaluate('header()');
 assert.match(header,/inspection-desktop-actions[\s\S]*>Manuals<\/a>/);
 assert.match(header,/inspection-menu-panel[\s\S]*>Lemon Manuals<\/a>/);
 assert.match(source,/function research\(r\)[\s\S]*lemonManualLink\('Open Lemon Manuals'\)/);
 const dashboard=fs.readFileSync('staff/dashboard.js','utf8');
 assert.equal((dashboard.match(/lemonManualQuickLink\(\)/g)||[]).length,2);
 assert.match(source,/name:'Service information'[\s\S]*?href:'\/staff\/service\/'/);
});
test('new page uses staff authentication with no inspection record loading',()=>{
 const html=fs.readFileSync('staff/service/index.html','utf8');
 assert.match(html,/noindex,nofollow,noarchive/);
 assert.match(html,/\/staff\/auth\.js\?v=service-info-1/);
 const auth=fs.readFileSync('staff/auth.js','utf8');
 assert.match(auth,/else if\(view!=='service'\)await refreshCloud\(\)/);
 assert.match(source,/authMode!=='app'\?authPanel\(\):[\s\S]*?view==='service'\?servicePage\(\)/);
});
