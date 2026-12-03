# Extract the members whose path matches a regex (case-blind) from the Sonniss zips, into
# SFX/sonniss-<year>/<Supplier - Library>/<file>, where scripts/sound/sfx.mjs's S(year, library, file) finds them.
# Reads the zips in place and never deletes them; skips files already extracted.
# python -I scripts/sonniss/extract.py ZIP_FOLDER SFX_FOLDER REGEX INDEX.tsv   (INDEX from index.py, for that folder)
import sys, zipfile, os, re
root, sfx, pattern = sys.argv[1], sys.argv[2], re.compile(sys.argv[3], re.I)
index = [l.rstrip('\n').split('\t') for l in open(sys.argv[4], encoding='utf-8')]
safe = lambda s: re.sub(r'[<>:"|?*\x00-\x1f]', '_', s).strip(' .')
by_zip = {}
for z, member, size in index:
    if pattern.search(member): by_zip.setdefault(z, []).append(member)
for z, members in by_zip.items():
    year = re.search(r'GDC ?(\d{4})', z).group(1)
    with zipfile.ZipFile(os.path.join(root, z)) as zf:
        names = {}
        for i in zf.infolist():
            n = i.filename
            if not (i.flag_bits & 0x800):
                try: n = n.encode('cp437').decode('utf-8')
                except Exception: pass
            names[n] = i
        for m in members:
            parts = m.split('/')
            lib, fname = safe(parts[-2]) if len(parts) > 1 else 'misc', safe(parts[-1])
            if not fname.lower().endswith(('.wav', '.flac', '.aif', '.aiff', '.mp3', '.ogg')): continue
            dest = os.path.join(sfx, f'sonniss-{year}', lib, fname)
            if os.path.exists(dest): print('have', dest); continue
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with zf.open(names[m]) as src, open(dest, 'wb') as out:
                while chunk := src.read(1 << 20): out.write(chunk)
            print('got ', dest)
