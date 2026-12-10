"""DXF dung ra mo duoc bang DxfWorkingTree (qua CLI that, khong mock)."""
import json
import os
import subprocess
import sys

import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))


def find_dotnet():
    local = os.path.join(os.environ.get("LocalAppData", ""), r"Microsoft\dotnet\dotnet.exe")
    if local and os.path.exists(local):
        return local
    return "dotnet"


@pytest.fixture(scope="session")
def cli_dll():
    dotnet = find_dotnet()
    env = dict(os.environ)
    proc = subprocess.run(
        [dotnet, "build", r"client\CadGit.Cli", "-c", "Debug", "--nologo", "-v", "q"],
        capture_output=True, text=True, env=env, cwd=ROOT,
    )
    assert proc.returncode == 0, f"build CLI loi: {proc.stdout[-2000:]}{proc.stderr[-2000:]}"
    dll = os.path.join(ROOT, "client", "CadGit.Cli", "bin", "Debug", "net10.0", "cadgit.dll")
    assert os.path.exists(dll), f"khong thay {dll}"
    return dll


def run_cli(dll, *args, env_extra=None):
    dotnet = find_dotnet()
    env = dict(os.environ)
    env.update(env_extra or {})
    proc = subprocess.run(
        [dotnet, dll, *args], capture_output=True, env=env, cwd=ROOT,
    )
    return proc


def decode_output(data: bytes) -> str:
    for encoding in ("utf-16", "utf-8-sig", "utf-8"):
        try:
            return data.decode(encoding)
        except UnicodeError:
            continue
    return data.decode("utf-8", errors="replace")


def test_cli_mo_duoc_dxf_osm(tmp_path, cli_dll):
    dxf = str(tmp_path / "w.dxf")
    repo = dxf + ".cadgit"
    home = str(tmp_path / "home")
    os.makedirs(home)
    with open(os.path.join(home, "config.json"), "w", encoding="utf-8") as handle:
        handle.write('{"Server":null,"TokenProtected":null,'
                     '"AuthorId":1,"AuthorName":"osm-test"}')
    env_extra = {"CADGIT_HOME": home, "PYTHONHASHSEED": "0"}

    # init tao DXF trong + kho, roi chep de file da dung len (CLI init
    # khong nhan file co san).
    proc = run_cli(cli_dll, "--wt", "dxf:" + dxf, "--repo", repo, "init", "--units", "m",
                   env_extra=env_extra)
    assert proc.returncode == 0, decode_output(proc.stdout)[-1000:]
    sys.path.insert(0, os.path.join(ROOT, "tools", "osm"))
    import build_dxf
    build_dxf.build(os.path.join(ROOT, "data", "osm", "hust-2020.json"), dxf)
    for layer in ("NHA", "DUONG"):
        proc = run_cli(cli_dll, "--wt", "dxf:" + dxf, "--repo", repo, "add", layer,
                       env_extra=env_extra)
        assert proc.returncode == 0, decode_output(proc.stdout)[-1000:]
    proc = run_cli(cli_dll, "--wt", "dxf:" + dxf, "--repo", repo, "status", "--json",
                   env_extra=env_extra)
    assert proc.returncode == 0, decode_output(proc.stdout)[-1000:]
    assert decode_output(proc.stderr).strip() == "", "co canh bao unsupported"
    items = json.loads(decode_output(proc.stdout))
    kinds = [i["kind"] for i in items]
    assert kinds.count("new") == 407, f"moi 407 object, thay {kinds.count('new')}"
