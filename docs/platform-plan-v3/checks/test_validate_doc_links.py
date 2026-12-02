import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import validate_docs as validator


class LinkValidation(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory(prefix='aitab-doc-links-')
        self.addCleanup(temp.cleanup)
        self.repo = Path(temp.name).resolve()
        self.pack = self.repo / 'docs' / 'platform-plan-v3'
        self.doc = self.pack / 'records' / 'report.md'
        self.doc.parent.mkdir(parents=True)
        (self.pack / 'guide (v1).md').write_text('<a id="result"></a>\n', encoding='utf-8')
        self.artifacts = self.repo / 'artifacts'
        self.artifacts.mkdir()
        (self.artifacts / 'review data.json').write_text('{}', encoding='utf-8')

    def check(self, text, *, project=False):
        self.doc.write_text(text, encoding='utf-8')
        with patch.object(validator, 'ROOT', self.pack):
            report = validator.run(project_evidence=project)
        return {row['name']: row['status'] for row in report['checks']}, report['projectEvidenceLinks']

    def test_project_accepts_inline_and_reference_targets(self):
        checks, counts = self.check('''[内链](<../guide (v1).md#result> "title") · [原始回执][review] · [review][] · [review]
[review]:
  <../../../artifacts/review data.json> "JSON report"
[包外](../../../artifacts/review%20data.json?view=raw) · [网站](https://example.invalid/)
`[code](../../runtime/private.json)`
```markdown
[example](unavailable.md)
```
''', project=True)
        self.assertEqual(checks['Relative links resolve'], 'pass')
        self.assertEqual(checks['Explicit source anchors'], 'pass')
        self.assertEqual(checks['Project evidence links'], 'pass')
        self.assertEqual(counts, {'inline': 1, 'reference': 1})

    def test_portable_never_counts_absent_project_evidence_as_verified(self):
        text = '[record][v]\n\n[v]: ../../../artifacts/absent.json\n'
        portable, counts = self.check(text)
        project, _ = self.check(text, project=True)
        self.assertEqual(portable['Relative links resolve'], 'pass')
        self.assertEqual(portable['Project evidence links'], 'skipped')
        self.assertEqual(counts, {'inline': 0, 'reference': 1})
        self.assertEqual(project['Project evidence links'], 'fail')
        missing_pack, _ = self.check('[missing](../absent.md)')
        self.assertEqual(missing_pack['Relative links resolve'], 'fail')

    def test_unsafe_and_private_paths_are_rejected_in_both_modes(self):
        cases = ['../../../runtime/settings.json', '../../../../outside.json',
                 'file:///tmp/settings.json', '/tmp/settings.json', r'C:\Windows\file.txt',
                 '//host/share/file.txt', '../../../artifacts/../artifacts/review%20data.json',
                 '../../../artifacts/%2e%2e/runtime/config.json', '../../../artifacts/private/result.json',
                 '../../../artifacts/%2foutside.json', '../../../artifacts/%252e%252e/result.json',
                 '../../../artifacts/.dev.vars', '../../../artifacts/snapshot.sqlite3',
                 '../../../artifacts/credentials.json', '../../../artifacts/CON.txt']
        for project in (False, True):
            for target in cases:
                with self.subTest(project=project, target=target):
                    checks, _ = self.check(f'[evidence][r]\n\n[r]: {target}\n', project=project)
                    self.assertEqual(checks['Relative links resolve'], 'fail')

    def test_nested_reference_definition_cannot_hide_private_link(self):
        checks, _ = self.check('> [证据][r]\n>\n> [r]: ../../../runtime/settings.json\n', project=True)
        self.assertEqual(checks['Relative links resolve'], 'fail')

    def test_reparse_or_symlink_cannot_reach_private_directory(self):
        private = self.repo / 'runtime'
        private.mkdir()
        (private / 'witness.json').write_text('{}', encoding='utf-8')
        link = self.artifacts / 'alias'
        if os.name == 'nt':
            subprocess.run(['cmd.exe', '/d', '/c', 'mklink', '/J', str(link), str(private)],
                           check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=8)
        else:
            link.symlink_to(private, target_is_directory=True)
        checks, _ = self.check('[redirect](../../../artifacts/alias/witness.json)', project=True)
        self.assertEqual(checks['Project evidence links'], 'fail')

    def test_evidence_target_must_be_a_file(self):
        (self.artifacts / 'collection').mkdir()
        checks, _ = self.check('[reference](../../../artifacts/collection)', project=True)
        self.assertEqual(checks['Project evidence links'], 'fail')


if __name__ == '__main__':
    unittest.main(verbosity=2)
