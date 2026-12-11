# Lanza un comando (un solo Blender) y lo corta si la RAM libre del equipo baja de un umbral.
#   python guard.py [--min-gb 1.5] [--wait-gb 3.3] [--log archivo] -- <comando...>
# Sale con el código del comando, o 99 si lo cortó por memoria.

import ctypes
import subprocess
import sys
import time


class MEMORYSTATUSEX(ctypes.Structure):
    _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]


def free_gb():
    s = MEMORYSTATUSEX()
    s.dwLength = ctypes.sizeof(s)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(s))
    return s.ullAvailPhys / 2**30


class PMC(ctypes.Structure):
    _fields_ = [("cb", ctypes.c_ulong), ("PageFaultCount", ctypes.c_ulong), ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t), ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t), ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t), ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t)]


def child_gb(pid):
    h = ctypes.windll.kernel32.OpenProcess(0x1000 | 0x0010, False, pid)
    if not h:
        return 0.0
    c = PMC()
    c.cb = ctypes.sizeof(c)
    ctypes.windll.psapi.GetProcessMemoryInfo(h, ctypes.byref(c), c.cb)
    ctypes.windll.kernel32.CloseHandle(h)
    return c.WorkingSetSize / 2**30


args = sys.argv[1:]
cut = args.index("--")
opts, cmd = args[:cut], args[cut + 1 :]
min_gb = float(opts[opts.index("--min-gb") + 1]) if "--min-gb" in opts else 1.5
log = open(opts[opts.index("--log") + 1], "w", encoding="utf-8") if "--log" in opts else None
if "--wait-gb" in opts:  # espera (hasta 30 min) a que la RAM libre se mantenga sobre el umbral durante 30 s
    want, ok_since, t_wait = float(opts[opts.index("--wait-gb") + 1]), None, time.time()
    while time.time() - t_wait < 1800:
        if free_gb() >= want:
            ok_since = ok_since or time.time()
            if time.time() - ok_since >= 30:
                break
        else:
            ok_since = None
        time.sleep(1)
    print(f"esperó {time.time() - t_wait:.0f}s a tener {want} GB libres", flush=True)
print(f"RAM libre al empezar: {free_gb():.2f} GB", flush=True)
p = subprocess.Popen(cmd, stdout=log or None, stderr=subprocess.STDOUT)
low, peak, t0, last = 99.0, 0.0, time.time(), 0
while p.poll() is None:
    if time.time() - last > 2:
        last = time.time()
        print(f"  t={last - t0:4.0f}s libre={free_gb():.2f} GB proceso={child_gb(p.pid):.2f} GB", flush=True)
    f = free_gb()
    low = min(low, f)
    peak = max(peak, child_gb(p.pid))
    if f < min_gb:
        p.kill()
        p.wait()
        print(f"CORTADO: RAM libre {f:.2f} GB < {min_gb} GB (el proceso usaba hasta {peak:.2f} GB)", flush=True)
        sys.exit(99)
    time.sleep(0.5)
print(f"fin {p.returncode}; RAM libre mínima {low:.2f} GB; pico del proceso {peak:.2f} GB", flush=True)
sys.exit(p.returncode)
