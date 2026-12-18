#!/usr/bin/env python3
"""自動掃描 GitHub 帳號下的所有專案網站（有 index.html 的 Pages 專案），
抓取標題、描述、語言與更新時間，產生總站 index.html。

慣例：
- 專案根目錄有 index.html 且 Pages 已啟用 → 視為「網站專案」，自動收錄。
- fork 的專案不收錄。
- repo topic 加 `no-hub` → 隱藏；加 `study` 或 `tool` → 強制分類。
- 可用 overrides.json（放在總站 repo 根目錄）個別覆寫 title / description / icon / category。
"""
from __future__ import annotations

import concurrent.futures as cf
import datetime as dt
import html
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import timezone, timedelta

USER = os.environ.get("HUB_USER", "yuchen0614")
HUB_REPO = os.environ.get("HUB_REPO", f"{USER}.github.io")
TOKEN = os.environ.get("GITHUB_TOKEN", "")
API = "https://api.github.com"
PAGES_ROOT = f"https://{USER.lower()}.github.io"
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
TPE = timezone(timedelta(hours=8))

UA = "Mozilla/5.0 (compatible; HubBuilder/1.0)"

ICONS = [
    (r"ode|differential|微分方程", "📐"),
    (r"em-ch|electrostat|電磁", "⚡"),
    (r"crypto|加密|sentinel|dca|coin", "📈"),
    (r"csharp|c#|程式", "💻"),
    (r"color|色彩|cie", "🎨"),
    (r"math|工數|數學", "🧮"),
    (r"physic|物理", "⚛️"),
    (r"guitar|吉他|music|音樂", "🎸"),
    (r"h2|hydrogen|氫|solid", "🔋"),
]
STUDY_RE = re.compile(
    r"study|exam|midterm|final|notes|review|quiz|lecture|homework|course|"
    r"複習|期中考|期末|筆記|題庫|衝刺|總複習",
    re.I,
)


def api_get(path: str):
    req = urllib.request.Request(
        API + path,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": UA,
            **({"Authorization": f"Bearer {TOKEN}"} if TOKEN else {}),
        },
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def has_index(repo: str) -> bool:
    try:
        api_get(f"/repos/{USER}/{repo}/contents/index.html")
        return True
    except urllib.error.HTTPError:
        return False


def fetch_page_meta(url: str) -> dict:
    """從已部署的網站抓 <title> / meta description，讓總站顯示真正的大標題。"""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=15) as r:
            text = r.read(300_000).decode("utf-8", "ignore")
    except Exception:
        return {}

    def clean(s: str) -> str:
        return re.sub(r"\s+", " ", html.unescape(s)).strip()

    def meta(pattern: str):
        m = re.search(pattern, text, re.I | re.S)
        return clean(m.group(1)) if m else ""

    title = meta(r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)')
    if not title:
        title = meta(r"<title[^>]*>(.*?)</title>")
    desc = meta(r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']+)')
    if not desc:
        desc = meta(r'<meta[^>]+property=["\']og:description["\'][^>]+content=["\']([^"\']+)')
    if not desc:
        desc = meta(r'<meta[^>]+name=["\']description["\'][^>]*?content=["\']([^"\']+)')
    return {"title": title, "desc": desc}


def pick_icon(repo: str, title: str) -> str:
    blob = f"{repo} {title}".lower()
    for pat, icon in ICONS:
        if re.search(pat, blob):
            return icon
    return "🌐"


def clean_desc(text: str, limit: int = 150) -> str:
    if not text:
        return ""
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > limit:
        text = text[: limit - 1].rstrip() + "…"
    return text


def build_data():
    overrides = {}
    ov_path = os.path.join(ROOT, "overrides.json")
    if os.path.exists(ov_path):
        with open(ov_path, encoding="utf-8") as f:
            overrides = json.load(f)

    repos = []
    page = 1
    while True:
        batch = api_get(f"/users/{USER}/repos?per_page=100&page={page}&sort=pushed")
        if not batch:
            break
        repos.extend(batch)
        if len(batch) < 100:
            break
        page += 1

    candidates = []
    for r in repos:
        name = r["name"]
        if r.get("fork"):
            continue
        if name == HUB_REPO:
            continue
        topics = [t.lower() for t in (r.get("topics") or [])]
        if "no-hub" in topics:
            continue
        candidates.append(r)

    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        flags = list(ex.map(lambda r: has_index(r["name"]), candidates))

    sites = [r for r, ok in zip(candidates, flags) if ok]

    def enrich(r):
        name = r["name"]
        ov = overrides.get(name, {})
        topics = [t.lower() for t in (r.get("topics") or [])]
        meta = fetch_page_meta(f"{PAGES_ROOT}/{name}/")
        title = ov.get("title") or meta.get("title") or name
        desc = ov.get("desc") or meta.get("desc") or r.get("description") or ""
        if topics and r.get("topics"):
            tag_txt = " ".join(r.get("topics") or [])
            if "study" not in topics and "tool" not in topics:
                cat = "study" if STUDY_RE.search(f"{name} {title}") else "tool"
            else:
                cat = "study" if "study" in topics else "tool"
        else:
            cat = "study" if STUDY_RE.search(f"{name} {title}") else "tool"
        cat = ov.get("category") or cat
        return {
            "repo": name,
            "url": f"{PAGES_ROOT}/{name}/",
            "title": title,
            "desc": clean_desc(desc),
            "icon": ov.get("icon") or pick_icon(name, title),
            "category": cat,
            "language": r.get("language") or "",
            "topics": [t for t in (r.get("topics") or []) if t.lower() not in ("no-hub", "study", "tool")][:4],
            "pushed": r.get("pushed_at") or "",
            "stars": r.get("stargazers_count") or 0,
        }

    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        items = list(ex.map(enrich, sites))

    for it in items:
        it["pushed_ts"] = it["pushed"] or ""
        try:
            it["pushed_fmt"] = dt.datetime.fromisoformat(it["pushed"].replace("Z", "+00:00")).astimezone(TPE).strftime("%Y/%m/%d")
        except Exception:
            it["pushed_fmt"] = ""
    items.sort(key=lambda x: x["pushed"], reverse=True)
    return items


def esc(s: str) -> str:
    return html.escape(s or "", quote=True)


def render(items) -> str:
    now = dt.datetime.now(TPE).strftime("%Y/%m/%d %H:%M")
    groups = [("study", "課程複習", "考試衝刺、互動筆記與題庫"), ("tool", "工具與實驗", "計算、監測與模型實驗室")]
    count = {k: sum(1 for i in items if i["category"] == k) for k, _, _ in groups}

    cards_by_cat = {}
    for key, _, _ in groups:
        cards = []
        for it in items:
            if it["category"] != key:
                continue
            tags = "".join(f'<span class="tag">{esc(t)}</span>' for t in it["topics"])
            lang = f'<span class="dot"></span>{esc(it["language"])}' if it["language"] else ""
            cards.append(f"""
        <a class="card" href="{esc(it['url'])}" target="_blank" rel="noopener" data-search="{esc((it['title'] + ' ' + it['repo'] + ' ' + it['desc'] + ' ' + ' '.join(it['topics'])).lower())}">
          <div class="card-top">
            <span class="icon">{esc(it['icon'])}</span>
            <span class="arrow">↗</span>
          </div>
          <h3>{esc(it['title'])}</h3>
          <p>{esc(it['desc']) or '（尚無描述）'}</p>
          <div class="tags">{tags}</div>
          <div class="meta">
            <span class="repo">{esc(it['repo'])}</span>
            <span class="right">{lang}<span class="date">更新 {esc(it['pushed_fmt'])}</span></span>
          </div>
        </a>""")
        cards_by_cat[key] = "\n".join(cards) or '<p class="empty">目前沒有專案</p>'

    sections = []
    for key, label, sub in groups:
        sections.append(f"""
    <section class="group" data-group="{key}">
      <div class="group-head">
        <div>
          <h2>{label} <span class="count">{count[key]}</span></h2>
          <p>{sub}</p>
        </div>
      </div>
      <div class="grid" id="grid-{key}">{cards_by_cat[key]}
      </div>
    </section>""")

    return f"""<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Yuchen 的專案總站：所有課程複習網站與工具實驗室的入口。">
<title>專案總站 · yuchen0614</title>
<style>
  :root {{
    --bg: #f6f7f9;
    --bg-soft: #ffffff;
    --fg: #14181f;
    --muted: #5c6675;
    --line: #e3e7ec;
    --accent: #2f6fed;
    --accent-soft: #e9f0ff;
    --shadow: 0 1px 2px rgba(16,24,40,.04), 0 8px 24px rgba(16,24,40,.06);
    --radius: 18px;
  }}
  @media (prefers-color-scheme: dark) {{
    :root {{
      --bg: #0d1117;
      --bg-soft: #151b23;
      --fg: #e8edf3;
      --muted: #8b98a9;
      --line: #232b36;
      --accent: #6ea0ff;
      --accent-soft: #182440;
      --shadow: 0 1px 2px rgba(0,0,0,.3), 0 10px 30px rgba(0,0,0,.35);
    }}
  }}
  * {{ box-sizing: border-box; }}
  html, body {{ margin: 0; }}
  body {{
    background: var(--bg);
    color: var(--fg);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif;
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
  }}
  .wrap {{ max-width: 1120px; margin: 0 auto; padding: 0 24px 72px; }}
  header.hero {{
    padding: 64px 0 28px;
  }}
  .eyebrow {{
    display: inline-flex; align-items: center; gap: 8px;
    font-size: 13px; font-weight: 600; letter-spacing: .04em;
    color: var(--accent); background: var(--accent-soft);
    padding: 5px 12px; border-radius: 999px;
  }}
  .eyebrow .pulse {{
    width: 7px; height: 7px; border-radius: 50%; background: var(--accent);
    box-shadow: 0 0 0 0 var(--accent); animation: pulse 2.2s infinite;
  }}
  @keyframes pulse {{
    0% {{ box-shadow: 0 0 0 0 rgba(47,111,237,.45); }}
    70% {{ box-shadow: 0 0 0 8px rgba(47,111,237,0); }}
    100% {{ box-shadow: 0 0 0 0 rgba(47,111,237,0); }}
  }}
  h1 {{
    font-size: clamp(30px, 5vw, 46px); line-height: 1.2; margin: 18px 0 10px;
    letter-spacing: -.02em;
  }}
  .lede {{ color: var(--muted); font-size: 16px; max-width: 62ch; margin: 0; }}
  .stats {{ display: flex; flex-wrap: wrap; gap: 28px; margin-top: 22px; font-size: 14px; color: var(--muted); }}
  .stats b {{ color: var(--fg); font-size: 20px; margin-right: 4px; }}
  .toolbar {{
    display: flex; gap: 12px; align-items: center; flex-wrap: wrap;
    margin: 26px 0 8px;
  }}
  .search {{
    flex: 1; min-width: 220px; position: relative;
  }}
  .search input {{
    width: 100%; padding: 12px 14px 12px 40px; border-radius: 12px;
    border: 1px solid var(--line); background: var(--bg-soft); color: var(--fg);
    font-size: 14px; outline: none; transition: border-color .15s, box-shadow .15s;
  }}
  .search input:focus {{ border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }}
  .search svg {{ position: absolute; left: 13px; top: 50%; transform: translateY(-50%); width: 16px; height: 16px; opacity: .5; }}
  .gh-link {{
    display: inline-flex; align-items: center; gap: 8px; padding: 11px 16px;
    border-radius: 12px; border: 1px solid var(--line); background: var(--bg-soft);
    color: var(--fg); text-decoration: none; font-size: 14px; font-weight: 600;
    transition: border-color .15s, transform .15s;
  }}
  .gh-link:hover {{ border-color: var(--accent); transform: translateY(-1px); }}
  .group {{ margin-top: 38px; }}
  .group-head {{ display: flex; align-items: end; justify-content: space-between; margin-bottom: 14px; }}
  .group-head h2 {{ font-size: 20px; margin: 0; letter-spacing: -.01em; }}
  .group-head .count {{
    font-size: 12px; font-weight: 700; color: var(--accent); background: var(--accent-soft);
    padding: 2px 8px; border-radius: 999px; vertical-align: 2px; margin-left: 6px;
  }}
  .group-head p {{ margin: 3px 0 0; color: var(--muted); font-size: 13px; }}
  .grid {{
    display: grid; gap: 16px;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  }}
  .card {{
    display: flex; flex-direction: column; gap: 8px;
    background: var(--bg-soft); border: 1px solid var(--line); border-radius: var(--radius);
    padding: 20px; text-decoration: none; color: inherit; box-shadow: var(--shadow);
    transition: transform .18s ease, border-color .18s ease, box-shadow .18s ease;
    position: relative; overflow: hidden;
  }}
  .card::after {{
    content: ""; position: absolute; inset: 0 0 auto 0; height: 3px;
    background: linear-gradient(90deg, var(--accent), transparent);
    opacity: 0; transition: opacity .18s;
  }}
  .card:hover {{ transform: translateY(-3px); border-color: var(--accent); }}
  .card:hover::after {{ opacity: 1; }}
  .card-top {{ display: flex; justify-content: space-between; align-items: center; }}
  .icon {{
    width: 44px; height: 44px; display: grid; place-items: center; font-size: 22px;
    border-radius: 12px; background: var(--accent-soft);
  }}
  .arrow {{ color: var(--muted); font-size: 18px; transition: transform .18s, color .18s; }}
  .card:hover .arrow {{ transform: translate(2px, -2px); color: var(--accent); }}
  .card h3 {{ margin: 6px 0 0; font-size: 17px; line-height: 1.4; letter-spacing: -.005em; }}
  .card p {{ margin: 0; color: var(--muted); font-size: 13.5px; flex: 1;
    display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }}
  .tags {{ display: flex; flex-wrap: wrap; gap: 6px; min-height: 0; }}
  .tag {{
    font-size: 11px; color: var(--muted); border: 1px solid var(--line);
    padding: 1px 7px; border-radius: 999px;
  }}
  .meta {{
    display: flex; justify-content: space-between; align-items: center; gap: 8px;
    margin-top: 6px; padding-top: 12px; border-top: 1px solid var(--line);
    font-size: 11.5px; color: var(--muted);
  }}
  .meta .repo {{ font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; opacity: .85;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }}
  .meta .right {{ display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; }}
  .dot {{ width: 7px; height: 7px; border-radius: 50%; background: var(--accent); display: inline-block; margin-right: 4px; }}
  .empty {{ color: var(--muted); font-size: 14px; }}
  .hidden {{ display: none !important; }}
  footer {{
    margin-top: 56px; padding-top: 20px; border-top: 1px solid var(--line);
    display: flex; justify-content: space-between; flex-wrap: wrap; gap: 10px;
    font-size: 12.5px; color: var(--muted);
  }}
  footer a {{ color: var(--muted); }}
</style>
</head>
<body>
<div class="wrap">
  <header class="hero">
    <span class="eyebrow"><span class="pulse"></span>自動同步 · GitHub Pages</span>
    <h1>專案總站</h1>
    <p class="lede">這裡收錄我放在 GitHub 上的所有互動網站：課程複習、題庫、實驗室與小工具。每當新增一個帶網站的專案，這個總站就會自動把它加進來。</p>
    <div class="stats">
      <span><b id="total">{len(items)}</b>個專案</span>
      <span><b>{count['study']}</b>課程複習</span>
      <span><b>{count['tool']}</b>工具與實驗</span>
      <span>每 4 小時自動同步</span>
    </div>
    <div class="toolbar">
      <div class="search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input id="q" type="search" placeholder="搜尋專案、主題或關鍵字…" autocomplete="off">
      </div>
      <a class="gh-link" href="https://github.com/{USER.lower()}" target="_blank" rel="noopener">GitHub @{USER.lower()} ↗</a>
    </div>
  </header>
{''.join(sections)}
  <footer>
    <span>由 GitHub Actions 自動產生 · 加入新網站後最慢 4 小時內自動收錄</span>
    <a href="https://github.com/{USER.lower()}/{HUB_REPO}" target="_blank" rel="noopener">原始碼</a>
  </footer>
</div>
<script>
  const q = document.getElementById('q');
  const cards = [...document.querySelectorAll('.card')];
  const groups = [...document.querySelectorAll('.group')];
  q.addEventListener('input', () => {{
    const v = q.value.trim().toLowerCase();
    cards.forEach(c => c.classList.toggle('hidden', v && !c.dataset.search.includes(v)));
    groups.forEach(g => {{
      const visible = [...g.querySelectorAll('.card')].filter(c => !c.classList.contains('hidden')).length;
      g.classList.toggle('hidden', visible === 0);
    }});
  }});
</script>
</body>
</html>
"""


def main():
    items = build_data()
    out = render(items)
    path = os.path.join(ROOT, "index.html")
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(out)
    os.replace(tmp, path)
    print(f"built hub with {len(items)} projects -> {path}")
    for it in items:
        print(f"  [{it['category']}] {it['repo']}: {it['title']}")


if __name__ == "__main__":
    main()
