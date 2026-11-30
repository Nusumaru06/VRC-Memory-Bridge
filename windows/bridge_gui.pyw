"""VRC Memory Bridge: tkinter Windows desktop controller (stdlib only)."""
import ctypes
from datetime import datetime
import json
import os
from pathlib import Path
import queue
import sys
import threading
import time
import tkinter as tk
from tkinter import ttk, messagebox
import winreg

import uploader
from credential_store import load_session,forget_session

BASE=Path(__file__).resolve().parent
APP_NAME='VRC Memory Bridge'
RUN_KEY=r'Software\Microsoft\Windows\CurrentVersion\Run'
RUN_VALUE='VRCMemoryBridge'

class Bridge:
    def __init__(self,root):
        self.root=root
        self.root.title(APP_NAME+' v0.7.0')
        self.root.geometry('630x560')
        self.root.minsize(520,430)
        self.root.protocol('WM_DELETE_WINDOW',self.on_close)
        self.events=queue.Queue()
        self.stop_event=threading.Event()
        self.scan_now=threading.Event()
        self.worker=None
        self.cfg=None
        self.folder=None
        self.token=None
        self.user_id=None
        self.last_auth=0
        self.sent=0
        self.fail=0
        self.status=tk.StringVar(value='起動中')
        self.count=tk.StringVar(value='今回の起動で送信 0枚 / エラー 0件')
        self.folder_text=tk.StringVar(value='')
        self.account=tk.StringVar(value='未ログイン')
        self.startup=tk.BooleanVar(value=self.is_startup_enabled())
        self.email=tk.StringVar()
        self.password=tk.StringVar()
        self.build()
        self.root.after(100,self.drain_events)
        try:
            self.cfg,self.folder=uploader.load_config()
            self.folder_text.set(str(self.folder))
            saved=load_session(self.cfg['supabase_url'])
            if saved:
                self.account.set(saved['email'])
                self.start()
            else:self.status.set('ログインしてください（パスワードは保存されません）')
        except Exception as e:
            self.status.set('設定を確認してください')
            self.log('設定エラー: '+str(e))
        if '--minimized' in sys.argv:self.root.after(250, self.root.iconify)

    def build(self):
        outer=ttk.Frame(self.root,padding=18)
        outer.pack(fill='both',expand=True)
        ttk.Label(outer,text='VRC Memory Bridge',font=('Segoe UI',18,'bold')).pack(anchor='w')
        ttk.Label(outer,text='Windows 写真自動同期 v0.7.0').pack(anchor='w',pady=(0,14))
        status=ttk.LabelFrame(outer,text='同期ステータス',padding=10)
        status.pack(fill='x')
        ttk.Label(status,textvariable=self.status,wraplength=560).pack(anchor='w')
        ttk.Label(status,textvariable=self.count).pack(anchor='w',pady=(5,0))
        ttk.Label(status,textvariable=self.folder_text,wraplength=560).pack(anchor='w',pady=(4,0))
        auth=ttk.LabelFrame(outer,text='Supabase ログイン（最初の1回）',padding=10)
        auth.pack(fill='x',pady=12)
        ttk.Label(auth,textvariable=self.account).grid(row=0,column=0,columnspan=3,sticky='w',pady=(0,6))
        ttk.Label(auth,text='メール').grid(row=1,column=0,sticky='w')
        ttk.Entry(auth,textvariable=self.email,width=32).grid(row=1,column=1,sticky='ew',padx=8)
        ttk.Label(auth,text='パスワード').grid(row=2,column=0,sticky='w')
        ttk.Entry(auth,textvariable=self.password,show='●',width=32).grid(row=2,column=1,sticky='ew',padx=8,pady=4)
        ttk.Button(auth,text='ログイン',command=self.login_clicked).grid(row=1,column=2,rowspan=2,padx=4)
        ttk.Button(auth,text='保存済みログインを解除',command=self.logout_clicked).grid(row=3,column=1,sticky='w',pady=(4,0))
        auth.columnconfigure(1,weight=1)
        actions=ttk.Frame(outer)
        actions.pack(fill='x',pady=(0,8))
        self.start_btn=ttk.Button(actions,text='同期を開始',command=self.start)
        self.start_btn.pack(side='left',padx=(0,8))
        ttk.Button(actions,text='今すぐ確認',command=self.sync_clicked).pack(side='left',padx=(0,8))
        ttk.Button(actions,text='同期を停止',command=self.stop).pack(side='left')
        ttk.Checkbutton(outer,text='Windowsログイン時に自動起動（最小化）',variable=self.startup,command=self.toggle_startup).pack(anchor='w',pady=(0,8))
        ttk.Label(outer,text='× で終了 / ― で最小化。自動同期中はPCが起動している必要があります。',wraplength=570).pack(anchor='w')
        frame=ttk.LabelFrame(outer,text='実行ログ（この起動中）',padding=6)
        frame.pack(fill='both',expand=True,pady=(9,0))
        self.logbox=tk.Text(frame,height=9,state='disabled',wrap='word',font=('Consolas',9))
        self.logbox.pack(fill='both',expand=True)

    def log(self,text):
        # Never write passwords, access tokens, or refresh tokens to logs.
        stamp=datetime.now().strftime('%H:%M:%S')
        self.logbox.configure(state='normal')
        self.logbox.insert('end',f'[{stamp}] {text}\n')
        self.logbox.see('end')
        self.logbox.configure(state='disabled')

    def drain_events(self):
        try:
            while True:
                kind,*args=self.events.get_nowait()
                if kind=='log':self.log(args[0])
                elif kind=='status':self.status.set(args[0])
                elif kind=='account':self.account.set(args[0])
                elif kind=='sent':self.sent+=1;self.count.set(f'今回の起動で送信 {self.sent}枚 / エラー {self.fail}件');self.log('送信: '+args[0])
                elif kind=='fail':self.fail+=1;self.count.set(f'今回の起動で送信 {self.sent}枚 / エラー {self.fail}件');self.log('送信エラー: '+args[0])
                elif kind=='authdone':self.password.set('');self.account.set(args[0]);self.start()
                elif kind=='authfail':self.password.set('');self.status.set('ログイン失敗');self.log('ログイン失敗: '+args[0]);messagebox.showerror('ログイン失敗',args[0])
        except queue.Empty:pass
        self.root.after(100,self.drain_events)

    def login_clicked(self):
        if not self.cfg:
            messagebox.showerror('設定エラー','config.json と写真フォルダを確認してください')
            return
        email=self.email.get().strip()
        password=self.password.get()
        if not email or not password:return
        self.status.set('ログイン中…')
        def job():
            try:
                _,user=uploader.sign_in_and_save(self.cfg,email,password)
                self.events.put(('authdone',email))
            except Exception as exc:
                self.events.put(('authfail',str(exc)))
        threading.Thread(target=job,daemon=True).start()

    def logout_clicked(self):
        self.stop()
        forget_session()
        self.account.set('未ログイン')
        self.status.set('保存済みログインを解除しました')
        self.log('ログインを解除しました')

    def start(self):
        if self.worker and self.worker.is_alive():return
        if not self.cfg or not self.folder:
            self.status.set('設定ファイルを確認してください')
            return
        self.stop_event.clear()
        self.scan_now.set()
        self.worker=threading.Thread(target=self.work,daemon=True)
        self.worker.start()

    def stop(self):
        self.stop_event.set()
        self.scan_now.set()
        self.status.set('停止指示を受け付けました')

    def sync_clicked(self):
        if not self.worker or not self.worker.is_alive():
            self.start()
        else:
            self.scan_now.set()
            self.log('手動確認を予約しました')

    def work(self):
        try:
            self.events.put(('status','保存済みログインを確認中…'))
            self.token,self.user_id=uploader.refresh_and_save(self.cfg)
            self.last_auth=time.monotonic()
            self.events.put(('status','自動同期中'))
            history=uploader.load_ledger()
            while not self.stop_event.is_set():
                # Refresh well before the one-hour access-token expiry.
                if time.monotonic()-self.last_auth > 35*60:
                    self.token,self.user_id=uploader.refresh_and_save(self.cfg)
                    self.last_auth=time.monotonic()
                self.scan_now.clear()
                new=uploader.scan_once(self.cfg,self.folder,self.token,self.user_id,history,
                    on_uploaded=lambda name:self.events.put(('sent',name)),
                    on_error=lambda name,error:self.events.put(('fail',name+' ('+error[:140]+')')),
                    stop_event=self.stop_event)
                self.events.put(('status','自動同期中 · 最終確認 '+datetime.now().strftime('%H:%M:%S')))
                if new:self.events.put(('log',f'今回の確認で {new} 枚を同期しました'))
                # Event permits immediate manual scan and stop.
                self.scan_now.wait(timeout=max(10,int(self.cfg.get('scan_interval_seconds',30))))
            self.events.put(('status','同期停止'))
        except Exception as exc:
            self.events.put(('status','同期停止：再ログインまたは設定確認が必要'))
            self.events.put(('log','同期停止: '+str(exc)[:250]))

    def command_line(self):
        pythonw=Path(sys.executable).with_name('pythonw.exe')
        executable=pythonw if pythonw.exists() else Path(sys.executable)
        script=BASE/'bridge_gui.pyw'
        return f'"{executable}" "{script}" --minimized'

    def is_startup_enabled(self):
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER,RUN_KEY) as key:
                winreg.QueryValueEx(key,RUN_VALUE)
            return True
        except OSError:return False

    def toggle_startup(self):
        try:
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER,RUN_KEY) as key:
                if self.startup.get():winreg.SetValueEx(key,RUN_VALUE,0,winreg.REG_SZ,self.command_line())
                else:
                    try:winreg.DeleteValue(key,RUN_VALUE)
                    except FileNotFoundError:pass
            self.log('Windows自動起動: '+('ON' if self.startup.get() else 'OFF'))
        except Exception as exc:
            self.startup.set(self.is_startup_enabled())
            messagebox.showerror('自動起動の設定に失敗',str(exc))

    def on_close(self):
        self.stop_event.set()
        self.root.destroy()

if __name__=='__main__':
    root=tk.Tk()
    style=ttk.Style(root)
    try:style.theme_use('vista')
    except tk.TclError:pass
    Bridge(root)
    root.mainloop()
