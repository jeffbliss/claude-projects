#!/usr/bin/env python3
"""The discoveries shown in traces.html: words, places and evidence. tools/traces.py turns this into data/traces.json.

Every position is metres in UTM zone 15N, easting less 600,000 and northing less 4,700,000, read off the
0.5 m ground model (so they are laser-survey positions, not old-photo positions).

Fields of one entry
  id, name, kind, confidence ("Strong evidence", "Likely" or "Possible"), text, evidence, dates [[when, what], ...]
  at        the marker
  line      optional path, or list of paths; outline: optional ring, or list of rings
  half      half-width in metres of the square picture chips; view: centre of the chips when not `at`
  arrows    [[easting, northing, compass bearing the arrow points], ...]
  layers    ids of the map pictures offered at this spot, best first
  chips     [[role, layer, caption], ...], role is "old", "old2", "today" or "ground"
  shift     {layer: (east, north)}: how far, in metres, that photo sat from the laser survey at this spot when the
            chip was made. Measured against roads and field lines in tiles built before the photos were
            re-registered. Set USE_SHIFT to False in traces.py once the photo tiles themselves line up.
"""

CURVE = [(6890, 88283), (6984, 88260), (7049, 88245), (7109, 88232), (7168, 88229), (7227, 88236), (7275, 88257),
         (7311, 88278), (7346, 88298), (7375, 88323), (7432, 88362), (7496, 88391), (7560, 88407)]
CURVE_SHIFT = {"photo_1930s": (4, -4), "photo_1950s": (8, -8), "photo_1960s": (4, -14), "photo_1970s": (2, -12),
               "topo_1975": (-8, -14)}

# Cross-sections behind the heights and widths in the text: python3 tools/traces.py LAZ_DIR --grid CACHE.npz --profiles
PROFILES = {
    "curved-road bank": [(7400, 88385), (7460, 88335)],
    "ditched-road bed and ditches": [(6970, 88268), (7018, 88316)],
    "hill-cut bed": [(7605, 88505), (7550, 88570)],
    "hollow beside map-building": [(7120, 88106), (7170, 88106)],
    "terrace-farmstead terraces": [(8560, 89790), (8640, 89960)],
    "growing-quarry, west to east": [(8170, 87580), (8350, 87580)],
    "old-creek-bend, creek to bank": [(8140, 87372), (8300, 87372)],
    "hill-road shelf": [(8180, 89955), (8130, 89895)],
}

DISCOVERIES = [
    dict(
        id="curved-road", name="The highway that went around", kind="Old road", confidence="Strong evidence",
        text="Before today’s straight highway was built, the main road swung in a long curve across the creek here. "
             "The built-up roadbed is still in place, about 40 feet wide on top. "
             "The gravel lane that the recorded route follows runs right along it.",
        evidence=["The 1930s, 1950s and 1960s photos show the curve as a wide white road with no straight highway beside it.",
                  "The photo of September 26, 1975 shows the straight highway finished.",
                  "The laser survey shows the old bank standing about 22 feet above the low ground on its south side."],
        dates=[["1930s to 1960s", "Main road in every photo"], ["By September 1975", "Replaced by the straight highway"],
               ["Today", "A gravel lane"]],
        at=(7275, 88257), view=(7270, 88330), half=220, line=CURVE,
        arrows=[(7168, 88222, 0), (7436, 88352, 330)],
        layers=["photo_1950s", "lidar_ground", "naip_2023_nc"], shift=CURVE_SHIFT,
        chips=[["old", "photo_1950s", "1950s: the curve is the main road"], ["today", "naip_2023_nc", "2023: a lane in the trees"],
               ["ground", "ground", "The bare ground: the bank still carries the curve"],
               ["old2", "photo_1930s", "1930s"]]),
    dict(
        id="ditched-road", name="The road before that road", kind="Old road", confidence="Strong evidence",
        text="In the woods just north of the old curve lies a short piece of an even older road. "
             "Its flat bed and the ditch on each side are still sharp for about 260 feet, then stop at the edge of what used to be a field. "
             "The 1906 map draws the main road slanting down the hill at about this spot.",
        evidence=["The laser survey shows a level bed about 40 feet wide between two straight ditches. Nature does not make that shape.",
                  "The 1906 map shows the main road bending southeast here, down into the creek valley.",
                  "In the 1930s photo a dark band crosses the field in line with it, and the main road had already moved to the curve."],
        dates=[["1906 map", "A road is drawn at about this place"], ["1930s", "Already out of use; its line shows in the field"],
               ["1970s", "Under trees"]],
        at=(6995, 88293), half=105, line=[(6968, 88319), (6995, 88293), (7024, 88265)],
        arrows=[(6961, 88326, 135)],
        layers=["lidar_trails_50cm", "photo_1930s", "topo_1906", "naip_2023_nc"], shift=CURVE_SHIFT,
        chips=[["old", "photo_1930s", "1930s: a dark band runs up through the field"], ["today", "naip_2023_nc", "2023: nothing to see from above"],
               ["ground", "ground", "The bare ground: a roadbed between two ditches"],
               ["old2", "topo_1906", "The 1906 map (wider view)"]], wide={"topo_1906": 330}),
    dict(
        id="hill-cut", name="The old road up the hill", kind="Old road", confidence="Strong evidence",
        text="North of the highway, the recorded route climbs through the woods in a broad cut. "
             "In the 1930s photo that cut is a bright, bare road, nearly as wide as the main road. "
             "It ran on east across what is now a field. It may be an earlier line of the main road, or the way to a neighboring farm.",
        evidence=["The 1930s photo shows a wide, pale road here. By the 1950s it had narrowed to a lane between two rows of trees.",
                  "The laser survey shows a level bed about 50 feet wide, cut as much as 15 feet into the hill on the upper side.",
                  "It lies too far north to be the road drawn on the 1906 map, so its age is not known."],
        dates=[["1930s", "Wide and bare"], ["1950s", "A lane with trees on both sides"], ["1970s to today", "Under trees"]],
        at=(7590, 88545), half=150, line=[(7505, 88462), (7545, 88507), (7590, 88545), (7630, 88572), (7665, 88590), (7705, 88602)],
        arrows=[(7552, 88503, 325), (7662, 88578, 345)],
        layers=["photo_1930s", "lidar_trails_50cm", "naip_2023_nc"],
        shift={"photo_1930s": (0, 6), "photo_1950s": (6, -4), "photo_1960s": (4, -10)},
        chips=[["old", "photo_1930s", "1930s: a wide, bare road"], ["today", "naip_2023_nc", "2023: closed over by trees"],
               ["ground", "ground", "The bare ground: a broad cut in the hillside"], ["old2", "photo_1950s", "1950s: down to a lane"]]),
    dict(
        id="moved-creek", name="The creek that was moved", kind="Old creek channel", confidence="Strong evidence",
        text="The creek used to wander through the middle of this horseshoe bend in tight loops. "
             "By 1975 it ran in one smooth channel close under the hill, where it is today. "
             "The highway fill now covers the ground where the loops were, so it was most likely moved to make room for the road.",
        evidence=["The 1930s, 1950s and 1960s photos all show the looping creek in the open bottom.",
                  "The photo of September 26, 1975 shows the new channel and the finished highway together.",
                  "The laser survey shows today’s channel as an even curve, with no sign of the loops beside the highway bank."],
        dates=[["1930s to 1960s", "Looping through the bottom"], ["By September 1975", "In its present channel"]],
        at=(7110, 88336), view=(7165, 88400), half=185,
        line=[(7069, 88496), (7069, 88469), (7036, 88451), (7048, 88425), (7081, 88425), (7084, 88398), (7078, 88374),
              (7108, 88368), (7123, 88398), (7140, 88403), (7218, 88395), (7265, 88377), (7336, 88324)],
        arrows=[(7100, 88348, 180), (7030, 88420, 90)],
        layers=["photo_1950s", "lidar_ground", "naip_2023_nc", "topo_1975"], shift=CURVE_SHIFT,
        chips=[["old", "photo_1950s", "1950s: the creek loops through the bottom"], ["today", "naip_2023_nc", "2023: highway in the middle, creek under the trees"],
               ["ground", "ground", "The bare ground: one smooth channel around the outside"], ["old2", "topo_1975", "September 26, 1975 (a coarse print)"]],
        note="The dashed line is the old course, traced from the 1930s photo. It is close, not exact. The number sits just south of it, on farm ground."),
    dict(
        id="map-building", name="The building on the 1906 map", kind="Former building site", confidence="Likely",
        text="The 1906 map puts a building on the slope just south of the old curve. "
             "The 1930s photo still shows a small light-colored building here among a few trees, at the end of its own lane. "
             "In the 1950s photo no roof or lane can be made out. A short ramp where the lane left the road is still there.",
        evidence=["A black square, the sign for a building, stands within about 150 feet of here on the 1906 map. That is as close as that map can be trusted.",
                  "The 1930s photo shows a pale roof, its shadow, trees around it, and a lane curving in from the road.",
                  "The laser survey shows the lane’s ramp across the ditch, and a round hollow about 16 feet wide beside the building’s spot. "
                  "The state lists that hollow as a sinkhole."],
        dates=[["1906 map", "Building marked"], ["1930s", "Building and lane visible"], ["1950s", "No roof or lane to be seen"]],
        at=(7142, 88114), view=(7135, 88155), half=95, line=[(7138, 88215), (7138, 88198), (7146, 88182), (7158, 88160), (7163, 88135), (7161, 88108), (7156, 88092)],
        arrows=[(7131, 88104, 45), (7128, 88199, 90)],
        layers=["photo_1930s", "topo_1906", "lidar_trails_50cm", "naip_2023_nc"], shift={"photo_1930s": (2, -3), "photo_1950s": (4, -4)},
        chips=[["old", "photo_1930s", "1930s: a small building and its lane"], ["today", "naip_2023_nc", "2023: trees and pasture"],
               ["ground", "ground", "The bare ground: the ramp and the hollow"], ["old2", "topo_1906", "The 1906 map (wider view)"]],
        wide={"topo_1906": 330}),
    dict(
        id="terrace-farmstead", name="The farmstead under the terraces", kind="Former building site", confidence="Strong evidence",
        text="A whole set of farm buildings stood here, with a yard, shade trees and a curving drive. "
             "It is in every photo from the 1930s to the 1970s and on the 1981 map. By 2008 it was a crop field. "
             "Long curved terraces now cross the hill, one of them right past the old yard.",
        evidence=["Four decades of photos show roofs, trees, a drive from the farm lane and a second lane running west.",
                  "The 1906 map marks a building at the end of a lane within about 350 feet, and the 1981 map still shows buildings.",
                  "The laser survey of 2020 shows smooth farmed ground, with terrace banks 7 to 9 feet high that none of the old photos show."],
        dates=[["1906 map", "A building near here"], ["1930s to 1970s", "Buildings, yard and drive"], ["1981 map", "Buildings still marked"],
               ["By 2008", "Gone, with terraces in place"]],
        at=(8738, 89752), half=125, outline=[(8706, 89812), (8790, 89812), (8800, 89765), (8768, 89735), (8745, 89700), (8695, 89700), (8695, 89760)],
        arrows=[(8738, 89772, 45)],
        layers=["photo_1950s", "photo_1970s", "lidar_ground", "naip_2023_nc"],
        shift={"photo_1930s": (-3, -3), "photo_1950s": (0, -4), "photo_1970s": (6, -6)},
        chips=[["old", "photo_1950s", "1950s: buildings, trees and lanes"], ["today", "naip_2023_nc", "2023: crops and terraces"],
               ["ground", "ground", "The bare ground: terrace banks, no foundations"], ["old2", "photo_1930s", "1930s"]]),
    dict(
        id="two-woods", name="The two woods that vanished", kind="Cleared woodland", confidence="Strong evidence",
        text="Two thick patches of timber once stood in this field, with a track winding between them. "
             "Both are there in the 1950s photo. The 1960s photo seems to catch the clearing just done: pale bare ground, "
             "with a ribbon of brush left along each wet draw. A little brush along those draws is all that is left.",
        evidence=["The 1930s and 1950s photos show both patches, about {area0} and {area1} acres.",
                  "The 1960s photo shows bare ground in almost exactly the same two shapes.",
                  "The 1970s photo and every later one shows field here."],
        dates=[["1930s and 1950s", "Two stands of trees"], ["1960s", "Freshly cleared"], ["1970s to today", "Field"]],
        at=(9120, 89480), half=195,
        outline=[[(8995, 89668), (8995, 89595), (9008, 89545), (9047, 89522), (9084, 89516), (9140, 89525), (9172, 89546), (9196, 89583), (9217, 89615), (9220, 89668)],
                 [(9098, 89431), (9135, 89446), (9166, 89443), (9169, 89415), (9212, 89406), (9215, 89352), (9203, 89305), (9100, 89303), (9053, 89297), (9063, 89352), (9097, 89377)]],
        arrows=[(9080, 89532, 0), (9135, 89425, 180)],
        layers=["photo_1950s", "photo_1960s", "naip_2023_nc", "lidar_ground"],
        shift={"photo_1930s": (-4, 0), "photo_1950s": (0, 0), "photo_1960s": (-6, 14)},
        chips=[["old", "photo_1950s", "1950s: two stands of timber"], ["today", "naip_2023_nc", "2023: field strips"],
               ["ground", "ground", "The bare ground: only the draws remain"], ["old2", "photo_1960s", "1960s: just cleared"]]),
    dict(
        id="growing-quarry", name="The quarry that began as a scratch", kind="Quarry", confidence="Strong evidence",
        text="In the 1930s this was a small white pit above the creek, about 100 feet across. "
             "It grew through the 1950s and 1970s photos into the long double trench you see now. "
             "The rock faces drop about 40 feet on the west side and 60 feet or more on the east.",
        evidence=["Each photo from the 1930s on shows the white, freshly dug rock covering different ground, working north.",
                  "The 1981 map marks a quarry here with crossed picks.",
                  "The laser survey shows two flat floors side by side, the eastern one about 17 feet lower."],
        dates=[["1930s", "A small pit"], ["1950s", "Several times larger, with a stone yard to the south"], ["1970s", "Dug north to the fence line"],
               ["1981 map", "Marked as a quarry"]],
        at=(8255, 87545), view=(8245, 87510), half=165, outline=[(8222, 87638), (8302, 87640), (8312, 87560), (8318, 87480), (8302, 87455), (8272, 87455), (8256, 87500), (8232, 87560)],
        arrows=[(8245, 87470, 90)],
        layers=["photo_1930s", "photo_1950s", "photo_1970s", "lidar_ground", "naip_2023_nc"],
        shift={"photo_1930s": (0, 0), "photo_1950s": (-6, 2), "photo_1970s": (0, -4)},
        chips=[["old", "photo_1930s", "1930s: one small white pit"], ["today", "naip_2023_nc", "2023: trees in the old workings"],
               ["ground", "ground", "The bare ground: two deep trenches"], ["old2", "photo_1950s", "1950s: much larger"]]),
    dict(
        id="old-creek-bend", name="Where the creek once swung wide", kind="Old creek channel", confidence="Likely",
        text="A curved bank about 12 feet high runs through the pasture, well back from the creek. "
             "It looks like the outside of an old creek bend. The creek must have left it long ago, "
             "because every photo since the 1930s shows the water where it is now.",
        evidence=["The laser survey shows a smooth, steep curve with a flat floor at its foot, about 3 feet above today’s creek bed.",
                  "The bank meets the creek at both ends, as an abandoned bend would.",
                  "No photo or map shows water along it, so its age is not known."],
        dates=[["Before the 1930s", "Already dry in the oldest photo"]],
        at=(8217, 87372), view=(8215, 87360), half=95,
        line=[(8243, 87432), (8225, 87415), (8214, 87395), (8212, 87372), (8220, 87345), (8238, 87318), (8258, 87292), (8272, 87270)],
        arrows=[(8234, 87376, 270)],
        layers=["lidar_ground", "lidar_trails_50cm", "photo_1930s", "naip_2023_nc"], shift={"photo_1930s": (0, 0)},
        chips=[["old", "photo_1930s", "1930s: the creek already runs to the west"], ["today", "naip_2023_nc", "2023: open pasture"],
               ["ground", "ground", "The bare ground: a curved bank with a flat floor"]]),
    dict(
        id="valley-field", name="The field on the valley floor", kind="Old field", confidence="Strong evidence",
        text="In the 1930s someone was farming the bottom of this narrow valley. "
             "Two long, pale strips curve between the wooded hillsides, with a narrow waterway between them. "
             "By the 1950s they were grass, and they have been open pasture ever since.",
        evidence=["The 1930s photo shows two strips with crisp edges, lighter than the pasture around them.",
                  "The 1950s photo shows an even pasture in the same place.",
                  "The laser survey shows no plow marks, so the photo is the only record of it."],
        dates=[["1930s", "Two strips, worked or freshly cut"], ["1950s to today", "Pasture"]],
        at=(8080, 89860), half=165,
        outline=[[(8007, 90000), (8036, 90000), (8072, 89930), (8098, 89870), (8128, 89800), (8146, 89740), (8132, 89690), (8108, 89745), (8102, 89800), (8076, 89862), (8038, 89925)],
                 [(7980, 89990), (7996, 89985), (8020, 89915), (8060, 89850), (8088, 89790), (8084, 89730), (8068, 89780), (8045, 89850), (8010, 89920)]],
        arrows=[(8140, 89860, 270)],
        layers=["photo_1930s", "photo_1950s", "naip_2023_nc", "lidar_ground"], shift={"photo_1930s": (0, 6), "photo_1950s": (0, 0)},
        chips=[["old", "photo_1930s", "1930s: two pale strips on the valley floor"], ["today", "naip_2023_nc", "2023: pasture between the woods"],
               ["ground", "ground", "The bare ground: a smooth valley floor"], ["old2", "photo_1950s", "1950s: back to grass"]]),
    dict(
        id="hill-road", name="The hill road in the trees", kind="Old lane", confidence="Likely",
        text="A narrow shelf slants up the east side of the valley, climbing about 125 feet to the upper field. "
             "The recorded route uses it today. A pale line in the 1930s photo, in just the right place, says the lower part was a lane even then. "
             "It probably led from the upper field down to the strips on the valley floor.",
        evidence=["The laser survey shows a level shelf about 15 to 20 feet wide, close to 1,000 feet long, with a steady slope.",
                  "The 1930s photo shows a bright lane along its lower end, on a hillside that was still mostly open.",
                  "By the 1970s trees had covered it from above."],
        dates=[["1930s", "Lower part visible as a lane"], ["1970s", "Under trees"], ["2021", "Part of the recorded route"]],
        at=(8165, 89905), half=165, line=[(8076, 90018), (8086, 90003), (8092, 89975), (8101, 89958), (8121, 89938), (8145, 89920), (8169, 89903), (8206, 89865), (8240, 89825), (8265, 89785), (8272, 89750)],
        arrows=[(8118, 89960, 180), (8222, 89868, 225)],
        layers=["lidar_trails_50cm", "photo_1930s", "naip_2023_nc"], shift={"photo_1930s": (0, 6)},
        chips=[["old", "photo_1930s", "1930s: a bright lane on an open hillside"], ["today", "naip_2023_nc", "2023: hidden by the trees"],
               ["ground", "ground", "The bare ground: a shelf climbing the hill"], ["old2", "photo_1970s", "1970s: closing over"]]),
    dict(
        id="curved-fields", name="The fields that learned to curve", kind="Old field lines", confidence="Strong evidence",
        text="In the 1930s this big field was cut into straight-sided squares by fences. "
             "By the 1950s the squares were gone, and ribbons of different crops curved around the hills instead. "
             "That is contour strip farming, which slows rain so it does not carry the soil away. The field is still farmed in curves.",
        evidence=["The 1930s photo shows a straight north-south fence line, corners and a square field.",
                  "The 1950s photo shows long curved strips from edge to edge. Two trees still mark the old fence line.",
                  "The plow marks in the laser survey of 2020 follow the curves."],
        dates=[["1930s", "Straight fences and square fields"], ["1950s", "Curved strips"], ["Today", "Curved strips"]],
        at=(7085, 87200), view=(7230, 87170), half=300, line=[(7083, 87530), (7085, 87300), (7092, 87150), (7100, 86975), (7104, 86860)],
        arrows=[(7050, 87250, 90)],
        layers=["photo_1930s", "photo_1950s", "naip_2023_nc", "lidar_ground"], shift={},
        chips=[["old", "photo_1930s", "1930s: straight fences"], ["today", "naip_2023_nc", "2023: still farmed in curves"],
               ["ground", "ground", "The bare ground: curved plow marks"], ["old2", "photo_1950s", "1950s: strips on the contour"]]),
    dict(
        id="hill-field", name="A small field on the hill", kind="Old field", confidence="Likely",
        text="This narrow hilltop is grass in every photo, yet the ground says it was once plowed. "
             "The laser survey shows straight plow marks running north and south, and a low lip of soil along the edge where the plow stopped. "
             "It was worked either before the 1930s or in years between the photos.",
        evidence=["The laser survey shows even, straight marks that end at a clear edge above the woods.",
                  "A lip like that builds up where a plow turns along the same edge year after year.",
                  "Photos from the 1930s through 2023 show grass, so no picture of the crop has been found."],
        dates=[["Not known", "Plowed, for some years at least"], ["1930s to today", "Grass in the photos"]],
        at=(7622, 88235), half=150, outline=[(7596, 88395), (7652, 88393), (7657, 88137), (7600, 88137), (7578, 88150), (7574, 88172), (7590, 88215), (7606, 88245), (7600, 88300)],
        arrows=[(7568, 88196, 90)],
        layers=["lidar_trails_50cm", "photo_1930s", "naip_2023_nc"], shift={"photo_1930s": (0, 0), "photo_1960s": (4, -10)},
        chips=[["old", "photo_1930s", "1930s: grass (the black line is a seam between photos)"], ["today", "naip_2023_nc", "2023: grass and scattered trees"],
               ["ground", "ground", "The bare ground: plow marks and a field edge"]]),
    dict(
        id="lost-hollow", name="The hollow that is no longer there", kind="Possibly filled hollow", confidence="Possible",
        text="From the 1930s to the 1970s a clump of trees stood alone in the middle of this field, the way trees do where a sinkhole keeps the plow away. "
             "The state’s sinkhole list has one here. "
             "Today there are no trees and the ground is smooth. It may have been filled, or it may have been shallow to begin with.",
        evidence=["All four sets of old photos show the clump of trees in the same place.",
                  "The state inventory outlines a sinkhole about {hollow} feet across at this spot.",
                  "The laser survey of 2020 measures no hollow there, and the 2023 photo shows an unbroken crop."],
        dates=[["1930s to 1970s", "A lone clump of trees"], ["By 2008", "Trees gone"], ["2020", "Smooth ground"]],
        at=(8378, 87905), half=110, arrows=[(8364, 87892, 45)],
        layers=["photo_1930s", "photo_1970s", "lidar_trails_50cm", "naip_2023_nc"], shift={},
        chips=[["old", "photo_1930s", "1930s: a lone clump of trees"], ["today", "naip_2023_nc", "2023: crop"],
               ["ground", "ground", "The bare ground: no hollow left"], ["old2", "photo_1970s", "1970s: still there"]]),
]
