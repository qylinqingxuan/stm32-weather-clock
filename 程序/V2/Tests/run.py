"""电脑端回归测试。先通过 Keil 重新构建天气时钟工程。"""
# 先编译运行 C 测试，再检查 Keil 输出的固件内容。
from pathlib import Path
import tempfile,subprocess,sys,os
root=Path(__file__).resolve().parents[1]
def run(*items):
    print('>',*(str(x) for x in items),flush=True)
    subprocess.run(items,cwd=root,check=True)
with tempfile.TemporaryDirectory() as tmp:
    exe=Path(tmp)/('clock-test.exe' if os.name=='nt' else 'clock-test')
    run('gcc','-std=c99','-O2','-Wall','-Wextra','-Werror','-DCLOCK_TEST','-IApp','-ITests',
        'Tests/check.c','App/setup.c','App/provision.c','App/settings.c','App/cw_data.c','-o',exe)
    run(exe)
    run(sys.executable,'Tests/verify.py','--host',exe)
if '--browser' in sys.argv:run(sys.executable,'Tests/browser.py')
