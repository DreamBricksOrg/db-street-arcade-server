# Gera a arte 3D do ping-pong pela API do Higgsfield (uso único; não faz parte do runtime).
# Uso: python scripts/gen-pingpong-art.py [nome ...]   (precisa de `pip install higgsfield-client` e HF_KEY no ambiente)
import sys, urllib.request, higgsfield_client

STYLE = "3D CGI render, Pixar-style, soft studio lighting, smooth shaded, vibrant colors, high quality, "
SHEET = (STYLE + "sprite sheet of one cute original cartoon {color}-shirt character with a big head playing table tennis, "
  "four poses side by side in one row on a plain pure white background: ready stance, forehand swing, backhand swing, "
  "celebrating with a raised arm. Holding a {color} ping-pong paddle. Full body, evenly spaced, no text.")
JOBS = {
  "avatar-3d-red":  SHEET.format(color="red"),
  "avatar-3d-blue": SHEET.format(color="blue"),
  "arena":  STYLE + "wide empty table tennis arena interior seen from the player's end, wooden floor, soft spotlights, blurred crowd silhouettes in the background, no table, no people, no text, 16:9",
  "table":  STYLE + "a single blue table tennis table with white lines and a net, seen from behind one end in perspective, centered, isolated on a plain pure white background, no people, no text",
}
for name in (sys.argv[1:] or JOBS):
    r = higgsfield_client.subscribe("higgsfield-ai/soul/v2/standard", arguments={"prompt": JOBS[name]})
    urllib.request.urlretrieve(r["images"][0]["url"], f"games/pingpong/public/assets/{name}.png")
    print("ok", name, flush=True)
