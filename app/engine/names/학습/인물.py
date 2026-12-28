"""위키데이터에서 받은 역사 인물로 ../figures.txt.gz를 적는다. names/README.md 참고.

python 인물.py 인물.jsonl.gz
"""

import gzip
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).parent
# 두 글자 이름('김구', '원효')은 성을 뗀 학생 이름과 겹치기 쉽다. 이만큼 여러 언어의 위키에 있는 인물의 본이름만 담고, 자나
# 호 같은 다른 이름은 석 자부터 담는다
KNOWN = 10

kept = set()
for row in map(json.loads, gzip.open(sys.argv[1], "rt", encoding="utf-8")):
    for n, name in enumerate((row["name"], *row["aliases"])):
        name = re.sub(r"\(.*?\)|[\s·]", "", name)
        known = len(name) > 2 or row["links"] >= KNOWN and n == 0
        if known and row["kowiki"] and re.fullmatch(r"[가-힣]{2,}(?:\d+세)?", name):
            kept.add(name)
(HERE.parent / "figures.txt.gz").write_bytes(gzip.compress("\n".join(["", *sorted(kept), ""]).encode(), 9, mtime=0))
print(len(kept), "이름")
