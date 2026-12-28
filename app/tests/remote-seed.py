"""remote.mjs가 볼 메인 대화(숨긴 Bot Chat)를 지어낸 말로 심는다. 시험용 헤르메스에만 쓴다. 대화가 한 번이라도 있던 프로필이어야 한다.

python3 app/tests/remote-seed.py <프로필 폴더>/state.db <그림 하나와 문서 하나를 만들 폴더>
"""

import json
import os
import sqlite3
import struct
import sys
import time
import zlib

DB, FILES = sys.argv[1:]
c = sqlite3.connect(DB)
c.row_factory = sqlite3.Row
if c.execute("select 1 from sessions where title='Bot Chat'").fetchone():
    print("이미 있음")
    raise SystemExit
# 갈라 연 대화를 본뜨면 서버가 메인 대화로 찾지 않는다
src = dict(
    c.execute(
        "select * from sessions where source='gui' and coalesce(model_config, '') not like '%_branched_from%'"
        " order by started_at desc limit 1"
    ).fetchone()
)
now = time.time() - 90000
sid = f"{time.strftime('%Y%m%d_%H%M%S')}_aabbcc"
# 본뜬 대화의 번호를 담은 칸(session_key 등)이 남으면 서버가 두 대화를 하나로 본다
src = {k: v.replace(src["id"], sid) if isinstance(v, str) else v for k, v in src.items()}
src.update(
    id=sid,
    title="Bot Chat",
    title_source="user",
    hidden=1,
    archived=0,
    started_at=now,
    ended_at=None,
    end_reason=None,
    parent_session_id=None,
    last_activity_at=now + 500,
)
c.execute(f"insert into sessions({','.join(src)}) values({','.join('?' * len(src))})", list(src.values()))
t = [now]


def m(role, content, compacted=0, **k):
    t[0] += 2
    r = dict(
        session_id=sid,
        role=role,
        content=content,
        timestamp=t[0],
        active=0 if compacted else 1,
        compacted=compacted,
        **k,
    )
    c.execute(f"insert into messages({','.join(r)}) values({','.join('?' * len(r))})", list(r.values()))


for i in range(1, 61):
    m("user", f"정리된 앞 말 {i}", 1)
    m("assistant", f"정리된 앞 답 {i}", 1)
m("user", "회의 자료 만들어 줘")
m(
    "assistant",
    "먼저 폴더를 보겠습니다.",
    tool_calls=json.dumps(
        [
            {
                "id": "a1",
                "type": "function",
                "function": {"name": "terminal", "arguments": json.dumps({"command": "ls ~/자료"})},
            }
        ]
    ),
    reasoning="폴더 이름을 먼저 확인해야 한다.",
)
m(
    "tool",
    json.dumps({"output": "회의록.hwpx\n명단.xlsx", "exit_code": 0}, ensure_ascii=False),
    tool_call_id="a1",
    tool_name="terminal",
)
m(
    "assistant",
    None,
    tool_calls=json.dumps(
        [
            {
                "id": "a2",
                "type": "function",
                "function": {
                    "name": "tool_call",
                    "arguments": json.dumps(
                        {"calls": [{"name": "vision_analyze", "arguments": {"path": "/tmp/x.png"}}]}
                    ),
                },
            }
        ]
    ),
)
m("tool", "그림에는 네모가 있다", tool_call_id="a2", tool_name="tool_call")
m(
    "assistant",
    "만들었습니다.\n\nMEDIA:"
    + FILES
    + "/회의 그림 1.png\nMEDIA:"
    + FILES
    + "/학년 회의 자료(안).hwpx\nMEDIA:"
    + FILES
    + "/안건.md\n\n```\n붙여 넣을 글\n```\n\n| 항목 | 내용 |\n|---|---|\n| 때 | 3교시 |\n\n확인해 주세요.",
)
m(
    "user",
    "[IMPORTANT: Background process p1 completed normally (exit code 0).\nCommand: python make.py\nOutput:\n"
    + "\n".join(f"{i}번째 줄입니다" for i in range(80))
    + "]",
    display_kind="internal_notification",
)
m("assistant", "뒤에서 돌리던 것도 끝났습니다.")
# 긴 대화를 정리하며 에이전트가 저만 보려고 적은 글. 앞의 답 하나가 함께 싸여 있다
m(
    "assistant",
    "[PRIOR CONTEXT — for reference only; not a new message]\n싸여 있던 답입니다.\n"
    "[END OF PRIOR CONTEXT — COMPACTION SUMMARY BELOW]\n"
    "[CONTEXT SUMMARY]:\n"
    "## Relevant Files\n- /tmp/x/속기록.json\n"
    "--- END OF CONTEXT SUMMARY — respond to the message below, not the summary above ---",
)
m("user", "이어서 해 줘")
m(
    "assistant",
    "모델이 답하지 못했습니다. Send it again.",
    display_kind="failed_turn",
    display_metadata=json.dumps({"error": "429 rate limited"}),
)
c.execute(
    "update sessions set message_count=(select count(*) from messages where session_id=? and active=1) where id=?",
    (sid, sid),
)
c.commit()


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


os.makedirs(FILES, exist_ok=True)
with open(f"{FILES}/회의 그림 1.png", "wb") as f:
    f.write(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", 600, 300, 8, 0, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress((b"\0" + b"\x70" * 600) * 300))
        + chunk(b"IEND", b"")
    )
with open(f"{FILES}/학년 회의 자료(안).hwpx", "w") as f:
    f.write("hwpx\n")
with open(f"{FILES}/안건.md", "w") as f:
    f.write("# 지어낸 안건\n\n체험학습 날짜 정하기\n")
print("심음")
