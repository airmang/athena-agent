// 원격 에이전트의 답 속에 든 파일: MEDIA:경로, 그 컴퓨터의 경로로 건 그림과 링크. 코드 블록은 그대로 둔다
const WHERE = String.raw`(?:~?/|[A-Za-z]:[\\/])`
const FILES = new RegExp(
  String.raw`[\x60"']?MEDIA:\s*(?:\x60([^\x60\n]+)\x60|"([^"\n]+)"|'([^'\n]+)'|(${WHERE}[^\n]*?\.[A-Za-z][A-Za-z\d]{1,4}(?=[\s\x60"'*_,;:)\]}가-힣]|\.(?:\s|$)|$)|[^\s\x60"]*[\\/.][^\s\x60"]*))[\x60"']?` +
    String.raw`|!?\[[^\]\n]*\]\(<?(?:file://)?(${WHERE}(?:[^()\n]|\([^()\n]*\))+?)>?\)`,
  'g'
)
// put(차례): 그 파일의 자리에 넣을 글
export function filesIn(text, put = () => '') {
  const files = []
  const kept = text
    .split(/(^[ \t]*\x60{3}[^]*?(?:^[ \t]*\x60{3}|(?![^])))/m)
    .map((part, k) =>
      k % 2
        ? part
        : part.replace(FILES, (_, ...found) => {
            const media = found.slice(0, 4).find(Boolean)
            let where = media || found[4]
            if (!media)
              try {
                where = decodeURI(where)
              } catch {}
            return put(files.push(where) - 1)
          })
    )
    .join('')
  return {files, kept}
}
// 문서 칸에 넣을 수 있는 것
export const isPaper = where => /\.(hwpx?|xlsx?|pptx?|docx?|pdf)$/i.test(where)
