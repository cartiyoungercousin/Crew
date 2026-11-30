"""Game Nook: a bevelled rug, a TV cabinet (CC0 Furniture Kit part, repainted) with a glowing TV (its own `screen`
node) and a console, a pink sofa (kit part) with two cushions, a throw blanket and a game controller on the seat, a glass
coffee table (kit part) with a mug and a second pad, and a floor lamp that glows warm, by the wall beside the TV (it stood at the
sofa's end, in the way past the nook). The sofa faces -z toward the TV; the nook's front (+z) is behind the sofa, and half a
metre between the table and the sofa leaves room for the legs of whoever sits there.

Parts from the Kenney Furniture Kit (CC0): cabinetTelevision, loungeDesignSofa, tableCoffeeGlass. Everything else is
original geometry; the arrangement is Crew's.
Node: screen (emissive). Anchors: activity_p1/p2/p3 (sofa seats), activity_controller (the pad on the cushion), screen.
Materials (12): rug, wood, night, screen, white, sofa, metal, glass, butter, periwinkle, coral, lampGlow.
"""
import props


def build(b):
    b.mat("rug", "rugTeal")
    b.mat("wood", "deskTop")
    b.mat("night", "night")
    b.mat("screen", "#A5C8FF", emissive="#A5C8FF")
    b.mat("white", "paper")
    b.mat("sofa", "rose")
    b.mat("metal", "metalMedium")
    b.mat("glass", "#CFE9F7")
    b.mat("butter", "butter")
    b.mat("periwinkle", "periwinkle")
    b.mat("coral", "coral")
    b.mat("lampGlow", "#FFE3AE", emissive="#FFE3AE")

    b.group("rug")
    b.box((2.4, 0.02, 2.0), (0, 0.01, -0.1), "rug", bevel=0.007)
    for sz in (-1, 1):
        b.plate((2.2, 0.05), (0, 0.0212, -0.1 + sz * 0.875), "white", facing="+y")
    for sx in (-1, 1):
        b.plate((0.05, 1.7), (sx * 1.075, 0.0212, -0.1), "white", facing="+y")

    b.group("tv cabinet")
    zt = -1.0
    b.kenney("furniture", "cabinetTelevision", (0, 0, zt), {"wood": ("wood", "deskTop")}, fit={"w": 1.5})
    top = 0.58
    b.group("tv")
    b.box((0.34, 0.02, 0.17), (-0.1, top + 0.01, zt), "night", bevel=0.005)  # foot
    b.box((0.07, 0.1, 0.03), (-0.1, top + 0.07, zt), "night", bevel=0.005)  # neck
    b.box((1.0, 0.6, 0.045), (-0.1, top + 0.42, zt), "night", bevel=0.012)  # frame
    b.plate((0.92, 0.52), (-0.1, top + 0.42, zt + 0.0235), "screen", node="screen")
    b.anchor("screen", -0.1, top + 0.42, zt + 0.0235, 0, w=0.92, h=0.52)
    b.group("console")
    b.box((0.3, 0.05, 0.2), (0.54, top + 0.025, zt), "white", bevel=0.008)
    b.box((0.24, 0.008, 0.02), (0.54, top + 0.052, zt + 0.07), "butter")
    b.box((0.004, 0.03, 0.15), (0.69, top + 0.02, zt), "night")

    b.group("sofa")
    zs = 0.85
    b.kenney(
        "furniture",
        "loungeDesignSofa",
        (0, 0, zs),
        {"carpetBlue": ("sofa", "rose"), "metal": ("metal", "metalMedium")},
        fit={"w": 1.9},
        yaw=180,
    )
    seat_y = 0.4
    b.group("sofa extras")
    props.pillow(b, (-0.66, seat_y + 0.12, 1.03), (0.34, 0.3, 0.1), "butter", yaw=-8, pitch=-14)
    props.pillow(b, (-0.38, seat_y + 0.11, 1.05), (0.3, 0.28, 0.1), "periwinkle", yaw=14, pitch=-12)
    props.blanket(b, (0.5, seat_y - 0.01, 0.76), 0.5, 0.44, "coral", stripe="white", yaw=-8, drop=0.26)
    props.controller(b, (0.12, seat_y, 0.66), {"body": "night", "stick": "white", "b1": "coral", "b2": "butter", "b3": "periwinkle", "b4": "white"}, yaw=24, k=1.7)
    b.anchor("activity_controller", 0.18, seat_y + 0.03, 0.68, 24)

    b.group("coffee table")
    zc = -0.27
    b.kenney(
        "furniture",
        "tableCoffeeGlass",
        (0, 0, zc),
        {"metal": ("metal", "metalMedium"), "glass": ("glass", "#CFE9F7")},
        fit={"w": 0.9, "d": 0.46, "h": 0.414},
    )
    ty = 0.414
    props.mug(b, (0.14, ty, zc - 0.06), {"mug": "coral", "coffee": "night"}, yaw=30)
    props.controller(b, (-0.12, ty + 0.002, zc + 0.08), {"body": "white", "stick": "night", "b1": "butter", "b2": "coral", "b3": "periwinkle", "b4": "white"}, yaw=-30, k=1.5)

    b.group("lamp")
    props.floor_lamp(b, (-1.0, 0, -1.0), 1.45, {"base": "wood", "pole": "wood", "shade": "lampGlow"})

    b.anchor("activity_p1", -0.55, seat_y, 0.72, 180)
    b.anchor("activity_p2", 0.0, seat_y, 0.72, 180)
    b.anchor("activity_p3", 0.55, seat_y, 0.72, 180)
