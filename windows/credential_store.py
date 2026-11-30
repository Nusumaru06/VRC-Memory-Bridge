"""Windows DPAPI-protected Supabase refresh session. No passwords saved.

The encryption key is managed by Windows for the logged-in user. These files
are not portable to another Windows account or PC.
"""
import base64
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path

SESSION_PATH = Path(os.environ.get('LOCALAPPDATA',str(Path.home()))) / 'VRCMemoryBridge' / 'session.dat'

class DATA_BLOB(ctypes.Structure):
    _fields_ = [('cbData',wintypes.DWORD),('pbData',ctypes.POINTER(ctypes.c_byte))]

def _blob(data:bytes):
    buffer=ctypes.create_string_buffer(data)
    return DATA_BLOB(len(data),ctypes.cast(buffer,ctypes.POINTER(ctypes.c_byte))),buffer

def _crypt(data:bytes, decrypt:bool=False)->bytes:
    if os.name!='nt':
        raise RuntimeError('安全なログイン保存はWindows専用です')
    source,hold=_blob(data)
    result=DATA_BLOB()
    crypt32=ctypes.windll.crypt32
    kernel32=ctypes.windll.kernel32
    # Explicit pointer-sized signatures are required on 64-bit Windows.
    prot=crypt32.CryptProtectData
    prot.argtypes=[ctypes.POINTER(DATA_BLOB),ctypes.c_wchar_p,ctypes.POINTER(DATA_BLOB),ctypes.c_void_p,ctypes.c_void_p,wintypes.DWORD,ctypes.POINTER(DATA_BLOB)]
    prot.restype=wintypes.BOOL
    unprot=crypt32.CryptUnprotectData
    unprot.argtypes=[ctypes.POINTER(DATA_BLOB),ctypes.c_void_p,ctypes.POINTER(DATA_BLOB),ctypes.c_void_p,ctypes.c_void_p,wintypes.DWORD,ctypes.POINTER(DATA_BLOB)]
    unprot.restype=wintypes.BOOL
    free=kernel32.LocalFree
    free.argtypes=[ctypes.c_void_p]
    free.restype=ctypes.c_void_p
    flags=1 # CRYPTPROTECT_UI_FORBIDDEN
    if decrypt:
        ok=crypt32.CryptUnprotectData(ctypes.byref(source),None,None,None,None,flags,ctypes.byref(result))
    else:
        ok=crypt32.CryptProtectData(ctypes.byref(source),'VRC Memory Bridge',None,None,None,flags,ctypes.byref(result))
    if not ok:raise ctypes.WinError()
    try:return ctypes.string_at(result.pbData,result.cbData)
    finally:free(ctypes.cast(result.pbData,ctypes.c_void_p))

def save_session(project_url:str,email:str,user_id:str,refresh_token:str):
    if not refresh_token:raise ValueError('更新トークンがありません')
    payload=json.dumps({'url':project_url,'email':email,'user_id':user_id,'refresh_token':refresh_token}).encode('utf-8')
    SESSION_PATH.parent.mkdir(parents=True,exist_ok=True)
    sealed=base64.b64encode(_crypt(payload))
    tmp=SESSION_PATH.with_suffix('.tmp')
    tmp.write_bytes(sealed)
    tmp.replace(SESSION_PATH)

def load_session(project_url:str):
    if not SESSION_PATH.exists():return None
    try:
        obj=json.loads(_crypt(base64.b64decode(SESSION_PATH.read_bytes()),decrypt=True))
        if obj.get('url')!=project_url:return None
        return obj
    except (ValueError, OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise RuntimeError('保存済みログインを読み取れません。再ログインしてください') from exc

def forget_session():
    try:SESSION_PATH.unlink()
    except FileNotFoundError:pass
