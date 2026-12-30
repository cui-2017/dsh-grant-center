"""Run from the project root with python -B -m unittest tools.test_pack."""
from contextlib import nullcontext, redirect_stdout
import io
import json
from pathlib import Path
import stat
import tarfile
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, Mock, patch

from tools import pack


class PackTest(unittest.TestCase):
    def setUp(self):
        self.manifest = json.loads((pack.ROOT / 'package.json').read_bytes())
        self.license = (pack.ROOT / 'LICENSE').read_bytes()
        self.files = self.manifest['files']
        self.sources = {name: name.encode('ascii') for name in self.files}
        self.sources['package.json'] = json.dumps(self.manifest).encode('ascii')
        self.sources['LICENSE'] = self.license
        self.enterContext(redirect_stdout(io.StringIO()))

    def read_source(self, root, name):
        if name not in self.sources:
            raise ValueError(f'Missing or unsupported release file: {name}')
        return self.sources[name]

    def build_archive(self):
        dest = Mock(spec=Path)
        with io.BytesIO() as output, patch.object(pack, 'read_source', self.read_source):
            dest.open.return_value = nullcontext(output)
            pack.build(dest)
            dest.open.assert_called_once_with('xb')
            return output.getvalue()

    def test_release_contains_only_listed_files_and_is_reproducible(self):
        for name in ('lib/local.mjs', 'docs/notes.md', 'docs/images/local.svg',
                     'test/scratch.test.mjs', 'tools/pack.py', 'local.txt'):
            self.sources[name] = b'synthetic extra file'

        artifact = self.build_archive()
        self.assertEqual(artifact, self.build_archive())
        self.assertEqual(artifact[4:8], bytes(4))
        self.assertEqual(len(self.files), 35)

        with tarfile.open(fileobj=io.BytesIO(artifact), mode='r:gz') as archive:
            self.assertEqual(archive.getnames(), ['package/' + name for name in sorted(self.files)])
            with archive.extractfile('package/LICENSE') as license_file:
                self.assertEqual(license_file.read(), self.license)
            with archive.extractfile('package/package.json') as manifest_file:
                self.assertEqual(json.load(manifest_file)['license'], 'MIT')
            for entry in archive.getmembers():
                self.assertTrue(entry.isfile())
                self.assertEqual((entry.mode, entry.mtime), (0o644, 0))

    def test_missing_release_file_does_not_create_destination(self):
        del self.sources['LICENSE']
        dest = Mock(spec=Path)
        with patch.object(pack, 'read_source', self.read_source):
            with self.assertRaisesRegex(ValueError, 'LICENSE'):
                pack.build(dest)
        dest.open.assert_not_called()

    def test_existing_destination_is_preserved(self):
        dest = Mock(spec=Path)
        dest.open.side_effect = FileExistsError('existing archive')
        with patch.object(pack, 'read_source', self.read_source):
            with self.assertRaises(FileExistsError):
                pack.build(dest)
        dest.open.assert_called_once_with('xb')

    def test_file_list_rejects_wildcards_and_paths_outside_the_root(self):
        for name in ('lib/*.mjs', 'docs/../private.md', '/private.md', 'C:/private.md',
                     r'docs\..\private.md'):
            with self.subTest(name=name):
                manifest = {**self.manifest, 'files': [*self.files, name]}
                self.sources['package.json'] = json.dumps(manifest).encode('ascii')
                dest = Mock(spec=Path)
                with patch.object(pack, 'read_source', self.read_source):
                    with self.assertRaisesRegex(ValueError, 'exact relative paths'):
                        pack.build(dest)
                dest.open.assert_not_called()

    def test_source_refuses_directories_and_links(self):
        for mode, links in ((stat.S_IFDIR, 1), (stat.S_IFLNK, 1), (stat.S_IFREG, 2)):
            with self.subTest(mode=mode, links=links):
                root = MagicMock(spec=Path)
                path = root.__truediv__.return_value
                path.lstat.return_value = SimpleNamespace(st_mode=mode, st_nlink=links)
                with self.assertRaisesRegex(ValueError, 'LICENSE'):
                    pack.read_source(root, 'LICENSE')
                path.open.assert_not_called()


if __name__ == '__main__':
    unittest.main()
