import errno
import io
import re
import struct
import zipfile
import zlib
from datetime import date
from pathlib import Path

import pytest
from openpyxl import Workbook, load_workbook
from pptx import Presentation

import cells
import cli
import privacy
import roster
import sheets
import unpack
from edit import EditError

SHEET = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"
DECK = "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"


def _xls(path):
    import xlwt

    book = xlwt.Workbook()
    sheet = book.add_sheet("1반 김민준")
    day, rate = xlwt.easyxf(num_format_str="yyyy-mm-dd"), xlwt.easyxf(num_format_str="0.0%")
    for r, row in enumerate(
        [["이름", "학번", "상담일", "출석률", "쓴 글"], ["이서연", 20315, date(2026, 10, 3), 0.955, "=SUM(1)"]]
    ):
        for c, value in enumerate(row):
            sheet.write(
                r,
                c,
                value,
                day if isinstance(value, date) else rate if isinstance(value, float) else xlwt.Style.default_style,
            )
    sheet.write_merge(3, 3, 0, 2, "담임 박지호 010-1234-5678")
    sheet.row(3).hidden = True
    book.add_sheet("작년").visibility = 1
    book.save(str(path))


def test_xls는_값과_시트_이름과_날짜를_지켜_xlsx가_된다(tmp_path):
    _xls(tmp_path / "명단.xls")
    book = load_workbook(io.BytesIO(unpack.modern(tmp_path / "명단.xls", ".xlsx")))
    sheet = book["1반 김민준"]
    assert [c.value for c in sheet[2]][:2] == ["이서연", 20315] and sheet["C2"].value.date() == date(2026, 10, 3)
    assert (sheet["D2"].value, sheet["D2"].number_format, sheet["E2"].value, sheet["E2"].data_type) == (
        0.955,
        "0.0%",
        "=SUM(1)",
        "s",
    )
    assert [str(area) for area in sheet.merged_cells.ranges] == ["A4:C4"]
    # 숨긴 것은 숨긴 채로 옮긴다
    assert [r for r, look in sheet.row_dimensions.items() if look.hidden] == [4] and [s.sheet_state for s in book] == [
        "visible",
        "hidden",
    ]


def _rows(data):
    return [[v for v in row if v is not None] for row in privacy.extract(Path("a.xlsx"), data)[1][0]]


def test_이름만_xls인_웹_표와_글과_xlsx도_읽는다(tmp_path):
    page = tmp_path / "나이스.xls"
    page.write_bytes(
        "<html><meta charset=euc-kr><h2>1학년 명단</h2><table><tr><th>이름<th>학번</tr><tr><td>김민준</td><td>20315</td></tr></table></html>".encode(
            "cp949"
        )
    )
    assert _rows(unpack.modern(page, ".xlsx")) == [["1학년 명단"], ["이름", "학번"], ["김민준", "20315"]]
    page.write_text(
        '<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:x"><Worksheet ss:Name="가"><Table><Row><Cell><Data ss:Type="String">김민준</Data></Cell></Row></Table></Worksheet></Workbook>',
        encoding="utf-8",
    )
    assert _rows(unpack.modern(page, ".xlsx")) == [["김민준"]]
    page.write_bytes("이름\t학번\n김민준\t20315\n".encode("cp949"))
    assert _rows(unpack.modern(page, ".xlsx")) == [["이름", "학번"], ["김민준", "20315"]]
    book = Workbook()
    book.active["A1"] = "김민준"
    book.save(page)
    assert load_workbook(io.BytesIO(unpack.modern(page, ".xlsx"))).active["A1"].value == "김민준"
    for broken in (b"\xd0\xcf\x11\xe0" + b"\0" * 600, b"\0\1\2\3", b""):
        page.write_bytes(broken)
        with pytest.raises(EditError):
            unpack.modern(page, ".xlsx")


def _grid(sheet):
    return [[cell.value for cell in row] for row in sheet.iter_rows()]


def test_이름만_xls인_표의_합친_칸과_빈칸은_제자리에_둔다(tmp_path):
    page = tmp_path / "a.xls"
    page.write_text(
        """<h2>응시 현황</h2><table><tr><td rowspan=2>학년<td rowspan=2>반<td colspan=2>1차</tr><tr><td>응시<td>결시</tr>
        <tr><td rowspan=9>1<td>1<td>28<td>1</tr><tr><td>2<td>27<td>2</tr></table><table><tr><td>가<td>나</tr></table>""",
        encoding="utf-8",
    )
    sheet = load_workbook(io.BytesIO(unpack.modern(page, ".xlsx"))).active
    assert _grid(sheet) == [
        ["응시 현황", None, None, None],
        ["학년", "반", "1차", None],
        [None, None, "응시", "결시"],
        ["1", "1", "28", "1"],
        [None, "2", "27", "2"],
        ["가", "나", None, None],
    ]
    assert {str(area) for area in sheet.merged_cells.ranges} == {"A2:A3", "B2:B3", "C2:D2", "A4:A5"}
    # 엑셀 2003 XML은 빈칸과 빈 줄을 적지 않고 다음 칸과 줄에 번호를 단다. 시트도 따로 둔다
    cell = lambda text, more="", kind="String": f'<Cell{more}><Data ss:Type="{kind}">{text}</Data></Cell>'
    page.write_text(
        '<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="출결"><Table><Column ss:Width="50"/>'
        f"<Row>{cell('이름', ' ss:MergeDown="1"')}{cell('결석', ' ss:MergeAcross="1"')}{cell('비고')}</Row><Row>{cell('질병', ' ss:Index="2"')}{cell('미인정')}</Row>"
        f'<Row>{cell("학생가")}<Cell ss:StyleID="s1"/>{cell("2", "", "Number")}</Row><Row ss:Index="5">{cell("학생나")}{cell("1", ' ss:Index="3"', "Number")}</Row></Table></Worksheet>'
        f'<Worksheet ss:Name="2반"><Table><Row>{cell("=다른 시트")}</Row></Table></Worksheet></Workbook>',
        encoding="utf-8",
    )
    book = load_workbook(io.BytesIO(unpack.modern(page, ".xlsx")))
    assert book.sheetnames == ["출결", "2반"] and (book["2반"]["A1"].value, book["2반"]["A1"].data_type) == (
        "=다른 시트",
        "s",
    )
    assert _grid(book["출결"]) == [
        ["이름", "결석", None, "비고"],
        [None, "질병", "미인정", None],
        ["학생가", None, 2, None],
        [None] * 4,
        ["학생나", None, 1, None],
    ]
    assert {str(area) for area in book["출결"].merged_cells.ranges} == {"A1:A2", "B1:C1"}


def test_웹_표_밖의_글도_담는다(tmp_path):
    page = tmp_path / "a.xls"
    page.write_text(
        "<html><style>td{}</style><body>맨 글<div>담임 이서연</div><div>기타: <b>결석</b> 3일<br>끝 줄</div><table><tr><td><table><tr><td>이름<td>학번</tr><tr><td>김민준<td>20315</tr></table></td></tr></table><ul><li>덧붙임</ul></body></html>",
        encoding="utf-8",
    )
    assert _rows(unpack.modern(page, ".xlsx")) == [
        ["맨 글"],
        ["담임 이서연"],
        ["기타: 결석 3일"],
        ["끝 줄"],
        ["이름", "학번"],
        ["김민준", "20315"],
        ["덧붙임"],
    ]
    page.write_text("<b>담임</b> 이서연<!-- 숨김 --> 첨부", encoding="utf-8")
    assert _rows(unpack.modern(page, ".xlsx")) == [["담임 이서연"], ["첨부"]]
    page.write_text("<table><tr>머리<td>x</td>꼬리</tr></table>", encoding="utf-8")
    assert sorted(_rows(unpack.modern(page, ".xlsx"))[0]) == ["x", "꼬리", "머리"]


def _macro(data, kind, folder, extra=()):
    """보통 문서를 매크로가 든 문서처럼 꾸민다."""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as old, zipfile.ZipFile(out, "w") as new:
        for info in old.infolist():
            part = old.read(info)
            if info.filename == "[Content_Types].xml":
                part = re.sub(rb'ContentType="[^"]*\.main\+xml"', f'ContentType="{kind}"'.encode(), part).replace(
                    b"</Types>",
                    f'<Override PartName="/{folder}/vbaProject.bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>'.encode(),
                )
            if info.filename in ("xl/_rels/workbook.xml.rels", "ppt/_rels/presentation.xml.rels"):
                part = part.replace(
                    b"</Relationships>",
                    b'<Relationship Id="rId99" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>',
                )
            new.writestr(info, part)
        new.writestr(f"{folder}/vbaProject.bin", "김민준 담당 매크로".encode("cp949"))
        for name in extra:
            new.writestr(name, "<x/>")
    return out.getvalue()


def test_매크로와_서식_파일은_매크로를_빼고_보통_문서가_된다(tmp_path):
    book, deck = Workbook(), Presentation()
    book.active["A1"], book.active["A2"] = "김민준", "=1+1"
    deck.slides.add_slide(deck.slide_layouts[0]).shapes.title.text = "김민준 발표"
    a, b = io.BytesIO(), io.BytesIO()
    book.save(a)
    deck.save(b)
    for name, data, kind, folder, main in (
        ("표.xlsm", a, "application/vnd.ms-excel.sheet.macroEnabled.main+xml", "xl", SHEET),
        ("표.xltx", a, "application/vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml", "xl", SHEET),
        ("발표.pptm", b, "application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml", "ppt", DECK),
        (
            "발표.ppsx",
            b,
            "application/vnd.openxmlformats-officedocument.presentationml.slideshow.main+xml",
            "ppt",
            DECK,
        ),
    ):
        source, ext = tmp_path / name, ".xlsx" if folder == "xl" else ".pptx"
        source.write_bytes(_macro(data.getvalue(), kind, folder))
        made = unpack.modern(source, ext)
        with zipfile.ZipFile(io.BytesIO(made)) as box:
            assert main in box.read("[Content_Types].xml").decode() and not [n for n in box.namelist() if "vba" in n]
            assert not any(b"vbaProject" in box.read(n) for n in box.namelist())
        assert "김민준" in "\n".join(privacy.extract(tmp_path / ("a" + ext), made)[0])
    source.write_bytes(_macro(a.getvalue(), SHEET, "xl", ["xl/macrosheets/sheet1.xml"]))
    with pytest.raises(EditError):
        unpack.modern(source, ".xlsx")


def _old_name(name, code="cp949"):
    """윈도 탐색기처럼 이름의 꼴을 알리지 않고 적은 항목."""

    class Info(zipfile.ZipInfo):
        def _encodeFilenameFlags(self):
            return name.encode(code), 0

    return Info(name)


def _unzip(source, room):
    """푼 것을 {원래 자리: 글}로."""
    out = unpack.unzip(source, room, 200, 10**6)
    return {
        "/".join(part for part in (f["folder"], Path(f["path"]).name) if part): (room / f["path"]).read_bytes().decode()
        for f in out["files"]
    }


def test_zip은_한글_이름을_살려_폴더_안에만_푼다(tmp_path):
    with zipfile.ZipFile(tmp_path / "자료.zip", "w") as box:
        for name, code in (
            ("상담/김민준 상담.txt", "cp949"),
            ("찾아보기.txt", "cp949"),
            ("맥/이서연.txt", "utf-8"),
            ("상담\\메모.txt", "cp949"),
        ):
            box.writestr(_old_name(name, code), "글")
        for name in ("../../밖.txt", "/절대.txt", "C:/드라이브.txt", "두 번.txt"):
            box.writestr(name, "글")
        box.writestr("두 번.TXT", "글")
        link = zipfile.ZipInfo("이음")
        link.external_attr = 0o120777 << 16
        box.writestr(link, "/etc/passwd")
    room = tmp_path / "방" / "자료"
    assert sorted(_unzip(tmp_path / "자료.zip", room)) == sorted(
        [
            "상담/김민준 상담.txt",
            "찾아보기.txt",
            "맥/이서연.txt",
            "상담/메모.txt",
            "밖.txt",
            "절대.txt",
            "C_/드라이브.txt",
            "두 번.txt",
            "두 번.TXT",
        ]
    )
    assert sorted(p.name for p in tmp_path.iterdir()) == ["방", "자료.zip"]


def test_zip의_이름이_유별나도_푼다(tmp_path):
    name = "이서연 상담.txt"
    info, raw, utf = _old_name(name), name.encode("cp949"), name.encode()
    info.extra = struct.pack("<HHBL", 0x7075, 5 + len(utf), 1, zlib.crc32(raw)) + utf  # 유니코드 경로 덧붙임
    long = "가" * 200
    with zipfile.ZipFile(tmp_path / "a.zip", "w") as box:
        for item in (info, "a", "a/b.txt", long + ".txt", long + "/" + long + "/c.txt"):
            box.writestr(item, "글")
    assert set(_unzip(tmp_path / "a.zip", tmp_path / "방")) == {
        name,
        "a",
        "a/b.txt",
        "긴 이름의 파일.txt",
        long + "/" + long + "/c.txt",
    }


def test_zip의_숨은_파일은_세지_않고_푼_크기를_알린다(tmp_path):
    with zipfile.ZipFile(tmp_path / "맥.zip", "w") as box:
        for n in range(3):
            box.writestr(f"반/{n}.txt", "0" * 10)
            box.writestr(f"__MACOSX/반/._{n}.txt", "x")
    junk = [r"^\.|^__MACOSX$"]
    out = unpack.unzip(tmp_path / "맥.zip", tmp_path / "가", 3, 30, junk)
    assert len(out["files"]) == 3 and out["size"] == 30
    assert unpack.unzip(tmp_path / "맥.zip", tmp_path / "나", 3, 29, junk) == {"big": True}


def test_zip이_너무_많거나_크거나_암호가_걸리면_풀지_않는다(tmp_path):
    with zipfile.ZipFile(tmp_path / "a.zip", "w", zipfile.ZIP_DEFLATED) as box:
        for n in range(3):
            box.writestr(f"{n}.txt", "0" * 1000)
    assert unpack.unzip(tmp_path / "a.zip", tmp_path / "가", 2, 10**6) == {"over": 3}
    assert not (tmp_path / "가").exists()
    assert unpack.unzip(tmp_path / "a.zip", tmp_path / "나", 3, 2500) == {"big": True}
    data = bytearray((tmp_path / "a.zip").read_bytes())
    for mark, at in ((b"PK\x03\x04", 6), (b"PK\x01\x02", 8)):  # 암호가 걸렸다는 표시
        data[data.index(mark) + at] |= 1
    (tmp_path / "잠김.zip").write_bytes(data)
    (tmp_path / "망가짐.zip").write_bytes(b"PK")
    for name in ("잠김.zip", "망가짐.zip"):
        with pytest.raises(EditError):
            unpack.unzip(tmp_path / name, tmp_path / "다", 9, 10**6)


def test_디스크가_가득_찬_것은_망가진_zip으로_보지_않는다(tmp_path, monkeypatch):
    with zipfile.ZipFile(tmp_path / "a.zip", "w") as box:
        box.writestr("a.txt", "글")

    def full(*_, **__):
        raise OSError(errno.ENOSPC, "가득")

    monkeypatch.setattr(Path, "mkdir", full)
    with pytest.raises(OSError):
        unpack.unzip(tmp_path / "a.zip", tmp_path / "방", 9, 10**6)


def test_정말_읽을_수_없는_파일만_망가졌다고_알린다(tmp_path, monkeypatch):
    """앱은 broken이 붙은 것만 원본 그대로 보낸다. 까닭을 모르는 실패는 넣지 않는다."""
    import cli

    book = Workbook()
    book.active["A1"] = "김민준"
    book.save(tmp_path / "명단.xlsx")
    good = (tmp_path / "명단.xlsx").read_bytes()
    for name, data in {
        "이름만.hwpx": good,
        "이름만.docx": good,
        "잘림.xlsx": good[:900],
        "이름만.hwp": b"abc",
        "명단.xls": b"\0\1\2",
    }.items():
        (tmp_path / name).write_bytes(data)
    with zipfile.ZipFile(io.BytesIO(good)) as old, zipfile.ZipFile(tmp_path / "깨짐.xlsx", "w") as new:
        for item in old.namelist():
            new.writestr(item, old.read(item)[:-9] if item == "xl/workbook.xml" else old.read(item))

    def told(do, name):
        ask = (
            {"do": do, "path": str(tmp_path / name), "target": str(tmp_path / ("새 " + name + "x"))}
            if do != "shown"
            else {"do": do, "files": [str(tmp_path / name)]}
        )
        return cli.outcome(ask)

    for do, name in (
        ("shown", "이름만.hwpx"),
        ("docx", "이름만.docx"),
        ("shown", "잘림.xlsx"),
        ("shown", "깨짐.xlsx"),
        ("hwpx", "이름만.hwp"),
        ("modern", "명단.xls"),
    ):
        assert told(do, name).get("broken") is True, name
    monkeypatch.setattr(privacy, "extract", lambda *_: 1 / 0)
    assert "broken" not in told("shown", "명단.xlsx") and "error" in told("shown", "명단.xlsx")

    import hwpx

    monkeypatch.setattr(hwpx.HwpxDocument, "open", lambda *_: 1 / 0)
    (tmp_path / "옛.hwp").write_bytes(b"\xd0\xcf\x11\xe0" + b"\0" * 600)
    assert "broken" not in told("hwpx", "옛.hwp")

    def full(*_):
        raise MemoryError

    monkeypatch.setattr(privacy, "extract", full)
    assert "broken" not in told("shown", "깨짐.xlsx")


def test_망가진_사진은_읽을_수_없다고_알린다(tmp_path):
    import scan

    (tmp_path / "a.png").write_bytes(b"\0\1")
    with pytest.raises(EditError):
        scan.scan(str(tmp_path / "a.png"))


def hancell(book, path, plain=True):
    """한셀이 저장한 것처럼 꾸민다. 칸 서식 하나를 한컴 것과 표준 것 두 벌로 묶고, 매크로가 든 문서의 이름표를 단다."""
    book.save(path)
    with zipfile.ZipFile(path) as old:
        parts = {name: old.read(name).decode() for name in old.namelist()}
    head, xfs = parts["xl/styles.xml"].split("<cellXfs", 1)
    pair = lambda m: (
        f'<mc:AlternateContent xmlns:mc="{cells.MC[1:-1]}"><mc:Choice xmlns:hs="urn:hs" Requires="hs">{m[0]}</mc:Choice>'
        f"<mc:Fallback>{m[0] if plain else ''}</mc:Fallback></mc:AlternateContent>"
    )
    parts["xl/styles.xml"] = head + "<cellXfs" + re.sub(r"<xf .*?(?:/>|</xf>)", pair, xfs, count=1, flags=re.S)
    parts["[Content_Types].xml"] = parts["[Content_Types].xml"].replace(
        SHEET, "application/vnd.ms-excel.sheet.macroEnabled.main+xml"
    )
    with zipfile.ZipFile(path, "w") as new:
        for name, part in parts.items():
            new.writestr(name, part)


def test_한셀의_생년월일은_날짜로_읽힌다(tmp_path):
    book = Workbook()
    book.active.append(["이름", "생년월일"])
    book.active.append(["김민준", date(2009, 3, 10)])
    hancell(book, tmp_path / "명단.cell")
    data = unpack.modern(tmp_path / "명단.cell", ".xlsx")
    assert _rows(data) == [["이름", "생년월일"], ["김민준", "2009-03-10"]]
    assert unpack.plain(data) is data
    hancell(book, tmp_path / "빈.cell", plain=False)  # 표준 것이 비어 있어도 서식 번호가 밀리지 않는다
    assert _rows(unpack.modern(tmp_path / "빈.cell", ".xlsx")) == _rows(data)
    with zipfile.ZipFile(io.BytesIO(data)) as file:
        assert SHEET.encode() in file.read("[Content_Types].xml")
    # 명단으로 넣을 때도 같다
    assert [p["name"] for p in roster.read(str(tmp_path / "명단.cell"))["people"]] == ["김민준"]
    (tmp_path / "글.xls").write_bytes("이름\t학번\n김민준\t20315\n".encode("cp949"))
    assert [p["name"] for p in roster.read(str(tmp_path / "글.xls"))["people"]] == ["김민준"]


def test_옛_한셀과_바이너리_한셀은_읽는_척하지_않는다(tmp_path):
    path = tmp_path / "a.cell"
    path.write_bytes(b"\xd0\xcf\x11\xe0" + b"\0" * 600)
    with pytest.raises(EditError, match="옛 한셀"):
        unpack.modern(path, ".xlsx")
    with zipfile.ZipFile(path, "w") as file:
        file.writestr("xl/workbook.bin", b"x")
    with pytest.raises(EditError, match="바이너리"):
        unpack.modern(path, ".xlsx")


def test_한셀이_저장한_xlsx도_읽고_고치고_열리는_사본으로_놓는다(tmp_path):
    book, path = Workbook(), tmp_path / "명단.xlsx"
    for row in (["이름", "생년월일", "날"], ["김민준", date(2009, 3, 10), date(2026, 3, 2)]):
        book.active.append(row)
    hancell(book, path)
    before = path.read_bytes()
    with pytest.raises(IndexError):  # openpyxl로는 열리지 않는다
        load_workbook(path)
    assert cli.answer({"do": "rows", "path": str(path)})["sheets"]["Sheet"][1] == ["김민준", "2009-03-10", "2026-03-02"]
    assert "2009-03-10" in cli.answer({"do": "open", "path": str(path)})["html"]
    # AI가 짠 코드는 openpyxl로 연다. 보호를 켜든 끄든 놓인 사본의 날짜가 날짜다
    for protect, birth in ((True, None), (False, "2009-03-10")):
        desk = tmp_path / str(protect)
        file = {"path": str(path), "name": path.name, "folder": str(desk)}
        privacy.send(str(tmp_path / "짝.json"), protect, {}, [file])
        [name, born, day] = _rows((desk / path.name).read_bytes())[1]
        assert day == "2026-03-02" and (name == "김민준") is not protect
        assert born == birth if birth else "2009" not in str(born)
    edit = {"spot": "0!C2", "before": "2026-03-02", "after": "2026-03-03"}
    cli.answer({"do": "apply", "path": str(path), "target": str(tmp_path / "2.xlsx"), "edits": [edit]})
    assert _rows((tmp_path / "2.xlsx").read_bytes())[1] == ["김민준", "2009-03-10", "2026-03-03"]
    assert path.read_bytes() == before


def test_날짜가_될_수_없는_큰_번호에_날짜_서식이_걸려도_가린다(tmp_path):
    book, path = Workbook(), tmp_path / "명단.xlsx"
    for row in (["학번", "이름", "전화"], [20260315, "김민준", 1012345678]):
        book.active.append(row)
    for ref in ("A2", "C2"):
        book.active[ref].number_format = "yyyy-mm-dd"
    book.save(path)
    table, desk = str(tmp_path / "짝.json"), tmp_path / "ai"
    privacy.send(table, True, {}, [{"path": str(path), "name": path.name, "folder": str(desk)}])
    with zipfile.ZipFile(desk / path.name) as file:
        parts = b"".join(file.read(name) for name in file.namelist())
    assert b"20260315" not in parts and b"1012345678" not in parts
    privacy.receive(table, {}, [{"path": str(desk / path.name), "target": str(tmp_path / "결과.xlsx")}])
    back = cells.load_workbook(tmp_path / "결과.xlsx").active
    assert [cell.value for cell in back[2]] == [20260315, "김민준", 1012345678]
    # 지웠다가 되돌려도 같은 수다
    emptied = sheets.change(path.read_bytes(), [{"spot": "0!A2", "before": "20260315", "after": ""}])
    edit = {"spot": "0!A2", "before": "", "after": "20260315"}
    undone = sheets.change(emptied, [edit], restore=path.read_bytes())
    assert cells.load_workbook(io.BytesIO(undone)).active["A2"].value == 20260315
    # 짧은 번호로 고쳐도 날짜로 보이지 않는다
    fixed = sheets.change(path.read_bytes(), [{"spot": "0!A2", "before": "20260315", "after": "30411"}])
    assert cells.load_workbook(io.BytesIO(fixed)).active["A2"].value == "30411"
