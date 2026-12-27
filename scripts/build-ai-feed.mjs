/* Publish an AI-readable, read-only snapshot from the SAME generated forecast data as Weather Window.
   Run in the data-branch working directory: node /path/to/scripts/build-ai-feed.mjs .
   Missing upstream files are marked unavailable; never fabricate forecasts. */
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
const read=(p)=>{try{return JSON.parse(readFileSync(p,"utf8"))}catch{return null}};
const summary=read("outlook/summary.json"), longRange=read("long-range.json"), us=read("us-snow.json");
if(!summary?.places||!Object.keys(summary.places).length)throw Error("No mountain forecast summary; refusing to publish empty feed");
const base="https://raw.githubusercontent.com/bg197550/weather-window/data/";
const generatedAt=new Date().toISOString();
const slugify=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const locations=[];
mkdirSync("ai/locations",{recursive:true});
for(const [slug,p] of Object.entries(summary.places)){
  const item={
    schemaVersion:1,location:{id:slug,name:p.name,region:p.section,type:p.ski?"ski-area":"town",elevationFt:p.elev,baseFt:p.base,summitFt:p.summit,timezone:p.tz},
    generatedAt,forecastUpdatedAt:p.built||summary.updated,
    sources:{forecast:"Weather Window shared SnowCore calculation",nwsIssuedAt:p.nws?.updated||null,nwsGrid:p.nws?.cell||null},
    methodVersion:p.v??null,
    snowfall:{unit:"in",periods:p.totals||null,segments:p.segments||[],spans:p.spans||null},
    modelDetailUrl:base+"outlook/"+slug+".json",
    notes:"The dashboard's summit forecast for ski areas. Segments are day/night; values are inches. Do not infer model values from missing data."
  };
  writeFileSync("ai/locations/"+slug+".json",JSON.stringify(item,null,2)+"\n");
  locations.push({id:slug,name:p.name,region:p.section,url:base+"ai/locations/"+slug+".json"});
}
const overview={schemaVersion:1,generatedAt,forecastUpdatedAt:summary.updated,locations,
 sections:{
  forecast:{status:"partial",description:"Published snowfall forecast and NWS grid metadata; live hourly forecast remains fetched by browser"},
  snow:{status:"available",url:base+"outlook/summary.json"},
  models:{status:"available",description:"Mountain model details and run-level data",urlTemplate:base+"outlook/{locationId}.json"},
  insights:{status:"partial",description:"Forecast scenarios and ranges from the shared snow calculation; full rendered narrative not yet exported"},
  discussion:{status:"not-yet-exported",description:"Full NWS forecast discussion is fetched live by the dashboard"},
  longRange:{status:longRange?"available":"unavailable",url:longRange?base+"long-range.json":null,updatedAt:longRange?.generatedAt||null},
  usSnow:{status:us?"available":"unavailable",url:us?base+"us-snow.json":null,updatedAt:us?.generatedAt||null},
  radar:{status:"not-yet-exported"},webcams:{status:"not-yet-exported"}
 },source:"Weather Window",notes:"Check each section status and timestamps. Data are public, read-only; do not present stale forecasts as current."};
writeFileSync("ai/index.json",JSON.stringify(overview,null,2)+"\n");
console.log("Published AI feed index and "+locations.length+" locations");
