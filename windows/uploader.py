"""VRChat photo uploader. Standard library only; no password is stored.

Configured via config.json. Ledger remembers uploads to prevent deleted pictures returning.
"""
import argparse
import getpass
import hashlib
import json
import mimetypes
import os
import re
from pathlib import Path
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from credential_store import save_session,load_session,forget_session
from datetime import datetime, timezone

BASE=Path(__file__).resolve().parent
CONFIG=BASE/'config.json'
LEDGER=BASE/'upload_history.json'
EXTS={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'}

def request(url,method='GET',headers=None,body=None):
    req=urllib.request.Request(url,data=body,headers=headers or {},method=method)
    try:
        with urllib.request.urlopen(req,timeout=90) as response:
            raw=response.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        msg=e.read().decode('utf-8','replace')[:600]
        raise RuntimeError(f'HTTP {e.code}: {msg}') from e

def load_config():
    if not CONFIG.exists():
        raise SystemExit('config.json がありません。config.example.json をコピーして編集してください。')
    cfg=json.loads(CONFIG.read_text(encoding='utf-8'))
    cfg['supabase_url']=cfg['supabase_url'].rstrip('/')
    root=Path(os.path.expandvars(os.path.expanduser(cfg['photos_folder'])))
    if not root.exists():raise SystemExit(f'写真フォルダがありません: {root}')
    return cfg,root

def load_ledger():
    if LEDGER.exists():return json.loads(LEDGER.read_text(encoding='utf-8'))
    return {}

def save_ledger(data):
    tmp=LEDGER.with_suffix('.tmp')
    tmp.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
    tmp.replace(LEDGER)

def auth_request(cfg, grant, payload):
    key=cfg['publishable_key'];url=cfg['supabase_url']
    return request(url+'/auth/v1/token?grant_type='+grant,'POST',
                   {'apikey':key,'Content-Type':'application/json'},json.dumps(payload).encode())

def login(cfg,email,password):
    """Compatible with the existing command-line flow; password not persisted."""
    response=auth_request(cfg,'password',{'email':email,'password':password})
    return response['access_token'],response['user']['id']

def sign_in_and_save(cfg,email,password):
    response=auth_request(cfg,'password',{'email':email,'password':password})
    save_session(cfg['supabase_url'],email,response['user']['id'],response['refresh_token'])
    return response['access_token'],response['user']['id']

def refresh_and_save(cfg):
    existing=load_session(cfg['supabase_url'])
    if not existing:raise RuntimeError('保存済みログインがありません。設定画面からログインしてください')
    response=auth_request(cfg,'refresh_token',{'refresh_token':existing['refresh_token']})
    user_id=response['user']['id']
    if user_id!=existing['user_id']:
        raise RuntimeError('ログインユーザーが変わりました。再ログインしてください')
    save_session(cfg['supabase_url'],existing['email'],user_id,response['refresh_token'])
    return response['access_token'],user_id

def photo_files(root):
    return (p for p in root.rglob('*') if p.is_file() and p.suffix.lower() in EXTS)

def file_signature(p,root):
    stat=p.stat()
    rel=str(p.relative_to(root)).replace('\\','/')
    return hashlib.sha256(f'{rel}|{stat.st_size}|{stat.st_mtime_ns}'.encode()).hexdigest()

# Standard VRChat camera names contain local capture time, e.g.
# VRChat_2026-10-27_21-14-18.123_1920x1080.png
# Match only the VRChat prefix to avoid inferring dates from arbitrary filenames.
VRCHAT_DATE_RE=re.compile(
    r'^VRChat[_ -](\d{4})[-_](\d{1,2})[-_](\d{1,2})[_ -](\d{1,2})[-_:](\d{1,2})[-_:](\d{1,2})(?:[.\-_]\d{1,6})?(?=[_. -]|$)',
    re.IGNORECASE)

def capture_datetime(p):
    match=VRCHAT_DATE_RE.match(p.stem)
    if match:
        try:
            # VRChat filenames use the Windows local time. Attach the PC's
            # local timezone when recording to the database in UTC.
            local=datetime(*map(int,match.groups())).astimezone()
            return local.astimezone(timezone.utc).isoformat(), 'filename'
        except ValueError:
            pass
    return datetime.fromtimestamp(p.stat().st_mtime,timezone.utc).isoformat(), 'mtime'

def upload_one(cfg,p,root,token,user_id,ledger):
    # files that are still being written are skipped until the next scan
    stat=p.stat()
    if time.time()-stat.st_mtime<8:return False
    signature=file_signature(p,root)
    if signature in ledger:return False
    ext=p.suffix.lower()
    # deterministic key: retry is safe, even if the previous upload succeeded before metadata insertion
    key=f'{user_id}/{signature}{ext}'
    headers={'apikey':cfg['publishable_key'],'Authorization':'Bearer '+token}
    data=p.read_bytes()
    upload_headers={**headers,'Content-Type':EXTS[ext],'x-upsert':'true'}
    request(cfg['supabase_url']+'/storage/v1/object/photos/'+key,'POST',upload_headers,data)
    captured,source=capture_datetime(p)
    row={'owner_id':user_id,'storage_path':key,'filename':p.name,'captured_at':captured}
    request(cfg['supabase_url']+'/rest/v1/photos?on_conflict=storage_path','POST',{
        **headers,'Content-Type':'application/json','Prefer':'resolution=ignore-duplicates,return=minimal'
    },json.dumps(row).encode())
    ledger[signature]={'file':str(p),'storage_path':key,'uploaded_at':datetime.now(timezone.utc).isoformat()}
    save_ledger(ledger)
    print('✔',p.name, f'(撮影日時: {source})',flush=True)
    return True

def metadata_exists(cfg, token, key):
    # Exact storage path comparison (avoid sending raw user paths in a URL)
    q=urllib.parse.urlencode({'select':'id','storage_path':'eq.'+key,'limit':'1'})
    rows=request(cfg['supabase_url']+'/rest/v1/photos?'+q,headers={
        'apikey':cfg['publishable_key'],'Authorization':'Bearer '+token})
    return bool(rows)

def restore_missing(cfg,root,token,user_id,ledger):
    # Explicit opt-in; intentional deletions never restore during normal auto sync.
    missing=[]
    for p in photo_files(root):
        signature=file_signature(p,root)
        if signature not in ledger:
            continue  # new files are handled by the ordinary scan
        entry=ledger[signature]
        old_key=entry.get('storage_path') or f'{user_id}/{signature}{p.suffix.lower()}'
        if not metadata_exists(cfg,token,old_key):
            missing.append((p,signature))
    print(f'クラウドに存在しないアップロード履歴: {len(missing)} 件')
    if not missing:
        return
    choice=input('これらを再アップロードしますか？ [yes/N]: ').strip().lower()
    if choice!='yes':
        print('キャンセルしました。');return
    for p,signature in missing:
        if not p.exists():continue
        ext=p.suffix.lower()
        # A fresh object key avoids overwrite/update-policy problems with orphaned objects.
        key=f'{user_id}/restored-{uuid.uuid4().hex}{ext}'
        headers={'apikey':cfg['publishable_key'],'Authorization':'Bearer '+token}
        request(cfg['supabase_url']+'/storage/v1/object/photos/'+key,'POST',{
            **headers,'Content-Type':EXTS[ext]},p.read_bytes())
        captured,_=capture_datetime(p)
        try:
            request(cfg['supabase_url']+'/rest/v1/photos','POST',{
                **headers,'Content-Type':'application/json','Prefer':'return=minimal'
            },json.dumps({'owner_id':user_id,'storage_path':key,'filename':p.name,'captured_at':captured}).encode())
        except Exception:
            # Keep original ledger untouched if metadata registration fails; manual retry is possible.
            raise
        ledger[signature]={'file':str(p),'storage_path':key,'uploaded_at':datetime.now(timezone.utc).isoformat(),'restored':True}
        save_ledger(ledger)
        print('復元:',p.name,flush=True)

def repair_dates(cfg,root,token,user_id,ledger):
    """Opt-in date-only repair of already uploaded VRChat-named photos.

    Never uploads, removes, or changes the favorite/album membership.
    Only update exact owned storage paths backed by the local ledger.
    """
    candidates=[]
    for p in photo_files(root):
        signature=file_signature(p,root)
        entry=ledger.get(signature)
        if not entry:continue
        captured,source=capture_datetime(p)
        if source!='filename':continue
        key=entry.get('storage_path') or f'{user_id}/{signature}{p.suffix.lower()}'
        if not key.startswith(user_id+'/'):continue
        q=urllib.parse.urlencode({'select':'id,captured_at','storage_path':'eq.'+key,'owner_id':'eq.'+user_id,'limit':'1'})
        rows=request(cfg['supabase_url']+'/rest/v1/photos?'+q,headers={
            'apikey':cfg['publishable_key'],'Authorization':'Bearer '+token})
        if not rows:continue
        old=rows[0].get('captured_at')
        try:
            if old and datetime.fromisoformat(old.replace('Z','+00:00'))==datetime.fromisoformat(captured):continue
        except ValueError:
            pass
        candidates.append((p,rows[0]['id'],captured,old))
    print(f'撮影日時を修正できる写真: {len(candidates)} 件')
    if not candidates:return
    for p,_,new,old in candidates[:20]:
        print(f'  {p.name}: {old or "未設定"} -> {new}')
    if len(candidates)>20:print(f'  ...ほか {len(candidates)-20} 件')
    choice=input('撮影日時だけを更新しますか？ [yes/N]: ').strip().lower()
    if choice!='yes':
        print('キャンセルしました。');return
    headers={'apikey':cfg['publishable_key'],'Authorization':'Bearer '+token,'Content-Type':'application/json','Prefer':'return=minimal'}
    for p,row_id,captured,_ in candidates:
        q=urllib.parse.urlencode({'id':'eq.'+str(row_id),'owner_id':'eq.'+user_id})
        request(cfg['supabase_url']+'/rest/v1/photos?'+q,'PATCH',headers,
                json.dumps({'captured_at':captured}).encode())
        print('撮影日時を更新:',p.name,flush=True)
    print(f'撮影日時の修正完了: {len(candidates)} 件')


def scan_once(cfg,root,token,user_id,history,on_uploaded=None,on_error=None,stop_event=None):
    added=0
    for file in photo_files(root):
        if stop_event is not None and stop_event.is_set():break
        try:
            if upload_one(cfg,file,root,token,user_id,history):
                added+=1
                if on_uploaded:on_uploaded(file.name)
        except (OSError,RuntimeError,ValueError) as e:
            if on_error:on_error(file.name,str(e))
            else:print('再試行予定:',file.name,e,file=sys.stderr)
    return added

def main():
    parser=argparse.ArgumentParser(description='VRC Memory Bridge Windows同期')
    parser.add_argument('--restore-missing',action='store_true',help='アップロード履歴にあるがDBにない写真を、確認後に再送する')
    parser.add_argument('--once',action='store_true',help='監視せず1回だけ通常スキャンする')
    parser.add_argument('--repair-dates',action='store_true',help='転送済みVRChat写真の撮影日時をファイル名から修正する（確認あり）')
    args=parser.parse_args()
    cfg,root=load_config()
    print('VRC Memory Bridge - Windows同期');print('監視:',root)
    email=input('Supabase登録メール: ').strip()
    password=getpass.getpass('パスワード（保存されません）: ')
    token,user_id=login(cfg,email,password)
    del password
    print('ログイン成功。新しい写真を自動アップロードします。終了は Ctrl+C')
    history=load_ledger()
    if args.restore_missing:
        restore_missing(cfg,root,token,user_id,history)
        return
    if args.repair_dates:
        repair_dates(cfg,root,token,user_id,history)
        return
    sleep_time=max(10,int(cfg.get('scan_interval_seconds',30)))
    last_login=time.time()
    try:
        while True:
            # JWT generally expires in one hour; reauthentication avoids storing refresh credentials
            if time.time()-last_login>2700:
                print('セキュリティのため再ログインが必要です。')
                pw=getpass.getpass('パスワード: ')
                token,user_id=login(cfg,email,pw);del pw
                last_login=time.time()
            added=0
            for file in photo_files(root):
                try:
                    if upload_one(cfg,file,root,token,user_id,history):added+=1
                except (OSError,RuntimeError) as e:print('再試行予定:',file.name,e,file=sys.stderr)
            if added:print(f'この回の転送: {added}枚')
            if args.once:break
            time.sleep(sleep_time)
    except KeyboardInterrupt:print('\n同期を終了しました。')

if __name__=='__main__':main()
