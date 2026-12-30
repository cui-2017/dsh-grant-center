"""Build a deterministic npm tarball from the manifest's exact file list."""
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import sys
import tarfile


ROOT = Path(__file__).resolve().parents[1]
RELEASE_PATH = re.compile(r'[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)*')


def read_source(root, name):
    path = root / name
    error = f'Missing or unsupported release file: {name}'
    try:
        metadata = path.lstat()
    except (FileNotFoundError, NotADirectoryError):
        raise ValueError(error) from None
    if not stat.S_ISREG(metadata.st_mode) or metadata.st_nlink != 1 or path.resolve() != path:
        raise ValueError(error)
    with path.open('rb') as source:
        opened = os.fstat(source.fileno())
        if opened.st_nlink != 1 or not os.path.samestat(metadata, opened):
            raise ValueError(error)
        return source.read()


def build(dest):
    manifest = read_source(ROOT, 'package.json')
    files = json.loads(manifest).get('files')
    if not isinstance(files, list) or not all(
        isinstance(name, str) and RELEASE_PATH.fullmatch(name)
        and not {'.', '..'}.intersection(name.split('/'))
        for name in files
    ):
        raise ValueError('Release files must be listed as exact relative paths')
    if len({name.casefold() for name in files}) != len(files):
        raise ValueError('Release files must be unique')
    if not {'package.json', 'LICENSE'}.issubset(files):
        raise ValueError('Release files must include package.json and LICENSE')

    sources = {
        name: manifest if name == 'package.json' else read_source(ROOT, name)
        for name in sorted(files)
    }
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode='wb', mtime=0, filename='') as stream:
        with tarfile.open(mode='w', fileobj=stream, format=tarfile.USTAR_FORMAT) as out:
            for name, data in sources.items():
                entry = tarfile.TarInfo('package/' + name)
                entry.size, entry.mode, entry.mtime = len(data), 0o644, 0
                out.addfile(entry, io.BytesIO(data))
    artifact = buf.getvalue()
    with tarfile.open(fileobj=io.BytesIO(artifact), mode='r:gz') as archive:
        if archive.getnames() != ['package/' + name for name in sources]:
            raise ValueError('Archive file list does not match the release list')
        for name, data in sources.items():
            with archive.extractfile('package/' + name) as archived:
                if archived.read() != data:
                    raise ValueError(f'Archive contents do not match: {name}')
    with dest.open('xb') as output:
        output.write(artifact)
    print(f'{len(files)} files, {len(artifact)} bytes, SHA-256 {hashlib.sha256(artifact).hexdigest()}')


if __name__ == '__main__':
    if len(sys.argv) != 2 or Path(sys.argv[1]).suffix != '.tgz':
        raise SystemExit('Expected a new .tgz destination')
    build(Path(sys.argv[1]))
