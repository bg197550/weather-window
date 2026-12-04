import json,re,datetime,concurrent.futures,pathlib
import requests
from bs4 import BeautifulSoup
URLS={"Deer Valley":"https://www.deervalley.com/explore-the-mountain/mountain-report","Park City":"https://www.parkcitymountain.com/the-mountain/mountain-conditions/snow-and-weather-report.aspx","Alta":"https://www.alta.com/weather","Snowbird":"https://www.snowbird.com/mountain-report/","Solitude":"https://www.solitudemountain.com/mountain-and-village/conditions-and-weather","Brighton":"https://www.brightonresort.com/conditions","Snowbasin":"https://www.snowbasin.com/the-mountain/conditions/","Sundance":"https://www.sundanceresort.com/mountain-report/","Killington":"https://www.killington.com/mountain-report","Stratton":"https://www.stratton.com/the-mountain/mountain-report","Stowe":"https://www.stowe.com/the-mountain/mountain-conditions/snow-and-weather-report.aspx","Jay Peak":"https://jaypeakresort.com/skiing-riding/snow-report-maps/snow-report","Bromley":"https://www.bromley.com/snow-report/","Gunstock":"https://www.gunstock.com/mountain/conditions/","Loon":"https://www.loonmtn.com/mountain-report","Sunday River":"https://www.sundayriver.com/mountain-report","Sugarloaf":"https://www.sugarloaf.com/mountain-report","Wachusett":"https://www.wachusett.com/the-mountain/conditions/","Ski Sundown":"https://skisundown.com/conditions/","Mohawk Mountain":"https://www.mohawkmtn.com/"}
OUT=pathlib.Path("snow-reports/reports.json")
def fetch(item):
 name,url=item
 try:
  r=requests.get(url,timeout=25,headers={"User-Agent":"WeatherWindow snow report collector/1.0"});r.raise_for_status()
  soup=BeautifulSoup(r.text,"html.parser")
  for t in soup(["script","style","noscript"]):t.decompose()
  s=" ".join(soup.stripped_strings)
  def match(pattern):
   m=re.search(pattern,s,re.I)
   return m.group(1) if m else None
  lifts=match(r"\b(?:open lifts|lifts open)\s*[: ]*([0-9]+\s*/\s*[0-9]+)")
  trails=match(r"\b(?:open trails|trails open)\s*[: ]*([0-9]+\s*/\s*[0-9]+)")
  snow=match(r'\b24\s*(?:hour|hr)s?\s*[: ]*(\d+(?:\.\d+)?\s*["″])')
  season=match(r'\b(?:season(?: snowfall| total)?|season.to.date)\s*[: ]*(\d+(?:\.\d+)?\s*["″])')
  updates=[]
  for p in soup.select("main p, article p"):
   t=" ".join(p.stripped_strings)
   if 35<len(t)<500 and re.search(r"\b(?:open(?:ing|ed|s)?|snowmaking|wind hold)\b",t,re.I) and re.search(r"\b(?:trail|terrain|lift|snowmaking|gondola|quad)\b",t,re.I) and not re.search(r"\b(?:purchase|discount|book now|pass sale)\b",t,re.I):
    if t not in updates: updates.append(t)
  return name,dict(url=r.url,checked=datetime.datetime.now(datetime.timezone.utc).isoformat(),lifts=lifts,trails=trails,snow=snow,season=season,updates=updates[:3],status="ok" if any([lifts,trails,snow,season]) else "unparsed")
 except Exception:
  return name,dict(url=url,status="unavailable")
with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
 data=dict(pool.map(fetch,URLS.items()))
OUT.write_text(json.dumps(data,indent=2,ensure_ascii=False))
