/** Run against a local build and a disposable MongoDB replica set only. */
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { MongoClient } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { chromium, expect } from "@playwright/test";
import bcrypt from "bcryptjs";
import { grantComplimentaryPro } from "./ops/grant-complimentary-pro.mjs";
const mongo = await MongoMemoryReplSet.create({replSet:{count:1},instanceOpts:process.platform === "win32" ? [] : [{args:["--nounixsocket"]}]});
const uri = mongo.getUri("vat_isolated_integration");
const db = new PrismaClient({datasources:{db:{url:uri}}});
const native = await MongoClient.connect(uri);
const socket = createServer();
socket.listen(0,"127.0.0.1"); await once(socket,"listening");
const port = socket.address().port, base = "http://127.0.0.1:" + port;
await new Promise(r=>socket.close(r));
const env = { ...process.env, DATABASE_URL:uri, NEXTAUTH_URL:base, APP_URL:base, COOKIE_SECURE:"false", KSEF_PAUSE_DISPATCH:"true",
  SUPPORT_OPERATOR_EMAIL:"existing@example.invalid", NEXTAUTH_SECRET:randomBytes(32).toString("hex"),
  NODE_ENV:"production", NODE_OPTIONS:"--require="+resolve("scripts/performance/loopback-only.cjs") };
let server, browser, logs="";
try {
  const push = spawn(process.execPath,["node_modules/prisma/build/index.js","db","push","--skip-generate"],{env:{...process.env,DATABASE_URL:uri},stdio:["ignore","ignore","inherit"],timeout:60000});
  assert.equal((await once(push,"exit"))[0],0);
  console.log("Created isolated DB");
  const terms = (await readFile("src/lib/legal/config.ts","utf8")).match(/terms:\s*"([^"]+)"/)[1];
  async function actor(name) {
    const user = await db.user.create({data:{name,email:name+"@example.invalid",password:"unusable",termsAcceptedAt:new Date(),termsAcceptedVersion:terms,emailVerifiedAt:new Date()}});
    const token = randomBytes(32).toString("base64url");
    await db.session.create({data:{userId:user.id,sessionToken:"sha256:"+createHash("sha256").update(token).digest("hex"),authenticatedAt:new Date(),expiresAt:new Date(Date.now()+3600000)}});
    return {...user,token};
  }
  const owner=await actor("owner"), other=await actor("other");
  const password=randomBytes(30).toString("base64url");
  await db.user.update({where:{id:owner.id},data:{password:await bcrypt.hash(password,6)}});
  const company=await db.companyProfile.create({data:{userId:owner.id,nip:"5260301706",companyName:"Pracownia Aurora",street:"Testowa 1",city:"Warszawa",postalCode:"00-001",isDefault:true}});
  const buyer=await db.contractor.create({data:{userId:owner.id,companyId:company.id,name:"Studio Kosmos",nip:"5250001003",address:{country:"PL"}}});
  const date="2026-09-10";
  const invoice=await db.invoice.create({data:{userId:owner.id,sellerCompanyId:company.id,contractorId:buyer.id,number:"FV/09/1",type:"sale",status:"issued",documentStatus:"issued",issuedAt:new Date(date),issueDate:date,saleDate:date,dueDate:date,currency:"PLN",totalNet:1000,totalVat:230,totalGross:1230,lines:[{id:"l",name:"Usługa",quantity:1,unit:"szt.",netPrice:1000,vatRate:"23"}]}});
  await db.expense.create({data:{userId:owner.id,companyId:company.id,contractorName:buyer.name,nip:buyer.nip,number:"FZ/09/7",issueDate:date,workflowStatus:"verified",totalNet:100,totalVat:23,totalGross:123,ksefRefNumber:"5250001003-20260910-000000000001-AF",receivedAt:"2026-09-11"}});
  console.log("Created fixtures");
  server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(port)],{env,stdio:["ignore","pipe","pipe"]});
  server.stdout.on("data",d=>logs+=d);server.stderr.on("data",d=>logs+=d);
  for(let i=0;i<100;i++){ if(server.exitCode!==null)throw new Error(logs); try{if((await fetch(base+"/api/health")).ok) break;}catch{}await new Promise(r=>setTimeout(r,200)); }
  async function api(actor,path,data,status=200) {
    console.log("Request",path,status);
    const res=await fetch(base+path,{signal:AbortSignal.timeout(20000),method:data?"POST":"GET",headers:{Origin:base,"Content-Type":"application/json",Cookie:"auth_session="+actor.token},body:data?JSON.stringify(data):undefined});
    const text=await res.text();
    assert.equal(res.status,status,path+" "+text.slice(0,400));
    assert.match(res.headers.get("cache-control"),/no-store/);
    return res.headers.get("content-type").includes("xml")?text:JSON.parse(text);
  }
  console.log("Testing server");
  const store=native.db(), grant=()=>grantComplimentaryPro(store,[other.email],{apply:true,supportOperator:true});
  await api(other,"/api/support/operator",null,403);
  await grantComplimentaryPro(store,[other.email],{supportOperator:true});
  assert.equal(await db.subscription.count(),0);
  await db.user.update({where:{id:other.id},data:{emailVerifiedAt:null}});
  await assert.rejects(grant,/potwierdź/);
  await db.user.update({where:{id:other.id},data:{emailVerifiedAt:new Date()}});
  await grant(); await grant();
  assert.equal(await store.collection("_supportOperators").countDocuments(),1);
  assert.equal(await store.collection("_complimentaryProGrants").countDocuments(),1);
  assert.equal((await api(other,"/api/subscription")).subscription.isPro,true);
  await api(other,"/api/support/operator");
  await db.user.update({where:{id:other.id},data:{email:"changed@example.invalid"}});
  await api(other,"/api/support/operator",null,403);
  await db.user.update({where:{id:other.id},data:{email:other.email}});
  const path="/api/jpk/vat", params={companyId:company.id,month:"2026-09",cycle:"M",action:"preview"};
  await api(other,path,params,403);
  const outside=await db.expense.create({data:{userId:owner.id,companyId:company.id,contractorName:buyer.name,nip:buyer.nip,number:"FZ/09/7",issueDate:"2026-08-03",workflowStatus:"verified",totalNet:100,totalVat:23,totalGross:123,ksefRefNumber:"5250001003-20260910-000000-000001-AF",receivedAt:"2026-08-04"}});
  await api(owner,path,params,422);
  await db.expense.delete({where:{id:outside.id}});
  const data=await api(owner,path,params);
  assert.deepEqual(data.problems,[]); assert.equal(data.rows.length,2);
  assert.equal(data.totals[20],23000);assert.equal(data.totals[43],2300);
  const input={...params,action:"export",entity:"company",email:"owner@example.invalid",office:"1471",carry:1,domestic:true,reviewed:true,acknowledged:true,
    markers:{["i"+invoice.id]:"BFK"},revision:data.revision,totals:{20:0}};
  const xml=await api(owner,path,input);
  assert.match(xml,/<P_51>206</);
  assert.ok(await db.auditLog.count({where:{action:"jpk_exported",companyId:company.id}}));
  await db.invoice.update({where:{id:invoice.id},data:{number:"FV/09/2"}});
  await api(owner,path,input,409);
  await db.session.updateMany({where:{userId:owner.id},data:{authenticatedAt:null}});
  await api(owner,path,params,428);
  console.log("PASS HTTP, audit, revision, company isolation and verified support + Pro");
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined});
  const context=await browser.newContext({baseURL:base,viewport:{width:1280,height:940}});
  const version=(await readFile("src/lib/cookie-consent.ts","utf8")).match(/COOKIE_CONSENT_VERSION\s*=\s*"([^"]+)"/)[1];
  await context.addCookies([{name:"auth_session",value:owner.token,url:base},{name:"fakturo_consent",value:encodeURIComponent(JSON.stringify({version,analytics:false})),url:base}]);
  const page=await context.newPage();
  const errors=[];page.on("pageerror",e=>errors.push(e.message));page.setDefaultTimeout(10000);
  await page.goto("/jpk?month=2026-09");
  await page.getByLabel("Hasło konta",{exact:true}).fill(password);
  await page.getByRole("button",{name:"Potwierdź tożsamość"}).click();
  await expect(page.getByText("Do zapłaty · P_51")).toBeVisible({timeout:15000});
  if(process.env.VAT_SCREENSHOTS) await page.screenshot({path:"artifacts/vat-desktop.png",fullPage:true});
  await page.setViewportSize({width:375,height:812});
  if(process.env.VAT_SCREENSHOTS) await page.screenshot({path:"artifacts/vat-mobile.png",fullPage:true});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
  await page.getByRole("combobox",{name:/Oznaczenie FV/}).click();
  await page.getByRole("option",{name:/BFK/}).click();
  await page.getByRole("combobox",{name:"Podatnik"}).click();
  await page.getByRole("option",{name:/Spółka/}).click();
  await page.locator('input[name="office"]').fill("1471");
  await page.locator('input[name="email"]').fill("owner@example.invalid");
  for (const name of ["reviewed","domestic","acknowledged"]) await page.locator('input[name="'+name+'"]').check();
  await db.session.updateMany({where:{userId:owner.id},data:{authenticatedAt:null}});
  await page.getByRole("button",{name:/Pobierz JPK_V7M/}).click();
  await page.getByLabel("Hasło konta",{exact:true}).fill(password);
  await page.getByRole("button",{name:"Potwierdź tożsamość"}).click();
  const [file]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:/Pobierz JPK_V7M/}).click()]);
  const output=await readFile(await file.path(),"utf8");
  assert.match(output,/<P_51>207</);
  const validation=spawnSync(process.platform==="win32"?"python":"python3",["scripts/validate-jpk.py","jpk-v7m3.xsd"],{input:output,encoding:"utf8"});
  assert.equal(validation.status,0,validation.stderr);
  assert.deepEqual(errors,[]);
  console.log("PASS desktop, mobile, form, download, totals and XSD");
} catch (err) {
  console.error(logs.slice(-1500));throw err;
} finally {
  await browser?.close();
  if(server && server.exitCode===null){server.kill("SIGTERM");await once(server,"exit");}
  await native.close();await db.$disconnect();await mongo.stop();
}
