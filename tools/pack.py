"""Build a deterministic npm tarball from a small audited allowlist. No lifecycle hooks."""
from pathlib import Path
import hashlib
import io
import gzip
import sys
import tarfile


def build(dest):
    root = Path(__file__).resolve().parents[1]
    files = ['package.json', 'cordis.patch.yml', 'index.mjs', 'client.js', 'icon.svg',
             'locale/zh.json', 'locale/en.json', 'README.md', 'ARCHITECTURE.md']
    for folder, suffix in [('lib', '.mjs'), ('docs', '.md')]:
        files.extend(p.relative_to(root).as_posix() for p in (root / folder).rglob('*' + suffix))
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode='wb', mtime=0, filename='') as stream:
        with tarfile.open(mode='w', fileobj=stream, format=tarfile.USTAR_FORMAT) as out:
            for name in sorted(files):
                p = root / name
                if not p.is_file() or p.resolve() != p or p.is_symlink():
                    raise ValueError('Unsupported source')
                data = p.read_bytes()
                entry = tarfile.TarInfo('package/' + name)
                entry.size, entry.mode, entry.mtime = len(data), 0o644, 0
                out.addfile(entry, io.BytesIO(data))
    artifact = buf.getvalue()
    with tarfile.open(fileobj=io.BytesIO(artifact), mode='r:gz') as archive:
        assert len(archive.getmembers()) == len(files)
        for name in files:
            assert archive.extractfile('package/' + name).read() == (root / name).read_bytes()
    with dest.open('xb') as output:
        output.write(artifact)
    print(f'{len(files)} files, {len(artifact)} bytes, SHA-256 {hashlib.sha256(artifact).hexdigest()}')


if __name__ == '__main__':
    if len(sys.argv) != 2 or Path(sys.argv[1]).suffix != '.tgz':
        raise SystemExit('Expected a new .tgz destination')
    build(Path(sys.argv[1]))
