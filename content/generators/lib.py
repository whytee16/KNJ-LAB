"""Helpers that build task-bank templates (content/drafts JSON) for the KNJ LAB task engine."""
import json, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'drafts', 'bank')

def I(n, a, b): return {"name": n, "kind": "int", "min": a, "max": b}
def D(n, a, b, step): return {"name": n, "kind": "decimal", "min": a, "max": b, "step": step}
def C(n, vals): return {"name": n, "kind": "choice", "values": vals}

def _spec(t, params, cons, derived, fig, **kw):
    s = {"type": t, "params": params or [], "constraints": cons or []}
    if derived: s["derived"] = [{"name": k, "expr": v} for k, v in derived]
    if fig: s["figure"] = fig
    s.update(kw)
    return s

def _texts(stmt, sol, hints=None, **kw):
    t = {"statement": stmt, "hints": hints or [], "solution": sol}
    t.update({k: v for k, v in kw.items() if v is not None})
    return {"ru": t}

def num(level, stmt, answer, unit, sol, params=None, decimals=None, hints=None, cons=None, derived=None, fig=None, tol=None):
    kw = {"answer": answer, "tolerance": tol or {}}
    if decimals is not None: kw["decimals"] = decimals
    if unit: kw["unit"] = unit
    return {"type": "number", "difficulty": level, "spec": _spec("number", params, cons, derived, fig, **kw), "texts": _texts(stmt, sol, hints)}

def ch(level, stmt, options, correct, sol, params=None, hints=None, cons=None, derived=None, fig=None):
    return {"type": "single_choice", "difficulty": level, "spec": _spec("single_choice", params, cons, derived, fig, correct=correct), "texts": _texts(stmt, sol, hints, options=options)}

def multi(level, stmt, options, correct, sol, params=None, hints=None, cons=None, derived=None, fig=None):
    return {"type": "multi_choice", "difficulty": level, "spec": _spec("multi_choice", params, cons, derived, fig, correct=correct), "texts": _texts(stmt, sol, hints, options=options)}

def match(level, stmt, left, right, sol, hints=None):
    return {"type": "matching", "difficulty": level, "spec": _spec("matching", [], [], None, None), "texts": _texts(stmt, sol, hints, options=left, matches=right)}

def order(level, stmt, items, sol, hints=None):
    return {"type": "ordering", "difficulty": level, "spec": _spec("ordering", [], [], None, None), "texts": _texts(stmt, sol, hints, options=items)}

def cloze(level, stmt, accepted, sol, hints=None):
    return {"type": "cloze_word", "difficulty": level, "spec": _spec("cloze_word", [], [], None, None), "texts": _texts(stmt, sol, hints, accepted=accepted)}

def formula(level, stmt, answer, variables, sol, rng=(1, 10), params=None, hints=None):
    return {"type": "formula", "difficulty": level, "spec": _spec("formula", params, [], None, None, answer=answer, variables=variables, range=list(rng)), "texts": _texts(stmt, sol, hints)}

import re as _re
_OK = _re.compile(r'^[a-z][a-z0-9_]{0,15}$')

def _rename(t):
    # Param names must be lowercase (task engine rule): F -> f, L0 -> l0; on a clash prefix with q.
    sp = t["spec"]
    names = [p["name"] for p in sp.get("params", [])] + [d["name"] for d in sp.get("derived", [])]
    taken = set(names); ren = {}
    for n in names:
        if _OK.match(n): continue
        new = n.lower()
        while new in taken or not _OK.match(new): new = 'q' + new
        taken.add(new); ren[n] = new
    if not ren: return t
    def fx(x):
        if isinstance(x, str):
            for a, b in ren.items(): x = _re.sub(r'(?<![A-Za-z0-9_])' + a + r'(?![A-Za-z0-9_])', b, x)
            return x
        if isinstance(x, list): return [fx(i) for i in x]
        if isinstance(x, dict): return {k: fx(v) for k, v in x.items()}
        return x
    for p in sp.get("params", []): p["name"] = ren.get(p["name"], p["name"])
    for d in sp.get("derived", []): d["name"] = ren.get(d["name"], d["name"]); d["expr"] = fx(d["expr"])
    for k in ("answer", "constraints", "figure"):
        if k in sp: sp[k] = fx(sp[k])
    def ft(x):
        if isinstance(x, str):
            for a, b in ren.items(): x = x.replace('{{' + a + '}}', '{{' + b + '}}')
            return x
        if isinstance(x, list): return [ft(i) for i in x]
        if isinstance(x, dict): return {k: ft(v) for k, v in x.items()}
        return x
    t["texts"] = ft(t["texts"])
    return t

SOLUTIONS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'solutions')
_LABELS = ('Дано', 'Найти', 'Формула', 'Правило', 'Решение', 'Проверка', 'Ответ')

def _answer_line(t):
    """«Ответ» of a worked solution, taken from the key so that the two can never disagree."""
    sp, x = t["spec"], t["texts"]["ru"]
    if t["type"] == "number":
        u = sp.get("unit", "")
        return '{{ans}}' + (u if u in ('%', '°') else ' ' + u if u else '')
    if t["type"] == "single_choice": return x["options"][sp["correct"]]
    if t["type"] == "multi_choice": return '; '.join(x["options"][i] for i in sp["correct"])
    if t["type"] == "ordering": return ' → '.join(s.strip() for s in x["options"])
    if t["type"] == "matching": return '; '.join(f'{a} — {b}' for a, b in zip(x["options"], x["matches"]))
    if t["type"] == "cloze_word": return x["accepted"][0]
    raise ValueError('formula task: write the line «Ответ:» by hand')

def apply_solutions(subject, folder, templates):
    """Worked solutions: content/solutions/<subject>/<folder>.md, sections «## <task number>»
    (see content/solutions/README.md). They replace the short solutions of the generator."""
    path = os.path.join(SOLUTIONS, subject, folder + '.md')
    if not os.path.exists(path): return templates
    parts = _re.split(r'(?m)^## (\d+)[ \t]*$', open(path, encoding='utf-8').read())
    seen = set()
    for n, body in zip(parts[1::2], parts[2::2]):
        i = int(n)
        assert i not in seen and 1 <= i <= len(templates), f'{folder}: section {i}'
        seen.add(i)
        out = []
        for line in filter(None, (l.strip() for l in body.splitlines())):
            m = _re.match(r'(\w+)( \([^)]*\))?:\s+(.*)$', line)
            out.append(f'**{m[1]}{m[2] or ""}:** {m[3]}' if m and m[1] in _LABELS else line)
        t = templates[i - 1]
        if not any(l.startswith('**Ответ:**') for l in out): out.append('**Ответ:** ' + _answer_line(t))
        t["texts"]["ru"]["solution"] = '\n\n'.join(out)
    missing = [i for i in range(1, len(templates) + 1) if i not in seen]
    assert not missing, f'{folder}: no worked solution for {missing}'
    return templates

def write(subject, folder, templates, topic=None, bank_topic=None):
    templates = apply_solutions(subject, folder, [_rename(t) for t in templates])
    d = os.path.join(ROOT, subject, folder)
    os.makedirs(d, exist_ok=True)
    levels = {}
    for t in templates: levels[t["difficulty"]] = levels.get(t["difficulty"], 0) + 1
    for l in ("easy", "medium", "sufficient", "hard"):
        assert levels.get(l, 0) == 15, f"{folder}: {l} has {levels.get(l, 0)}"
    with open(os.path.join(d, "templates.json"), "w") as f: json.dump(templates, f, ensure_ascii=False, indent=2); f.write("\n")
    if topic:
        with open(os.path.join(d, "topic.json"), "w") as f: json.dump(topic, f, ensure_ascii=False, indent=2); f.write("\n")
    if bank_topic:
        with open(os.path.join(d, "bank.json"), "w") as f: json.dump({"topic": bank_topic}, f, ensure_ascii=False, indent=2); f.write("\n")
    print(folder, len(templates), levels)

def plot_line(points, x, y, ax='t, с', ay='s, м', label=None):
    f = {"kind": "plot", "x": x, "y": y, "lines": [{"points": points}], "axes": {"x": ax, "y": ay}}
    if label: f["lines"][0]["label"] = label
    return f


def sol(shape, **kw):
    """3D figure for stereometry (kind 'solid', ADR-0014); None values are dropped."""
    f = {"kind": "solid", "shape": shape}
    f.update({k: v for k, v in kw.items() if v is not None})
    return f


def _fig(kind, kw):
    f = {"kind": kind}
    f.update({k: v for k, v in kw.items() if v is not None})
    return f


def cons(points, **kw):
    """Plane construction (ADR-0015). points: [(name, x, y)] or (name, x, y, True) for a hidden helper."""
    pts = [{"name": p[0], "at": [p[1], p[2]], **({"hidden": True} if len(p) > 3 and p[3] else {})} for p in points]
    return _fig('construction', {"points": pts, **kw})


def field(**kw):
    """Charges and fields (ADR-0015): uniform, charges, wires, conductors, vectors, points."""
    return _fig('field', kw)


def optics(setup, **kw):
    """Ray optics (ADR-0015): setup refraction | mirror | lens."""
    return _fig('optics', {"setup": setup, **kw})


def nline(lo, hi, **kw):
    """Number line (ADR-0015): points [{x, open, label}], intervals [{from, to, row}], signs, arrows."""
    return _fig('numberline', {"from": lo, "to": hi, **kw})


def figs(T, m):
    """Stage Р3: adds figures to existing templates by index (0-based). The order of templates and
    everything else in them stay as they are, so draft keys keep and the importer can add the
    figure to an untouched draft."""
    for i, f in m.items():
        assert 0 <= i < len(T) and 'figure' not in T[i]['spec'], i
        T[i]['spec']['figure'] = f


# Geometry links: answers are often rounded to hundredths, so 0.5 % instead of the default 1 %.
GTOL = {'rel': 0.005}


def lab(code, ask, tol=None, options=None, unit=None, **values):
    """«Проверить в лаборатории» (ADR-0017): lab code, asked quantity, given values as mathjs
    expressions over params (never the answer), literal options."""
    l = {"code": code, "values": {k: str(v) for k, v in values.items()}, "ask": ask}
    if options: l["options"] = options
    if tol: l["tolerance"] = tol
    if unit: l["unit"] = unit
    return l


def labs(T, m):
    """Links existing templates (by index) to a lab; order and draft keys stay as they are."""
    for i, l in m.items():
        assert 0 <= i < len(T) and 'lab' not in T[i]['spec'], i
        T[i]['spec']['lab'] = l


def _cs(deg, r):
    if isinstance(deg, (int, float)):
        import math
        return round(r * math.cos(math.radians(deg)), 6), round(r * math.sin(math.radians(deg)), 6)
    return f'{r} * cos(({deg}) * pi / 180)', f'{r} * sin(({deg}) * pi / 180)'


def rays(dirs, angles=(), vertex='O', r=3, lines=(), **kw):
    """Rays from a vertex (construction). dirs: [(name, degrees)] — degrees may be an expression;
    a name starting with '_' is a hidden helper (no dot, no name). angles: [(from, to, label)] or
    (from, to, label, arcs) or (from, to, None, 0) for a right-angle mark. lines: pairs of names
    for full lines through the vertex instead of rays."""
    pts = [(vertex, 0, 0, vertex.startswith('_'))]
    for name, deg in dirs:
        x, y = _cs(deg, r)
        pts.append((name, x, y, name.startswith('_')))
    on_line = {n for pair in lines for n in pair}
    ang = []
    for a in angles:
        if len(a) == 4 and a[3] == 0:
            ang.append({"at": vertex, "from": a[0], "to": a[1], "right": True})
            continue
        d = {"at": vertex, "from": a[0], "to": a[1]}
        if a[2]: d["s"] = a[2]
        if len(a) == 4: d["arcs"] = a[3]
        ang.append(d)
    f = {"rays": [{"from": vertex, "through": n} for n, _ in dirs if n not in on_line], "angles": ang, **kw}
    if lines: f["lines"] = [{"through": list(p)} for p in lines]
    return cons(pts, **f)


def onl(points, segs=(), ticks=()):
    """Points on one straight line (construction): points [(name, x)], segs [(from, to, label)]."""
    return cons([(n, x, 0) for n, x in points],
                segments=[{"from": a, "to": b, **({"label": s} if s else {})} for a, b, s in segs],
                ticks=[{"from": a, "to": b, "n": k} for a, b, k in ticks])


def _e(v):
    return v if isinstance(v, (int, float)) else f'({v})'


def shift(v, d):
    """v + d for numbers or expressions."""
    if not d: return v
    if isinstance(v, (int, float)) and isinstance(d, (int, float)): return round(v + d, 6)
    return f'{_e(v)} + {_e(d)}'


def tri3(names, a, b, c, dx=0, dy=0, flip=False):
    """Vertices of a triangle with BC = a, AC = b, AB = c: A = (0, 0), B = (c, 0), C above AB
    (below with flip); shifted by (dx, dy). Sides may be numbers or expressions of the params."""
    A, B, C = names
    if all(isinstance(v, (int, float)) for v in (a, b, c)):
        x = (b * b + c * c - a * a) / (2 * c)
        y = (b * b - x * x) ** 0.5
        x, y = round(x, 6), round(-y if flip else y, 6)
    else:
        x = f'({_e(b)}^2 + {_e(c)}^2 - {_e(a)}^2) / (2 * {_e(c)})'
        y = f'{"-" if flip else ""}sqrt({_e(b)}^2 - ({x})^2)'
    return [(A, shift(0, dx), shift(0, dy)), (B, shift(c, dx), shift(0, dy)), (C, shift(x, dx), shift(y, dy))]


def seg(a, b, label=None, dash=False, at=None):
    """Segment ab; `at` moves its label along it (0..1 from a), e.g. on crossing diagonals."""
    d = {"from": a, "to": b}
    if label: d["label"] = label
    if dash: d["dash"] = True
    if at is not None: d["at"] = at
    return d


def tick(a, b, n=1):
    return {"from": a, "to": b, "n": n}


def ang(at, a, b, s=None, arcs=1, right=False):
    d = {"at": at, "from": a, "to": b}
    if s: d["s"] = s
    if arcs != 1: d["arcs"] = arcs
    if right: d["right"] = True
    return d


def poly(*names, labels=None, dash=False):
    """Closed polygon as segments; labels: {(from, to): label}."""
    labels = labels or {}
    out = []
    for i, a in enumerate(names):
        b = names[(i + 1) % len(names)]
        out.append(seg(a, b, labels.get((a, b)) or labels.get((b, a)), dash))
    return out


def right_c(u, extra=()):
    """Right angle at C = (0, 0), A = (4, 0), B = (0, 4 tan u): the angle at A is u (construction points)."""
    return [('C', 0, 0), ('A', 4, 0), ('B', 0, f'4 * tan(({u}) * pi / 180)')] + list(extra)


def foot_c(u, name='H'):
    """Foot of the altitude from C to AB in right_c(u)."""
    h = f'(4 * tan(({u}) * pi / 180))'
    return (name, f'4 * {h}^2 / (16 + {h}^2)', f'16 * {h} / (16 + {h}^2)')


def mid_ab(u, name='M'):
    """Midpoint of AB in right_c(u)."""
    return (name, 2, f'2 * tan(({u}) * pi / 180)')


def pgram(a, b, u, names='ABCD', extra=()):
    """Parallelogram ABCD: A = (0, 0), AD = a along the x-axis, AB = b at the angle u (degrees)."""
    A, B, C, D = names
    bx, by = f'({b}) * cos(({u}) * pi / 180)', f'({b}) * sin(({u}) * pi / 180)'
    return [(A, 0, 0), (B, bx, by), (C, f'{bx} + {_e(a)}', by), (D, a, 0)] + list(extra)


def trap4(a, t, h, extra=()):
    """Isosceles trapezoid ABCD: AD = a on the x-axis from (0, 0), BC = t at the height h."""
    return [('A', 0, 0), ('B', f'(({a}) - ({t})) / 2', h), ('C', f'(({a}) + ({t})) / 2', h), ('D', a, 0)] + list(extra)


def rect4(w, h, extra=()):
    """Rectangle ABCD: A = (0, 0), B = (0, h), C = (w, h), D = (w, 0)."""
    return [('A', 0, 0), ('B', 0, h), ('C', w, h), ('D', w, 0)] + list(extra)


def rhomb(d, e, extra=()):
    """Rhombus by its diagonals: AC = e (horizontal), BD = d (vertical), O the hidden centre."""
    return [('A', f'-({e}) / 2', 0), ('B', 0, f'({d}) / 2'), ('C', f'({e}) / 2', 0), ('D', 0, f'-({d}) / 2'), ('O', 0, 0, True)] + list(extra)


def ring(r, pts, **kw):
    """Circle of radius r centred at O = (0, 0) with extra points (construction)."""
    return cons([('O', 0, 0)] + list(pts), circles=[{"at": 'O', "r": r}], **kw)


def in_angle(u, r=2):
    """Circle of radius r centred at O = (0, 0) in the angle u with the vertex A on the x-axis; tangent points B, C."""
    h = f'(({u}) * pi / 360)'
    return [('A', f'({r}) / sin{h}', 0), ('B', f'({r}) * sin{h}', f'({r}) * cos{h}'), ('C', f'({r}) * sin{h}', f'-({r}) * cos{h}')]


def oc(name, r, deg, hidden=False):
    """Point on the circle of radius r about (0, 0) at the polar angle deg (a number or an expression)."""
    return (name, f'({r}) * cos(({deg}) * pi / 180)', f'({r}) * sin(({deg}) * pi / 180)') + ((True,) if hidden else ())


def rng(*v):
    """Axis range covering 0 and the given expressions with a margin of 1."""
    v = ", ".join(map(str, v))
    return [f"min(0, {v}) - 1", f"max(0, {v}) + 1"]


def eqr(xs, ys):
    """Ranges with one scale on both axes (the plot is 7 : 5)."""
    (x0, x1), (y0, y1) = rng(*xs), rng(*ys)
    w = f'max(({x1}) - ({x0}), (({y1}) - ({y0})) * 1.4)'
    return [x0, f'{x0} + {w}'], [y0, f'{y0} + {w} / 1.4']


def vplot(xs, ys, arrows=(), lines=(), points=(), equal=True, functions=()):
    """Coordinate plot (kind plot) sized to cover 0 and the given coordinates; arrows: (from, to, label)."""
    x, y = eqr(xs, ys) if equal else (rng(*xs), rng(*ys))
    f = {"kind": "plot", "x": x, "y": y, "axes": {"x": 'x', "y": 'y'},
         "arrows": [{"from": a, "to": b, **({"label": l} if l else {})} for a, b, l in arrows]}
    if functions: f["functions"] = [{"expr": e} for e in functions]
    if lines: f["lines"] = [{"points": pts} for pts in lines]
    if points: f["points"] = [{"x": x, "y": y, **({"label": l} if l else {})} for x, y, l in points]
    return f


def sas(b, c, u, lab, su, extra=(), segs=(), angles=()):
    """A = (0, 0), AB = c along x, AC = b at the angle u (degrees) to AB."""
    pts = [('A', 0, 0), ('B', c, 0), ('C', f'{_e(b)} * cos({_e(u)} * pi / 180)', f'{_e(b)} * sin({_e(u)} * pi / 180)')] + list(extra)
    return cons(pts, segments=poly('A', 'B', 'C', labels=lab) + list(segs), angles=[ang('A', 'B', 'C', su)] + list(angles))


# ---------- Stage Р3, physics helpers
def road(lo, hi, pts=(), arrows=(), axis='x, км', numbers=True, step=None):
    """Bodies on a road (numberline): pts [(x, label)], arrows [(from, to, label)] or (.., row)."""
    return nline(lo, hi, axis=axis, numbers=numbers, step=step,
                 points=[{"x": x, "label": l} for x, l in pts],
                 arrows=[{"from": a[0], "to": a[1], **({"label": a[2]} if a[2] else {}), "row": a[3] if len(a) > 3 else 0} for a in arrows])


def frc(fs, body='box', surface='none', incline=None):
    """Body with forces: fs [(angle, size, label)]."""
    f = {"kind": "forces", "body": body, "surface": surface, "forces": [{"angle": a, "size": s, **({"label": l} if l else {})} for a, s, l in fs]}
    if incline is not None: f["incline"] = incline
    return f


def circ(mode, rs, source=None, A=False, V='none'):
    f = {"kind": "circuit", "mode": mode, "resistors": list(rs), "ammeter": A, "voltmeter": V}
    if source: f["source"] = source
    return f


def graph(x, y, lines=(), functions=(), points=(), ax='t, с', ay='x, м'):
    """Process graph: lines [(points, label)], functions [(expr, label)], points [(x, y, label)]."""
    return {"kind": "plot", "x": list(x), "y": list(y), "axes": {"x": ax, "y": ay},
            "lines": [{"points": [list(p) for p in pts], **({"label": l} if l else {})} for pts, l in lines],
            "functions": [{"expr": e, **({"label": l} if l else {})} for e, l in functions],
            "points": [{"x": a, "y": b, **({"label": l} if l else {})} for a, b, l in points]}


def instr(kind, mn, mx, step, label, value, unit=None):
    """Measuring instrument (kind scale): ruler | beaker | thermometer | dynamometer."""
    f = {"kind": "scale", "instrument": kind, "min": mn, "max": mx, "step": step, "label": label, "value": value}
    if unit: f["unit"] = unit
    return f


def vecs(vs, pts=(), w=8, h=6):
    """Velocity / force vectors without axes (kind field): vs [(x, y, angle, size, label, kind)]."""
    return field(w=w, h=h, vectors=[{"at": [x, y], "angle": a, "size": s, "kind": k, **({"label": l} if l else {})} for x, y, a, s, l, k in vs],
                 points=[{"at": [x, y], **({"label": l} if l else {})} for x, y, l in pts])


def box3(la, lb, lc):
    """Rectangular box (solid cuboid) with labelled length, width and height."""
    return sol('cuboid', a=5, b=3, h=4, edges=[{"from": 'A', "to": 'B', "s": la}, {"from": 'B', "to": 'C', "s": lb}, {"from": 'C', "to": 'C₁', "s": lc}])


def legs(marks, vs, names=None):
    """A path split into legs (numberline 0..1): marks — inner points as fractions, vs — leg labels."""
    xs = [0] + list(marks) + [1]
    names = names or ['A'] + [''] * len(marks) + ['B']
    return road(-0.05, 1.05, list(zip(xs, names)), [(xs[i], xs[i + 1], v, i % 2) for i, v in enumerate(vs)], axis=None, numbers=False)


def steps(pts, x, y, ax='t, с', ay='v, м/с'):
    """Step graph v(t): pts — corner points."""
    return graph(x, y, lines=[(pts, None)], ax=ax, ay=ay)


def incl(ang, f='F', g='mg', extra=()):
    """Block on an incline at angle `ang` (degrees, may be an expression), pulled up along it."""
    return frc([(ang, 1, f), (-90, 1.2, g)] + list(extra), surface='incline', incline=ang)


def mix(tc, th, tm, lc, lh, lm, ac=None, ah=None):
    """Heat balance on a temperature line: cold tc and hot th come to the common temperature.
    The line is schematic (no numbers): the common point sits halfway, so its place gives no
    answer away and the labels never collide; `tm` is kept for the call sites' readability."""
    tm = f'(({tc}) + ({th})) / 2'
    sp = f'(({th}) - ({tc}))'
    return road(f'({tc}) - 0.12 * {sp}', f'({th}) + 0.12 * {sp}', [(tc, lc), (th, lh), (tm, lm)],
                [(tc, tm, ac, 0), (th, tm, ah, 1)], axis='t, °C', numbers=False)


def tchange(t1, t2, l1, l2, lab=None):
    """Temperature change t1 -> t2 on a temperature line."""
    sp = f'abs(({t2}) - ({t1}))'
    return road(f'min({t1}, {t2}) - 0.15 * {sp}', f'max({t1}, {t2}) + 0.15 * {sp}', [(t1, l1), (t2, l2)], [(t1, t2, lab)], axis='t, °C', numbers=False)


# --- Stage Р3, schematic mechanics (construction / numberline, no grid: lengths cannot be read off) ---
import math as _m


def seg_path(l0, l1, arr):
    """A straight path: labels at the start and the end, the distance over an arrow."""
    return road(-0.15, 1.15, [(0, l0), (1, l1)], [(0, 1, arr)], axis=None, numbers=False)


def throw_h(h, l=None, v=None):
    """Horizontal throw from a cliff: cliff height, ground to the landing point, dashed path."""
    xs = [1, 2, 3, 4]
    pts = [('A', 0, 4), ('O', 0, 0), ('B', 5, 0)] + [(f'P{i}', x, round(4 * (1 - (x / 5) ** 2), 2), True) for i, x in enumerate(xs)]
    path = ['A'] + [f'P{i}' for i in range(len(xs))] + ['B']
    segs = [{"from": 'O', "to": 'A', **({"label": h} if h else {})}, {"from": 'O', "to": 'B', **({"label": l} if l else {})}]
    segs += [{"from": a, "to": b, "dash": True} for a, b in zip(path, path[1:])]
    kw = {}
    if v:
        pts.append(('V', 1.6, 4, True))
        kw['rays'] = [{"from": 'A', "through": 'V', "label": v}]
    return cons(pts, segments=segs, **kw)


def throw_a(a, v=None, l=None, hmax=None):
    """Throw at angle a (degrees) from the ground: velocity ray with the angle, dashed path."""
    k = _m.tan(_m.radians(a)) / 8
    y = lambda x: round(k * x * (8 - x), 2)
    xs = [1.5, 3, 4, 5, 6.5]
    pts = [('O', 0, 0), ('B', 8, 0)] + [(f'P{i}', x, y(x), True) for i, x in enumerate(xs)]
    pts.append(('D', round(2.2 * _m.cos(_m.radians(a)), 2), round(2.2 * _m.sin(_m.radians(a)), 2), True))
    path = ['O'] + [f'P{i}' for i in range(len(xs))] + ['B']
    segs = [{"from": 'O', "to": 'B', **({"label": l} if l else {})}] + [{"from": p, "to": q, "dash": True} for p, q in zip(path, path[1:])]
    if hmax:
        pts.append(('H', 4, 0, True))
        segs.append({"from": 'H', "to": 'P2', "dash": True, "label": hmax})
    return cons(pts, segments=segs, rays=[{"from": 'O', "through": 'D', **({"label": v} if v else {})}],
                angles=[{"at": 'O', "from": 'B', "to": 'D', "s": f'{a}°'}])


def circle_v(rl, vl=None):
    """A circle with the radius and the velocity tangent at a point."""
    pts = [('O', 0, 0), ('A', 3, 0), ('T', 3, 2.4, True)]
    return cons(pts, circles=[{"at": 'O', "r": 3}], segments=[{"from": 'O', "to": 'A', "label": rl}],
                **({"rays": [{"from": 'A', "through": 'T', "label": vl}]} if vl else {}),
                angles=[{"at": 'A', "from": 'O', "to": 'T', "right": True}] if vl else [])


def pendulum(thread, deg=20, h=None, angle=False):
    """A pendulum: point of suspension O, the vertical OA (dashed), the thread OB deflected by deg.
    h — label of the height of B above A; angle — mark the deflection angle."""
    bx, by = round(4 * _m.sin(_m.radians(deg)), 2), round(4 - 4 * _m.cos(_m.radians(deg)), 2)
    pts = [('O', 0, 4), ('A', 0, 0), ('B', bx, by)]
    segs = [{"from": 'O', "to": 'A', "dash": True}, {"from": 'O', "to": 'B', **({"label": thread} if thread else {})}]
    kw = {}
    if h:
        pts += [('H', bx, 0, True), ('G', -0.8, 0, True), ('E', bx + 0.8, 0, True)]
        segs += [{"from": 'B', "to": 'H', "dash": True, "label": h}, {"from": 'G', "to": 'E', "dash": True}]
    if angle:
        kw['angles'] = [{"at": 'O', "from": 'A', "to": 'B', "s": f'{deg}°', **({"right": True} if deg == 90 else {})}]
    return cons(pts, segments=segs, **kw)


# Stage Р3, algebra: areas, only the sides are labelled. k is the share of the first part (a number or an
# expression of the params, kept within 0.3..0.75 so that both parts stay visible).
def _k(k):
    return k if isinstance(k, (int, float)) else f'min(max({k}, 0.3), 0.75)'


def _at(k, v):
    return round(k * v, 3) if isinstance(k, (int, float)) else f'({k}) * {v}'


def sq_sum(x, a, k=0.7):
    """A square with side x + a cut into x², two rectangles and a²: (x + a)²."""
    k = _k(k); c = _at(k, 5)
    pts = [('O', 0, 0), ('P', c, 0), ('Q', 5, 0), ('R', 5, c), ('S', 5, 5), ('T', c, 5), ('U', 0, 5), ('V', 0, c)]
    pts = [p + (True,) for p in pts]
    return cons(pts, segments=[{"from": 'P', "to": 'O', "label": x}, {"from": 'Q', "to": 'P', "label": a}, {"from": 'Q', "to": 'S'},
                               {"from": 'S', "to": 'U'}, {"from": 'O', "to": 'V', "label": x}, {"from": 'V', "to": 'U', "label": a},
                               {"from": 'P', "to": 'T', "dash": True}, {"from": 'V', "to": 'R', "dash": True}])


def sq_diff(a, b, k=0.4):
    """A square with side a and a corner square b marked off (dashed): a² − b². k = b / a."""
    k = _k(k); c = f'5 - {_at(k, 5)}' if isinstance(k, str) else round(5 - 5 * k, 3)
    pts = [p + (True,) for p in [('O', 0, 0), ('Q', 5, 0), ('R', 5, c), ('S', 5, 5), ('U', 0, 5), ('A', c, 5), ('B', c, c)]]
    return cons(pts, segments=[{"from": 'Q', "to": 'O', "label": a}, {"from": 'Q', "to": 'R'}, {"from": 'R', "to": 'S', "label": b},
                               {"from": 'S', "to": 'U'}, {"from": 'U', "to": 'O'}, {"from": 'A', "to": 'B', "dash": True},
                               {"from": 'B', "to": 'R', "dash": True}])


def rect_sum(h, a, b, k=0.6):
    """A rectangle of height h made of widths a and b: h·a + h·b = h(a + b)."""
    k = _k(k); c = _at(k, 5)
    pts = [p + (True,) for p in [('O', 0, 0), ('P', c, 0), ('Q', 5, 0), ('R', 5, 2.5), ('T', c, 2.5), ('U', 0, 2.5)]]
    return cons(pts, segments=[{"from": 'P', "to": 'O', "label": a}, {"from": 'Q', "to": 'P', "label": b}, {"from": 'Q', "to": 'R'},
                               {"from": 'R', "to": 'U'}, {"from": 'O', "to": 'U', "label": h}, {"from": 'P', "to": 'T', "dash": True}])


def nl_plain(lo, hi, pts, ivs, axis='x'):
    """A number line without a scale (no numbers, ticks only at the ends): the points from the statement
    [(x, label, open)] and the given intervals [(from, to, row)], so integer counts can't be read off."""
    return nline(lo, hi, numbers=False, step=f'({hi}) - ({lo})', axis=axis,
                 points=[{"x": x, "label": l, "open": o} for x, l, o in pts],
                 intervals=[{"from": a, "to": b, "row": r} for a, b, r in ivs])


def rtri(hyp, leg_a=None, leg_b=None, angle=None):
    """A right triangle ACB (right angle at C, legs 3:5): hypotenuse AB, legs AC (vertical) and CB;
    angle — the label of the angle at B."""
    pts = [('A', 0, 3), ('C', 0, 0), ('B', 5, 0)]
    segs = [{"from": 'A', "to": 'B', "label": hyp}, {"from": 'A', "to": 'C', **({"label": leg_a} if leg_a else {})},
            {"from": 'C', "to": 'B', **({"label": leg_b} if leg_b else {})}]
    angs = [{"at": 'C', "from": 'B', "to": 'A', "right": True}] + ([{"at": 'B', "from": 'A', "to": 'C', "s": angle}] if angle else [])
    return cons(pts, segments=segs, angles=angs)


def area(fs, a, b, x, y, to_f=None):
    """The region under the graph fs[0] (or between fs[0] and fs[to_f]) from a to b, shaded; no value
    of the area is written."""
    f = graph(x, y, functions=[(e, l) for e, l in fs], ax='x', ay='y')
    f["shade"] = {"f": 0, "from": a, "to": b, **({"to_f": to_f} if to_f is not None else {})}
    return f
