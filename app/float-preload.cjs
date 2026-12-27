const {contextBridge, ipcRenderer} = require('electron')
// 띄워 둔 교무수첩은 할 일과 메모를 보고, 적고, 끝낸 것을 표시하는 것만 할 수 있다.
contextBridge.exposeInMainWorld('float', {
  ...Object.fromEntries(
    ['look', 'duties', 'memo', 'done', 'top', 'open'].map(name => [
      name,
      async ask => {
        const answer = await ipcRenderer.invoke('float', name, ask)
        if (answer.error) throw new Error(answer.error)
        return answer.ok
      }
    ])
  ),
  onChanged: listener => {
    ipcRenderer.on('changed', () => listener())
  }
})
