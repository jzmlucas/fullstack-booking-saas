import importlib.util, pathlib, tempfile, unittest, zipfile
P=pathlib.Path(__file__).with_name('clubes-consolidar.py')
spec=importlib.util.spec_from_file_location('clubes_consolidar',P); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
class ConsolidationTests(unittest.TestCase):
    def test_detects_conflict(self):
        with tempfile.TemporaryDirectory() as tmp:
            a,b=[pathlib.Path(tmp)/n for n in ('folhaagenda-clubes-parte1.zip','folhaagenda-clubes-parte2.zip')]
            for p,data in [(a,'old'),(b,'new')]:
                with zipfile.ZipFile(p,'w') as z:z.writestr('folhaagenda/lib/test.ts',data)
            r=m.inspect([a,b]);self.assertIn('lib/test.ts',r['conflicts'])
    def test_rejects_traversal(self):
        with tempfile.TemporaryDirectory() as tmp:
            a=pathlib.Path(tmp)/'bad.zip'
            with zipfile.ZipFile(a,'w') as z:z.writestr('folhaagenda/../../secret','oops')
            self.assertTrue(m.inspect([a])['problems'])
    def test_identical_replacements_are_not_conflicts(self):
        with tempfile.TemporaryDirectory() as tmp:
            paths=[pathlib.Path(tmp)/f'{n}.zip' for n in ('a','b')]
            for p in paths:
                with zipfile.ZipFile(p,'w') as z:z.writestr('folhaagenda/lib/test.ts','same')
            self.assertFalse(m.inspect(paths)['conflicts'])
if __name__=='__main__': unittest.main()
