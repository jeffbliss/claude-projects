#!/usr/bin/env python3
"""Print the Traces of the Past guide: traces/sersland-farm-traces-guide.pdf, US Letter, readable in gray.

Usage:  python3 tools/traces_guide.py      after tools/traces.py
Needs Node with Playwright. Reads data/traces.json and the pictures in traces/.
"""
import json, os, subprocess, tempfile
from html import escape as h

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF = os.path.join(ROOT, "traces", "sersland-farm-traces-guide.pdf")
CSS = """
@page { size: 8.5in 11in; margin: 0 }
* { box-sizing: border-box } body { margin: 0; font: 11.5pt/1.42 "Liberation Sans", Arial, sans-serif; color: #17211d; -webkit-print-color-adjust: exact }
.page { width: 8.5in; height: 11in; padding: .55in .65in .5in; position: relative; overflow: hidden; break-after: page; display: flex; flex-direction: column }
.page:last-child { break-after: auto }
h1 { font-size: 23pt; line-height: 1.12; margin: 0; letter-spacing: -.01em } h2 { font-size: 11.5pt; margin: 0 0 3pt } p { margin: 0 0 7pt }
img { display: block; width: 100% } .foot { position: absolute; left: .65in; right: .65in; bottom: .28in; font-size: 9pt; color: #4c5a54; display: flex; justify-content: space-between }
.num { flex: none; display: inline-grid; place-items: center; width: .4in; height: .4in; border-radius: 50%; border: 2.5pt solid #17211d; background: #fff; font-weight: 700; font-size: 13pt }
.head { display: flex; gap: .16in; align-items: center; margin-bottom: 8pt } .sub { color: #4c5a54; margin-top: 2pt; display: flex; gap: 14pt; align-items: center }
.dots { display: inline-flex; gap: 2.5pt; margin-right: 5pt } .dots i { width: 7.5pt; height: 7.5pt; border-radius: 50%; border: 1.4pt solid #17211d } .dots .on { background: #17211d }
.level { white-space: nowrap; font-weight: 700; color: #17211d }
.pics { display: grid; grid-template-columns: repeat(3, 1fr); gap: .12in; margin: 4pt 0 9pt } figure { margin: 0 } figcaption { font-size: 9.5pt; line-height: 1.3; margin-top: 3pt } figure b { display: block }
figure img { border: .75pt solid #17211d }
.two { display: grid; grid-template-columns: 1.55fr 1fr; gap: .3in } ul { margin: 0; padding-left: 14pt } li { margin-bottom: 3pt; font-size: 10.5pt } dl { margin: 0; font-size: 10.5pt } dt { font-weight: 700 } dd { margin: 0 0 4pt }
.notes { flex: 1; margin-top: 8pt; margin-bottom: .12in; display: flex; flex-direction: column } .lines { flex: 1 1 0; overflow: hidden } .lines i { display: block; height: .34in; border-bottom: .8pt solid #6f7974 }
.cover { padding: 0 } .cover .pic { height: 6.5in; background-size: cover; background-position: center } .cover .words { padding: .5in .75in } .cover h1 { font-size: 42pt; margin-bottom: 12pt } .cover p { font-size: 15pt; max-width: 6.4in }
.map { position: relative; width: 6.35in; margin: 6pt auto 8pt; border: 1pt solid #17211d } .map .num { position: absolute; width: .25in; height: .25in; font-size: 9pt; border-width: 1.6pt; margin: -.125in 0 0 -.125in }
.bar { position: absolute; left: .15in; bottom: .15in; background: #fff; padding: 3pt 6pt; font-size: 9pt } .bar i { display: block; height: 4pt; background: #17211d }
.north { position: absolute; right: .15in; top: .12in; background: #fff; padding: 2pt 7pt; font-weight: 700; text-align: center; line-height: 1.1 }
.key { display: flex; justify-content: center; gap: .3in; font-size: 10pt } .key span { display: flex; align-items: center; gap: 6pt } .key i { width: .4in; background: #17211d }
.box { border: 1.2pt solid #17211d; border-radius: 9pt; padding: 10pt 13pt; margin-top: 12pt } table { width: 100%; border-collapse: collapse } td, th { text-align: left; border-bottom: .75pt solid #8b9590; padding: 0 6pt 0 0; height: .4in } th { font-size: 10pt }
.tick { display: block; width: .2in; height: .2in; border: 1.4pt solid #17211d; border-radius: 3pt }
"""


def main():
    d = json.load(open(os.path.join(ROOT, "data", "traces.json")))
    finds, names = d["discoveries"], [l["name"] for l in d["levels"]]
    uri = lambda src: "file://" + os.path.join(ROOT, src)
    foot = lambda n: '<div class="foot"><span>Traces of the Past · Sersland Farm</span><span>%d</span></div>' % n

    def level(name):
        on = 3 - names.index(name)
        return '<span class="level"><span class="dots">%s</span>%s</span>' % ("".join('<i class="%s"></i>' % ("on" if k < on else "") for k in range(3)), h(name))

    pages = ['<div class="page cover"><div class="pic" style="background-image:url(%s)"></div><div class="words"><h1>Traces of the Past</h1>'
             '<p>Old roads, a moved creek, vanished woods and other things this land remembers.</p>'
             '<p>Sersland Farm, near Decorah, Iowa</p></div></div>' % uri("traces/cover.jpg")]
    o = d["overview"]
    pages.append('<div class="page"><h1>Where they are</h1><div class="map"><img src="%s">%s<div class="north">N<br>↑</div><div class="bar" style="width:calc(%.2f%% + 12pt)"><i></i>%s feet</div></div>'
                 '<div class="key"><span><i style="height:3pt"></i>Recorded route, June 13, 2021</span><span><i style="height:1pt"></i>Property lines</span><span>Gray shading: the shape of the ground</span></div>%s</div>'
                 % (uri(o["image"]), "".join('<span class="num" style="left:%.2f%%;top:%.2f%%">%d</span>' % (s["x"] * 100, s["y"] * 100, s["n"]) for s in o["spots"]),
                    o["scaleFraction"] * 100, format(o["scaleFeet"], ","), foot(2)))
    pages.append('<div class="page"><h1>How to use this guide</h1><p style="margin-top:12pt">Each page covers one discovery. It shows an old photo, a recent photo, and the bare ground as a laser survey from an airplane measured it, with the trees taken away. '
                 'All three pictures show the same piece of ground, with north at the top. The arrows point at the same spots in each one. The black bar in the corner of a picture is a ruler, and its length is given under the pictures.</p>'
                 '<p>In the bare ground pictures, dark means a dip or a steep slope, and light means flat or raised ground.</p>'
                 '<h2 style="font-size:15pt;margin-top:12pt">How sure are we?</h2>%s<div class="box"><b>Please take care.</b> %s</div><div class="box"><b>About the old photos.</b> %s</div>'
                 '<div class="notes" style="margin-top:20pt"><h2>If you know what one of these places was, write it down</h2><p>The lined space on each page is for what you find there and what you remember. Nobody else may know it.</p></div>'
                 '<p style="font-size:9.5pt;color:#4c5a54">Pictures: old photos from USDA and the Iowa DNR; 2023 photo from USDA; maps from the U.S. Geological Survey; laser survey from the USGS and the State of Iowa, flown in 2020.</p>%s</div>'
                 % ("".join('<p>%s<br>%s</p>' % (level(l["name"]), h(l["means"])) for l in d["levels"]), h(d["caution"]),
                    "The 1930s to 1970s photos were nudged by eye to line up here, but they can still be a little out of place. Look for the shape, not the exact point.", foot(3)))
    for x in finds:
        pics = {p["role"]: p for p in x["images"]}
        three = [pics["old"], pics["today"], pics["ground"]]
        fig = "".join('<figure><img src="%s"><figcaption>%s</figcaption></figure>' % (uri(p["src"]), h(p["caption"])) for p in three)
        where = "On or right beside the recorded route" if x["routeFeet"] < 50 else "About %s feet from the recorded route" % format(x["routeFeet"], ",")
        pages.append('<div class="page"><div class="head"><span class="num">%d</span><div><h1>%s</h1><div class="sub"><span>%s</span>%s</div></div></div><p>%s</p><div class="pics">%s</div>'
                     '<div class="two"><div><h2>What shows it</h2><ul>%s</ul></div><div><h2>When</h2><dl>%s</dl><h2>Where</h2><dl><dd>%s. %.5f, %.5f. The bar in each picture is %s feet.</dd></dl></div></div>'
                     '<div class="notes"><h2>What I saw, and what I remember</h2><div class="lines">LINES</div></div>%s</div>'
                     % (x["n"], h(x["name"]), h(x["kind"]), level(x["confidence"]), h(x["text"]), fig, "".join("<li>%s</li>" % h(s) for s in x["evidence"]),
                        "".join("<dt>%s</dt><dd>%s</dd>" % (h(t["when"]), h(t["what"])) for t in x["dates"]), where, x["lat"], x["lon"], format(three[0]["barFeet"], ","), foot(x["n"] + 3)))
    rows = "".join('<tr><td><span class="tick"></span></td><td><b>%d</b></td><td>%s</td><td></td></tr>' % (x["n"], h(x["name"])) for x in finds)
    pages.append('<div class="page"><h1>Places visited</h1><p style="margin-top:8pt">%s</p><table><tr><th style="width:.45in">Seen</th><th style="width:.4in"></th><th>Discovery</th><th style="width:2.3in">Date and who was there</th></tr>%s</table>'
                 '<div class="notes"><h2>Other places worth a look</h2><div class="lines">LINES</div></div>%s</div>' % (h(d["caution"]), rows, foot(len(finds) + 4)))
    with tempfile.TemporaryDirectory() as tmp:
        page = os.path.join(tmp, "guide.html")
        open(page, "w").write('<!doctype html><html lang="en"><meta charset="utf-8"><title>Traces of the Past: Sersland Farm</title><style>%s</style>%s</html>' % (CSS, "".join(pages).replace("LINES", "<i></i>" * 20)))
        subprocess.run(["node", "-e", """const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();
            const p=await b.newPage();await p.goto('file://'+process.argv[1],{waitUntil:'networkidle'});
            for (const o of await p.evaluate(()=>[...document.querySelectorAll('.page')].map((e,i)=>[i+1,e.scrollHeight-e.clientHeight,e.querySelector('.lines')?.clientHeight/96]))) if (o[1]>0||o[2]<0.9) console.log('page',o[0],'overflow',o[1],'px, writing space',o[2],'in');
            await p.pdf({path:process.argv[2],width:'8.5in',height:'11in',printBackground:true,tagged:true});await b.close()})()""", page, PDF], check=True)
    print(PDF, "%.1f MB" % (os.path.getsize(PDF) / 1e6))


if __name__ == "__main__":
    main()
