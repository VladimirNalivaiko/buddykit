# Usage: python -I scripts/make-og.py . (needs: pip install playwright && playwright install chromium)
# Renders the X/OG preview cards (1200x630) for buddykit with the site's own fonts.
import sys, pathlib
from playwright.sync_api import sync_playwright
repo = pathlib.Path(sys.argv[1])
fonts = repo / 'node_modules/@fontsource'
import base64
ff = lambda p: 'data:font/woff2;base64,' + base64.b64encode((fonts / p).resolve().read_bytes()).decode()
css = f"""
@font-face{{font-family:A;font-weight:900;src:url({ff('archivo/files/archivo-latin-900-normal.woff2')})}}
@font-face{{font-family:I;font-weight:400 800;src:url({ff('../@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')})}}
@font-face{{font-family:M;font-weight:500;src:url({ff('jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2')})}}
*{{box-sizing:border-box;margin:0}}
body{{width:1200px;height:630px;background:#FFFFFF;color:#140A20;font-family:I}}
.f{{position:absolute;inset:28px;border:4px solid #140A20;border-radius:14px;box-shadow:10px 10px 0 #140A20;padding:44px 52px;display:flex;flex-direction:column;justify-content:space-between;width:1132px;height:562px}}
.top{{display:flex;justify-content:space-between;align-items:center;font:500 22px M;color:#6B5A85}}
.logo{{font:900 34px A;color:#140A20;letter-spacing:-.02em}} .logo span{{color:#6B5A85}}
h1{{font:900 92px/0.95 A;letter-spacing:-.035em;text-transform:uppercase}}
.hot{{display:inline-block;margin-top:10px;padding:2px 20px 10px;background:#D10F72;color:#fff;border:4px solid #140A20;box-shadow:8px 8px 0 #140A20;transform:rotate(-1.5deg)}}
.bot{{display:flex;justify-content:space-between;align-items:flex-end;font-size:26px}}
.bot b{{font-weight:800}}
.chips{{display:flex;gap:10px;flex-wrap:wrap;max-width:760px}}
.chip{{font:500 20px M;border:3px solid #140A20;border-radius:7px;padding:5px 12px;background:#F4EEFA}}
.cat{{display:inline-block;font:800 22px I;background:#FFE68A;border:3px solid #140A20;border-radius:7px;padding:4px 12px;margin-bottom:18px}}
"""
cards = {
 'default': """<div class=f><div class=top><div class=logo>BUDDYKIT<span>/</span></div><div>runs in your browser</div></div>
  <h1>Small tools for agent<br><span class=hot>builders.</span></h1>
  <div class=bot><div>buddykit.dev</div><div>by <b>@dyorbuddy</b></div></div></div>""",
 'cost-per-task': """<div class=f><div class=top><div class=logo>BUDDYKIT<span>/</span></div><div>prices from models.dev</div></div>
  <div><div class=cat>Cost &amp; tokens</div><h1 style="font-size:86px">What does<br>one request <span class=hot>cost?</span></h1></div>
  <div class=bot><div class=chips><span class=chip>Claude</span><span class=chip>GPT</span><span class=chip>Gemini</span><span class=chip>Grok</span><span class=chip>DeepSeek</span><span class=chip>Mistral</span></div><div>by <b>@dyorbuddy</b></div></div></div>""",
}

def tool_card(top, cat, fill, line, hot, chips, size=86):
    chip_html = ''.join(f'<span class=chip>{c}</span>' for c in chips)
    return f"""<div class=f><div class=top><div class=logo>BUDDYKIT<span>/</span></div><div>{top}</div></div>
  <div><div class=cat style="background:{fill}">{cat}</div><h1 style="font-size:{size}px">{line} <span class=hot>{hot}</span></h1></div>
  <div class=bot><div class=chips>{chip_html}</div><div>by <b>@dyorbuddy</b></div></div></div>"""

CYAN, LILAC, YELLOW = '#C9F3F5', '#E4D7FF', '#FFE68A'
cards.update({
 'secret-scrubber': tool_card('works offline', 'Logs &amp; privacy', CYAN, 'Share the log,<br>not the', 'keys.', ['API keys', 'tokens', 'emails', 'IPs', 'restore'], 92),
 'claude-code-spend': tool_card('your files stay local', 'Logs &amp; privacy', CYAN, 'What did Claude<br>Code really', 'cost?', ['by day', 'by project', 'by model', 'cache saved'], 86),
 'cache-planner': tool_card('Anthropic · OpenAI · Gemini · DeepSeek', 'Cost &amp; tokens', YELLOW, 'Stop paying twice<br>for the same', 'prompt.', ['breakpoints', 'TTL', 'cache breakers', '$/month'], 80),
 'mcp-config': tool_card('one form, five clients', 'Schemas &amp; configs', LILAC, 'One MCP server.<br>Five', 'configs.', ['Claude Code', 'Claude Desktop', 'Cursor', 'VS Code', 'Codex'], 92),
 'free': tool_card('checked against official pages', 'Free AI for builders', YELLOW, 'Build with AI<br>for', '$0.', ['free API tiers', 'free models', 'credit programs'], 104),
 'strict-schema': tool_card('OpenAI · Anthropic · Gemini', 'Schemas &amp; configs', LILAC, 'Will strict mode<br>accept your', 'schema?', ['errors', 'ignored keywords', 'auto-fix'], 84),
})
out = repo / 'public/og'; out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width':1200,'height':630})
    for name, body in cards.items():
        pg.set_content(f'<html><head><style>{css}</style></head><body>{body}</body></html>')
        pg.evaluate('document.fonts.ready'); pg.wait_for_timeout(300)
        pg.screenshot(path=str(out / f'{name}.png')); print('wrote', name)
    b.close()
