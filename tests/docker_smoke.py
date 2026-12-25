"""Run after building the Docker image; exercises the actual container path."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server
if not server.docker_ready():
    raise SystemExit("Runner unavailable. Start Docker and run docker build -t codeforge-runner:local runner")
tests=[
    ("c",'#include <stdio.h>\nint main(){puts("hello");}',"","hello","success"),
    ("cpp",'#include <iostream>\nint main(){std::cout<<6*7;}',"","42","success"),
    ("python","print(int(input())+1)","6","7","success"),
    ("javascript","console.log(3+4)","","7","success"),
    ("c","int main( {","","","compile_error"),
    ("python","while True: pass","","","timeout"),
    ("python","print('X'*50000)","","","output_limit"),
]
for language,code,stdin,expected,status in tests:
    result=server.run_container({"language":language,"code":code,"stdin":stdin})
    assert result["status"]==status,(language,result)
    if status=="success": assert result["stdout"].strip()==expected,result
    print(f"PASS {language} / {status}")
