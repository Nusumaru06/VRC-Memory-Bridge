import tempfile
import os
import time
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'windows'))
import uploader
import credential_store

class TestV07(unittest.TestCase):
    def test_monthly_folder_and_filename_capture(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            nested=root/'2026-10';nested.mkdir()
            image=nested/'VRChat_2026-10-27_21-14-18.123_1920x1080.png'
            image.write_bytes(b'PNG_TEST')
            self.assertIn(image,list(uploader.photo_files(root)))
            dt,kind=uploader.capture_datetime(image)
            self.assertEqual(kind,'filename')
            self.assertTrue(dt.startswith('2026-10-27') or dt.startswith('2026-10-28'))

    def test_scan_upload_once_then_skip_ledger(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            image=root/'VRChat_2026-11-06_11-00-00_1920x1080.png'
            image.write_bytes(b'not real image')
            os.utime(image,(time.time()-20,time.time()-20))
            ledger={}
            cfg={'publishable_key':'public','supabase_url':'https://example.supabase.co'}
            with patch.object(uploader,'LEDGER',root/'upload_history.json'),patch.object(uploader,'request',return_value={}) as request:
                self.assertEqual(uploader.scan_once(cfg,root,'token','uid1',ledger),1)
                self.assertEqual(uploader.scan_once(cfg,root,'token','uid1',ledger),0)
                self.assertEqual(request.call_count,2)  # storage + metadata, once only
                self.assertEqual(len(ledger),1)

    def test_refresh_rotates_token(self):
        cfg={'publishable_key':'public','supabase_url':'https://example.supabase.co'}
        with patch.object(uploader,'load_session',return_value={'url':cfg['supabase_url'],'email':'test@example.com','user_id':'uid1','refresh_token':'old'}),patch.object(uploader,'save_session') as save,patch.object(uploader,'auth_request',return_value={'access_token':'next','refresh_token':'rotated','user':{'id':'uid1'}}) as call:
            self.assertEqual(uploader.refresh_and_save(cfg),('next','uid1'))
            self.assertEqual(call.call_args.args[2],{'refresh_token':'old'})
            save.assert_called_once_with(cfg['supabase_url'],'test@example.com','uid1','rotated')

    def test_secrets_never_plaintext_session(self):
        self.assertNotIn('password',credential_store.save_session.__code__.co_varnames)

if __name__=='__main__': unittest.main()
