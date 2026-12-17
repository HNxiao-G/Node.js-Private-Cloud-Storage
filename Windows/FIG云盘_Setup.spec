# -*- mode: python ; coding: utf-8 -*-


a = Analysis(
    ['installer_gui.py'],
    pathex=[],
    binaries=[],
    datas=[('server.js', '.'), ('C:\\Users\\ZH522\\Desktop\\clouddrive-windows\\dist\\FIG云盘V6A.exe', '.')],
    hiddenimports=['tkinter', 'win32com.client'],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='FIG云盘_Setup',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
