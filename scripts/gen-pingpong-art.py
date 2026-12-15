# Gera a arte do ping-pong pela API do Higgsfield (uso único; não faz parte do runtime).
#   python scripts/gen-pingpong-art.py gen <pasta-bruta> [nome ...]   # baixa as imagens (pip install higgsfield-client; HF_KEY no ambiente)
#   python scripts/gen-pingpong-art.py process <pasta-bruta>          # recorta as poses e grava em games/pingpong/public/assets (Pillow)
# Cada folha traz 4 poses lado a lado em fundo branco: pronto, forehand, backhand, comemorando.
import sys, urllib.request

STYLE = ("Nintendo Wii Sports Resort Mii character, glossy smooth plastic toy look, oversized round head, "
  "simple black dot eyes, small simple smile, tiny nose, small body with short arms and legs, round mitten hands, "
  "bright saturated colors, soft clean studio lighting, 3D render, ")
SHEET = (STYLE + "character turnaround sheet: the SAME character shown four times side by side in one row, evenly spaced, "
  "with wide empty white gaps between them so arms and paddles never touch the neighbour, full body from head to shoes, {view}, plain pure white background, no floor, no shadow, no text. "
  "The character is {who}, holding a red table tennis paddle in the right hand. "
  "Poses from left to right: 1) ready stance, knees bent, paddle held in front of the belly; "
  "2) forehand swing, paddle swung out to the character's right side; "
  "3) backhand swing, paddle across the body to the character's left side; "
  "4) celebrating, jumping with both arms raised.")
# Jogador local (perto da câmera), de costas: uma figura por imagem (a folha de 4 poses de costas sai embolada).
BACK = (STYLE + "ONE single character only, full body from head to shoes, centered, seen strictly from BEHIND "
  "(rear view, the camera is behind the character's back, slightly above): we see the back of the big round head with "
  "short blond bob hair and the back of the red short-sleeve shirt, navy blue shorts, white sneakers; the face is not visible. "
  "{pose} Plain pure white background, no floor, no shadow, no text.")
JOBS = {
  "near-ready": BACK.format(pose="Ready stance, knees slightly bent, holding a red table tennis paddle in the right hand, "
                                 "the paddle sticks out to the right of the body at waist height."),
  # forehand/backhand de costas também foram gerados, mas saíram com luvas/cabelo diferentes: o jogo usa só o
  # "pronto" e faz o golpe girando/espelhando o sprite (render.js).
  # oponente (do outro lado da mesa): de frente
  "far": SHEET.format(view="seen from the front, facing the camera",
                      who="a boy with short brown hair, bright yellow short-sleeve shirt, white shorts, white sneakers"),
  "scene": ("Nintendo Wii Sports Resort style 3D render, sunny tropical resort, wide view from a high camera: in the foreground "
            "a large empty circle of bright green lawn with a checkerboard mowing pattern of light and dark green squares, "
            "the lawn circle is bordered by a light sandstone paving ring, behind it a turquoise swimming pool with metal "
            "ladders, white striped deck chairs and a parasol on the far side, palm trees and blue sky. "
            "No people, no table, no net, no text. Clean saturated colors, soft lighting."),
}

def gen(out, names):
    import higgsfield_client
    for name in names or JOBS:
        args = {"prompt": JOBS[name]}
        if name == "scene": args["aspect_ratio"] = "16:9"
        r = higgsfield_client.subscribe("higgsfield-ai/soul/v2/standard", arguments=args)
        urllib.request.urlretrieve(r["images"][0]["url"], f"{out}/{name}.png")
        print("ok", name, flush=True)

CELL_W, CELL_H = 256, 320          # cada pose ocupa uma célula; os pés ficam no fundo, centralizados
OUT = "games/pingpong/public/assets"

def cutout(img):
    """Fundo branco ligado à borda → transparente (o branco DENTRO da figura, como tênis, fica)."""
    from PIL import Image, ImageDraw, ImageFilter
    rgb = img.convert("RGB")
    pad = Image.new("RGB", (rgb.width + 2, rgb.height + 2), (255, 255, 255)); pad.paste(rgb, (1, 1))
    ImageDraw.floodfill(pad, (0, 0), (255, 0, 255), thresh=28)
    bg = pad.crop((1, 1, rgb.width + 1, rgb.height + 1))
    alpha = Image.new("L", rgb.size, 255)
    a, p = alpha.load(), bg.load()
    for y in range(rgb.height):
        for x in range(rgb.width):
            if p[x, y] == (255, 0, 255): a[x, y] = 0
    alpha = alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1))   # tira o halo claro
    out = rgb.convert("RGBA"); out.putalpha(alpha)
    return out

def figures(rgba, n):
    """As n maiores figuras (componentes conexos do alfa, numa grade 1/4); pedaços soltos vão para a mais próxima."""
    w, h = rgba.width // 4, rgba.height // 4
    m = rgba.split()[3].resize((w, h)).load()
    lab = [[0] * w for _ in range(h)]
    comps = []
    for y0 in range(h):
        for x0 in range(w):
            if m[x0, y0] < 128 or lab[y0][x0]: continue
            comps.append([]); i = len(comps); lab[y0][x0] = i; stack = [(x0, y0)]
            while stack:
                x, y = stack.pop(); comps[-1].append((x, y))
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                    if 0 <= nx < w and 0 <= ny < h and m[nx, ny] >= 128 and not lab[ny][nx]:
                        lab[ny][nx] = i; stack.append((nx, ny))
    big = sorted(range(len(comps)), key=lambda i: -len(comps[i]))[:n]
    cx = {i: sum(x for x, _ in comps[i]) / len(comps[i]) for i in range(len(comps))}
    owner = {i: (i if i in big else min(big, key=lambda b: abs(cx[b] - cx[i]))) for i in range(len(comps))}
    from PIL import Image
    out = []
    for b in sorted(big, key=lambda i: cx[i]):
        mask = Image.new("L", (w, h), 0); mp = mask.load()
        for i in range(len(comps)):
            if owner[i] == b:
                for x, y in comps[i]: mp[x, y] = 255
        mask = mask.resize(rgba.size, Image.NEAREST)
        from PIL import ImageChops, ImageFilter
        mask = mask.filter(ImageFilter.MaxFilter(9))                    # a grade 1/4 come a borda: dilata antes de cruzar
        fig = rgba.copy(); fig.putalpha(ImageChops.multiply(rgba.split()[3], mask))
        out.append(fig.crop(fig.getbbox()))
    return out

def process(raw):
    from PIL import Image
    # oponente: folha de 4 poses (pronto, forehand, backhand, comemorando), mesma escala, pés no fundo da célula
    figs = figures(cutout(Image.open(f"{raw}/far.png")), 4)
    k = min(CELL_H / max(f.height for f in figs), CELL_W / max(f.width for f in figs))
    sheet = Image.new("RGBA", (CELL_W * 4, CELL_H), (0, 0, 0, 0))
    for i, f in enumerate(figs):
        f = f.resize((round(f.width * k), round(f.height * k)), Image.LANCZOS)
        sheet.alpha_composite(f, (i * CELL_W + (CELL_W - f.width) // 2, CELL_H - f.height))
    sheet.save(f"{OUT}/player-far.png", optimize=True)
    # jogador local, de costas: uma pose só
    near = cutout(Image.open(f"{raw}/near-ready.png")); near = near.crop(near.getbbox())
    near.resize((round(near.width * 400 / near.height), 400), Image.LANCZOS).save(f"{OUT}/player-near.png", optimize=True)
    scene = Image.open(f"{raw}/scene.png").convert("RGB")
    scene.resize((1280, round(1280 * scene.height / scene.width)), Image.LANCZOS).save(f"{OUT}/scene.jpg", quality=82)

if __name__ == "__main__":
    {"gen": lambda: gen(sys.argv[2], sys.argv[3:]), "process": lambda: process(sys.argv[2])}[sys.argv[1]]()
