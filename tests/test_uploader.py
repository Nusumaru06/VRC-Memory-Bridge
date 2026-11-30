import importlib.util
import sys
import tempfile
import time
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'windows'))
spec=importlib.util.spec_from_file_location('uploader',Path(__file__).parents[1]/'windows'/'uploader.py')
u=importlib.util.module_from_spec(spec);spec.loader.exec_module(u)
class SyncTests(unittest.TestCase):
 def test_file_signature_changes_when_image_changes(self):
  with tempfile.TemporaryDirectory() as d:
   root=Path(d);p=root/'VRChat_2026.png';p.write_bytes(b'image')
   a=u.file_signature(p,root);p.write_bytes(b'image_more')
   self.assertNotEqual(a,u.file_signature(p,root))
 def test_only_images_detected(self):
  with tempfile.TemporaryDirectory() as d:
   root=Path(d);(root/'one.png').write_bytes(b'x');(root/'readme.txt').write_text('x');(root/'sub').mkdir();(root/'sub'/'two.JPG').write_bytes(b'y')
   self.assertEqual(len(list(u.photo_files(root))),2)
 def test_deterministic_signature(self):
  with tempfile.TemporaryDirectory() as d:
   root=Path(d);p=root/'a.png';p.write_bytes(b'image')
   self.assertEqual(u.file_signature(p,root),u.file_signature(p,root))
if __name__=='__main__':unittest.main()
