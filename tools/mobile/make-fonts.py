"""Cut fixed font files for the phone apps out of the variable sources (Google Fonts, OFL).
Usage: python3 make-fonts.py SOURCE_DIR. React Native picks a face by family name only, so
every width and weight we use is its own file. Latin and Latin Extended glyphs are kept."""
import sys, os
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools import subset
SRC = sys.argv[1]; OUT = os.path.join(os.path.dirname(__file__), "../../apps/mobile/assets/fonts")
LATIN = "U+0020-007E,U+00A0-017F,U+0192,U+0218-021B,U+02C6-02DC,U+2013-2014,U+2018-201E,U+2020-2022,U+2026,U+2030,U+2039-203A,U+20A0-20BF,U+2122,U+2212,U+00D7"
F = [("CoText-Regular", "archivo", dict(wdth=100, wght=400)), ("CoText-Medium", "archivo", dict(wdth=100, wght=500)),
     ("CoText-Semi", "archivo", dict(wdth=100, wght=640)), ("CoHead", "archivo", dict(wdth=88, wght=700)), ("CoNum", "archivo", dict(wdth=62, wght=560)),
     ("SignalHead", "bigshoulders", dict(opsz=48, wght=900)), ("SignalNum", "bigshoulders", dict(opsz=48, wght=800)),
     ("RoseHead", "bodoni", dict(opsz=28, wght=500)), ("RoseText-Regular", "figtree", dict(wght=400)), ("RoseText-Semi", "figtree", dict(wght=600)),
     ("HarborText-Regular", "familjen", dict(wght=400)), ("HarborText-Semi", "familjen", dict(wght=600)), ("HarborHead", "familjen", dict(wght=700)),
     ("ReceiptText-Regular", "splinemono", dict(wght=400)), ("ReceiptText-Semi", "splinemono", dict(wght=600)), ("ReceiptHead", "splinemono", dict(wght=700)),
     ("ArText-Regular", "arabic-Regular", None), ("ArText-Semi", "arabic-SemiBold", None), ("ArHead", "arabic-Bold", None)]
def tabular(f):
    """Make tabular figures the default, since React Native needs the feature on every style."""
    cm = {t.platformID: t for t in f["cmap"].tables}; g = f["GSUB"].table if "GSUB" in f else None
    if not g: return
    m = {}
    for r in g.FeatureList.FeatureRecord:
        if r.FeatureTag == "tnum":
            for li in r.Feature.LookupListIndex:
                for st in g.LookupList.Lookup[li].SubTable:
                    st = getattr(st, "ExtSubTable", st); m.update(getattr(st, "mapping", {}))
    for t in f["cmap"].tables:
        for c, n in list(t.cmap.items()):
            if 0x30 <= c <= 0x39 and n in m: t.cmap[c] = m[n]
for name, src, axes in F:
    f = TTFont(f"{SRC}/{src}.ttf")
    if axes:
        f = instantiateVariableFont(f, axes); 
        if name.endswith("Num"): tabular(f)
        o = subset.Options(); o.layout_features = ["*"]; o.name_IDs = ["*"]; s = subset.Subsetter(o); s.populate(unicodes=subset.parse_unicodes(LATIN.replace("U+", ""))); s.subset(f)
    for r in f["name"].names:
        if r.nameID in (1, 4, 6, 16): r.string = name
    f.save(f"{OUT}/{name}.ttf"); print(name, os.path.getsize(f"{OUT}/{name}.ttf") // 1024, "KB")
