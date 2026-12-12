require("../register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { parsePeriod, settleVat } = require("../../src/lib/tax/vat-settlement.ts");
const { declarationFields } = require("../../src/lib/tax/vat-period.ts");
const { vatXml } = require("../../src/lib/tax/vat-xml.ts");
const now = new Date("2026-12-12T10:00:00Z");
const company = { id:"a", nip:"5260301706", companyName:"Firma & Syn" };
const buyer = { id:"b", companyId:"a", nip:"5250001003", name:"Łódź <PL>", country:"PL" };
const inv = { id:"a1", number:"FV/09/1", status:"issued", documentStatus:"issued", type:"sale", contractorId:"b",
  sellerCompanyId:"a", currency:"PLN", issueDate:"2026-09-11", saleDate:"2026-09-11",
  lines: [["23",100],["8",50],["5",10],["zw",10],["0",15]].map(([vatRate,netPrice])=>({quantity:1,vatRate,netPrice})),
  gtuCodes:["GTU_13","GTU_01"], jpkProcedures:["TP"] };
const ref = "5250001003-20260910-000000000001-AF";
const buy = { ...inv, id:"b1", number:"FZ/9", type:"purchase", approvalStatus:"approved", gtuCodes:[],jpkProcedures:[],
  ksefNumber:ref, lines:[{quantity:1,vatRate:"23",netPrice:100}] };
const expense = { id:"e1", companyId:"a", currency:"PLN", number:"FZ/10", contractorName:buyer.name,
  nip:buyer.nip, totalNet:100, totalVat:23,totalGross:123,issueDate:inv.issueDate, workflowStatus:"verified",receivedAt:"2026-09-12" };
function preview(invoices=[],expenses=[],month="2026-09",cycle="M") {
  return settleVat(company,parsePeriod({month,cycle},now),invoices,[buyer],expenses);
}
function input(data, extra={}) {
  return { entity:"company", email:"test@example.com", office:"1471",carry:0, revision:data.revision,reviewed:true,
    domestic:true, acknowledged:true, markers:{ia1:"BFK",ee1:"OFF"}, receipts:{ib1:"2026-09-14"},...extra };
}
function validate(data,extra) {
  assert.deepEqual(data.problems,[]);
  const xml=vatXml(data,input(data,extra),now);
  const xsd="jpk-v7"+data.period.cycle.toLowerCase()+"3.xsd";
  const r=spawnSync(process.platform==="win32"?"python":"python3",["scripts/validate-jpk.py",xsd],{input:xml,encoding:"utf8"});
  assert.equal(r.status,0,r.stderr);
  return xml;
}
test("monthly VAT-7, multi-rate sales, KSeF, GTU/TP, fixed assets, unused credit and escaped text",()=>{
  const xml=validate(preview([inv,buy],[{...expense,isFixedAsset:true}]),{carry:2});
  for (const snippet of ["VAT-7 (23)","<P_37>185","<P_38>28","<P_39>2","<P_41>23","<P_43>23","<P_48>48","<P_51>0","<P_53>20","<P_62>20",
      "<PodatekNalezny>27.50","<PodatekNaliczony>46.00","<DataWplywu>2026-09-14","<K_40>100.00","Łódź &lt;PL&gt;","<GTU_01>1</GTU_01><GTU_13>1</GTU_13><TP>1","<NrKSeF>"+ref,"<OFF>1"]) assert.ok(xml.includes(snippet),snippet);
});
test("JDG, previous credit and rounding per field rather than the sum",()=>{
  const xml=validate(preview([inv]),{entity:"jdg",firstName:"Żaneta",lastName:"Król",birthDate:"1990-01-02",carry:6});
  assert.match(xml,/<etd:ImiePierwsze>Żaneta/);assert.match(xml,/<P_51>22/);
  const p=declarationFields({16:50,18:50,20:-50,43:49},0);
  assert.equal(p[38],1);assert.equal(p[20],-1);assert.equal(p[43],0);
});
test("empty period has only required amounts and both zero control sections",()=>{
  const xml=validate(preview());
  assert.match(xml,/<PozycjeSzczegolowe><P_38>0<\/P_38><P_51>0<\/P_51><\/PozycjeSzczegolowe>/);
  assert.match(xml,/<LiczbaWierszySprzedazy>0/);assert.match(xml,/<PodatekNaliczony>0.00/);
});
test("V7K months 1-2 omit declaration; closing month sums all three months but exports only its rows",()=>{
  for (const month of ["2026-07","2026-08"]) assert.doesNotMatch(validate(preview([],[],month,"K")),/<Deklaracja>/);
  const july={...inv,id:"july",number:"JULY",issueDate:"2026-07-12",saleDate:"2026-07-12"};
  const august={...buy,id:"aug",number:"AUG",issueDate:"2026-08-10",saleDate:"2026-08-10",ksefNumber:null};
  const xml=validate(preview([july,august,inv],[],"2026-09","K"));
  assert.match(xml,/<Kwartal>3/);assert.match(xml,/<P_38>55/);assert.match(xml,/<P_51>32/);
  assert.match(xml,/<LiczbaWierszySprzedazy>1/);assert.doesNotMatch(xml,/JULY|AUG/);
  assert.match(validate(preview([],[],"2026-03","K")),/<Kwartal>1/);
});
test("correction, explicit register month and exclusion of drafts, cancelled, proformas and another company",()=>{
  const adj={...inv,issueDate:"2026-10-11",vatRegisterPeriod:"2026-09",isCorrection:true,originalInvoiceNumber:"FV/0",
    lines:[{quantity:-1,netPrice:100,vatRate:"23"}]};
  const data=preview([adj,{...inv,id:"other-row",number:"FV/10/1",vatRegisterPeriod:"2026-10"},{...inv,status:"draft",documentStatus:"draft"},
    {...inv,documentStatus:"cancelled"},{...inv,isProforma:true},{...inv,sellerCompanyId:"other"}],[{...expense,companyId:"other"}]);
  assert.equal(data.rows.length,1);assert.match(validate(data),/<P_38>-23/);
});
test("same KSeF purchase counted once; conflict stops export",()=>{
  const copy={...expense,number:buy.number,ksefRefNumber:ref};
  const data=preview([buy],[copy]);
  assert.equal(data.rows.length,1);assert.equal(data.notes.length,1);
  assert.match(validate(data),/<PodatekNaliczony>23.00/);
  for(const changed of [{totalVat:21,totalGross:121},{vatDeductible:false},{isFixedAsset:true},{number:"other"}]) {
    const bad=preview([buy],[{...copy,...changed}]);assert.ok(bad.problems.length);
    assert.throws(()=>vatXml(bad,input(bad),now),/Wyjaśnij/);
  }
});
test("reject special cases, ambiguous purchases, invalid numbers and mismatched totals",()=>{
  for(const delta of [{currency:"EUR"},{jpkProcedures:["MR_UZ"]},{jpkDocumentType:"FP"},{documentKind:"advance"},{isCorrection:true},
    {gtuCodes:["GTU_15"]},{ksefNumber:"demo"},{totalVat:100},{buyerCountry:"DE"},{ksefStatus:"verify_needed"},{type:"purchase",approvalStatus:"pending"}]){
    assert.ok(preview([{...inv,...delta}]).problems.length,JSON.stringify(delta));
  }
  for(const delta of [{vatDeductiblePercent:50},{workflowStatus:"to_verify"},{isImport:true}]) assert.ok(preview([],[{...expense,...delta}]).problems.length);
});
test("stale revision, bad month, unchecked declarations and invalid data never yield a file",()=>{
  const data=preview([inv,buy]);
  for(const delta of [{revision:preview().revision},{office:"0000"},{email:"bad"},{entity:"jdg"},{acknowledged:false},{domestic:false},{reviewed:false},
    {markers:{ia1:"<tag>"}},{receipts:{ib1:"2026-10-02"}},{carry:-1},{carry:1.5}]) {
    assert.throws(()=>vatXml(data,input(data,delta),now));
  }
  for (const month of ["2026-01","2026-13","2027-01","2026-00",""]) assert.throws(()=>parsePeriod({month,cycle:"M"},now));
  assert.equal(preview([],[],"2026-11").period.deadline,"2026-12-28");
  const open=preview([],[],"2026-12");assert.throws(()=>vatXml(open,input(open),now),/zakończeniu/);
});
test("purchase cannot be duplicated across periods or both included and excluded in either order",()=>{
  const copy={...expense,number:buy.number,ksefRefNumber:ref,vatRegisterPeriod:"2026-10"};
  for(const period of ["2026-09","2026-10"]) {
    assert.match(preview([buy],[copy],period).problems.join(" "),/innym okresie/);
  }
  const excluded={...expense,id:"e2",vatDeductible:false};
  for(const pair of [[excluded,expense],[expense,excluded]]) {
    assert.match(preview([],pair).problems.join(" "),/prawo do odliczenia/);
  }
});
test("an unsent correction to a KSeF sale cannot be presented as an ordinary non-KSeF sale",()=>{
  const correction={...inv,isCorrection:true,originalInvoiceNumber:"FV/01",originalKsefNumber:ref,vatRegisterPeriod:"2026-09"};
  assert.match(preview([correction]).problems.join(" "),/KSeF/);
});
