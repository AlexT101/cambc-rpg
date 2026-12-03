# Index every member of the Sonniss GDC bundle zips in a folder: zip, member path and size, a line each, tab-separated.
# Reads only the zips' central directories, so a folder of them indexes in seconds. Never changes the zips.
# python -I scripts/sonniss/index.py ZIP_FOLDER OUT.tsv
import sys, zipfile, os
root, out = sys.argv[1], sys.argv[2]
with open(out, 'w', encoding='utf-8') as f:
    for z in sorted(os.listdir(root)):
        if not (z.endswith('.zip') and z.startswith('Sonniss')): continue
        try:
            with zipfile.ZipFile(os.path.join(root, z)) as zf:
                n = 0
                for i in zf.infolist():
                    if i.is_dir(): continue
                    name = i.filename
                    if not (i.flag_bits & 0x800):
                        try: name = name.encode('cp437').decode('utf-8')
                        except Exception: pass
                    f.write(f'{z}\t{name}\t{i.file_size}\n'); n += 1
                print(f'{z}: {n} files', file=sys.stderr)
        except Exception as e:
            print(f'{z}: BAD {e}', file=sys.stderr)
