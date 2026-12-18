#!/usr/bin/env python3
"""Public-repository hygiene for ThreeP (Python 3 standard library only).

Checks every tracked file:
  - no e-mail address except placeholders (example.com / example.org / example.net)
    and GitHub noreply addresses;
  - no absolute home or machine paths (/home/<user>, /Users/<user>, /root/, C:\\Users\\);
  - no private network addresses (10/8, 172.16/12, 192.168/16) or .internal / .local / .lan hosts;
  - no C, C++, Objective-C or Swift sources (ThreeP is pure Pion);
  - binary files only under tools/oracle/ref/ (PNG references) and
    tools/oracle/scenes/assets/ (GLB sample assets), each at most 1 MiB;
  - text files end with a newline and carry no CR line endings.
Exits 1 and lists every finding.
"""

import ipaddress
import re
import subprocess
import sys

EMAIL = re.compile(rb"[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\.)+[A-Za-z]{2,}")
EMAIL_OK = re.compile(rb"@(example\.(com|org|net)|users\.noreply\.github\.com)$")
HOME_PATH = re.compile(rb"(/home/[a-z_][a-z0-9_-]*/|/Users/[A-Za-z0-9._-]+/|/root/|[A-Za-z]:\\\\Users\\\\)")
IPV4 = re.compile(rb"\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b")
HOST = re.compile(rb"\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(internal|local|lan|corp)\b")
NATIVE_EXT = (".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".m", ".mm", ".swift")
BINARY_ALLOWED = (
    ("tools/oracle/ref/", ".png"),
    ("tools/oracle/scenes/assets/", ".glb"),
    ("tools/oracle/scenes/assets/", ".stl"),
)
MAX_BINARY = 1 << 20


def tracked():
    out = subprocess.run(["git", "ls-files", "-z"], check=True, capture_output=True).stdout
    return [p.decode() for p in out.split(b"\0") if p]


def main():
    findings = []
    for path in tracked():
        if path == "scripts/check_hygiene.py":
            continue
        with open(path, "rb") as f:
            data = f.read()
        if path.lower().endswith(NATIVE_EXT):
            findings.append(f"{path}: native source in a pure-Pion repository")
        if b"\0" in data:
            if not any(path.startswith(d) and path.endswith(ext) for d, ext in BINARY_ALLOWED):
                findings.append(f"{path}: binary file outside allowed asset directories")
            elif len(data) > MAX_BINARY:
                findings.append(f"{path}: {len(data)} bytes > {MAX_BINARY}")
            continue
        if path.endswith("package-lock.json"):
            continue  # npm registry URLs and integrity hashes only
        if data and not data.endswith(b"\n"):
            findings.append(f"{path}: no newline at end of file")
        if b"\r" in data:
            findings.append(f"{path}: CR line endings")
        for no, line in enumerate(data.split(b"\n"), 1):
            for m in EMAIL.finditer(line):
                if not EMAIL_OK.search(m.group(0)):
                    findings.append(f"{path}:{no}: e-mail address {m.group(0).decode(errors='replace')}")
            m = HOME_PATH.search(line)
            if m:
                findings.append(f"{path}:{no}: absolute user path {m.group(0).decode(errors='replace')}")
            for m in IPV4.finditer(line):
                try:
                    ip = ipaddress.IPv4Address(b".".join(m.groups()).decode())
                except ValueError:
                    continue
                if ip.is_private and not ip.is_loopback and not ip.is_unspecified:
                    findings.append(f"{path}:{no}: private address {ip}")
            m = HOST.search(line)
            if m:
                findings.append(f"{path}:{no}: internal host name {m.group(0).decode(errors='replace')}")
    for f in findings:
        print(f, file=sys.stderr)
    if findings:
        print(f"hygiene: {len(findings)} finding(s)", file=sys.stderr)
        return 1
    print("hygiene: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
