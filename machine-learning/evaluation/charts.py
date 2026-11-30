"""Dependency-free SVG charts generated from real evaluation numbers."""
from __future__ import annotations

from html import escape

PALETTE = ["#36D6C7", "#F2BA63", "#60A5FA", "#C084FC", "#FF6B76", "#4ADE80", "#A9B4C6", "#F6F3EB", "#8C97AB"]
BG, FG, MUTED = "#080D18", "#F6F3EB", "#A9B4C6"


def bar_chart_svg(title: str, labels: list[str], values: list[float], errors=None, width=980, row_h=34) -> str:
    left, top = 330, 56
    h = top + row_h * len(labels) + 24
    vmax = max([*(v for v in values), *(e[1] for e in (errors or []))] or [1]) * 1.1 or 1
    plot_w = width - left - 90
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {h}" role="img" aria-label="{escape(title)}">',
             f'<rect width="{width}" height="{h}" fill="{BG}"/>',
             f'<text x="20" y="32" fill="{FG}" font-family="Inter,Arial" font-size="18" font-weight="600">{escape(title)}</text>']
    for i, (lab, v) in enumerate(zip(labels, values)):
        y = top + i * row_h
        w = max(v / vmax * plot_w, 1)
        parts.append(f'<text x="{left - 10}" y="{y + 19}" fill="{MUTED}" font-family="Inter,Arial" font-size="13" text-anchor="end">{escape(lab)}</text>')
        parts.append(f'<rect x="{left}" y="{y + 4}" width="{w:.1f}" height="22" rx="4" fill="{PALETTE[i % len(PALETTE)]}"/>')
        if errors:
            lo, hi = errors[i]
            x1, x2 = left + lo / vmax * plot_w, left + hi / vmax * plot_w
            parts.append(f'<line x1="{x1:.1f}" x2="{x2:.1f}" y1="{y + 15}" y2="{y + 15}" stroke="{FG}" stroke-width="2"/>')
        parts.append(f'<text x="{left + w + 8:.1f}" y="{y + 20}" fill="{FG}" font-family="Inter,Arial" font-size="13">{v:.4f}</text>')
    parts.append("</svg>")
    return "".join(parts)


def line_chart_svg(title: str, xs: list[float], series: dict[str, list[float]], width=980, height=420) -> str:
    left, top, bottom, right = 70, 56, 150, 30
    allv = [v for s in series.values() for v in s] or [1]
    vmax = max(allv) * 1.1 or 1
    pw, ph = width - left - right, height - top - bottom
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" role="img" aria-label="{escape(title)}">',
             f'<rect width="{width}" height="{height}" fill="{BG}"/>',
             f'<text x="20" y="32" fill="{FG}" font-family="Inter,Arial" font-size="18" font-weight="600">{escape(title)}</text>']
    xmin, xmax = min(xs), max(xs)
    sx = lambda x: left + (x - xmin) / ((xmax - xmin) or 1) * pw
    sy = lambda v: top + ph - v / vmax * ph
    for i in range(5):
        v = vmax * i / 4
        parts.append(f'<line x1="{left}" x2="{left + pw}" y1="{sy(v):.1f}" y2="{sy(v):.1f}" stroke="#26395A"/>'
                     f'<text x="{left - 8}" y="{sy(v) + 4:.1f}" fill="{MUTED}" font-size="11" text-anchor="end" font-family="Inter,Arial">{v:.3f}</text>')
    for x in xs:
        parts.append(f'<text x="{sx(x):.1f}" y="{top + ph + 18}" fill="{MUTED}" font-size="12" text-anchor="middle" font-family="Inter,Arial">K={x}</text>')
    for i, (name, vals) in enumerate(series.items()):
        c = PALETTE[i % len(PALETTE)]
        pts = " ".join(f"{sx(x):.1f},{sy(v):.1f}" for x, v in zip(xs, vals))
        parts.append(f'<polyline fill="none" stroke="{c}" stroke-width="2.5" points="{pts}"/>')
        for x, v in zip(xs, vals):
            parts.append(f'<circle cx="{sx(x):.1f}" cy="{sy(v):.1f}" r="4" fill="{c}"/>')
        ly = top + ph + 40 + (i % 5) * 18
        lx = left + (i // 5) * 440
        parts.append(f'<rect x="{lx}" y="{ly - 10}" width="12" height="12" fill="{c}"/>'
                     f'<text x="{lx + 18}" y="{ly}" fill="{MUTED}" font-size="12" font-family="Inter,Arial">{escape(name)}</text>')
    parts.append("</svg>")
    return "".join(parts)
