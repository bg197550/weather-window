import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const app=readFileSync(new URL("../assets/app.js",import.meta.url),"utf8");
const common=readFileSync(new URL("../assets/common.js",import.meta.url),"utf8");
const escapeHTML=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function sky(){
 const s={Date,Math,Number,Intl,String,escapeHTML,regionZone:sec=>sec==="ne"?"America/New_York":"America/Denver"};
 vm.createContext(s);
 const pick=(src,a,b)=>src.slice(src.indexOf(a),src.indexOf(b));
 vm.runInContext(pick(common,"function regionTime(","/* ---------- Place lookups")+pick(app,"function skyKind(","async function loadSkyStrip("),s);
 return s;
}
const hours=(forecasts,start="2026-12-03T13:00:00-07:00")=>forecasts.map((f,i)=>{const t=new Date(Date.parse(start)+i*3600e3);return {startTime:t.toISOString(),endTime:new Date(+t+3600e3).toISOString(),shortForecast:f[0],probabilityOfPrecipitation:{value:f[1]??0}};});
test("conditions are classified from the NWS short forecast",()=>{
 const s=sky();
 assert.equal(s.skyKind({shortForecast:"Snow Showers Likely",probabilityOfPrecipitation:{value:70}}).label,"Snow");
 assert.equal(s.skyKind({shortForecast:"Chance Snow Showers",probabilityOfPrecipitation:{value:30}}).label,"Chance snow");
 assert.equal(s.skyKind({shortForecast:"Rain And Snow"}).kind,"Mix");
 assert.equal(s.skyKind({shortForecast:"Mostly Cloudy"}).kind,"Cloudy");
 assert.equal(s.skyKind({shortForecast:"Partly Sunny"}).kind,"Partly cloudy");
 assert.equal(s.skyKind({shortForecast:"Mostly Clear"}).kind,"Clear");
 assert.equal(s.skyKind({shortForecast:"Slight Chance Showers And Thunderstorms"}).label,"Chance storms");
 assert.equal(s.skyKind({}).kind,"Clear");
});
test("consecutive hours merge into labeled blocks covering 48 hours",()=>{
 const s=sky(),list=hours([...Array(8).fill(["Snow",80]),...Array(30).fill(["Clear"]),...Array(20).fill(["Mostly Cloudy"])]);
 const {runs}=s.skyRuns(list);
 assert.deepEqual(JSON.parse(JSON.stringify(runs.map(r=>[r.label,r.n]))),[["Snow",8],["Clear",30],["Cloudy",10]]);
 const html=s.skyStripHTML(list,"utah");
 assert.ok(html.includes("Next 48 hours"));assert.ok(html.includes("<b>Snow</b>"));assert.ok(html.includes("1p–9p"));
 assert.ok(!html.includes("NaN"));assert.ok(html.includes('aria-label="Snow 1p–9p; Clear'));
 assert.equal(s.skyStripHTML([],"utah"),"");
});
