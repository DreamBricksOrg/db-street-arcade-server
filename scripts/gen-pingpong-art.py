# Gera a arte do ping-pong pela API do Higgsfield (uso único; não faz parte do runtime).
# Uso: python scripts/gen-pingpong-art.py   (precisa de `pip install higgsfield-client` e HF_KEY no ambiente)
import urllib.request, higgsfield_client
PROMPT = ("Sprite sheet of one cute original cartoon avatar, flat cel-shaded video-game style, simple rounded shapes, "
  "big head, solid flat colors, thick outline, matte, no gloss, no realistic lighting, red polo shirt, playing table tennis, "
  "four poses side by side in one row on a plain pure white background: ready stance, forehand swing, backhand swing, "
  "celebrating with a raised arm. Holding a red ping-pong paddle. Full body, evenly spaced, no text.")
r = higgsfield_client.subscribe("higgsfield-ai/soul/v2/standard", arguments={"prompt": PROMPT})
urllib.request.urlretrieve(r["images"][0]["url"], "games/pingpong/public/assets/avatar-sheet.png")
print("ok")
