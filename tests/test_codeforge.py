"""Only fixed, trusted fixtures are run outside NsJail by these tests."""
from pathlib import Path
import json
import shutil
import sys
import threading
import unittest
from http.client import HTTPConnection
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
from runner import execute

class WorkerTests(unittest.TestCase):
    def test_c_input(self):
        r=execute.run({"language":"c","code":'#include <stdio.h>\nint main(){int a,b;scanf("%d%d",&a,&b);printf("%d\\n",a+b);}',"stdin":"3 5"})
        self.assertEqual(r["status"],"success"); self.assertEqual(r["stdout"],"8\n")

    def test_cpp(self):
        r=execute.run({"language":"cpp","code":'#include <iostream>\nint main(){std::cout<<42;}'})
        self.assertEqual(r["status"],"success");self.assertEqual(r["stdout"],"42")

    def test_bad_c(self):
        r=execute.run({"language":"c","code":"int main( { bad"})
        self.assertEqual(r["status"],"compile_error");self.assertTrue(r["stderr"])

    def test_java(self):
        if not shutil.which("javac"): self.skipTest("JDK unavailable on development host")
        r=execute.run({"language":"java","code":"public class Main { public static void main(String[] a) { System.out.println(42); } }"})
        self.assertEqual(r["status"],"success"); self.assertEqual(r["stdout"],"42\n")

    def test_python(self):
        r=execute.run({"language":"python","code":"print(int(input()) * 2)","stdin":"12"})
        self.assertEqual(r["status"],"success");self.assertEqual(r["stdout"],"24\n")

    def test_javascript(self):
        node=shutil.which("node")
        if not node: self.skipTest("Node is unavailable on development host")
        name, compile_cmd, command=execute.LANGUAGES["javascript"]
        with patch.dict(execute.LANGUAGES, {"javascript":(name,compile_cmd,[node,*command[1:]])}):
            r=execute.run({"language":"javascript","code":"console.log(2+3)"})
        self.assertEqual(r["status"],"success");self.assertEqual(r["stdout"],"5\n")

    def test_runtime_error(self):
        r=execute.run({"language":"python","code":"raise ValueError('fixture')"})
        self.assertEqual(r["status"],"runtime_error");self.assertIn("fixture",r["stderr"])

    def test_timeout(self):
        r=execute.run({"language":"python","code":"while True: pass"})
        self.assertEqual(r["status"],"timeout")

    def test_output_limit(self):
        r=execute.run({"language":"python","code":"print('A' * 50000)"})
        self.assertEqual(r["status"],"output_limit");self.assertTrue(r["truncated"]);self.assertEqual(len(r["stdout"]),execute.MAX_OUTPUT)

class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try: cls.http=server.ThreadingHTTPServer(("127.0.0.1",0),server.Handler)
        except PermissionError: raise unittest.SkipTest("Workspace policy prohibits local socket creation")
        cls.thread=threading.Thread(target=cls.http.serve_forever,daemon=True);cls.thread.start()
    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown();cls.http.server_close();cls.thread.join()
    def request(self,method,path,data=None,headers=None):
        client=HTTPConnection("127.0.0.1",self.http.server_port)
        client.request(method,path,data,headers or {})
        r=client.getresponse(); status,body=r.status,r.read();client.close()
        return status,body
    def submit(self,content,headers=None):
        return self.request("POST","/api/run",json.dumps(content),{"Content-Type":"application/json",**(headers or {})})
    def test_static(self):
        status,body=self.request("GET","/")
        self.assertEqual(status,200);self.assertIn(b"DevVerse",body)
    def test_invalid(self):
        status,_=self.submit({"language":"shell","code":"test"})
        self.assertEqual(status,400)
    def test_cross_origin(self):
        status,_=self.submit({"language":"c","code":"int main(){}"},{"Origin":"https://other.invalid"})
        self.assertEqual(status,403)
    def test_host_rejected(self):
        status,_=self.request("GET","/",headers={"Host":"other.invalid"})
        self.assertEqual(status,403)
    def test_no_sandbox_fails_closed(self):
        with patch.object(server,"sandbox_ready",return_value=False),patch.object(server,"run_sandbox") as runner:
            status,_=self.submit({"language":"python","code":"print(1)"})
            self.assertEqual(status,503);runner.assert_not_called()

if __name__ == "__main__": unittest.main()
