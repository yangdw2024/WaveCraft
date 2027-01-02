const fs=require('fs'), path=require('path'),cp=require('child_process'),crypto=require('crypto'),net=require('net');
const root=process.cwd(), out=path.join(root,'target','benchmark');
fs.mkdirSync(out,{recursive:true});
const {chromium}=require('playwright');

const delay=t=>new Promise(res=>setTimeout(res,t));
async function start(job){
 let server=net.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));let port=server.address().port;await new Promise(r=>server.close(r));
 let token=crypto.randomBytes(24).toString('hex'),site='http://127.0.0.1:'+port;
 let app=cp.spawn(path.join(root,'target','release',process.platform==='win32'?'wavecraft-app.exe':'wavecraft-app'),['--no-open','--port',String(port),'--auth-token',token],{windowsHide:true,stdio:'ignore'});
 let browser,errors=[];
 try{
 for(let i=0;i<70;i++){if(app.exitCode!==null)throw Error('app exit '+app.exitCode);try{if((await fetch(site)).ok) break}catch{} await delay(220)}
 browser=await chromium.launch({headless:process.env.HEADLESS==='1',chromiumSandbox:true,args:['--window-size=1500,1000','--enable-unsafe-swiftshader']});
 let ctx=await browser.newContext({viewport:{width:1480,height:910},acceptDownloads:true});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===site?r.continue():r.abort());
 let p=await ctx.newPage();p.setDefaultTimeout(4500);
 p.on('pageerror',e=>errors.push(e.message.replaceAll(token,'[redacted]')));
 await p.goto(site+'/#boot='+token,{waitUntil:'domcontentloaded'});await delay(1900);
 await job(p,site); assert.equal(errors.length,0); console.log('browser',browser.version(),'page errors',errors.slice(0,2));
 }finally{if(browser)await browser.close();if(app.exitCode===null)app.kill()}
}
// Build release and frontend first. Supply the Multiwfn examples directory
// and a real Y6 XYZ (187 atoms). Requires Playwright with Chromium on NODE_PATH.
const assert=require('node:assert/strict'),ex=process.argv[2];
assert(ex && process.argv[3], 'Usage: node benchmark_gui.cjs <examples> <Y6.xyz>');
start(async p=>{
let observations=[];
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
for(const [f,expect] of [['H2O.fch',{H:2,O:1}],['benzene.fch',{C:6,H:6}],['C60.xyz',{C:60}],['Y6.xyz',{C:82,H:86,F:4,N:8,O:2,S:5}]]){
let file=f==='Y6.xyz'?path.resolve(process.argv[3]):path.resolve(ex,f);
await p.getByRole('button',{name:/波函数中心/}).click();await p.locator('input[placeholder*="输入本地波函数路径"]:visible').fill(file);
let [res]=await Promise.all([p.waitForResponse(r=>r.url().endsWith('/api/inspect')),p.getByRole('button',{name:'载入/解析',exact:true}).click()]);
let j=await res.json();assert.equal(res.status(),200,f);assert.equal(j.input_sha256,sha(file));let counts={};
for(let a of j.atoms){counts[a.symbol]=(counts[a.symbol]||0)+1;assert([a.x,a.y,a.z].every(Number.isFinite))}
assert.deepEqual(counts,expect);
let record={f,counts,digest:j.input_sha256};observations.push(record);
if(f.endsWith('fch')){
await p.getByRole('button',{name:/全功能菜单/}).click();await p.getByText('批处理命令脚本模式',{exact:true}).click();
await p.getByText('[7_1]',{exact:true}).locator('..').click();await delay(400);
const [r]=await Promise.all([p.waitForResponse(x=>x.url().endsWith('/api/execute-raw')),p.getByRole('button',{name:/执行 Multiwfn 命令序列/}).click()]);
let y=await r.json();assert.equal(y.input_sha256,sha(file));
let chg=y.generated_files.find(v=>v.endsWith('.chg'));let q=fs.readFileSync(chg,'utf8').trim().split(/\r?\n/).map(l=>Number(l.trim().split(/\s+/).pop()));
assert.equal(q.length,j.atoms.length);assert(Math.abs(q.reduce((x,y)=>x+y,0))<1e-5);
if(f==='H2O.fch')assert(Math.abs(q[0]+0.3195419279)<1e-6);record.q=q;
}
console.log(f,counts);fs.writeFileSync(path.join(out,'bench.json'),JSON.stringify(observations,null,2))}
await p.getByRole('button',{name:/AI 量子智能体/}).click();await delay(400);let box=p.locator('textarea:visible').last();await box.fill('请说明球棍模型');let sent=0,preview='';
p.on('request',r=>{if(r.url().includes('/agent'))sent++});p.once('dialog',async d=>{preview=d.message();await d.dismiss()});await box.press('Enter');await delay(500);assert(preview.includes('球棍'));assert.equal(sent,0);console.log('agent cancelled ok')
}).catch(e=>{console.error(e.message.slice(0,340),e.stack.slice(-270));process.exitCode=1})
