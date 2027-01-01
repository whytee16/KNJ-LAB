"""Worked solutions of the lab bundles (content/drafts/<subject>/<folder>): these tasks are kept by
hand in templates.json, so only the texts from content/solutions/labs are put in."""
import glob, json, os, re
from lib import SOLUTIONS, apply_solutions

DRAFTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'drafts')

for path in sorted(glob.glob(os.path.join(SOLUTIONS, 'labs', '*', '*.md'))):
    subject, name = path.split(os.sep)[-2:]
    folder = name[:-3]
    bundle = os.path.join(DRAFTS, subject, folder, 'templates.json')
    with open(bundle, encoding='utf-8') as f: raw = f.read()
    templates = apply_solutions(os.path.join('labs', subject), folder, json.loads(raw))
    # Only the solution strings are replaced, the hand-made formatting of the file stays.
    texts = iter(t["texts"]["ru"]["solution"] for t in templates)
    raw = re.sub(r'("solution":\s*)"(?:[^"\\]|\\.)*"', lambda m: m[1] + json.dumps(next(texts), ensure_ascii=False), raw)
    assert json.loads(raw) == templates, f'{folder}: solutions do not line up'
    with open(bundle, 'w', encoding='utf-8') as f: f.write(raw)
    print(subject, folder, len(templates))
